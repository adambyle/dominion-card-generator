// Pictures of cards for agents. Only a browser draws cards, so one at Cloudflare (Browser Run) opens a page of ours (drawing.html)
// that shows them, and gives back what it looks like. The address of the page has a pass for these cards that ends after some
// minutes. Cloudflare Pages has no browser: the Worker with the rooms has (rooms/).

import { cardName } from "../src/library/library";
import { shapeOf } from "../src/editor/model";
import { count } from "./accounts";
import { DAY, type Env } from "./db";
import { open } from "./edit";
import { Fail, isRaw, me, same, sign, type Context, type Raw } from "./http";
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

const pack = (v: unknown) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(v)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
interface Pass {
  owner: string;
  set: string;
  cards: string[];
  until: number;
}
async function passOf(c: Context): Promise<Pass> {
  const [said = "", signature = ""] = (c.request.headers.get("x-drawing") ?? "").split(".");
  if (!said || !same(await sign(c, `drawing:${said}`), signature)) throw new Fail(403, "ended", "There is nothing to draw here.");
  const pass = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(said.replace(/-/g, "+").replace(/_/g, "/")), (x) => x.charCodeAt(0)))) as Pass;
  if (pass.until < c.now) throw new Fail(403, "ended", "There is nothing to draw here.");
  return pass;
}

/** For the page: the set's own document, and the cards. */
export async function readDrawing(c: Context): Promise<Response> {
  const p = await passOf(c);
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

/** The tool. */
export async function seeCards(c: Context, args: Raw): Promise<Pictured> {
  const ids = Array.isArray(args.cards) ? [...new Set(args.cards.filter((x) => typeof x === "string"))] : [], u = me(c);
  if (!ids.length || ids.length > SEE.small) throw new Fail(400, "cards", `Name 1 to ${SEE.small} cards by their ids.`);
  const { lib, id: set } = await open(c, args.set, ids), no = ids.filter((id) => !lib.card(id));
  if (no.length) throw new Fail(404, "cards", `There is no card "${no.join('", "')}" in this set.`);
  const off = () => new Fail(503, "closed", "Cards can't be drawn right now. Everything else works.");
  if (!c.env.ROOMS) throw off();
  const n = Math.ceil(ids.length / SEE.cards);
  if ((await count(c, `agent sees:${u.id}`, 3_600_000, n)) > SEE.hour || (await count(c, `agent sees day:${u.id}`, DAY, n)) > SEE.day) throw new Fail(429, "slow", `That is over ${SEE.hour} pictures in an hour or ${SEE.day} in a day. Go on later.`);
  if ((await count(c, "agents see", DAY, n)) > SEE.all) throw new Fail(429, "slow", "No more cards can be drawn today. Everything else works.");

  const said = pack({ owner: u.id, set, cards: ids, until: c.now + SEE.pass } satisfies Pass), alone = ids.length === 1 && shapeOf(lib.card(ids[0]!)!.doc) === "portrait";
  const sheet: Sheet = { url: `${c.url.origin}/drawing#${said}.${await sign(c, `drawing:${said}`)}`, width: alone ? 750 : ids.length === 1 ? 1200 : 1500 };
  const r = await c.env.ROOMS.get(c.env.ROOMS.idFromName(`draw/${u.id}`)).fetch("https://room/draw", { method: "POST", body: JSON.stringify(sheet) }).catch((e: unknown) => void console.error(e));
  const got = r?.ok ? ((await r.json()) as { result?: { screenshot?: string; content?: string } }).result : undefined;
  if (r && !r.ok) console.error("drawing", r.status, (await r.text()).slice(0, 500));
  if (!got?.screenshot) throw off();
  const told = JSON.parse(/<script[^>]*id="told"[^>]*>([^]*?)<\/script>/.exec(got.content ?? "")?.[1] ?? "{}") as unknown;
  if (!isRaw(told) || !isRaw(told.issues)) throw off();
  const { issues } = told;
  return new Pictured({ cards: ids.map((id) => ({ id, title: cardName(lib.card(id)!.doc), looksWrong: issues[id] ?? [] })) }, { data: got.screenshot, type: "image/jpeg" });
}
