// Pictures of cards for agents. Only a browser draws cards, so one at Cloudflare (Browser Run) opens a page of ours (drawing.html)
// that shows them, and gives back what it looks like. The address of the page has a pass for these cards that ends after some
// minutes. Cloudflare Pages has no browser: the Worker with the rooms has (rooms/).

import { cardName } from "../src/library/library";
import { lies } from "../src/editor/model";
import { count } from "./accounts";
import { DAY, LIMITS, type Env } from "./db";
import { open } from "./edit";
import { Fail, isRaw, json, me, same, sign, type Context, type Raw } from "./http";
import { typeOf } from "./pictures";
import { Pictured } from "./rpc";
import { OF_SET } from "./sets";

export const SEE = {
  /** Cards in one picture: large enough to read, or small. */
  cards: 6,
  small: 20,
  /** Pictures for a user, an hour and a day; and for all users a day, as browsers cost money. A picture of small cards counts for each `cards` in it. */
  hour: 100,
  day: 300,
  all: 1000,
  /** How long a pass works. */
  pass: 3 * 60_000,
};

/** What the browser is to open. */
export interface Sheet {
  url: string;
  width: number;
}

/** In the Worker with the rooms. */
export async function draw(env: Env, { url, width }: Sheet): Promise<Response> {
  if (!env.BROWSER) return Response.json({}, { status: 503 });
  return env.BROWSER.quickAction("snapshot", {
    url, viewport: { width, height: 400 }, screenshotOptions: { type: "jpeg", quality: 88, fullPage: true }, waitForSelector: { selector: "#told", timeout: 30_000 }, gotoOptions: { waitUntil: "domcontentloaded", timeout: 20_000 }, actionTimeout: 45_000,
  });
}

export const pack = (v: unknown) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(v)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
interface Pass {
  owner: string;
  set: string;
  cards: string[];
  until: number;
  /** A card that is in no set (drafts.ts), by its row. */
  draft?: string;
}
/** What `pack` made, if this server signed it for this use. */
export async function unpackSigned(c: Context, use: string, text: string): Promise<unknown> {
  const [said = "", signature = ""] = text.split(".");
  if (!said || !same(await sign(c, `${use}:${said}`), signature)) return null;
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(said.replace(/-/g, "+").replace(/_/g, "/")), (x) => x.charCodeAt(0))));
}
async function passOf<T extends { until: number } = Pass>(c: Context, use = "drawing"): Promise<T> {
  const pass = (await unpackSigned(c, use, c.request.headers.get("x-drawing") ?? "")) as T | null;
  if (!pass || pass.until < c.now) throw new Fail(403, "ended", "There is nothing to draw here.");
  return pass;
}

const off = () => new Fail(503, "closed", "Cards can't be drawn right now. Everything else works.");
/** Opens one of our pages in the browser: a picture of it, and what it told. */
async function browse(c: Context, sheet: Sheet): Promise<{ picture: string; told: Raw }> {
  if (!c.env.ROOMS) throw off();
  const r = await c.env.ROOMS.get(c.env.ROOMS.idFromName(`draw/${me(c).id}`)).fetch("https://room/draw", { method: "POST", body: JSON.stringify(sheet) }).catch((e: unknown) => void console.error(e));
  const got = r?.ok ? ((await r.json()) as { result?: { screenshot?: string; content?: string } }).result : undefined;
  if (r && !r.ok) console.error("drawing", r.status, (await r.text()).slice(0, 500));
  if (!got?.screenshot) throw off();
  const told = JSON.parse(/<script[^>]*id="told"[^>]*>([^]*?)<\/script>/.exec(got.content ?? "")?.[1] ?? "{}") as unknown;
  if (!isRaw(told)) throw off();
  return { picture: got.screenshot, told };
}

