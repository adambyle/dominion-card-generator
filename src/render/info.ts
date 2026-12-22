// What a render tells the editor: where each editable part of the card is, and where the caret
// can stop inside it. All coordinates are in proof space (the canvas's own pixels).

import type { TextBoxStyle, TextLayout } from "../text/layout";
import type { PieceBox } from "./cost";

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** One line of a single-line field: a local frame whose x axis runs along the baseline. */
export interface TextLine {
  /** Origin (local x = 0 on the baseline) and rotation (radians). */
  x: number;
  y: number;
  angle: number;
  /** Caret extent above / below the baseline. */
  ascent: number;
  descent: number;
}

/** A plain text field: title, type line, credits. `stops[i]` is the caret position before character i. */
export interface LineField {
  rect: Rect;
  lines: TextLine[];
  stops: { line: number; x: number }[];
  /** Drawn in white (Night banners, the portrait credit margin). */
  light?: boolean;
}

/** A value row: cost, Treasure corner values. */
export interface ValueField {
  rect: Rect;
  pieces: PieceBox[];
  /** Where the caret goes when the row is empty. */
  empty: { x: number; y: number; h: number };
}

export interface TextAreaInfo {
  rect: Rect;
  layout: TextLayout | null;
  style: TextBoxStyle;
}

export interface RenderInfo {
  width: number;
  height: number;
  title: LineField;
  types: LineField;
  creditLeft: LineField;
  creditRight: LineField;
  cost: ValueField;
  cornerLeft?: ValueField;
  cornerRight?: ValueField;
  /** The Heirloom scroll's text (portrait). */
  heirloom?: LineField;
  text: TextAreaInfo;
  art: Rect;
}

/** Card names are printed without kerning around the apostrophe (the font would tuck it in), so
 *  these lines are measured and drawn in pieces around it. */
const pieces = (text: string) => text.split(/(’)/);
export const lineWidth = (ctx: CanvasRenderingContext2D, text: string): number =>
  pieces(text).reduce((w, p) => w + ctx.measureText(p).width, 0);

/** Draws a line with the context's font, aligned on x. */
export function drawLine(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, align: "left" | "center" | "right"): void {
  const w = lineWidth(ctx, text);
  let at = align === "left" ? x : align === "center" ? x - w / 2 : x - w;
  const old = ctx.textAlign;
  ctx.textAlign = "left";
  for (const p of pieces(text)) {
    ctx.fillText(p, at, y);
    at += ctx.measureText(p).width;
  }
  ctx.textAlign = old;
}

/** Caret stops for `text` drawn from x0 in the context's current font. */
export function prefixStops(ctx: CanvasRenderingContext2D, text: string, x0: number): number[] {
  const out = [x0];
  for (let i = 1; i <= text.length; i++) out.push(x0 + lineWidth(ctx, text.slice(0, i)));
  return out;
}

/** A single-line field whose text was drawn with the given alignment at (x, baseline). */
export function lineField(
  ctx: CanvasRenderingContext2D,
  rect: Rect,
  text: string,
  x: number,
  baseline: number,
  size: number,
  align: "left" | "center" | "right",
  angle = 0,
  stretch = 1,
): LineField {
  const w = lineWidth(ctx, text);
  const x0 = align === "left" ? 0 : align === "center" ? -w / 2 : -w;
  const stops = prefixStops(ctx, text, x0).map((sx) => ({ line: 0, x: sx * stretch }));
  const line: TextLine = { x, y: baseline, angle, ascent: 0.8 * size, descent: 0.2 * size };
  return { rect, lines: [line], stops };
}

/** Reads a TextLine back into page coordinates. */
export function linePoint(l: TextLine, x: number, y = 0): [number, number] {
  const c = Math.cos(l.angle), s = Math.sin(l.angle);
  return [l.x + x * c - y * s, l.y + x * s + y * c];
}
