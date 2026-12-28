// Sharing a set. A link is a long random id, one for each set, and what it shows is the set as it is in
// the cloud at that moment. Whoever has it can read that set and nothing else, without an account: every query starts from the link.
// Sharing with a person makes a link too ("grants"), one for each, that only works for the account it is meant for. Such a person
// may also be let edit the set: then the id of the grant stands for the set wherever sets and pictures are read and saved (sets.ts).

import { count } from "./accounts";
import { DAY, LIMITS } from "./db";
import { body, Fail, json, me, random, type Context, type Raw, type User } from "./http";
import { readAddress, tellShared } from "./mail";
import { checkRoomOf, tellRoom } from "./rooms";
import { isOn } from "./sets";

export const SHARING = {
  /** Requests a day that one link may cost, about: a fifth of what the free plan has for the whole site. */
  daily: 20_000,
  /** Cards in one answer. */
  page: 100,
  /** Pictures in one answer. */
  pictures: 6,
};

/** The link of a person begins with a p. */
const LINK = /^p?[0-9a-f]{32}$/;
const ended = () => new Fail(410, "ended", "This link doesn’t work any more, or isn’t complete.");
const closed = () => new Fail(503, "closed", "Shared sets can’t be opened right now.");

// --- for the owner -------------------------------------------------------------------------------------

interface ShareRow {
  id: string;
  copy: number;
  export: number;
}
const rowOf = (c: Context, owner: string, set: string) => c.db.prepare("SELECT id, copy, export FROM shares WHERE owner = ? AND set_id = ?").bind(owner, set).first<ShareRow>();
interface PersonRow extends ShareRow {
  who: string;
  edit: number;
}
/** How the set is shared. What viewers are offered is the same for all of them. */
async function told(c: Context, owner: string, set: string): Promise<Response> {
  const s = await rowOf(c, owner, set);
  const { results } = await c.db.prepare("SELECT g.id, g.copy, g.export, g.edit, COALESCE(u.name, g.email) AS who FROM grants g LEFT JOIN users u ON u.id = g.user WHERE g.owner = ? AND g.set_id = ? ORDER BY g.created, who").bind(owner, set).all<PersonRow>();
  const any = s ?? results[0];
  return json({ link: s?.id ?? null, copy: !!(any?.copy ?? 1), export: !!any?.export, people: results.map(({ id, who, edit }) => ({ id, who, edit: !!edit })) });
}
/** What viewers are offered so far, for something that is shared in another way as well: ?2 is the owner, ?3 the set. */
const SO_FAR = (what: "copy" | "export", usual: number) => `(SELECT ${what} FROM shares WHERE owner = ?2 AND set_id = ?3), (SELECT ${what} FROM grants WHERE owner = ?2 AND set_id = ?3 LIMIT 1), ${usual}`;
/** Only a set with its pictures can be shared: there would be little to see. */
const CAN = "EXISTS (SELECT 1 FROM sets WHERE owner = ?2 AND id = ?3 AND deleted IS NULL AND json_extract(doc, '$.noPictures') IS NULL)";
export async function whyNot(c: Context, owner: string, set: string): Promise<Fail> {
  const there = await c.db.prepare("SELECT 1 FROM sets WHERE owner = ? AND id = ? AND deleted IS NULL").bind(owner, set).first();
  return there ? new Fail(409, "pictures", "Keep the pictures of the set in the cloud first.") : new Fail(410, "gone", "That set isn't in the cloud any more.");
}
const offers = (b: Record<string, unknown>) => [b.copy, b.export].map((v) => (typeof v === "boolean" ? Number(v) : null));

export const readShare = (c: Context, id: string): Promise<Response> => told(c, me(c).id, id);

/** Makes the set's link; one that is there stays. `copy`: viewers are offered a copy of the set; `export`: they are offered to
 *  export and print it. What isn't said stays as it is. */
