// Paints a TextLayout onto a canvas, and provides the canvas-backed Measurer.
import { drawScaled, type Picture } from "../render/scale";
import { minionFont, timesFont } from "../render/fonts";
import { isOwnSym, type OwnSym, type Sym } from "./markup";
import type { FontSpec, Measurer, TextLayout } from "./layout";

/** Own symbols are added as cards need them. */
export type SymbolImages = Record<Sym, Picture>;
/** How large a set shows its own symbols, compared to a coin. */
export type SymbolSizes = Partial<Record<OwnSym, number>>;

const sizeOf = (p: Picture): { w: number; h: number } => ({ w: p.width, h: p.height });

/** Width / height of an own symbol, and its height compared to a coin's. */
export function ownSymbol(images: SymbolImages, sizes: SymbolSizes | undefined, sym: OwnSym): { aspect: number; size: number } {
  const p = images[sym] as Picture | undefined, { w, h } = p ? sizeOf(p) : { w: 1, h: 1 };
  return { aspect: w / h, size: sizes?.[sym] ?? 1 };
}

const inks = new WeakMap<object, string>();
/** Black or white, whichever reads better on the middle of a picture. */
export function inkOn(p: Picture): string {
  let ink = inks.get(p);
  if (!ink) {
    const g = new OffscreenCanvas(9, 9).getContext("2d")!;
    g.fillStyle = "#bcbcbb"; // the text box, behind clear parts
    g.fillRect(0, 0, 9, 9);
    g.drawImage(p as CanvasImageSource, 0, 0, 9, 9);
    const d = g.getImageData(3, 3, 3, 3).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += 0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!;
    inks.set(p, (ink = sum / 9 < 110 ? "#fff" : "#000"));
  }
  return ink;
}

export function canvasMeasurer(ctx: CanvasRenderingContext2D, images?: SymbolImages, sizes?: SymbolSizes): Measurer {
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
    ...(images ? { symbol: (s: OwnSym) => ownSymbol(images, sizes, s) } : {}),
  };
}

/** Numbers of two or more digits, as printed (Prosper, Dominate): a little smaller, the digits nearly
 *  touching, and never wider than fits in the coin. Shares of the number size. */
const DIGITS = { size: 0.945, tracking: -0.08, maxWidth: 0.78 };

/** Fortune's ×2, from its scan: the number as large as ever but right of the middle, and a thin, small × at
 *  its left, a little low. Shares of the number size; the × is drawn, no font has it like this. */
const TIMES = { number: 0.0875, up: 0.017, maxWidth: 0.56, wideNumber: 0.115, x: -0.256, down: 0.027, size: 0.29, stroke: 0.038 };

export interface NumberBox {
  /** Where the number starts, and how far along each character begins (and the last one ends). */
  x0: number;
  advances: number[];
  /** Extent of its ink. */
  top: number;
  bottom: number;
  right: number;
}

/** A cost's mark ("8*", "4+"): the number moves left and a small mark sits at its upper right. Shares of the number size. */
const MARK = { left: 0.08, size: 0.55, gap: 0.02, up: 0.03, plusDown: 0.05 };
const MARKED = /^(.*)([*+])$/s;

/** Where the number and its mark go. Sets the mark's font. */
function placeMarked(ctx: CanvasRenderingContext2D, digits: string, mark: string, size: number, cx: number, cy: number): { box: NumberBox; x: number; y: number } {
  const n: NumberBox = digits ? placeNumber(ctx, digits, size, cx - MARK.left * size, cy) : { x0: cx, advances: [0], top: cy - size / 3, bottom: cy + size / 3, right: cx };
  ctx.font = minionFont(size * MARK.size);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const m = ctx.measureText(mark), x = n.right + MARK.gap * size + m.actualBoundingBoxLeft;
  const y = n.top - MARK.up * size + m.actualBoundingBoxAscent + (mark === "+" ? MARK.plusDown * size : 0);
  return { box: { ...n, advances: [...n.advances, n.advances.at(-1)! + (x + m.width - n.right)] }, x, y };
}

/** Where the number of a coin or debt symbol goes, its ink centered on (cx, cy). Sets the font. */
export function placeNumber(ctx: CanvasRenderingContext2D, text: string, numberSize: number, cx: number, cy: number): NumberBox {
  const marked = MARKED.exec(text);
  if (marked) return placeMarked(ctx, marked[1]!, marked[2]!, numberSize, cx, cy).box;
  if (text.startsWith("×")) {
    const x0 = cx + (TIMES.x - TIMES.size / 2) * numberSize;
    const digits = placeTimesNumber(ctx, text.slice(1), numberSize, cx, cy);
    return { ...digits, x0, advances: [0, ...digits.advances.map((a) => digits.x0 + a - x0)] };
  }
  return placeDigits(ctx, text, numberSize, cx, cy);
}

