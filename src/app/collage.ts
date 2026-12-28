// The art of a split pile's Randomizer: that of all its cards side by side, as on the Randomizers of Allies.

import { PORTRAIT_REGIONS } from "../render/card";
import { drawScaled } from "../render/scale";
import { placeArt, type ArtPlacement } from "../render/tweak";
import type { Rect } from "../render/info";

/** The band between two pictures: blue with dark leaves, measured on Augurs. */
const BAND = 11, BLUE = "#52a9e2", LEAF = "#33404a", STEP = 15.4;

/** How many pictures each row has: two or three beside each other, four in a square, more in rows about as wide as high. */
export function rowsOf(n: number): number[] {
  const rows = n < 4 ? 1 : Math.max(2, Math.round(Math.sqrt(n * 0.75)));
  return Array.from({ length: rows }, (_, i) => Math.floor((n + i) / rows));
}

/** Where each picture lies in `w` × `h`, with room for the bands between them. */
export function cellsOf(n: number, w: number, h: number): Rect[] {
  const rows = rowsOf(n), high = (h - BAND * (rows.length - 1)) / rows.length;
  return rows.flatMap((count, r) => {
    const wide = (w - BAND * (count - 1)) / count, y0 = r * (high + BAND);
    return Array.from({ length: count }, (_, i): Rect => ({ x0: i * (wide + BAND), y0, x1: i * (wide + BAND) + wide, y1: y0 + high }));
  });
}

function band(g: CanvasRenderingContext2D, x: number, y: number, length: number, down: boolean): void {
  g.save();
  g.translate(x, y);
  if (down) g.transform(0, 1, 1, 0, 0, 0);
  g.beginPath();
  g.rect(0, 0, length, BAND);
  g.clip();
  g.fillStyle = BLUE;
  g.fillRect(0, 0, length, BAND);
  g.fillStyle = LEAF;
  for (let at = STEP / 2; at < length + STEP; at += STEP) {
    g.beginPath();
    g.ellipse(at, BAND / 2, 9, 2.7, -0.5, 0, 2 * Math.PI);
    g.fill();
  }
  g.restore();
}

/** One picture as large as the art window of a card, with each art as it lies on its own card. */
export async function collage(arts: readonly { image: ImageBitmap; place?: ArtPlacement }[]): Promise<Blob> {
  const { art } = PORTRAIT_REGIONS, w = art.x1 - art.x0, h = art.y1 - art.y0, c = document.createElement("canvas"), g = c.getContext("2d")!;
  [c.width, c.height] = [w, h];
  g.imageSmoothingQuality = "high";
  const cells = cellsOf(arts.length, w, h);
  cells.forEach((cell, i) => {
    const { image, place } = arts[i]!, r = placeArt(image, cell, place);
    g.save();
    g.beginPath();
    g.rect(cell.x0, cell.y0, cell.x1 - cell.x0, cell.y1 - cell.y0);
    g.clip();
    drawScaled(g, image, r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
    g.restore();
  });
  for (const cell of cells) if (cell.x1 < w - 1) band(g, cell.x1, cell.y0, cell.y1 - cell.y0, true);
  for (const y of new Set(cells.map((x) => x.y1))) if (y < h - 1) band(g, 0, y, w, false);
  return new Promise((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error("Couldn’t make the collage."))), "image/jpeg", 0.95));
}