export async function makeShare(c: Context, id: string): Promise<Response> {
  const u = me(c), [copy, save] = offers(await body(c, 1000));
  if (!(await isOn(c, "shares"))) throw new Fail(503, "closed", "Links can’t be made right now.");
  await c.db.prepare(`INSERT INTO shares (id, owner, set_id, created, copy, export) SELECT ?1, ?2, ?3, ?4, COALESCE(?5, ${SO_FAR("copy", 1)}), COALESCE(?6, ${SO_FAR("export", 0)}) WHERE ${CAN}
    ON CONFLICT (owner, set_id) DO UPDATE SET copy = COALESCE(?5, copy), export = COALESCE(?6, export)`).bind(random(16), u.id, id, c.now, copy, save).run();
  if (!(await rowOf(c, u.id, id))) throw await whyNot(c, u.id, id);
  return told(c, u.id, id);
}

/** For an agent that the set was given to: its link, and with `make` a new one if it has none. Viewers may only look unless more is said.
 *  What they may do is one choice for the set: an agent doesn't change it where the set is shared already. */
export async function linkForAgent(c: Context, id: string, args: Raw): Promise<unknown> {
  const u = me(c), wrong = ["make", "copy", "export"].find((k) => args[k] !== undefined && typeof args[k] !== "boolean");
  if (wrong) throw new Fail(400, "bad", `"${wrong}" is true or false.`);
  if (!(await isOn(c, "shares"))) throw new Fail(503, "closed", "Links don't work right now.");
  const copy = args.copy === true, save = args.export === true, may = (r: { copy: number; export: number }) => ({ copy: !!r.copy, export: !!r.export });
  const answer = (r: ShareRow, made: boolean) => ({
    link: `${c.url.origin}/share/${r.id}`, made, viewers: may(r),
    ...(!made && ((copy && !r.copy) || (save && !r.export)) ? { note: "The set had this link already, and what its viewers may do wasn't changed. The user can do that in the Share window." } : {}),
  });
  const there = await rowOf(c, u.id, id);
  if (there) return answer(there, false);
  if (args.make !== true) return { link: null, note: 'The set has no link. Ask the user in the chat whether they want one, and whether viewers may copy or export the set. After their yes, call this with "make": true.' };
  const person = await c.db.prepare("SELECT copy, export FROM grants WHERE owner = ? AND set_id = ? LIMIT 1").bind(u.id, id).first<{ copy: number; export: number }>();
  if (person && (!!person.copy !== copy || !!person.export !== save)) {
    const now = may(person);
    throw new Fail(409, "viewers", `No link was made: the set is shared with people already, and a link offers the same as they have: "copy": ${now.copy}, "export": ${now.export}. Ask the user whether a link may offer that, and say so in the call; or they change it in the Share window.`);
  }
  const fresh = random(16);
  await c.db.prepare(`INSERT INTO shares (id, owner, set_id, created, copy, export) SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE ${CAN} ON CONFLICT (owner, set_id) DO NOTHING`).bind(fresh, u.id, id, c.now, Number(copy), Number(save)).run();
  const row = await rowOf(c, u.id, id);
  if (!row) throw await whyNot(c, u.id, id);
  return answer(row, row.id === fresh);
}

/** Changes what viewers are offered, by link and in person. */
export async function allow(c: Context, id: string): Promise<Response> {
  const u = me(c), said = offers(await body(c, 1000));
  await c.db.batch(["shares", "grants"].map((t) => c.db.prepare(`UPDATE ${t} SET copy = COALESCE(?, copy), export = COALESCE(?, export) WHERE owner = ? AND set_id = ?`).bind(...said, u.id, id)));
  return told(c, u.id, id);
}

const editorsFull = () => new Fail(400, "many", `Up to ${LIMITS.editors} people can edit a set.`);

