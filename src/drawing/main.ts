// The page that a browser at Cloudflare takes a picture of when an agent wants to see cards (server/drawing.ts). The address has a
// pass for these cards behind its #.

import { cleanCloudCard, cleanCloudSet } from "../cloud/records";
import { shapeOf } from "../editor/model";
import { checkCard } from "../library/check";
import { makeArtist } from "../share/draw";

const headers = { "x-drawing": location.hash.slice(1) };
const get = async (path: string): Promise<Response> => {
  const r = await fetch(`/api/drawing${path}`, { headers, credentials: "omit" });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r;
};

/** Says that the page is ready, and what looks wrong on which card. */
function tell(issues: Record<string, string[]> | null): void {
  const s = document.createElement("script");
  s.type = "application/json";
  s.id = "told";
  s.textContent = JSON.stringify({ issues }).replace(/</g, "\\u003c");
  document.body.append(s);
}

async function start(): Promise<void> {
  const r = (await (await get("")).json()) as { order: string[]; set: unknown; cards: { id: string; doc: unknown }[] }, set = cleanCloudSet(r.set)!;
  const artist = await makeArtist({ set, picture: (id) => get(`/${id}`).then((x) => x.blob()).catch(() => null) });
  const issues: Record<string, string[]> = {};
  document.body.classList.toggle("alone", r.order.length === 1);
  for (const id of r.order) {
    const card = cleanCloudCard(r.cards.find((c) => c.id === id)?.doc);
    if (!card) continue;
    const { doc } = card, before = checkCard(doc).map((i) => i.text);
    const c = await artist.card(doc, undefined, (info, art) => {
      // only what the drawing shows: the words are checked by another tool
      issues[id] = checkCard(doc, { info, ...(art ? { art } : {}) }).map((i) => i.text).filter((t) => !before.includes(t));
    });
    c.classList.toggle("wide", shapeOf(doc) === "landscape");
    document.body.append(c);
  }
  tell(issues);
}
start().catch((e: unknown) => {
  console.error(e);
  tell(null);
});
