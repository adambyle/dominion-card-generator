// A whole card as it is printed: the drawing in the middle of the card, or a picture that covers a side, with bleed
// around it if asked for. Everything that shows or prints both sides of a card goes through here, so they have one size.

import type { Cut } from "../render/shapes";
import { DPMM, SIZES } from "../library/sheet";
import { h } from "./ui";

/** Pixels for a length in mm; whole ones, never too few. */
export const px = (mm: number): number => Math.ceil(mm * DPMM - 0.01);

/** `drawing`: a card as the editor draws it, without the black margin of a real card (a mat has none). Otherwise a picture of a whole
 *  side, cut to its shape. `bleed` (mm): black around a card, a mat or picture mirrored at its edges. */
export function face(src: HTMLCanvasElement | ImageBitmap, o: { drawing: boolean; cut: Cut; bleed: number }): HTMLCanvasElement {
  const { w, h: high } = SIZES[o.cut], mat = o.cut === "mat";
  const c = h("canvas", { width: px(w + 2 * o.bleed), height: px(high + 2 * o.bleed) }), g = c.getContext("2d")!;
  g.fillStyle = "#000";
  g.fillRect(0, 0, c.width, c.height);
  if (o.drawing && !mat) {
    g.drawImage(src, Math.round((c.width - src.width) / 2), Math.round((c.height - src.height) / 2));
    return c;
  }
  g.imageSmoothingQuality = "high";
  // a mat is drawn to its edge: as it is, pixel for pixel
  const [W, H] = o.drawing ? [src.width, src.height] : [px(w), px(high)], [x, y] = [Math.floor((c.width - W) / 2), Math.floor((c.height - H) / 2)];
  const around = o.bleed || o.drawing ? [-1, 0, 1] : [0];
  const k = Math.max(W / src.width, H / src.height), [sw, sh] = [W / k, H / k];
  for (const j of around) for (const i of around) {
    // a tile beside the middle one is mirrored: it is drawn from its right (lower) edge
    g.setTransform(i ? -1 : 1, 0, 0, j ? -1 : 1, x + W * (i ? i + 1 : 0), y + H * (j ? j + 1 : 0));
    g.drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, 0, 0, W, H);
  }
  g.resetTransform();
  return c;
}

/** Turned by a quarter: its top to the right (1) or to the left (-1). */
export function turned(src: HTMLCanvasElement, dir: 1 | -1): HTMLCanvasElement {
  const c = h("canvas", { width: src.height, height: src.width }), g = c.getContext("2d")!;
  if (dir === 1) g.setTransform(0, 1, -1, 0, c.width, 0);
  else g.setTransform(0, -1, 1, 0, 0, c.height);
  g.drawImage(src, 0, 0);
  return c;
}