/** Shares the set with a user, by name or by email address, to look at or with `edit` to change. For an address the answer doesn't tell whether somebody has it. */
export async function addPerson(c: Context, id: string): Promise<Response> {
  const u = me(c), b = await body(c, 1000), who = typeof b.who === "string" ? b.who.trim().toLowerCase() : "", edit = b.edit === true;
  if (!(await isOn(c, "shares"))) throw new Fail(503, "closed", "Sets can’t be shared right now.");
  if (!who) throw new Fail(400, "who", "Type a username or an email address.");
  const email = who.includes("@") ? readAddress(who) : null;
  if ((await count(c, `people:${u.id}`, DAY)) > LIMITS.peoplePerDay) throw new Fail(429, "slow", "That is a lot of people for one day. Try again tomorrow.");
  const user = email ? null : ((await c.db.prepare("SELECT id FROM users WHERE name_key = ? AND status = 'active'").bind(who).first<{ id: string }>())?.id ?? null);
  if (!email && !user) throw new Fail(404, "nobody", "There is no user with that name.");
  if (user === u.id || (email && email === u.email)) throw new Fail(400, "self", "That is you.");
  const n = await c.db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(edit), 0) AS editors FROM grants WHERE owner = ? AND set_id = ?").bind(u.id, id).first<{ n: number; editors: number }>();
  if (n!.n >= LIMITS.people) throw new Fail(400, "many", `A set can be shared with ${LIMITS.people} people. For more, use a link.`);
  if (edit && n!.editors >= LIMITS.editors) throw editorsFull();
  const link = `p${random(16)}`;
  const r = await c.db.prepare(`INSERT INTO grants (id, owner, set_id, created, user, email, edit, copy, export) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, COALESCE(${SO_FAR("copy", 1)}), COALESCE(${SO_FAR("export", 0)}) WHERE ${CAN} ON CONFLICT DO NOTHING`)
    .bind(link, u.id, id, c.now, user, email, Number(edit)).run();
  if (r.meta.changes) c.later(tellShared(c, u, link, { user, email }));
  else {
    const there = await c.db.prepare("SELECT id FROM grants WHERE owner = ? AND set_id = ? AND (user = ? OR email = ?)").bind(u.id, id, user, email).first<{ id: string }>();
    if (!there) throw await whyNot(c, u.id, id);
    if (edit) await letEdit(c, there.id, true);
  }
  return told(c, u.id, id);
}

/** Says whether a person may change the set. Who took it out of their list sees it again when they may. */
async function letEdit(c: Context, id: string, edit: boolean): Promise<void> {
  const owner = me(c).id;
  const r = await c.db.prepare(`UPDATE grants SET edit = ?1, hidden = CASE ?1 WHEN 1 THEN 0 ELSE hidden END WHERE id = ?2 AND owner = ?3
    AND (?1 = 0 OR edit = 1 OR (SELECT COUNT(*) FROM grants g WHERE g.owner = grants.owner AND g.set_id = grants.set_id AND g.edit = 1) < ?4)`).bind(Number(edit), id, owner, LIMITS.editors).run();
  if (!r.meta.changes && (await c.db.prepare("SELECT 1 FROM grants WHERE id = ? AND owner = ?").bind(id, owner).first())) throw editorsFull();
}

export async function changePerson(c: Context, id: string): Promise<Response> {
  const { edit } = await body(c, 1000);
  if (typeof edit !== "boolean") throw new Fail(400, "bad", "That request can't be read.");
  await letEdit(c, id, edit);
  if (!edit) await checkRoomOf(c, id);
  return json({});
}

export async function removePerson(c: Context, id: string): Promise<Response> {
  const { results } = await c.db.prepare("DELETE FROM grants WHERE id = ? AND owner = ? RETURNING owner, set_id, edit").bind(id, me(c).id).all<{ owner: string; set_id: string; edit: number }>();
  for (const g of results) if (g.edit) await tellRoom(c, g.owner, g.set_id, "check");
  return json({});
}

export async function endShare(c: Context, id: string): Promise<Response> {
  await c.db.prepare("DELETE FROM shares WHERE owner = ? AND set_id = ?").bind(me(c).id, id).run();
  return json({});
}

// --- for the person a set is shared with -----------------------------------------------------------------

