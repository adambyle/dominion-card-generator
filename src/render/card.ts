// Portrait card renderer: art → frame → title, type line, cost, credits (text box comes next).
// All coordinates are in proof space (1260 × 2016, the wiki scan size); constants were measured
// on 2nd-edition scans (research/NOTES.md §2–3) and can be nudged per card via `overrides`.

import { FONTS } from "../assets/browser";
import { resolveColors, type CardColors, type ColorName } from "./colors";
import { CARD_H, CARD_W, FrameCompositor, type BoxStyle } from "./frame";

export interface CardDoc {
  title: string;
  types: string[];
  /** Overrides the type line text (default: types joined with " - "). */
  typeLine?: string;
  cost: { coin?: number | string | null };
  illustrator?: string;
  /** Right-hand credit; default "© <year> Rio Grande Games". */
  credit?: string;
  year?: number;
  colors?: Partial<CardColors>;
  boxStyle?: BoxStyle;
  art?: ArtPlacement;
  overrides?: Partial<Layout>;
}

/** Art is scaled to cover the art window, then zoomed and shifted (in proof px). */
export interface ArtPlacement {
  zoom: number;
  dx: number;
  dy: number;
}

export interface TextSpec {
  size: number; // em size in proof px
  x: number; // center x (or left/right edge for credits)
  baseline: number;
  maxWidth: number;
}

export interface Layout {
  title: TextSpec;
  type: TextSpec;
  /** Cost digit: Minion Black, ink box centered on (cx, cy). */
  costDigit: { size: number; cx: number; cy: number };
  costCoin: { cx: number; cy: number; d: number };
  creditLeft: TextSpec;
  creditRight: TextSpec;
  art: { x0: number; y0: number; x1: number; y1: number };
}

// Sizes are canvas font sizes with the browser's kerning on (≈2–4% tighter than raw advances).
// Printings differ by a few px (titles sit at baseline ≈167–176), so these are typical values.
export const DEFAULT_LAYOUT: Layout = {
  title: { size: 99, x: 630, baseline: 172, maxWidth: 900 },
  type: { size: 83, x: 663, baseline: 1878, maxWidth: 840 },
  costDigit: { size: 150, cx: 141, cy: 1858 },
  costCoin: { cx: 144, cy: 1854, d: 141 },
  creditLeft: { size: 41.5, x: 75, baseline: 1976, maxWidth: 520 },
  creditRight: { size: 41.5, x: 1190, baseline: 1976, maxWidth: 520 },
  art: { x0: 60, y0: 205, x1: 1197, y1: 1062 },
};

export interface Resources {
  compositor: FrameCompositor;
  coin: ImageBitmap;
}

const frameCache = new Map<string, ImageBitmap>();

/** The tinted frame for a color scheme, composited once and cached as a bitmap. */
export async function frameFor(res: Resources, colors: CardColors, boxStyle?: BoxStyle): Promise<ImageBitmap> {
  const key = JSON.stringify([colors, boxStyle ?? null]);
  let bmp = frameCache.get(key);
  if (!bmp) {
    const px = res.compositor.compose(colors, { boxStyle });
    bmp = await createImageBitmap(new ImageData(new Uint8ClampedArray(px), CARD_W, CARD_H), {
      premultiplyAlpha: "none",
      colorSpaceConversion: "none",
    });
    frameCache.set(key, bmp);
  }
  return bmp;
}

export function cardColors(doc: CardDoc): CardColors {
  return { ...resolveColors(doc.types), ...doc.colors };
}

function layoutOf(doc: CardDoc): Layout {
  const o = doc.overrides ?? {};
  const L = DEFAULT_LAYOUT;
  return {
    title: { ...L.title, ...o.title },
    type: { ...L.type, ...o.type },
    costDigit: { ...L.costDigit, ...o.costDigit },
    costCoin: { ...L.costCoin, ...o.costCoin },
    creditLeft: { ...L.creditLeft, ...o.creditLeft },
    creditRight: { ...L.creditRight, ...o.creditRight },
    art: { ...L.art, ...o.art },
  };
}

type Align = "center" | "left" | "right";

/** Draws one line, shrinking the font size until it fits maxWidth. Returns the size used. */
function fitText(ctx: CanvasRenderingContext2D, text: string, spec: TextSpec, font: (size: number) => string, align: Align): number {
  let size = spec.size;
  ctx.font = font(size);
  const w = ctx.measureText(text).width;
  if (w > spec.maxWidth) {
    size = (size * spec.maxWidth) / w;
    ctx.font = font(size);
  }
  ctx.textAlign = align;
  ctx.textBaseline = "alphabetic";
  ctx.fillText(text, spec.x, spec.baseline);
  return size;
}

export async function renderCard(
  ctx: CanvasRenderingContext2D,
  doc: CardDoc,
  res: Resources,
  art?: CanvasImageSource & { width: number; height: number },
): Promise<void> {
  const L = layoutOf(doc);
  const colors = cardColors(doc);
  const frame = await frameFor(res, colors, doc.boxStyle);

  ctx.save();
  ctx.clearRect(0, 0, CARD_W, CARD_H);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  // art, covering the art window
  if (art) {
    const a = L.art;
    const ww = a.x1 - a.x0, wh = a.y1 - a.y0;
    const p = doc.art ?? { zoom: 1, dx: 0, dy: 0 };
    const s = Math.max(ww / art.width, wh / art.height) * p.zoom;
    const w = art.width * s, h = art.height * s;
    ctx.drawImage(art, a.x0 + (ww - w) / 2 + p.dx, a.y0 + (wh - h) / 2 + p.dy, w, h);
  }

  ctx.drawImage(frame, 0, 0);

  // title and type line: Trajan, lowercase renders as small caps
  ctx.fillStyle = "#000";
  const trajan = (s: number) => `700 ${s}px "${FONTS.trajan}"`;
  fitText(ctx, doc.title, L.title, trajan, "center");
  fitText(ctx, doc.typeLine ?? doc.types.join(" - "), L.type, trajan, "center");

  // cost
  const coin = doc.cost.coin;
  if (coin !== undefined && coin !== null && coin !== "") {
    const c = L.costCoin;
    const ch = (res.coin.height / res.coin.width) * c.d;
    ctx.drawImage(res.coin, c.cx - c.d / 2, c.cy - ch / 2, c.d, ch);
    drawInkCentered(ctx, String(coin), `900 ${L.costDigit.size}px "${FONTS.minion}"`, L.costDigit.cx, L.costDigit.cy);
  }

  // credits: white Times in the black margin
  ctx.fillStyle = "#fff";
  const times = (s: number) => `400 ${s}px "${FONTS.times}"`;
  if (doc.illustrator) fitText(ctx, `Illustration: ${doc.illustrator}`, L.creditLeft, times, "left");
  const credit = doc.credit ?? `© ${doc.year ?? new Date().getFullYear()} Rio Grande Games`;
  if (credit) fitText(ctx, credit, L.creditRight, times, "right");

  ctx.restore();
}

/** Draws text so that its ink box (not its advance box) is centered on (cx, cy). */
function drawInkCentered(ctx: CanvasRenderingContext2D, text: string, font: string, cx: number, cy: number): void {
  ctx.font = font;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const m = ctx.measureText(text);
  const left = -m.actualBoundingBoxLeft, right = m.actualBoundingBoxRight;
  const top = -m.actualBoundingBoxAscent, bottom = m.actualBoundingBoxDescent;
  ctx.fillText(text, cx - (left + right) / 2, cy - (top + bottom) / 2);
}

export type { ColorName };
