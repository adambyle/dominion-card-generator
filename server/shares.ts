// Sharing a set by link. A link is a long random id, one for each set, and what it shows is the set as it is in the cloud at
// that moment. Whoever has it can read that set and nothing else, without an account: every query starts from the link.

import { DAY } from "./db";
import { body, Fail, json, me, random, type Context } from "./http";
import { isOn } from "./sets";

export const SHARING = {
  /** Requests a day that one link may cost, about: a fifth of what the free plan has for the whole site. */
  daily: 20_000,
  /** Cards in one answer. */
  page: 100,
  /** Pictures in one answer. */
  pictures: 6,
};

const LINK = /^[0-9a-f]{32}$/;
const ended = () => new Fail(410, "ended", "This link doesn’t work any more, or isn’t complete.");
const closed = () => new Fail(503, "closed", "Shared sets can’t be opened right now.");

// --- for the owner -------------------------------------------------------------------------------------

interface ShareRow {
  id: string;
  copy: number;
  export: number;
}
const rowOf = (c: Context, owner: string, set: string) => c.db.prepare("SELECT id, copy, export FROM shares WHERE owner = ? AND set_id = ?").bind(owner, set).first<ShareRow>();
const told = (s: ShareRow | null) => json({ link: s?.id ?? null, copy: !!(s?.copy ?? 1), export: !!s?.export });

export const readShare = async (c: Context, id: string): Promise<Response> => told(await rowOf(c, me(c).id, id));

/** Makes the set's link; one that is there stays. `copy`: viewers are offered a copy of the set; `export`: they are offered to
 *  export and print it. What isn't said stays as it is. A set without its pictures gets no link: there would be little to see. */
export async function makeShare(c: Context, id: string): Promise<Response> {
  const u = me(c), b = await body(c, 1000), said = (v: unknown) => (typeof v === "boolean" ? Number(v) : null);
  if (!(await isOn(c, "shares"))) throw new Fail(503, "closed", "Links can’t be made right now.");
  await c.db.prepare(`INSERT INTO shares (id, owner, set_id, created, copy, export) SELECT ?1, ?2, ?3, ?4, COALESCE(?5, 1), COALESCE(?6, 0)
    WHERE EXISTS (SELECT 1 FROM sets WHERE owner = ?2 AND id = ?3 AND deleted IS NULL AND json_extract(doc, '$.noPictures') IS NULL)
    ON CONFLICT (owner, set_id) DO UPDATE SET copy = COALESCE(?5, copy), export = COALESCE(?6, export)`).bind(random(16), u.id, id, c.now, said(b.copy), said(b.export)).run();
  const s = await rowOf(c, u.id, id);
  if (!s) {
    const there = await c.db.prepare("SELECT 1 FROM sets WHERE owner = ? AND id = ? AND deleted IS NULL").bind(u.id, id).first();
    throw there ? new Fail(409, "pictures", "Keep the pictures of the set in the cloud first.") : new Fail(410, "gone", "That set isn't in the cloud any more.");
  }
  return told(s);
}

export async function endShare(c: Context, id: string): Promise<Response> {
  await c.db.prepare("DELETE FROM shares WHERE owner = ? AND set_id = ?").bind(me(c).id, id).run();
  return json({});
}

// --- for whoever has the link --------------------------------------------------------------------------

/** The link comes in a header, so that it isn't in any log of addresses. */
async function linkOf(c: Context): Promise<string> {
  const link = c.request.headers.get("x-share") ?? "";
  if (!LINK.test(link)) throw ended();
  return link;
}

/** The set behind the link ?1, if it may be seen. */
const SEEN = "shares h JOIN sets s ON s.owner = h.owner AND s.id = h.set_id AND s.deleted IS NULL JOIN users u ON u.id = h.owner AND u.status = 'active'";

/** The set and its cards, in parts: `after` is the number of the last card that arrived. */
export async function readShared(c: Context): Promise<Response> {
  const link = await linkOf(c), after = Math.max(0, Math.floor(Number(c.url.searchParams.get("after")) || 0)), today = Math.floor(c.now / DAY);
  if (!(await isOn(c, "shares"))) throw closed();
  const list = [
    c.db.prepare(`SELECT s.doc, u.name, h.copy, h.export, h.day, h.used FROM ${SEEN} WHERE h.id = ?1`).bind(link),
    c.db.prepare(`SELECT k.id, k.seq, k.doc FROM ${SEEN} JOIN cards k ON k.owner = h.owner AND k.set_id = h.set_id WHERE h.id = ?1 AND k.seq > ?2 AND k.doc IS NOT NULL ORDER BY k.seq LIMIT ?3`).bind(link, after, SHARING.page),
  ];
  // each opening counts as the requests that it leads to: a page for 100 cards, and pictures by six
  if (!after) list.push(c.db.prepare(`UPDATE shares SET day = ?2, used = CASE WHEN day = ?2 THEN used ELSE 0 END + 1 + (SELECT count FROM sets WHERE owner = shares.owner AND id = set_id) / 5 WHERE id = ?1 AND NOT (day = ?2 AND used >= ?3)`).bind(link, today, SHARING.daily));
  const [s, r] = await c.db.batch(list);
  const set = s!.results[0] as { doc: string; name: string; copy: number; export: number; day: number; used: number } | undefined, cards = r!.results as { id: string; seq: number; doc: string }[];
  if (!set) throw ended();
  if (!after && set.day === today && set.used >= SHARING.daily) throw new Fail(429, "busy", "This link was opened too often today. Try again tomorrow.");
  // the documents are JSON already: they go out as they are
  const parts = cards.map((x) => `{"id":${JSON.stringify(x.id)},"seq":${x.seq},"doc":${x.doc}}`);
  return new Response(`{"more":${cards.length === SHARING.page},"by":${JSON.stringify(set.name)},"copy":${!!set.copy},"export":${!!set.export},"set":${after ? "null" : set.doc},"cards":[${parts.join(",")}]}`, { headers: { "content-type": "application/json" } });
}

/** Several pictures of the set in one answer, as requests are what runs out first: a line of JSON that says what follows, then the
 *  pictures one after the other. `card` names the cards they are on, so that not all have to be looked through. */
export async function sharedPictures(c: Context): Promise<Response> {
  const link = await linkOf(c), q = c.url.searchParams, asked = [...new Set(q.getAll("picture"))], cards = q.getAll("card");
  if (!asked.length || asked.length > SHARING.pictures || cards.length > SHARING.pictures) throw new Fail(400, "bad", "That request can't be read.");
  if (!(await isOn(c, "shares"))) throw closed();
  const [s, p] = await c.db.batch([
    c.db.prepare(`SELECT h.owner FROM ${SEEN} WHERE h.id = ?1`).bind(link),
    c.db.prepare(`SELECT p.hash, p.type, p.bytes FROM ${SEEN} JOIN pictures p ON p.owner = h.owner AND p.hash IN (SELECT value FROM json_each(?2)) WHERE h.id = ?1 AND (p.hash IN (SELECT value FROM json_each(s.pics))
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