/** What is shared with the user to look at, each set once. What they may edit is with their sets (sets.ts). */
export async function sharedWithMe(c: Context): Promise<Response> {
  const u = me(c);
  if (!(await isOn(c, "shares"))) return json({ sets: [] });
  const { results } = await c.db.prepare(`SELECT MIN(h.id) AS id, json_extract(s.doc, '$.name') AS name, u.name AS by, s.count, s.modified FROM ${SEEN("grants")}
    WHERE (h.user = ?1 OR h.email = ?2) AND h.hidden = 0 GROUP BY h.owner, h.set_id HAVING MAX(h.edit) = 0 ORDER BY MAX(h.created) DESC`).bind(u.id, u.email).all();
  return json({ sets: results });
}

/** Takes a set out of the user's list. What is there stays, so that sharing it again doesn't bring it back or send another email.
 *  Who could edit it gives that up: the owner sees that they are gone. */
export async function hideShared(c: Context, id: string): Promise<Response> {
  const u = me(c);
  const which = "(user = ?1 OR email = ?2) AND (owner, set_id) IN (SELECT owner, set_id FROM grants WHERE id = ?3)";
  const [, gone] = await c.db.batch([`UPDATE grants SET hidden = 1 WHERE edit = 0 AND ${which}`, `DELETE FROM grants WHERE edit = 1 AND ${which} RETURNING owner, set_id`].map((q) => c.db.prepare(q).bind(u.id, u.email, id)));
  for (const g of gone!.results as { owner: string; set_id: string }[]) await tellRoom(c, g.owner, g.set_id, "check");
  return json({});
}

// --- for whoever has the link --------------------------------------------------------------------------

/** The link comes in a header, so that each person's stays out of logs of addresses. The link of a set is in the address of its page (preview.ts). */
async function linkOf(c: Context): Promise<{ link: string; table: Table }> {
  const link = c.request.headers.get("x-share") ?? "";
  if (!LINK.test(link)) throw ended();
  if (!link.startsWith("p")) return { link, table: "shares" };
  const g = await c.db.prepare("SELECT owner, user, email FROM grants WHERE id = ?").bind(link).first<{ owner: string; user: string | null; email: string | null }>();
  if (!g) throw ended();
  if (!c.user) throw new Fail(401, "login", "This set is shared with one person. Log in to see it.");
  const mine = (u: User) => g.owner === u.id || g.user === u.id || (!!g.email && g.email === u.email);
  if (!mine(c.user)) throw new Fail(403, "other", g.email ? `This set is shared with an email address that isn’t confirmed for your account, ${c.user.name}. You can add it in your account.` : `This set isn’t shared with your account, ${c.user.name}.`);
  return { link, table: "grants" };
}

type Table = "shares" | "grants";
/** The set behind the link ?1, if it may be seen. */
const SEEN = (table: Table) => `${table} h JOIN sets s ON s.owner = h.owner AND s.id = h.set_id AND s.deleted IS NULL JOIN users u ON u.id = h.owner AND u.status = 'active'`;

