// Sets and cards. Each has a number, the set's `seq` at its last change, and a save says which number it started from:
// what somebody else has changed since isn't overwritten. A save is one transaction that only goes ahead if the set
// hasn't changed since it was looked at, so two saves at once can't mix.
// Somebody who may edit another user's set (shares.ts) names it by the id of their grant. It stays the owner's in every way.

import { cleanCloudCard, cleanCloudSet, isId, picturesIn } from "../src/cloud/records";
import { quotaOf, usage } from "./accounts";
import { ceilings, DAY, LIMITS, type Statement } from "./db";
import { isLive, LIVE, tellRoom } from "./rooms";
import { body, Fail, isRaw, json, me, random, type Context, type User } from "./http";

interface SetRow {
  id: string;
  doc: string;
  seq: number;
  doc_seq: number;
  bytes: number;
  count: number;
  deleted: number | null;
}
interface CardRow {
  id: string;
  doc: string | null;
  seq: number;
  bytes: number;
}

const gone = () => new Fail(410, "gone", "That set is no longer in the cloud.");
export const isOn = async (c: Context, key: string): Promise<boolean> => !!(await c.db.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first<{ value: number }>())?.value;

const GRANT = /^p[0-9a-f]{32}$/;
/** Where a set is, whose room it takes, and whether that is the user. */
export interface Place {
  owner: string;
  set: string;
  quota: number;
  own: boolean;
}
/** Finds a set of the user, or the one that a grant lets them edit. */
export async function placeOf(c: Context, id: string): Promise<Place> {
  const u = me(c);
  if (!GRANT.test(id)) return { owner: u.id, set: id, quota: quotaOf(u), own: true };
  const g = await c.db.prepare("SELECT g.set_id, o.id, o.quota, o.status FROM grants g JOIN users o ON o.id = g.owner WHERE g.id = ?1 AND g.edit = 1 AND (g.user = ?2 OR g.email = ?3)").bind(id, u.id, u.email).first<Pick<User, "id" | "quota" | "status"> & { set_id: string }>();
  if (!g) throw new Fail(410, "ended", "You can no longer edit this set.");
  // that may pass: nobody's copy is to go for it
  if (g.status !== "active" || !(await isOn(c, "shares"))) throw new Fail(503, "closed", "Shared sets can’t be edited right now. Your changes are still saved in this browser.");
  return { owner: g.id, set: g.set_id, quota: quotaOf(g), own: false };
}

/** The user's sets, with how many others may edit each; and those of others that the user may edit, null while nobody can tell. */
export async function listSets(c: Context): Promise<Response> {
  const u = me(c);
  const what = "s.id, json_extract(s.doc, '$.name') AS name, s.seq, s.bytes, s.count, s.modified, s.deleted";
  const [own, shared, on] = await c.db.batch([
    c.db.prepare(`SELECT ${what}, (SELECT COUNT(*) FROM grants g WHERE g.owner = s.owner AND g.set_id = s.id AND g.edit = 1) AS editors, ${LIVE} AS live, (SELECT MAX(n) FROM kept WHERE owner = s.owner AND set_id = s.id) AS kept FROM sets s WHERE s.owner = ?`).bind(u.id),
    c.db.prepare(`SELECT ${what}, MIN(g.id) AS via, o.name AS by, o.status <> 'active' AS closed FROM grants g JOIN sets s ON s.owner = g.owner AND s.id = g.set_id AND s.deleted IS NULL JOIN users o ON o.id = g.owner
      WHERE g.edit = 1 AND (g.user = ?1 OR g.email = ?2) GROUP BY g.owner, g.set_id`).bind(u.id, u.email),
    c.db.prepare("SELECT value FROM settings WHERE key = 'shares'"),
  ]);
  if (u.tidied < c.now - DAY) c.later(tidy(c, u.id));
  const sharing = !!on!.results[0]?.value, rooms = !!c.env.ROOMS && sharing;
  return json({ sets: own!.results.map((s) => ({ ...s, live: !!c.env.ROOMS && !s.deleted && !!s.live })), shared: sharing ? shared!.results.map((s) => ({ ...s, live: rooms && !s.closed })) : null });
}

/** The name of who changed a card last, if that wasn't the owner. */
export const EDITOR = "CASE WHEN editor LIKE 'agent:%' THEN SUBSTR(editor, 7) ELSE (SELECT name FROM users WHERE id = editor) END";

