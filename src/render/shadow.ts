// The back of a Shadow card: the card's own art under a stone frame, with a banner that says what to do with it.
// Drawn at the size of a front (1260 x 2016), measured on the five real ones (docs/card-formatting.md).

import { FONTS } from "./fonts";
import { drawLine, lineWidth, type Rect } from "./info";
import { drawScaled, type Picture } from "./scale";
import { placeArt, type ArtPlacement } from "./tweak";

/** Where the art is; its edges are under the frame. */
export const SHADOW_ART: Rect = { x0: 74, y0: 68, x1: 1186, y1: 1942 };
/** The text on the banner: lines around the middle, no wider than the real ones. */
const BANNER = { x: 624, cy: 1719, w: 850, h: 154, size: 75.6, pitch: 0.985 };

/** Breaks a text into lines that are no wider than `max`. Scripts without spaces break between any two characters. */
export function wrap(text: string, max: number, width: (s: string) => number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const part of text.match(/[\u3000-\u9fff\uff00-\uffef]|[^\s\u3000-\u9fff\uff00-\uffef]+|\s+/g) ?? []) {
    if (line.trim() && width((line + part).trimEnd()) > max) {
      lines.push(line.trim());
      line = "";
    }
    line += part;
  }
  return line.trim() ? [...lines, line.trim()] : lines;
}

export function renderShadowBack(ctx: CanvasRenderingContext2D, frame: Picture, art: Picture | undefined, place: ArtPlacement, text: string): void {
  ctx.fillStyle = "#30343d";
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  if (art) {
    const { x0, y0, x1, y1 } = placeArt(art, SHADOW_ART, place);
    drawScaled(ctx, art, x0, y0, x1 - x0, y1 - y0);
  }
  ctx.drawImage(frame, 0, 0);
  // longer texts get smaller, on more lines
  let size = BANNER.size, lines: string[] = [];
  for (; size > 20; size *= 0.96) {
    ctx.font = `${size}px "${FONTS.times}"`;
    lines = wrap(text, BANNER.w, (s) => lineWidth(ctx, s));
    if (lines.length * size * BANNER.pitch <= BANNER.h && lines.every((l) => lineWidth(ctx, l) <= BANNER.w)) break;
  }
  ctx.fillStyle = "#000";
  ctx.textBaseline = "alphabetic";
  lines.forEach((l, i) => drawLine(ctx, l, BANNER.x, BANNER.cy + ((i - (lines.length - 1) / 2) * BANNER.pitch + 0.24) * size, "center"));
}
