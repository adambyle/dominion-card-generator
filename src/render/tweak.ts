// What the user set by hand, over the automatic layout: a part's own size, place and width, the text
// box's own area, and how the art sits in its window. Without any of these every number stays the
// renderer's own.

import type { TextBoxStyle } from "../text/layout";
import { drawLine, inkOf, lineField, lineWidth, type LineField, type PartInfo, type Rect } from "./info";

export type FieldPart = "title" | "types" | "cost" | "cornerLeft" | "cornerRight" | "creditLeft" | "creditRight" | "heirloom" | "icon";

/** All in proof px. `size` is a text's em size, a coin's diameter or an icon's height. */
export interface Tweak {
  size?: number;
  /** Moved from the automatic place. */
  dx?: number;
  dy?: number;
  /** The width a line of text may take; longer text shrinks. */
  w?: number;
}

export interface PartLayout {
  parts?: Partial<Record<FieldPart, Tweak>>;
  /** The area of the rules text. */
  box?: Rect;
}

/** The size of a line that is `width` wide at `size`. An own size is exact; it only shrinks to an own width. */
export function lineSize(size: number, room: number, width: number, t?: Tweak): { size: number; auto: number; room: number; autoRoom: number } {
  const fit = (s: number, max: number) => {
    const w = (width * s) / size;
    return w > max ? (s * max) / w : s;
  };
  const auto = fit(size, room);
  if (!t?.size && !t?.w) return { size: auto, auto, room, autoRoom: room };
  return { size: fit(t.size ?? size, t.w ?? (t.size ? Infinity : room)), auto, room: t.w ?? room, autoRoom: room };
}

/** Middle of the capitals above the baseline (em): text grows and shrinks around it. */
export const MIDDLE = 0.35;

/** A part's outline: its usual region, following the part's own size, place and width. */
export function partRect(base: Rect, t: Tweak | undefined, p: PartInfo, ink: Rect | null): Rect {
  if (!t) return base;
  const { dx = 0, dy = 0 } = t;
  const k = p.size / p.auto;
  // p.x, p.y already include the move
  const at = (v: number, d: number, c: number) => c + (v + d - c) * k;
  let r: Rect = { x0: at(base.x0, dx, p.x), x1: at(base.x1, dx, p.x), y0: at(base.y0, dy, p.y), y1: at(base.y1, dy, p.y) };
  if (t.w && p.align) {
    const x0 = p.align === "left" ? p.x : p.align === "center" ? p.x - t.w / 2 : p.x - t.w;
    r = { ...r, x0, x1: x0 + t.w };
  }
  if (!ink || !(t.size || t.w)) return r;
  return { x0: Math.min(r.x0, ink.x0 - 8), y0: Math.min(r.y0, ink.y0 - 8), x1: Math.max(r.x1, ink.x1 + 8), y1: Math.max(r.y1, ink.y1 + 8) };
}

/** Adds the part's numbers and outline to a drawn line. */
export function asPart(f: LineField, t: Tweak | undefined, part: PartInfo): LineField {
  return { ...f, part, rect: partRect(f.rect, t, part, inkOf(f)) };
}

/** Draws a single line of text and tells where it went. */
export function textField(
  ctx: CanvasRenderingContext2D,
  rect: Rect,
  text: string,
  spec: { size: number; x: number; baseline: number; maxWidth: number },
  font: (size: number) => string,
  align: "left" | "center" | "right",
  t?: Tweak,
): LineField {
  ctx.font = font(spec.size);
  const fit = lineSize(spec.size, spec.maxWidth, lineWidth(ctx, text), t);
  const { size, auto } = fit;
  const x = spec.x + (t?.dx ?? 0), y = spec.baseline + (t?.dy ?? 0) + MIDDLE * (size - auto);
  ctx.font = font(size);
  ctx.textBaseline = "alphabetic";
  drawLine(ctx, text, x, y, align);
  return asPart(lineField(ctx, rect, text, x, y, size, align), t, { ...fit, x, y: y - MIDDLE * size, align });
}

/** The text style for the box's own area; the text keeps its usual place relative to the middle. */
export function withBox(st: TextBoxStyle, box: Rect | undefined): TextBoxStyle {
  if (!box) return st;
  const w = box.x1 - box.x0;
  return {
    ...st, centerX: (box.x0 + box.x1) / 2, maxWidth: w, top: box.y0, bottom: box.y1,
    centerY: (box.y0 + box.y1) / 2 + st.centerY - (st.top + st.bottom) / 2,
    dividerWidth: Math.min(st.dividerWidth, 0.9 * w),
  };
}

export const boxOf = (st: TextBoxStyle): Rect => ({ x0: st.centerX - st.maxWidth / 2, y0: st.top, x1: st.centerX + st.maxWidth / 2, y1: st.bottom });

// --- art -----------------------------------------------------------------------------------------

/** How the art sits in its window: enlarged from just covering it, around a point of the picture
 *  (as a share of its width and height) that is in the middle of the window. */
export interface ArtPlacement {
  zoom?: number;
  x?: number;
  y?: number;
}

/** Where the whole picture lies on the card. It always covers the window. */
export function placeArt(art: { width: number; height: number }, win: Rect, { zoom = 1, x = 0.5, y = 0.5 }: ArtPlacement = {}): Rect {
  const ww = win.x1 - win.x0, wh = win.y1 - win.y0;
  const s = Math.max(ww / art.width, wh / art.height) * Math.max(1, zoom);
  const w = art.width * s, h = art.height * s;
  const x0 = Math.min(win.x0, Math.max(win.x1 - w, win.x0 + ww / 2 - x * w));
  const y0 = Math.min(win.y0, Math.max(win.y1 - h, win.y0 + wh / 2 - y * h));
  return { x0, y0, x1: x0 + w, y1: y0 + h };
}

/** The placement that puts the picture's corner at (x0, y0), kept over the window. */
export function artAt(pic: Rect, win: Rect): Required<Pick<ArtPlacement, "x" | "y">> {
  const share = (p0: number, p1: number, w0: number, w1: number) => {
    const size = p1 - p0;
    const at = Math.min(w0, Math.max(w1 - size, p0));
    return +(((w0 + w1) / 2 - at) / size).toFixed(5);
  };
  return { x: share(pic.x0, pic.x1, win.x0, win.x1), y: share(pic.y0, pic.y1, win.y0, win.y1) };
}