const PAGE = 100;
/** The versions that were kept of a set's cards before agents changed them, for the owner: those after a number, in parts. */
export async function readKept(c: Context, id: string): Promise<Response> {
  const after = Math.max(0, Math.floor(Number(c.url.searchParams.get("after")) || 0));
  const { results } = await c.db.prepare("SELECT n, card, name, time, doc FROM kept WHERE owner = ? AND set_id = ? AND n > ? ORDER BY n LIMIT ?").bind(me(c).id, id, after, PAGE).all<{ n: number; card: string; name: string; time: number; doc: string }>();
  return json({ more: results.length === PAGE, kept: results.map((k) => ({ ...k, doc: JSON.parse(k.doc) as unknown })) });
}

/** What changed in a set after a number, in parts. */
export async function readSet(c: Context, id: string): Promise<Response> {
  const p = await placeOf(c, id), after = Math.max(0, Math.floor(Number(c.url.searchParams.get("after")) || 0));
  const [s, r] = await c.db.batch([
    c.db.prepare("SELECT doc, seq, doc_seq, deleted FROM sets WHERE owner = ? AND id = ?").bind(p.owner, p.set),
    // for a deleted card, also who else deleted it
    c.db.prepare(`SELECT id, seq, doc, CASE WHEN doc IS NULL THEN ${EDITOR} END AS by FROM cards WHERE owner = ? AND set_id = ? AND seq > ? ORDER BY seq LIMIT ?`).bind(p.owner, p.set, after, PAGE),
  ]);
  const set = s!.results[0] as unknown as SetRow | undefined, cards = r!.results as unknown as (CardRow & { by: string | null })[];
  if (!set || set.deleted) throw gone();
  // the documents are JSON already: they go out as they are
  const parts = cards.map((x) => `{"id":${JSON.stringify(x.id)},"seq":${x.seq},"doc":${x.doc ?? "null"}${x.by ? `,"by":${JSON.stringify(x.by)}` : ""}}`);
  return new Response(`{"seq":${set.seq},"more":${cards.length === PAGE},"set":${set.doc_seq > after ? `{"seq":${set.doc_seq},"doc":${set.doc}}` : "null"},"cards":[${parts.join(",")}]}`, { headers: { "content-type": "application/json" } });
}

interface Incoming {
  id: string;
  base: number;
  doc: string | null;
}

const base = (v: unknown): number => (typeof v === "number" && v >= 0 ? v : 0);
function store(doc: unknown): string {
  const s = JSON.stringify(doc);
  if (s.length > LIMITS.record) throw new Fail(413, "large", "A card or the set itself is too large for the cloud.");
  return s;
}

/** Saves a set's document and up to `LIMITS.batch` of its cards (null = deleted). What was changed by somebody else
 *  since its `base` is left alone and reported: the app then gets the changes and decides. */
export async function saveSet(c: Context, id: string): Promise<Response> {
  const u = me(c), p = await placeOf(c, id), b = await body(c, LIMITS.body);
  if (!isId(id)) throw new Fail(400, "bad", "That request can't be read.");
  const cards: Incoming[] = (Array.isArray(b.cards) ? b.cards : []).flatMap((x: unknown) => {
    if (!isRaw(x) || !isId(x.id)) return [];
    const doc = x.doc === null ? null : cleanCloudCard(x.doc);
    if (x.doc !== null && !doc) throw new Fail(400, "bad", "A card can't be read.");
    return [{ id: x.id, base: base(x.base), doc: doc && store(doc) }];
  });
  if (cards.length > LIMITS.batch || new Set(cards.map((x) => x.id)).size < cards.length) throw new Fail(400, "bad", "That request can't be read.");
  const doc = isRaw(b.set) ? cleanCloudSet(b.set.doc) : null;
  // whether its pictures are in the cloud is for the owner to say, and ends the sharing
  if (!p.own && doc?.noPictures) throw new Fail(400, "bad", "That request can't be read.");
  const sent = isRaw(b.set) && doc ? { base: base(b.set.base), doc: store(doc) } : null;
  // what is edited live is saved by its room alone. Taking the pictures out ends that
  const live = await isLive(c, p.owner, p.set), ends = p.own && !!doc?.noPictures;
  if (live && !ends) throw new Fail(409, "live", "This set now has live collaboration. Reload the page to continue.");
  if (live) await tellRoom(c, p.owner, p.set, "flush");
  const revived = { seq: -1 };
  for (let attempt = 0; attempt < 4; attempt++) {
    const done = await trySave(c, p, p.own ? null : u.id, sent, cards, p.own && b.create === true, revived);
    if (done) {
      if (done.was === revived.seq) done.was = 0; // nothing of it is worth knowing: it was all deleted
      if (doc?.noPictures && done.set !== null) await dropPictures(c, p.owner, p.set);
      if (live) await tellRoom(c, p.owner, p.set, "check");
      return json(done);
    }
  }
  throw new Fail(503, "busy", "Too many changes to the set at once. Try again.");
}

