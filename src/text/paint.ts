// Paints a TextLayout onto a canvas, and provides the canvas-backed Measurer.
import { minionFont, timesFont } from "../render/fonts";
import type { Sym } from "./markup";
import type { FontSpec, Measurer, TextLayout } from "./layout";

export type SymbolImages = Record<Exclude<Sym, "sun">, CanvasImageSource>;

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
    } else if (it.sym === "sun") {
      // placeholder until a Sun symbol asset exists
      ctx.fillStyle = "#e9a21b";
      ctx.beginPath();
      ctx.arc(it.cx, it.cy, it.h / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.drawImage(images[it.sym], it.cx - it.w / 2, it.cy - it.h / 2, it.w, it.h);
      if (it.value && it.numberSize > 0) {
        ctx.fillStyle = "#000";
        fillInkCentered(ctx, it.value, minionFont(it.numberSize), it.cx - it.w * 0.02, it.cy + it.h * 0.02);
      }
    }
  }
  ctx.restore();
}
