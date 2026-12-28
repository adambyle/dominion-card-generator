// The page that a browser at Cloudflare takes a picture of when an agent wants to see cards (server/drawing.ts). The address has a
// pass for these cards behind its #. The same page makes pictures ready that agents add (#make:).

import { makeFlat, makeIcon } from "../app/icons";
import { cleanCloudCard, cleanCloudSet } from "../cloud/records";
import { shapeOf } from "../editor/model";
import { checkCard } from "../library/check";
import { makeArtist } from "../share/draw";

const making = location.hash.startsWith("#make:"), headers = { "x-drawing": location.hash.slice(making ? 6 : 1) };
const get = async (path: string, send?: Blob): Promise<Response> => {
  const r = await fetch(`/api/drawing${path}`, send ? { method: "PUT", headers: { ...headers, "content-type": send.type }, body: send, credentials: "omit" } : { headers, credentials: "omit" });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r;
};

/** Says that the page is ready, and what looks wrong on which card. */
function tell(said: { issues: Record<string, string[]> } | { made: (string | null)[] } | null): void {
  const s = document.createElement("script");
  s.type = "application/json";
  s.id = "told";
  s.textContent = JSON.stringify(said ?? {}).replace(/</g, "\\u003c");
  document.body.append(s);
}

/** At half its size, so that many cards take little memory. */
function smaller(c: HTMLCanvasElement): HTMLCanvasElement {
  const to = document.createElement("canvas"), g = to.getContext("2d")!;
  [to.width, to.height] = [Math.round(c.width / 2), Math.round(c.height / 2)];
  g.imageSmoothingQuality = "high";
  g.drawImage(c, 0, 0, to.width, to.height);
  c.width = c.height = 0;
  return to;
}

async function start(): Promise<void> {
  const r = (await (await get("")).json()) as { order: string[]; set: unknown; cards: { id: string; doc: unknown }[] }, set = cleanCloudSet(r.set)!;
  const load = (id: string) => get(`/${id}`).then((x) => x.blob()).catch(() => null), loading = new Map<string, ReturnType<typeof load>>();
  const picture = (id: string) => loading.get(id) ?? loading.set(id, load(id)).get(id)!;
  const cards = new Map(r.cards.map((c) => [c.id, cleanCloudCard(c.doc)])), many = r.order.length > 6;
  for (const card of cards.values()) if (card?.doc.art) void picture(card.doc.art.id); // all at once, while the first ones are drawn
  const artist = await makeArtist({ set, picture });
  const issues: Record<string, string[]> = {};
  document.body.classList.toggle("alone", r.order.length === 1);
  document.body.classList.toggle("many", many);
  for (const id of r.order) {
    const card = cards.get(id);
    if (!card) continue;
    const { doc } = card, before = checkCard(doc).map((i) => i.text);
    let c = await artist.card(doc, undefined, (info, art) => {
      // only what the drawing shows: the words are checked by another tool
      issues[id] = checkCard(doc, { info, ...(art ? { art } : {}) }).map((i) => i.text).filter((t) => !before.includes(t));
    });
    if (many) c = smaller(c);
    c.classList.toggle("wide", shapeOf(doc) === "landscape");
    document.body.append(c);
  }
  tell({ issues });
}

/** Makes pictures ready that an agent adds: symbols and icons as the app does, and drawings into pictures. Says for each what is wrong with it, or null. */
async function make(): Promise<void> {
  const { files } = (await (await get("/make")).json()) as { files: { as: string; svg: boolean }[] }, made: (string | null)[] = [];
  for (const [i, f] of files.entries()) {
    const data = await (await get(`/make/${i}`)).arrayBuffer(), file = new Blob([data], { type: f.svg ? "image/svg+xml" : "image/png" });
    try {
      await get(`/make/${i}`, f.as === "art" ? await makeFlat(file) : await makeIcon(file, f.as === "symbol"));
      made.push(null);
    } catch (e) {
      made.push(e instanceof Error ? e.message : "It can't be read.");
    }
  }
  tell({ made });
}
(making ? make() : start()).catch((e: unknown) => {
  console.error(e);
  tell(null);
});
