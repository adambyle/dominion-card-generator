// Exporting and printing a shared set, when its owner allows it. Loaded when it is first used. Only pictures: files that open in the
// editor are a copy of the set, and that is another permission.

import "./save.css";
import { askExport, type ImageFormat } from "../app/export";
import { saveImages } from "../app/images";
import { askPrint } from "../app/print";
import { showPrintGuide } from "../app/help";
import { printScope, savePrint } from "../app/sides";
import { progress, toast } from "../app/ui";
import { loadShadowFrame } from "../assets/browser";
import { shadowPlace, shadowText, type EditorDoc } from "../editor/model";
import { CARD_H, CARD_W } from "../render/plates";
import { renderShadowBack } from "../render/shadow";
import { count, failing, finish } from "../usage/count";
import { libraryOf, type Artist } from "./draw";
import type { SharedSet } from "./load";

const cardsOf = (n: number) => (n === 1 ? "1 card" : `${n} cards`);

export async function saveShared(shared: SharedSet, artist: Artist, how: "export" | "print"): Promise<void> {
  const { set, cards } = shared, n = cards.length, label = `Whole set: ${set.name} (${cardsOf(n)})`;
  const missing = new Set<string>();
  const picture = async (id: string): Promise<ImageBitmap | undefined> => {
    const b = await shared.picture(id);
    if (!b) missing.add(id);
    return b ? createImageBitmap(b) : undefined;
  };
  const card = async (doc: EditorDoc, before?: (ctx: CanvasRenderingContext2D) => void) => {
    if (doc.art && !(await shared.picture(doc.art.id))) missing.add(doc.art.id);
    return artist.card(doc, before);
  };
  const shadowBack = async (doc: EditorDoc) => {
    const [frame, art] = await Promise.all([loadShadowFrame(), doc.art && picture(doc.art.id)]);
    const c = document.createElement("canvas");
    [c.width, c.height] = [CARD_W, CARD_H];
    renderShadowBack(c.getContext("2d")!, frame, art, shadowPlace(doc), shadowText(doc));
    return c;
  };

  let done: string;
  if (how === "print") {
    const lib = await libraryOf(shared), o = await askPrint([printScope(lib, "shared", label, cards.map((c) => c.id))], 0, "As the owner has set");
    if (!o) return;
    const p = progress("Drawing the cards…");
    try {
      if (!(await failing("export", savePrint(lib, o.jobs, o.options, set.name, { card, shadowBack, picture, noBack: "The picture of a card back isn’t in the cloud. Without backs, it can be printed." }, p.update)))) return;
    } finally {
      p.done();
    }
    done = o.options.way === "home" ? "Saved the sheets. Print them at 100% size." : "Saved the pictures.";
  } else {
    const o = await askExport([{ label, count: n, set: true }], 0, true);
    if (!o) return;
    count("export", o.format, "set");
    const p = progress(`Exporting ${cardsOf(n)}…`);
    try {
      if (!(await failing("export", saveImages(cards.map((c) => c.doc), set.name, o.format as ImageFormat, card, p.update)))) return;
    } finally {
      p.done();
    }
    done = `Exported ${cardsOf(n)}.`;
  }
  finish();
  if (missing.size) done += ` ${missing.size === 1 ? "A picture isn’t" : `${missing.size} pictures aren’t`} in the cloud, so ${missing.size === 1 ? "its place is" : "their places are"} empty.`;
  toast(done, how === "print" ? { label: "Printing guide", on: showPrintGuide } : undefined);
}