async function trySave(c: Context, { owner, set: id, quota, own }: Place, editor: string | null, sent: { base: number; doc: string } | null, cards: Incoming[], create: boolean, revived: { seq: number }): Promise<{ was: number; set: number | null } | null> {
  const [s, r] = await c.db.batch([
    c.db.prepare("SELECT doc, seq, doc_seq, bytes, count, deleted FROM sets WHERE owner = ? AND id = ?").bind(owner, id),
    c.db.prepare("SELECT id, doc, seq, bytes FROM cards WHERE owner = ? AND set_id = ? AND id IN (SELECT value FROM json_each(?))").bind(owner, id, JSON.stringify(cards.map((x) => x.id))),
  ]);
  const set = s!.results[0] as unknown as SetRow | undefined, there = new Map((r!.results as unknown as CardRow[]).map((x) => [x.id, x]));
  if (!create && (!set || set.deleted)) throw gone();
  if (!set && !sent) throw new Fail(400, "bad", "That request can't be read.");
  if (!set || set.deleted) {
    if (!(await isOn(c, "uploads"))) throw new Fail(503, "closed", "The cloud currently accepts no new sets.");
    const n = await c.db.prepare("SELECT COUNT(*) AS n FROM sets WHERE owner = ? AND deleted IS NULL").bind(owner).first<{ n: number }>();
    if (n!.n >= LIMITS.sets) throw tooMany();
  }
  if (set?.deleted) {
    await empty(c, owner, id, set.seq);
    revived.seq = set.seq * 2 + 1;
    return null; // it is there again, without cards: look at it anew
  }

  const was = set?.seq ?? 0;
  let seq = was, conflict = false;
  const saved: Record<string, number> = {}, write: { x: Incoming; seq: number }[] = [];
  let bytes = 0, count = 0;
  for (const x of cards) {
    const old = there.get(x.id);
    if ((old?.doc ?? null) === x.doc) saved[x.id] = old?.seq ?? 0;
    // a card that was changed here comes back when it was deleted elsewhere: no work is lost
    else if (old && old.doc !== null && old.seq > x.base) conflict = true;
    else {
      saved[x.id] = ++seq;
      write.push({ x, seq });
      bytes += (x.doc?.length ?? 0) - (old?.bytes ?? 0);
      count += Number(x.doc !== null) - Number((old?.doc ?? null) !== null);
    }
  }
  let setSeq: number | null = null, doc = set?.doc ?? "";
  // number 0: the set came back from deleted; it needs a number, or the client takes it for never saved
  if (sent && set?.doc_seq && set.doc === sent.doc) setSeq = set.doc_seq;
  else if (sent && set && set.doc_seq > sent.base) conflict = true;
  else if (sent) {
    setSeq = ++seq;
    bytes += sent.doc.length - (set?.doc.length ?? 0);
    doc = sent.doc;
  }
  const answer = { was, seq, saved, set: setSeq, conflict };
  if (seq === was) return answer;

  if (count > 0 && (set?.count ?? 0) + count > LIMITS.cards) throw new Fail(413, "full", `A set in the cloud holds up to ${LIMITS.cards} cards.`);
  // taking the pictures of a set out makes room: that is never refused
  const bare = (d: string | undefined) => !!d && (JSON.parse(d) as { noPictures?: true }).noPictures === true;
  if (bytes > 0 && !(sent && setSeq !== null && bare(sent.doc) && !bare(set?.doc))) {
    if ((s!.meta.size_after ?? 0) > ceilings(c.env).database) throw new Fail(507, "ceiling", "The cloud is full. Your work is still saved in this browser.");
    if ((await usage(c, owner)).bytes + bytes > quota) throw full(own);
  }

  const op = random(8), docSeq = setSeq ?? set?.doc_seq ?? 0, pics = JSON.stringify(picturesIn(doc));
  const list: Statement[] = [
    set
      ? c.db.prepare("UPDATE sets SET doc = ?, seq = ?, doc_seq = ?, bytes = bytes + ?, count = count + ?, pics = ?, modified = ?, op = ? WHERE owner = ? AND id = ? AND seq = ? AND deleted IS NULL").bind(doc, seq, docSeq, bytes, count, pics, c.now, op, owner, id, was)
      // looks again: several new sets at once may each have found room, and the account may be gone by now
      : c.db.prepare(`INSERT INTO sets (doc, seq, doc_seq, bytes, count, pics, modified, op, owner, id) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10
        WHERE (SELECT COUNT(*) FROM sets WHERE owner = ?9 AND deleted IS NULL) < ?11 AND EXISTS (SELECT 1 FROM users WHERE id = ?9 AND status = 'active') ON CONFLICT DO NOTHING`).bind(doc, seq, docSeq, bytes, count, pics, c.now, op, owner, id, LIMITS.sets),
    ...write.map(({ x, seq: n }) => c.db.prepare(`INSERT INTO cards (owner, set_id, id, doc, seq, bytes, pics, editor) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?9 WHERE EXISTS (SELECT 1 FROM sets WHERE owner = ?1 AND id = ?2 AND op = ?8)
      ON CONFLICT (owner, set_id, id) DO UPDATE SET doc = excluded.doc, seq = excluded.seq, bytes = excluded.bytes, pics = excluded.pics, editor = excluded.editor`).bind(owner, id, x.id, x.doc, n, x.doc?.length ?? 0, JSON.stringify(picturesIn(x.doc ?? "")), op, editor)),
  ];
  const [first] = await c.db.batch(list);
  return first!.meta.changes ? answer : null;
}

