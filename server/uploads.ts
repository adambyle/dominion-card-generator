// Pictures that agents add to a set: art, symbols, icons and backs. They come as SVG text, from an address on the web, or as a file
// that the agent sends to an address it gets. Each is put in its place at once, so none is left that nothing shows. Agents are told
// to ask the user in the chat first; the server can't see whether they did.

import { patchDoc, idsOf, picturesOfSet, Refused } from "../src/library/patch";
import { count } from "./accounts";
import { webAddress } from "./agents";
import { DAY, LIMITS } from "./db";
import { makePictures, pack, unpackSigned, type Making } from "./drawing";
import { aboutSet, change, open, type Agent } from "./edit";
import { Fail, isRaw, json, me, sign, type Context, type Raw, type User } from "./http";
import { storePicture, typeOf } from "./pictures";
import { isOn } from "./sets";

export const UPLOADS = {
  /** Pictures in one request. */
  most: 10,
  /** For a user, an hour and a day. */
  hour: 60,
  day: 300,
  /** Letters of a drawing as SVG. */
  svg: 300_000,
  /** How long an address for a file works. */
  address: 15 * 60_000,
};
const AS = ["art", "symbol", "icon", "back"] as const, FIELDS = ["as", "svg", "url", "card", "name", "holds_number", "credit", "shape"];

interface Item {
  as: (typeof AS)[number];
  svg?: string;
  url?: string;
  card?: string;
  name?: string;
  number?: true;
  credit?: string;
  shape?: "portrait" | "landscape";
}

const bad = (message: string) => new Fail(400, "bad", `Nothing was added: ${message}`);
const short = (v: unknown, most = 200): v is string => typeof v === "string" && !!v.trim() && v.length <= most;

function readItem(v: unknown): Item {
  if (!isRaw(v)) throw bad('"pictures" is a list of objects.');
  const no = Object.keys(v).find((k) => !FIELDS.includes(k)), { as, svg, url, card, name, holds_number: number, credit, shape } = v;
  if (no) throw bad(`a picture has no "${no}". There is: ${FIELDS.join(", ")}.`);
  if (!AS.includes(as as Item["as"])) throw bad(`"as" is one of ${AS.join(", ")}.`);
  if (svg !== undefined && url !== undefined) throw bad('a picture has "svg" or "url", not both.');
  if (svg !== undefined && (typeof svg !== "string" || svg.length > UPLOADS.svg || !isSvg(svg))) throw bad(`"svg" is a whole <svg> drawing of up to ${UPLOADS.svg} letters.`);
  if (url !== undefined && !short(url, 2000)) throw bad('"url" is an address.');
  if ((as === "symbol" || as === "icon") && !short(name, 80)) throw bad(`a new ${as} needs a "name".`);
  if (as === "art" && !short(card)) throw bad('art needs the "card" that it is for, by its id.');
  if (as === "back" && short(card) === (shape === "portrait" || shape === "landscape")) throw bad('a back is for one "card", or with "shape", portrait or landscape, for all cards of the set.');
  if (credit !== undefined && (as !== "art" || !short(credit))) throw bad('"credit" is the artist of art, a short text.');
  return {
    as: as as Item["as"], ...(svg === undefined ? {} : { svg: svg as string }), ...(url === undefined ? {} : { url: url as string }), ...(short(card) && (as === "art" || as === "back") ? { card } : {}),
    ...(short(name, 80) ? { name: name.trim() } : {}), ...(number === true && as === "symbol" ? { number: true } : {}), ...(credit ? { credit: credit as string } : {}), ...(shape && as === "back" ? { shape: shape as "portrait" } : {}),
  };
}