/** For the page: the set's own document, and the cards. */
export async function readDrawing(c: Context): Promise<Response> {
  const p = await passOf(c);
  if (p.draft) {
    const row = await c.db.prepare("SELECT sheet FROM drafts WHERE token = ? AND user = ?").bind(p.draft, p.owner).first<{ sheet: string }>();
    if (!row) throw new Fail(410, "gone", "That draft is gone.");
    return json({ order: p.cards, ...(JSON.parse(row.sheet) as Raw) });
  }
  const [s, r] = await c.db.batch([
    c.db.prepare("SELECT doc FROM sets WHERE owner = ? AND id = ? AND deleted IS NULL").bind(p.owner, p.set),
    c.db.prepare("SELECT id, doc FROM cards WHERE owner = ? AND set_id = ? AND doc IS NOT NULL AND id IN (SELECT value FROM json_each(?))").bind(p.owner, p.set, JSON.stringify(p.cards)),
  ]);
  const set = s!.results[0] as { doc: string } | undefined, cards = r!.results as { id: string; doc: string }[];
  if (!set) throw new Fail(410, "gone", "That set isn't in the cloud any more.");
  return new Response(`{"order":${JSON.stringify(p.cards)},"set":${set.doc},"cards":[${cards.map((x) => `{"id":${JSON.stringify(x.id)},"doc":${x.doc}}`).join(",")}]}`, { headers: { "content-type": "application/json" } });
}
export async function drawingPicture(c: Context, hash: string): Promise<Response> {
  const p = await passOf(c);
  const row = await c.db.prepare(`SELECT type FROM pictures WHERE owner = ?1 AND hash = ?3 AND hash IN (${OF_SET})`).bind(p.owner, p.set, hash).first<{ type: string }>();
  const file = row && (await c.pictures.get(`${p.owner}/${hash}`));
  if (!file) throw new Fail(404, "gone", "That picture isn't in the cloud.");
  return new Response(file.body, { headers: { "content-type": row.type, "content-security-policy": "sandbox; default-src 'none'" } });
}

/** Counts pictures against what a user and all users may have drawn. */
async function spend(c: Context, n: number): Promise<void> {
  const u = me(c);
  if ((await count(c, `agent sees:${u.id}`, 3_600_000, n)) > SEE.hour || (await count(c, `agent sees day:${u.id}`, DAY, n)) > SEE.day) throw new Fail(429, "slow", `That is over ${SEE.hour} pictures in an hour or ${SEE.day} in a day. Go on later.`);
  if ((await count(c, "agents see", DAY, n)) > SEE.all) throw new Fail(429, "slow", "No more cards can be drawn today. Everything else works.");
}
async function sheetFor(c: Context, pass: Omit<Pass, "until">, width: number): Promise<Sheet> {
  const said = pack({ ...pass, until: c.now + SEE.pass } satisfies Pass);
  return { url: `${c.url.origin}/drawing#${said}.${await sign(c, `drawing:${said}`)}`, width };
}

/** A picture of a draft, and what looks wrong on it; null while cards can't be drawn. */
export async function drawDraft(c: Context, draft: string, card: string, doc: Parameters<typeof lies>[0]): Promise<{ picture: string; issues: unknown } | null> {
  if (!c.env.ROOMS) return null;
  await spend(c, 1);
  try {
    const { picture, told: { issues } } = await browse(c, await sheetFor(c, { owner: me(c).id, set: "", cards: [card], draft }, lies(doc) === "portrait" ? 750 : 1200));
    return isRaw(issues) ? { picture, issues: issues[card] ?? [] } : null;
  } catch (e) {
    if (e instanceof Fail && e.code === "closed") return null;
    throw e;
  }
}