export const full = (own: boolean) => new Fail(413, "full", own ? "Your cloud storage is full. Everything is still saved in this browser." : "The cloud storage of the set’s owner is full. Your changes are still saved in this browser.");

/** Brings back a deleted set as an empty one: what is sent next fills it. The old cards count as deleted, with new
 *  numbers, so that other computers notice. */
async function empty(c: Context, owner: string, id: string, seq: number): Promise<void> {
  await c.db.batch([
    c.db.prepare("UPDATE cards SET doc = NULL, bytes = 0, pics = '[]', seq = seq + ?3 WHERE owner = ?1 AND set_id = ?2 AND EXISTS (SELECT 1 FROM sets WHERE owner = ?1 AND id = ?2 AND seq = ?3 AND deleted IS NOT NULL)").bind(owner, id, seq),
    c.db.prepare("UPDATE sets SET deleted = NULL, seq = seq * 2 + 1, doc_seq = 0, count = 0, bytes = LENGTH(doc) WHERE owner = ? AND id = ? AND seq = ? AND deleted IS NOT NULL").bind(owner, id, seq),
  ]);
}

export async function deleteSet(c: Context, id: string): Promise<Response> {
  const owner = me(c).id, live = await isLive(c, owner, id);
  if (live) await tellRoom(c, owner, id, "flush"); // it can be brought back with all that is in it
  await c.db.prepare("UPDATE sets SET deleted = ? WHERE owner = ? AND id = ? AND deleted IS NULL").bind(c.now, owner, id).run();
  if (live) await tellRoom(c, owner, id, "check");
  return json({});
}

const tooMany = () => new Fail(413, "full", `An account holds up to ${LIMITS.sets} sets.`);

export async function restoreSet(c: Context, id: string): Promise<Response> {
  const { id: owner } = me(c);
  const r = await c.db.prepare("UPDATE sets SET deleted = NULL WHERE owner = ?1 AND id = ?2 AND (SELECT COUNT(*) FROM sets WHERE owner = ?1 AND deleted IS NULL) < ?3").bind(owner, id, LIMITS.sets).run();
  if (!r.meta.changes) throw (await c.db.prepare("SELECT 1 FROM sets WHERE owner = ? AND id = ?").bind(owner, id).first()) ? tooMany() : gone();
  return json({});
}

/** The pictures of a set (?1 the owner, ?2 the set), and those that keep a picture in the cloud: all sets but the ones whose
 *  pictures stay in the browser. Deleted sets count, as they can come back. */