/** The number behind a ×. */
function placeTimesNumber(ctx: CanvasRenderingContext2D, digits: string, size: number, cx: number, cy: number): NumberBox {
  if (!digits) {
    const x = cx + (TIMES.x + TIMES.size / 2 + 0.05) * size;
    return { x0: x, advances: [0], top: cy - 0.33 * size, bottom: cy + 0.33 * size, right: x };
  }
  return placeDigits(ctx, digits, size, cx + (digits.length > 1 ? TIMES.wideNumber : TIMES.number) * size, cy - TIMES.up * size, TIMES.maxWidth);
}

function placeDigits(ctx: CanvasRenderingContext2D, text: string, numberSize: number, cx: number, cy: number, maxWidth = DIGITS.maxWidth): NumberBox {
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
    const fit = (maxWidth * numberSize) / (p.right - p.left);
    if (fit < 1) p = at(size * fit, DIGITS.tracking);
  }
  const h = p.m.actualBoundingBoxAscent + p.m.actualBoundingBoxDescent;
  return { x0: cx - (p.left + p.right) / 2, advances: p.advances, top: cy - h / 2, bottom: cy + h / 2, right: cx + (p.right - p.left) / 2 };
}

/** Draws that number in the current color. */
export function drawNumber(ctx: CanvasRenderingContext2D, text: string, numberSize: number, cx: number, cy: number): NumberBox {
  const marked = MARKED.exec(text);
  if (marked) {
    const [, digits, mark] = marked;
    if (digits) drawNumber(ctx, digits, numberSize, cx - MARK.left * numberSize, cy);
    const { box, x, y } = placeMarked(ctx, digits!, mark!, numberSize, cx, cy);
    ctx.fillText(mark!, x, y);
    return box;
  }
  if (text.startsWith("×")) {
    const r = (TIMES.size * numberSize) / 2, w = TIMES.stroke * numberSize, x = cx + TIMES.x * numberSize, y = cy + TIMES.down * numberSize;
    // the ends are square, so the strokes stop short of the corners by half their width
    const a = r - w / 2 / Math.SQRT2;
    ctx.save();
    ctx.strokeStyle = ctx.fillStyle;
    ctx.lineWidth = w;
    ctx.lineCap = "butt";
    ctx.beginPath();
    ctx.moveTo(x - a, y - a);
    ctx.lineTo(x + a, y + a);
    ctx.moveTo(x + a, y - a);
    ctx.lineTo(x - a, y + a);
    ctx.stroke();
    ctx.restore();
    const n = placeTimesNumber(ctx, text.slice(1), numberSize, cx, cy);
    if (text.length > 1) drawPlaced(ctx, text.slice(1), n);
    return placeNumber(ctx, text, numberSize, cx, cy);
  }
  const box = placeNumber(ctx, text, numberSize, cx, cy);
  drawPlaced(ctx, text, box);
  return box;
}

/** Draws digits where placeDigits put them, in the font it left set. */
function drawPlaced(ctx: CanvasRenderingContext2D, text: string, box: NumberBox): void {
  const y = box.top + ctx.measureText(text).actualBoundingBoxAscent;
  if (/^\d{2,}$/.test(text)) [...text].forEach((c, i) => ctx.fillText(c, box.x0 + box.advances[i]!, y));
  else ctx.fillText(text, box.x0, y);
}

/** Center of the number's ink from the symbol's center, as a share of its width and height. */
export const NUMERAL: Record<Exclude<Sym, OwnSym>, { dx: number; dy: number }> = {
  coin: { dx: -0.005, dy: -0.014 },
  debt: { dx: 0, dy: -0.008 },
  vp: { dx: 0, dy: -0.03 },
  potion: { dx: 0, dy: 0.2 },
  sun: { dx: 0, dy: 0 },
  book: { dx: 0, dy: 0 },
};

export const NUMERAL_INK: Record<Exclude<Sym, OwnSym>, string> = { coin: "#000", debt: "#fff", vp: "#fff", potion: "#fff", sun: "#000", book: "#000" };

