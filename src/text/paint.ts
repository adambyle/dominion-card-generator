// Paints a TextLayout onto a canvas, and provides the canvas-backed Measurer.
import { drawScaled, type Picture } from "../render/scale";
import { minionFont, timesFont } from "../render/fonts";
import type { Sym } from "./markup";
import type { FontSpec, Measurer, TextLayout } from "./layout";

export type SymbolImages = Record<Sym, Picture>;

export function canvasMeasurer(ctx: CanvasRenderingContext2D): Measurer {
  const cache = new Map<string, number>();
  const measure = (text: string, font: string) => {
    const key = `${font}|${text}`;
    let w = cache.get(key);
    if (w === undefined) {
      ctx.font = font;
      w = ctx.measureText(text).width;
      cache.set(key, w);
    }
    return w;
  };
  return {
    text: (t: string, f: FontSpec) => measure(t, timesFont(f)),
    number: (t: string, size: number) => measure(t, minionFont(size)),
  };
}

/** Numbers of two or more digits, as printed (Prosper, Dominate): a little smaller, the digits nearly
 *  touching, and never wider than fits in the coin. Shares of the number size. */
const DIGITS = { size: 0.945, tracking: -0.08, maxWidth: 0.78 };

export interface NumberBox {
  /** Where the number starts, and how far along each character begins (and the last one ends). */
  x0: number;
  advances: number[];
  /** Extent of its ink. */
  top: number;
  bottom: number;
  right: number;
}

/** Where the number of a coin or debt symbol goes, its ink centered on (cx, cy). Sets the font. */
export function placeNumber(ctx: CanvasRenderingContext2D, text: string, numberSize: number, cx: number, cy: number): NumberBox {
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const at = (size: number, tracking: number): { advances: number[]; left: number; right: number; m: TextMetrics } => {
    ctx.font = minionFont(size);
    const m = ctx.measureText(text);
    const advances = [0];
    for (let i = 1; i <= text.length; i++) advances.push(ctx.measureText(text.slice(0, i)).width + tracking * size * Math.min(i, text.length - 1));
    return { advances, left: -m.actualBoundingBoxLeft, right: m.actualBoundingBoxRight + tracking * size * Math.max(0, text.length - 1), m };
  };
  let p = at(numberSize, 0);
  if (/^\d{2,}$/.test(text)) {
    const size = DIGITS.size * numberSize;
    p = at(size, DIGITS.tracking);
    const fit = (DIGITS.maxWidth * numberSize) / (p.right - p.left);
    if (fit < 1) p = at(size * fit, DIGITS.tracking);
  }
  const h = p.m.actualBoundingBoxAscent + p.m.actualBoundingBoxDescent;
  return { x0: cx - (p.left + p.right) / 2, advances: p.advances, top: cy - h / 2, bottom: cy + h / 2, right: cx + (p.right - p.left) / 2 };
}

/** Draws that number in the current color. */
export function drawNumber(ctx: CanvasRenderingContext2D, text: string, numberSize: number, cx: number, cy: number): NumberBox {
  const box = placeNumber(ctx, text, numberSize, cx, cy);
  const y = box.top + ctx.measureText(text).actualBoundingBoxAscent;
  if (/^\d{2,}$/.test(text)) [...text].forEach((c, i) => ctx.fillText(c, box.x0 + box.advances[i]!, y));
  else ctx.fillText(text, box.x0, y);
  return box;
}

/** Center of the number's ink from the symbol's center, as a share of its width and height. */
export const NUMERAL: Record<"coin" | "debt", { dx: number; dy: number }> = {
  coin: { dx: -0.005, dy: -0.014 },
  debt: { dx: 0, dy: -0.008 },
};

/** A symbol image with its number (black on coins, white on debt). */
export function drawSymbol(
  ctx: CanvasRenderingContext2D,
  images: SymbolImages,
  sym: Sym,
  value: string,
  cx: number,
  cy: number,
  w: number,
  h: number,
  numberSize: number,
): void {
  drawScaled(ctx, images[sym], cx - w / 2, cy - h / 2, w, h);
  if (!value || numberSize <= 0) return;
  ctx.fillStyle = sym === "debt" ? "#fff" : "#000";
  const off = NUMERAL[sym === "debt" ? "debt" : "coin"];
  drawNumber(ctx, value, numberSize, cx + w * off.dx, cy + h * off.dy);
}

export function paintText(ctx: CanvasRenderingContext2D, layout: TextLayout, images: SymbolImages, color: string): void {
  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  for (const it of layout.items) {
    if (it.kind === "text") {
      ctx.fillStyle = color;
      ctx.font = timesFont(it.font);
      ctx.fillText(it.text, it.x, it.y);
    } else if (it.kind === "rule") {
      ctx.fillStyle = color;
      ctx.fillRect(it.x0, it.y - it.thickness / 2, it.x1 - it.x0, it.thickness);
    } else {
      drawSymbol(ctx, images, it.sym, it.value, it.cx, it.cy, it.w, it.h, it.numberSize);
    }
  }
  ctx.restore();
}
