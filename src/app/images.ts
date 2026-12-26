// Saves cards as pictures: one as it is, more in a ZIP file, or as the pages of a PDF. For the editor and the page of a shared set.

import { cardName } from "../library/library";
import { CARD_MM, DPMM } from "../library/sheet";
import type { EditorDoc } from "../editor/model";
import { EncoderPool } from "./encoder";
import type { ImageFormat } from "./export";
import { download, fileName } from "./files";
import { loadOutlines, recordText, writeSvg, type Shape } from "./outlines";
import { PdfPage, writePdf } from "./pdf";
import { uniqueNames, Zip } from "./zip";

/** Draws a card at its full size. `before` gets the canvas first. */
export type DrawCard = (doc: EditorDoc, before?: (ctx: CanvasRenderingContext2D) => void) => Promise<HTMLCanvasElement>;

/** Makes and downloads the file. `set` is the name for several cards; `step` hears how far it is, and false from it stops. The name
 *  of what was saved, or null. */
export async function saveImages(docs: readonly EditorDoc[], set: string, format: ImageFormat, draw: DrawCard, step: (text: string) => boolean): Promise<string | null> {
  const many = docs.length > 1, title = many ? fileName(set, "Card set") : fileName(cardName(docs[0]!), "card");
  const pool = new EncoderPool(format === "png" ? "image/png" : "image/jpeg");
  try {
    const fonts = format === "png" ? null : await loadOutlines();
    const cards: { width: number; height: number; image: Promise<Blob>; shapes: Shape[] }[] = [];
    for (const [i, doc] of docs.entries()) {
      if (!step(many ? `Exporting card ${i + 1} of ${docs.length}…` : "Exporting the card…")) return null;
      let text: ReturnType<typeof recordText> | undefined;
      const c = await draw(doc, fonts ? (ctx) => (text = recordText(ctx, fonts)) : undefined);
      const { width, height } = c;
      cards.push({ width, height, shapes: text?.finish() ?? [], image: (await pool.encode(await createImageBitmap(c))).result });
      c.width = 0;
    }
    if (format === "pdf") {
      const pictures = await Promise.all(cards.map(async ({ width, height, image }) => ({ width, height, data: new Uint8Array(await (await image).arrayBuffer()) })));
      const pages = cards.map(({ width, height, shapes }, i) => {
        // a whole card at its real size, with the black margin that the drawing leaves out
        const [w, high] = width > height ? [CARD_MM.h, CARD_MM.w] : [CARD_MM.w, CARD_MM.h], [x, y] = [(w - width / DPMM) / 2, (high - height / DPMM) / 2];
        const page = new PdfPage(w, high);
        page.box(0, 0, w, high);
        page.image(i, x, y, width / DPMM, height / DPMM);
        page.shapes(shapes, x, y, 1 / DPMM);
        return page;
      });
      if (!step("Saving…")) return null;
      download(writePdf(pages, pictures), `${title}.pdf`);
      return title;
    }
    const file = async (i: number): Promise<Blob> => {
      const { width, height, image, shapes } = cards[i]!;
      return format === "png" ? image : new Blob([writeSvg(cardName(docs[i]!), width, height, await dataUrl(await image), shapes)], { type: "image/svg+xml" });
    };
    if (!many) download(await file(0), `${title}.${format}`);
    else {
      const names = uniqueNames(docs.map((d) => fileName(cardName(d), "card")), `.${format}`), zip = new Zip();
      for (const i of cards.keys()) await zip.add(names[i]!, await file(i));
      if (!step("Saving…")) return null;
      download(zip.finish(), `${title}.zip`);
    }
    return title;
  } finally {
    pool.close();
  }
}

function dataUrl(b: Blob): Promise<string> {
  return new Promise((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(r.result as string);
    r.onerror = () => fail(new Error("Couldn't make the image."));
    r.readAsDataURL(b);
  });
}