const isSvg = (text: string) => /^\uFEFF?\s*(?:<\?xml|<!--|<!doctype svg|<svg[\s>])/i.test(text) && /<svg[\s>]/i.test(text);
/** Browsers draw a file only if it says what it is. */
const whole = (svg: string) => (/<svg[^>]*\sxmlns\s*=/i.test(svg) ? svg : svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"'));
const large = () => bad(`a picture is too large (over ${LIMITS.picture / 1e6} MB). Make it smaller; 2000 pixels on the longer side are plenty.`);

/** A file as it came: a picture of a kind that the cloud keeps, or a drawing. */
function sourceOf(data: ArrayBuffer): Making["source"] {
  if (data.byteLength > LIMITS.picture) throw large();
  if (typeOf(new Uint8Array(data, 0, Math.min(16, data.byteLength)))) return { data, svg: false };
  const text = data.byteLength <= UPLOADS.svg ? new TextDecoder().decode(data) : "";
  if (!isSvg(text)) throw bad(`that isn't a JPEG, PNG, WebP or SVG picture (SVG up to ${UPLOADS.svg / 1000} KB).`);
  return drawn(text);
}
const drawn = (svg: string): Making["source"] => ({ data: new TextEncoder().encode(whole(svg)).buffer as ArrayBuffer, svg: true });

/** Gets a picture from the web. Every address on the way has to be an ordinary one. */
async function fetched(c: Context, url: string): Promise<ArrayBuffer> {
  const lost = (why: string) => bad(`the picture at ${url} can't be read: ${why}. The address has to lead to the picture itself, for everybody.`);
  let at = webAddress(c, url);
  try {
    for (let i = 0; at && i < 5; i++) {
      const r = await c.fetch(at.href, { headers: { accept: "image/*" }, redirect: "manual", signal: AbortSignal.timeout(15_000) });
      if (r.status >= 300 && r.status < 400) {
        void r.body?.cancel().catch(() => {});
        at = webAddress(c, new URL(r.headers.get("location") ?? "", at).href);
        continue;
      }
      if (r.status !== 200 || !r.body) throw lost(`it answers ${r.status}`);
      const parts: Uint8Array[] = [], reader = r.body.getReader();
      for (let size = 0; ; ) {
        const { done, value } = await reader.read();
        if (done) return await new Blob(parts as BlobPart[]).arrayBuffer();
        parts.push(value);
        if ((size += value.length) > LIMITS.picture) {
          void reader.cancel().catch(() => {});
          throw large();
        }
      }
    }
  } catch (e) {
    if (e instanceof Fail) throw e;
    console.error(e);
    throw lost("it doesn't answer");
  }
  throw lost("it isn't a usual https address, or leads on too often");
}

/** Makes the pictures ready, keeps them, and puts them where they belong. */
async function add(c: Context, agent: Agent, set: string, items: Item[], sources: Making["source"][]): Promise<unknown> {
  const u = me(c);
  // symbols and icons lose their margins and the paper around them, as in the app; drawings become pictures
  const list = items.map((x, i): Making => ({ as: x.as === "symbol" || x.as === "icon" ? x.as : "art", source: sources[i]! })), ready = await makePictures(c, list);
  const files: string[] = [];
  for (const data of ready) files.push(await storePicture(c, u, data));
  const o = await change(c, agent, set, async ({ lib, id }) => {
    const pictures = new Set([...picturesOfSet(lib, id), ...files]);
    for (const [i, x] of items.entries()) {
      const file = files[i]!, name = x.name ?? "";
      if (x.as === "symbol") {
        if (lib.set(id)!.symbols?.some((s) => s.id !== file && s.name.toLowerCase() === name.toLowerCase())) throw new Refused(`there is a symbol "${name}" already. Choose another name, or change the old one's with edit_set.`);
        await lib.addSymbol(id, { id: file, name, ...(x.number ? { number: true } : {}) });
      } else if (x.as === "icon") await lib.addIcon(id, { id: file, name });
      else if (!x.card) await lib.updateSet(id, { backs: { ...lib.set(id)!.backs, [x.shape!]: file } });
      else {
        const card = lib.card(idsOf(lib, id, [x.card], "card")[0]!)!;
        const patch: Raw = x.as === "back" ? { back: { file } } : { art: { file, zoom: 1, x: 0.5, y: 0.5 }, ...(x.credit ? { illustration: x.credit } : {}) };
        await lib.saveDoc(card.id, await patchDoc(lib, card, patch, pictures));
      }
    }
  });
  const { symbols } = (await aboutSet(o)) as { symbols?: { file: string; use: string }[] };
  return items.map((x, i) => ({ as: x.as, file: files[i], ...(x.card ? { card: x.card } : {}), ...(x.name ? { name: x.name } : {}), ...(x.as === "symbol" ? { use: symbols?.find((s) => s.file === files[i])?.use } : {}) }));
}

async function allowed(c: Context, n: number): Promise<void> {
  if (!(await isOn(c, "uploads"))) throw new Fail(503, "closed", "The cloud takes no new pictures right now.");
  const u = me(c);
  if ((await count(c, `agent adds:${u.id}`, 3_600_000, n)) > UPLOADS.hour || (await count(c, `agent adds day:${u.id}`, DAY, n)) > UPLOADS.day) throw new Fail(429, "slow", `Agents can add ${UPLOADS.hour} pictures an hour and ${UPLOADS.day} a day. Go on later.`);
}

/** Looks at the cards before anything is sent or fetched for them. */
async function checkCards(c: Context, set: unknown, items: Item[]): Promise<string> {
  const ids = [...new Set(items.flatMap((x) => x.card ?? []))], { lib, id } = await open(c, set, ids), no = ids.filter((x) => !lib.card(x));
  if (no.length) throw bad(`there is no card "${no.join('", "')}" in this set.`);
  return id;
}

/** What the address for a file says. */
interface Pass {
  user: string;
  set: string;
  agent: Agent;
  item: Item;
  until: number;
}

/** The tool. */
export async function addPictures(c: Context, agent: Agent, args: Raw): Promise<unknown> {
  if (!Array.isArray(args.pictures) || !args.pictures.length || args.pictures.length > UPLOADS.most) throw bad(`"pictures" is a list of 1 to ${UPLOADS.most}.`);
  const items = args.pictures.map(readItem), now = items.filter((x) => x.svg !== undefined || x.url !== undefined), later = items.filter((x) => !now.includes(x)), set = await checkCards(c, args.set, items);
  let added: unknown;
  if (now.length) {
    await allowed(c, now.length);
    const sources = await Promise.all(now.map(async (x) => (x.svg === undefined ? sourceOf(await fetched(c, x.url!)) : drawn(x.svg))));
    added = await add(c, agent, set, now, sources);
  }
  const send = await Promise.all(later.map(async (item) => {
    const said = pack({ user: me(c).id, set, agent, item, until: c.now + UPLOADS.address } satisfies Pass);
    return { as: item.as, ...(item.card ? { card: item.card } : {}), ...(item.name ? { name: item.name } : {}), address: `${c.url.origin}/api/agents/picture?pass=${said}.${await sign(c, `upload:${said}`)}` };
  }));
  return {
    ...(added ? { added } : {}),
    ...(send.length ? { send, how: `Nothing is there yet for these. Send each file with PUT to its address within ${UPLOADS.address / 60_000} minutes, for example: curl -T picture.png "address". JPEG, PNG, WebP or SVG, up to ${LIMITS.picture / 1e6} MB. The answer says what was added.` } : {}),
  };
}

/** A file that an agent sends to its address. The address is the key: whoever has it may send this one picture. */
export async function takeFile(c: Context): Promise<Response> {
  const p = (await unpackSigned(c, "upload", c.url.searchParams.get("pass") ?? "")) as Pass | null;
  if (!p || p.until < c.now) throw new Fail(403, "ended", "This address doesn't work any more. Get another one with add_pictures.");
  // the agent may have been disconnected since
  const user = (await isOn(c, "agents")) && (await c.db.prepare("SELECT u.* FROM users u JOIN agents a ON a.user = u.id AND a.id = ? WHERE u.id = ? AND u.status = 'active'").bind(p.agent.id, p.user).first<User>());
  if (!user) throw new Fail(403, "ended", "This agent isn't connected any more.");
  c.user = user;
  if (Number(c.request.headers.get("content-length") ?? 0) > LIMITS.picture) throw large();
  await checkCards(c, p.set, [p.item]);
  await allowed(c, 1);
  return json({ added: await add(c, p.agent, p.set, [p.item], [sourceOf(await c.request.arrayBuffer())]) });
}
