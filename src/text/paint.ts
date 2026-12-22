// Paints a TextLayout onto a canvas, and provides the canvas-backed Measurer.
import { minionFont, timesFont } from "../render/fonts";
import type { Sym } from "./markup";
import type { FontSpec, Measurer, TextLayout } from "./layout";

export type SymbolImages = Record<Sym, CanvasImageSource>;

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

/** Draws text so that its ink box is centered on (cx, cy). */
export function fillInkCentered(ctx: CanvasRenderingContext2D, text: string, font: string, cx: number, cy: number): void {
  ctx.font = font;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const m = ctx.measureText(text);
  const left = -m.actualBoundingBoxLeft, right = m.actualBoundingBoxRight;
  const top = -m.actualBoundingBoxAscent, bottom = m.actualBoundingBoxDescent;
  ctx.fillText(text, cx - (left + right) / 2, cy - (top + bottom) / 2);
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
  ctx.drawImage(images[sym], cx - w / 2, cy - h / 2, w, h);
  if (!value || numberSize <= 0) return;
  ctx.fillStyle = sym === "debt" ? "#fff" : "#000";
  const off = NUMERAL[sym === "debt" ? "debt" : "coin"];
  fillInkCentered(ctx, value, minionFont(numberSize), cx + w * off.dx, cy + h * off.dy);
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