/** The set and its cards, in parts: `after` is the number of the last card that arrived. */
export async function readShared(c: Context): Promise<Response> {
  const { link, table } = await linkOf(c), after = Math.max(0, Math.floor(Number(c.url.searchParams.get("after")) || 0)), today = Math.floor(c.now / DAY);
  if (!(await isOn(c, "shares"))) throw closed();
  const list = [
    c.db.prepare(`SELECT s.doc, u.name, h.copy, h.export, h.day, h.used, ${table === "grants" ? "h.edit" : "0"} AS edit, h.owner FROM ${SEEN(table)} WHERE h.id = ?1`).bind(link),
    c.db.prepare(`SELECT k.id, k.seq, k.doc FROM ${SEEN(table)} JOIN cards k ON k.owner = h.owner AND k.set_id = h.set_id WHERE h.id = ?1 AND k.seq > ?2 AND k.doc IS NOT NULL ORDER BY k.seq LIMIT ?3`).bind(link, after, SHARING.page),
  ];
  // each opening counts as the requests that it leads to: a page for 100 cards, and pictures by six
  if (!after) list.push(c.db.prepare(`UPDATE ${table} SET day = ?2, used = CASE WHEN day = ?2 THEN used ELSE 0 END + 1 + (SELECT count FROM sets WHERE owner = ${table}.owner AND id = set_id) / 5 WHERE id = ?1 AND NOT (day = ?2 AND used >= ?3)`).bind(link, today, SHARING.daily));
  const [s, r] = await c.db.batch(list);
  const set = s!.results[0] as { doc: string; name: string; copy: number; export: number; day: number; used: number; edit: number; owner: string } | undefined, cards = r!.results as { id: string; seq: number; doc: string }[];
  if (!set) throw ended();
  if (!after && set.day === today && set.used >= SHARING.daily) throw new Fail(429, "busy", "This link was opened too often today. Try again tomorrow.");
  // the documents are JSON already: they go out as they are
  const parts = cards.map((x) => `{"id":${JSON.stringify(x.id)},"seq":${x.seq},"doc":${x.doc}}`);
  return new Response(`{"more":${cards.length === SHARING.page},"by":${JSON.stringify(set.name)},"copy":${!!set.copy},"export":${!!set.export},"edit":${!!set.edit && set.owner !== c.user?.id},"set":${after ? "null" : set.doc},"cards":[${parts.join(",")}]}`, { headers: { "content-type": "application/json" } });
}

/** Several pictures of the set in one answer, as requests are what runs out first: a line of JSON that says what follows, then the
 *  pictures one after the other. `card` names the cards they are on, so that not all have to be looked through. */
export async function sharedPictures(c: Context): Promise<Response> {
  const { link, table } = await linkOf(c), q = c.url.searchParams, asked = [...new Set(q.getAll("picture"))], cards = q.getAll("card");
  if (!asked.length || asked.length > SHARING.pictures || cards.length > SHARING.pictures) throw new Fail(400, "bad", "That request can't be read.");
  if (!(await isOn(c, "shares"))) throw closed();
  const [s, p] = await c.db.batch([
    c.db.prepare(`SELECT h.owner FROM ${SEEN(table)} WHERE h.id = ?1`).bind(link),
    c.db.prepare(`SELECT p.hash, p.type, p.bytes FROM ${SEEN(table)} JOIN pictures p ON p.owner = h.owner AND p.hash IN (SELECT value FROM json_each(?2)) WHERE h.id = ?1 AND (p.hash IN (SELECT value FROM json_each(s.pics))
      OR p.hash IN (SELECT x.value FROM cards k, json_each(k.pics) x WHERE k.owner = h.owner AND k.set_id = h.set_id AND k.id IN (SELECT value FROM json_each(?3))))`).bind(link, JSON.stringify(asked), JSON.stringify(cards)),
  ]);
  const owner = (s!.results[0] as { owner: string } | undefined)?.owner, rows = p!.results as { hash: string; type: string; bytes: number }[];
  if (!owner) throw ended();
  const files = (await Promise.all(rows.map(async (r) => ({ ...r, body: (await c.pictures.get(`${owner}/${r.hash}`))?.body })))).filter((f) => f.body);
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const send = async () => {
    const w = writable.getWriter();
    await w.write(new TextEncoder().encode(`${JSON.stringify(files.map((f) => ({ id: f.hash, type: f.type, bytes: f.bytes })))}\n`));
    w.releaseLock();
    for (const f of files) await f.body!.pipeTo(writable, { preventClose: true });
    await writable.close();
  };
  void send().catch(() => {}); // the reader left. The answer goes on until it is all sent
  // a picture never changes under its id; one that is still on its way to the cloud is asked for again
  return new Response(readable, { headers: { "content-type": "application/octet-stream", ...(files.length === asked.length ? { "cache-control": "private, max-age=604800" } : {}) } });
}