/** The shadow a symbol casts on the card, as shares of its height (`blur`: the standard deviation) and how dark it is. */
export interface SymbolShadow { x: number; y: number; blur: number; ink: number }
/** Fitted to stacked scans (docs/card-formatting.md): the same shares at every size. Potion, Sun and Book are printed without one. */
const SHADOWS: Partial<Record<Sym, SymbolShadow>> = {
  coin: { x: 0.016, y: 0.041, blur: 0.018, ink: 0.55 },
  debt: { x: 0.02, y: 0.043, blur: 0.021, ink: 0.6 },
  vp: { x: 0.039, y: 0.063, blur: 0.065, ink: 1 },
};
/** The user's own symbols are drawn like coins, so they have a coin's. */
export const shadowOf = (sym: Sym): SymbolShadow | undefined => (isOwnSym(sym) ? SHADOWS.coin : SHADOWS[sym]);

/** A symbol image with its number (black on coins, white on debt). `shadow`: as on a card, not for a picture of the symbol alone. */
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
  shadow = false,
): void {
  const image = images[sym] as Picture | undefined, cast = shadow ? shadowOf(sym) : undefined;
  if (image) {
    ctx.save();
    if (cast) {
      // canvas shadows are in pixels of the canvas, whatever its scale
      const m = ctx.getTransform(), k = h * Math.hypot(m.c, m.d);
      ctx.shadowColor = `rgba(0, 0, 0, ${cast.ink})`;
      ctx.shadowOffsetX = cast.x * k;
      ctx.shadowOffsetY = cast.y * k;
      ctx.shadowBlur = 2 * cast.blur * k;
    }
    drawScaled(ctx, image, cx - w / 2, cy - h / 2, w, h, !!cast);
    ctx.restore();
  } else {
    // an own symbol whose picture is gone
    ctx.fillStyle = "rgba(0, 0, 0, 0.25)";
    ctx.fillRect(cx - w / 2, cy - h / 2, w, h);
  }
  if (!value || numberSize <= 0) return;
  if (isOwnSym(sym)) {
    ctx.fillStyle = image ? inkOn(image) : "#000";
    drawNumber(ctx, value, numberSize, cx, cy);
    return;
  }
  const off = NUMERAL[sym];
  if (sym === "vp") {
    // the shield is light and dark: a black edge, from copies around the number, as text is written down as filled outlines in files
    ctx.fillStyle = "#000";
    for (let i = 0; i < 12; i++) drawNumber(ctx, value, numberSize, cx + w * off.dx + 0.035 * h * Math.cos((i * Math.PI) / 6), cy + h * off.dy + 0.035 * h * Math.sin((i * Math.PI) / 6));
  }
  ctx.fillStyle = NUMERAL_INK[sym];
  drawNumber(ctx, value, numberSize, cx + w * off.dx, cy + h * off.dy);
}

const INKS = { black: "#000", white: "#fff" };

export function paintText(ctx: CanvasRenderingContext2D, layout: TextLayout, images: SymbolImages, color: string): void {
  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  for (const it of layout.items) {
    const own = it.ink ? INKS[it.ink] : color;
    if (it.kind === "text") {
      ctx.fillStyle = own;
      ctx.font = timesFont(it.font);
      ctx.fillText(it.text, it.x, it.y);
    } else if (it.kind === "rule") {
      ctx.fillStyle = own;
      ctx.fillRect(it.x0, it.y - it.thickness / 2, it.x1 - it.x0, it.thickness);
    } else {
      drawSymbol(ctx, images, it.sym, it.value, it.cx, it.cy, it.w, it.h, it.numberSize, true);
    }
  }
  ctx.restore();
}

/** Shadow behind lettering on a picture: how far it reaches (standard deviation) and is moved, in card pixels. */
const TEXT_SHADOW = { blur: 9, move: 3, strength: 3 };

/** Paints only the shadow of the text and lines (symbols have their own) in white behind black and black behind white, as a picture: text that is written down as outlines stays above it. */
export function paintTextShadow(ctx: CanvasRenderingContext2D, layout: TextLayout, light: boolean): void {
  const { width, height } = ctx.canvas, c = document.createElement("canvas"), g = c.getContext("2d")!;
  [c.width, c.height] = [width, height];
  // the text itself is beside the canvas, its shadow on it
  g.shadowBlur = 2 * TEXT_SHADOW.blur;
  g.shadowOffsetX = width + TEXT_SHADOW.move;
  g.shadowOffsetY = TEXT_SHADOW.move;
  g.translate(-width, 0);
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  for (let i = 0; i < TEXT_SHADOW.strength; i++) {
    for (const it of layout.items) {
      g.shadowColor = g.fillStyle = (it.ink ? it.ink === "white" : light) ? "#000" : "#fff";
      if (it.kind === "text") {
        g.font = timesFont(it.font);
        g.fillText(it.text, it.x, it.y);
      } else if (it.kind === "rule") g.fillRect(it.x0, it.y - it.thickness / 2, it.x1 - it.x0, it.thickness);
    }
  }
  ctx.drawImage(c, 0, 0);
}