/** The tool. */
export async function seeCards(c: Context, args: Raw): Promise<Pictured> {
  const ids = Array.isArray(args.cards) ? [...new Set(args.cards.filter((x) => typeof x === "string"))] : [], u = me(c);
  if (!ids.length || ids.length > SEE.small) throw new Fail(400, "cards", `Name 1 to ${SEE.small} cards by their ids.`);
  const { lib, id: set } = await open(c, args.set, ids), no = ids.filter((id) => !lib.card(id));
  if (no.length) throw new Fail(404, "cards", `There is no card "${no.join('", "')}" in this set.`);
  if (!c.env.ROOMS) throw off();
  await spend(c, Math.ceil(ids.length / SEE.cards));
  const alone = ids.length === 1 && lies(lib.card(ids[0]!)!.doc) === "portrait";
  const sheet = await sheetFor(c, { owner: u.id, set, cards: ids }, alone ? 750 : ids.length === 1 ? 1200 : 1500);
  const { picture, told: { issues } } = await browse(c, sheet);
  if (!isRaw(issues)) throw off();
  return new Pictured({ cards: ids.map((id) => ({ id, title: cardName(lib.card(id)!.doc), looksWrong: issues[id] ?? [] })) }, { data: picture, type: "image/jpeg" });
}

// --- pictures that agents add ----------------------------------------------------------------------------------
// Only a browser can draw an SVG, or trim a symbol as the app does. The same page does it: it gets each file and sends it back made.

/** A picture to be made ready (uploads.ts): art only needs it if it is a drawing. */
export interface Making {
  as: "art" | "symbol" | "icon";
  source: { data: ArrayBuffer; svg: boolean };
}
interface MakingPass {
  files: { key: string; as: Making["as"]; svg: boolean }[];
  until: number;
}

export async function makePictures(c: Context, list: Making[]): Promise<ArrayBuffer[]> {
  const out = list.map((x) => x.source.data), work = list.flatMap((x, i) => (x.source.svg || x.as !== "art" ? [{ ...x, i, key: `${me(c).id}/making-${crypto.randomUUID()}` }] : []));
  if (!work.length) return out;
  if ((await count(c, "agents see", DAY)) > SEE.all) throw new Fail(429, "slow", "No more symbols, icons or drawings can be made today. Art as JPEG, PNG or WebP still works.");
  try {
    for (const x of work) await c.pictures.put(x.key, x.source.data);
    const said = pack({ files: work.map(({ key, as, source }) => ({ key, as, svg: source.svg })), until: c.now + SEE.pass } satisfies MakingPass);
    const { told: { made } } = await browse(c, { url: `${c.url.origin}/drawing#make:${said}.${await sign(c, `making:${said}`)}`, width: 400 });
    if (!Array.isArray(made)) throw off();
    for (const [n, { i, key }] of work.entries()) {
      if (made[n] !== null) throw new Fail(400, "bad", `Nothing was added: picture ${i + 1} can't be used. ${typeof made[n] === "string" ? made[n] : ""}`.trim());
      const file = await c.pictures.get(key);
      if (!file) throw off();
      out[i] = await new Response(file.body).arrayBuffer();
    }
    return out;
  } finally {
    await c.pictures.delete(work.map((x) => x.key)).catch((e: unknown) => console.error(e));
  }
}

/** For the page: what there is to make; one of the files; and the file as it was made. */
export async function making(c: Context, which: string): Promise<Response> {
  const p = await passOf<MakingPass>(c, "making");
  if (!which) return json({ files: p.files.map(({ as, svg }) => ({ as, svg })) });
  const f = p.files[Number(which)];
  if (!f) throw new Fail(404, "gone", "There is nothing here.");
  if (c.request.method === "PUT") {
    const data = await c.request.arrayBuffer();
    if (data.byteLength > LIMITS.picture || !typeOf(new Uint8Array(data, 0, Math.min(16, data.byteLength)))) throw new Fail(400, "type", "That isn't a picture.");
    await c.pictures.put(f.key, data);
    return json({});
  }
  const file = await c.pictures.get(f.key);
  if (!file) throw new Fail(404, "gone", "There is nothing here.");
  return new Response(file.body, { headers: { "content-type": "application/octet-stream", "content-security-policy": "sandbox; default-src 'none'" } });
}