export const OF_SET = `SELECT p.value FROM cards, json_each(cards.pics) p WHERE cards.owner = ?1 AND cards.set_id = ?2 UNION SELECT p.value FROM sets, json_each(sets.pics) p WHERE sets.owner = ?1 AND sets.id = ?2`;
const IN_USE = `SELECT p.value FROM cards, json_each(cards.pics) p WHERE cards.owner = ?1 AND cards.set_id NOT IN (SELECT id FROM sets WHERE owner = ?1 AND json_extract(doc, '$.noPictures'))
  UNION SELECT p.value FROM sets, json_each(sets.pics) p WHERE sets.owner = ?1 AND json_extract(sets.doc, '$.noPictures') IS NULL
  UNION SELECT p.value FROM kept, json_each(kept.pics) p WHERE kept.owner = ?1 AND kept.set_id NOT IN (SELECT id FROM sets WHERE owner = ?1 AND json_extract(doc, '$.noPictures'))`;

const removeFiles = async (c: Context, owner: string, hashes: string[]): Promise<void> => {
  for (let i = 0; i < hashes.length; i += 1000) await c.pictures.delete(hashes.slice(i, i + 1000).map((h) => `${owner}/${h}`));
};

/** Deletes the pictures of a set that is to be here without them, but not those that other sets show too. */
async function dropPictures(c: Context, owner: string, id: string): Promise<void> {
  const { results } = await c.db.prepare(`DELETE FROM pictures WHERE owner = ?1 AND hash IN (${OF_SET}) AND hash NOT IN (${IN_USE}) RETURNING hash`).bind(owner, id).all<{ hash: string }>();
  await removeFiles(c, owner, results.map((p) => p.hash));
}

/** What a set takes up: its cards, and each picture that is here. */
export async function storageOf(c: Context, id: string): Promise<Response> {
  const u = me(c);
  const [s, p] = await c.db.batch([
    c.db.prepare("SELECT bytes FROM sets WHERE owner = ? AND id = ? AND deleted IS NULL").bind(u.id, id),
    c.db.prepare(`SELECT hash AS id, bytes FROM pictures WHERE owner = ?1 AND hash IN (${OF_SET})`).bind(u.id, id),
  ]);
  const set = s!.results[0] as unknown as { bytes: number } | undefined;
  if (!set) throw gone();
  return json({ cards: set.bytes, pictures: p!.results, usage: await usage(c, u.id), quota: quotaOf(u) });
}

/** Lets go of what a user no longer needs, once a day: sets deleted long ago, and pictures nothing uses. Also of what the
 *  site as a whole has no use for any more. */
export async function tidy(c: Context, owner: string): Promise<void> {
  const old = c.now - LIMITS.trashDays * DAY;
  await c.db.batch([
    c.db.prepare("UPDATE users SET tidied = ? WHERE id = ?").bind(c.now, owner),
    c.db.prepare("DELETE FROM cards WHERE owner = ?1 AND set_id IN (SELECT id FROM sets WHERE owner = ?1 AND deleted < ?2)").bind(owner, old),
    c.db.prepare("DELETE FROM sets WHERE owner = ? AND deleted < ?").bind(owner, old),
    c.db.prepare("DELETE FROM kept WHERE time < ?").bind(c.now - LIMITS.keptDays * DAY),
    c.db.prepare("DELETE FROM sessions WHERE seen < ?").bind(c.now - LIMITS.sessionDays * DAY),
    c.db.prepare("DELETE FROM agents WHERE seen < ? OR (refresh IS NULL AND until < ?)").bind(c.now - LIMITS.sessionDays * DAY, c.now),
    c.db.prepare("DELETE FROM limits WHERE until < ?").bind(c.now),
    c.db.prepare("DELETE FROM links WHERE until < ?").bind(c.now),
    c.db.prepare("DELETE FROM drafts WHERE until < ?").bind(c.now),
    c.db.prepare("DELETE FROM events WHERE time < ?").bind(c.now - LIMITS.eventDays * DAY),
  ]);
  await dropUnused(c, owner, DAY);
}

/** Deletes the pictures that nothing shows. A new one comes before the card that shows it, so it stays for `age`. */
export async function dropUnused(c: Context, owner: string, age: number): Promise<void> {
  const { results } = await c.db.prepare(`DELETE FROM pictures WHERE owner = ?1 AND created < ?2 AND hash NOT IN (${IN_USE}) RETURNING hash`).bind(owner, c.now - age).all<{ hash: string }>();
  await removeFiles(c, owner, results.map((p) => p.hash));
}
