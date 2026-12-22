// Portrait card renderer: art → frame → title, Treasure corner values, type line, cost, text box,
// credits. All coordinates are in proof space (1260 × 2016, the wiki scan size); constants were
// measured on 2nd-edition scans (research/NOTES.md §2–3) and can be nudged per card via `overrides`.
// Returns where everything went (RenderInfo), which the editor uses for hit testing and the caret.

import { layoutText, DEFAULT_TEXT_STYLE, type TextBoxStyle } from "../text/layout";
import { parseMarkup, type Block } from "../text/markup";
import { canvasMeasurer, paintText, type SymbolImages } from "../text/paint";
import { resolveColors, type CardColors, type ColorName } from "./colors";
import { costPieces, drawValueRow, PORTRAIT_COST, type Cost, type CostAnchor, type ValuePiece } from "./cost";
import { SET_STYLE, withSetSymbols } from "./sets";
import { FONTS } from "./fonts";
import type { BannerModel } from "./banner";
import { CARD_H, CARD_W, type BoxStyle, type FrameOptions } from "./frame";
import { lineField, prefixStops, drawLine, lineWidth, type LineField, type Rect, type RenderInfo, type ValueField } from "./info";

export interface CardDoc {
  title: string;
  types: string[];
  /** The type line as typed (default: types joined with " - "); separators are " - ". */
  typeLine?: string;
  cost: Cost;
  /** The cost as a row of pieces (editor); overrides `cost`. */
  costRow?: ValuePiece[];
  /** Treasure values in the title banner's corners. */
  corners?: { left?: ValuePiece[]; right?: ValuePiece[] };
  /** Text-box markup (see src/text/markup.ts); "---" lines are dividers. */
  text?: string;
  /** Text-box blocks (editor); override `text`. */
  blocks?: Block[];
  /** Fine control over the text box (sizes, gaps, area). */
  textStyle?: Partial<TextBoxStyle>;
  illustrator?: string;
  /** Left-hand credit as printed (editor); overrides "Illustration: <illustrator>". */
  creditLeft?: string;
  /** Right-hand credit; default "© <year> Rio Grande Games". */
  credit?: string;
  year?: number;
  /** Text on the yellow Heirloom scroll at the bottom of the text box ("Heirloom: Goat"). */
  heirloom?: string;
  /** Set icon (a key of assets/icons/icons.json). */
  icon?: string;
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
  /** Cost coin center and size; debt and potion are placed relative to it. */
  cost: CostAnchor;
  cornerLeft: CostAnchor;
  cornerRight: CostAnchor;
  creditLeft: TextSpec;
  creditRight: TextSpec;
  heirloom: TextSpec;
  art: { x0: number; y0: number; x1: number; y1: number };
}

// Sizes are canvas font sizes with the browser's kerning on (≈2–4% tighter than raw advances).
// Printings differ by a few px (titles sit at baseline ≈167–176), so these are typical values.
export const DEFAULT_LAYOUT: Layout = {
  title: { size: 99, x: 630, baseline: 170.5, maxWidth: 900 },
  // measured on ~250 scans: see typeSpecFor
  type: { size: 82, x: 676, baseline: 1878, maxWidth: 884 },
  cost: PORTRAIT_COST,
  // Capital, Fortune
  cornerLeft: { cx: 136, cy: 135, d: 141, numberSize: 148.5 },
  cornerRight: { cx: 1115, cy: 135, d: 141, numberSize: 148.5 },
  creditLeft: { size: 41.5, x: 75, baseline: 1976, maxWidth: 520 },
  creditRight: { size: 41.5, x: 1190, baseline: 1976, maxWidth: 520 },
  heirloom: { size: 74, x: 629, baseline: 1755, maxWidth: 880 },
  art: { x0: 60, y0: 205, x1: 1197, y1: 1062 },
};

/** The text box gives way to the Heirloom scroll. */
const HEIRLOOM_TEXT: Partial<TextBoxStyle> = { bottom: 1672, centerY: 1385 };

/** Title width between Treasure corner values. */
const TITLE_WIDTH_WITH_CORNERS = 790;
/** Right edge of a lone cost coin; wider costs push the type line right (Fortune). */
const COIN_RIGHT = PORTRAIT_COST.cx + 70.5;
/** Four or more types wrap onto two lines, set smaller (Werewolf: baselines 1837 / 1905). */
const TWO_LINE_TYPES = { size: 66, baselines: [1838, 1905] };

/** Hover / click regions of the editable parts. */
export const PORTRAIT_REGIONS = {
  title: { x0: 215, y0: 62, x1: 1045, y1: 210 },
  cornerLeft: { x0: 64, y0: 64, x1: 208, y1: 208 },
  cornerRight: { x0: 1043, y0: 64, x1: 1187, y1: 208 },
  cost: { x0: 64, y0: 1782, x1: 222, y1: 1926 },
  typesRight: 1105,
  creditLeft: { x0: 62, y0: 1936, x1: 628, y1: 1998 },
  creditRight: { x0: 632, y0: 1936, x1: 1198, y1: 1998 },
  art: { x0: 62, y0: 214, x1: 1195, y1: 1060 },
  heirloom: { x0: 180, y0: 1698, x1: 1080, y1: 1784 },
  // without a scroll only this strip under the text reacts
  heirloomEmpty: { x0: 340, y0: 1748, x1: 920, y1: 1790 },
};

/** Makes the blank frame for a color scheme (PlateCompositor; tune.html still uses the old model). */
export interface FrameMaker {
  compose(colors: CardColors, opts?: FrameOptions): Uint8ClampedArray | Promise<Uint8ClampedArray>;
  readonly banner?: BannerModel | null;
}

export interface Overlay {
  image: ImageBitmap;
  x: number;
  y: number;
}

/** Set icons with the place they are printed at (center x, center y, height). */
export interface IconSource {
  at(set: string, shape: "portrait" | "landscape" | "way"): Promise<{ image: ImageBitmap; cx: number; cy: number; h: number } | null>;
}

export interface Resources {
  compositor: FrameMaker;
  symbols: SymbolImages & { coin: ImageBitmap };
  overlays?: { heirloom: Overlay; traveller: Overlay };
  icons?: IconSource;
}

const frameCache = new Map<string, ImageBitmap>();

/** Forget the cached frames (after the banner tuning or masks change). */
export function clearFrameCache(): void {
  frameCache.clear();
}

/** The tinted frame for a color scheme, composited once and cached as a bitmap. */
export async function frameFor(res: Resources, colors: CardColors, boxStyle?: BoxStyle): Promise<ImageBitmap> {
  const key = JSON.stringify([colors, boxStyle ?? null]);
  let bmp = frameCache.get(key);
  if (!bmp) {
    const px = await res.compositor.compose(colors, { boxStyle });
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

function layoutOf(doc: CardDoc, res: Resources): Layout {
  const o = doc.overrides ?? {};
  const L = DEFAULT_LAYOUT;
  // type-line values tuned in tune.html (assets/portrait/banner/tuning.json)
  const tuned = res.compositor.banner?.tuning.typeLine;
  return {
    title: { ...L.title, ...o.title },
    type: { ...L.type, ...tuned, ...o.type },
    cost: { ...L.cost, ...o.cost },
    cornerLeft: { ...L.cornerLeft, ...o.cornerLeft },
    cornerRight: { ...L.cornerRight, ...o.cornerRight },
    creditLeft: { ...L.creditLeft, ...o.creditLeft },
    creditRight: { ...L.creditRight, ...o.creditRight },
    heirloom: { ...L.heirloom, ...o.heirloom },
    art: { ...L.art, ...o.art },
  };
}

type Align = "center" | "left" | "right";

/** Draws one line, shrinking the font size until it fits maxWidth. Returns the size used. */
function fitText(ctx: CanvasRenderingContext2D, text: string, spec: TextSpec, font: (size: number) => string, align: Align): number {
  let size = spec.size;
  ctx.font = font(size);
  const w = lineWidth(ctx, text);
  if (w > spec.maxWidth) {
    size = (size * spec.maxWidth) / w;
    ctx.font = font(size);
  }
  ctx.textAlign = align;
  ctx.textBaseline = "alphabetic";
  drawLine(ctx, text, spec.x, spec.baseline, align);
  return size;
}

const SEP = " - ";

/**
 * The type line as printed, mapped back to the typed string. Separators are " - " (long
 * lines shrink; only some old Dark Ages printings dropped the spaces: `compact`), and four or more
 * types wrap onto two lines ("Action - Night -" / "Attack - Doom").
 * Each display line lists, per character, the index in `model` it came from.
 */
export function typeLineDisplay(model: string, compact: boolean, wrap: boolean): { text: string; src: number[] }[] {
  const seps: number[] = [];
  for (let i = model.indexOf(SEP); i >= 0; i = model.indexOf(SEP, i + SEP.length)) seps.push(i);
  // wrap after the separator that ends the first half of the types
  const wrapAt = wrap && seps.length >= 3 ? seps[Math.ceil((seps.length + 1) / 2) - 1]! : -1;
  const lines: { text: string; src: number[] }[] = [{ text: "", src: [] }];
  for (let i = 0; i < model.length; i++) {
    const s = seps.find((p) => i >= p && i < p + SEP.length);
    const ch = model[i]!;
    if (s !== undefined) {
      const k = i - s; // 0 = space, 1 = dash, 2 = space
      if (s === wrapAt) {
        if (k === 2) {
          lines.push({ text: "", src: [] });
          continue;
        }
        if (k === 0 && compact) continue;
      } else if (compact && k !== 1) continue;
    }
    const l = lines[lines.length - 1]!;
    l.text += ch;
    l.src.push(i);
  }
  return lines;
}

/** One type is centered on the card; more are centered between the coin and the set icon, up to its edge. */
const SINGLE_TYPE_X = 630;
const TYPES_RIGHT = 1111;

function drawTypeLine(ctx: CanvasRenderingContext2D, model: string, spec: TextSpec, rect: Rect, singleX = SINGLE_TYPE_X): LineField {
  const trajan = (s: number) => `700 ${s}px "${FONTS.trajan}"`;
  const typeCount = model.split(SEP).filter((t) => t.trim()).length;
  const wrap = typeCount >= 4;
  const size0 = wrap ? TWO_LINE_TYPES.size : spec.size;
  ctx.font = trajan(size0);
  const widest = (lines: { text: string }[]) => Math.max(...lines.map((l) => ctx.measureText(l.text).width));
  const lines = typeLineDisplay(model, false, wrap);
  const w = widest(lines);
  const size = w > spec.maxWidth ? (size0 * spec.maxWidth) / w : size0;
  ctx.font = trajan(size);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  // smaller lines stay centered on the banner; wide ones make room for the set icon
  const baselines = wrap ? TWO_LINE_TYPES.baselines : [spec.baseline - 0.31 * (size0 - size)];
  const right = Math.min(w, spec.maxWidth) / 2;
  const x = typeCount <= 1 && Math.abs(spec.x - DEFAULT_LAYOUT.type.x) < 3 ? singleX : Math.min(spec.x, Math.max(TYPES_RIGHT, spec.x) - right);
  const field: LineField = { rect, lines: [], stops: [] };
  const stopAt = new Array<{ line: number; x: number } | undefined>(model.length + 1);
  lines.forEach((l, li) => {
    const baseline = baselines[li] ?? baselines[baselines.length - 1]!;
    ctx.fillText(l.text, x, baseline);
    const lw = ctx.measureText(l.text).width;
    field.lines.push({ x: 0, y: baseline, angle: 0, ascent: 0.8 * size, descent: 0.2 * size });
    const xs = prefixStops(ctx, l.text, x - lw / 2);
    l.src.forEach((m, k) => (stopAt[m] ??= { line: li, x: xs[k]! }));
    const end = l.src.length ? l.src[l.src.length - 1]! + 1 : 0;
    if (li === lines.length - 1) stopAt[model.length] = { line: li, x: xs[xs.length - 1]! };
    else if (end <= model.length) stopAt[end] ??= { line: li, x: xs[xs.length - 1]! };
  });
  // hidden characters (dropped spaces) take the next visible stop
  for (let i = model.length; i >= 0; i--) stopAt[i] ??= stopAt[i + 1] ?? { line: 0, x };
  field.stops = stopAt as { line: number; x: number }[];
  return field;
}

function valueField(rect: Rect, pieces: ValueField["pieces"], a: CostAnchor): ValueField {
  return { rect, pieces, empty: { x: a.cx, y: a.cy, h: a.d * 0.8 } };
}

/** The set icon at its printed place. */
export async function drawIcon(ctx: CanvasRenderingContext2D, icons: IconSource | undefined, set: string, shape: "portrait" | "landscape" | "way"): Promise<void> {
  const i = await icons?.at(set, shape);
  if (!i) return;
  const w = (i.h * i.image.width) / i.image.height;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(i.image, i.cx - w / 2, i.cy - i.h / 2, w, i.h);
}

export async function renderCard(
  ctx: CanvasRenderingContext2D,
  doc: CardDoc,
  res: Resources,
  art?: CanvasImageSource & { width: number; height: number },
): Promise<RenderInfo> {
  const L = layoutOf(doc, res);
  const R = PORTRAIT_REGIONS;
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
  // Travellers carry an arrow under the text; the Heirloom scroll lies over the box
  const arrow = doc.types.includes("Traveller") ? res.overlays?.traveller : undefined;
  if (arrow) ctx.drawImage(arrow.image, arrow.x, arrow.y);
  const scroll = doc.heirloom ? res.overlays?.heirloom : undefined;
  if (scroll) ctx.drawImage(scroll.image, scroll.x, scroll.y);

  // Treasure values in the title banner's corners; the title keeps clear of them
  const left = doc.corners?.left ?? [];
  const right = doc.corners?.right ?? [];
  const leftBoxes = drawValueRow(ctx, left, L.cornerLeft, res.symbols, "left");
  const rightBoxes = drawValueRow(ctx, right, L.cornerRight, res.symbols, "right");

  // title and type line: Trajan, lowercase renders as small caps; white on Night's dark banners
  // (Monastery, Night Watchman), black otherwise (Night-Duration cards keep orange banners)
  const ink = colors.banner1 === "night" ? "#fff" : "#000";
  ctx.fillStyle = ink;
  const trajan = (s: number) => `700 ${s}px "${FONTS.trajan}"`;
  const titleSpec = left.length || right.length ? { ...L.title, maxWidth: Math.min(L.title.maxWidth, TITLE_WIDTH_WITH_CORNERS) } : L.title;
  const titleSize = fitText(ctx, doc.title, titleSpec, trajan, "center");
  const title = { ...lineField(ctx, R.title, doc.title, titleSpec.x, titleSpec.baseline, titleSize, "center"), light: ink === "#fff" };

  const setStyle = doc.icon ? SET_STYLE[doc.icon] : undefined;

  // cost, then the type line centered in the room the cost leaves (Fortune's coin + debt)
  const costBoxes = drawValueRow(ctx, doc.costRow ?? costPieces(doc.cost), L.cost, res.symbols);
  const costRight = Math.max(COIN_RIGHT, ...costBoxes.map((b) => b.x1));
  const push = costRight - COIN_RIGHT;
  const typeSpec: TextSpec = { ...L.type, x: L.type.x + 0.42 * push, maxWidth: L.type.maxWidth - push };
  ctx.fillStyle = ink;
  const costRect = { ...R.cost, x1: Math.max(R.cost.x1, costRight + 8) };
  const types = drawTypeLine(ctx, doc.typeLine ?? doc.types.join(SEP), typeSpec, { x0: costRect.x1, y0: R.cost.y0, x1: R.typesRight, y1: R.cost.y1 }, setStyle?.typeX);
  types.light = ink === "#fff";

  if (doc.icon) await drawIcon(ctx, res.icons, doc.icon, "portrait");

  // Heirloom scroll: italic Times
  const hs = L.heirloom;
  const italic = (s: number) => `italic 400 ${s}px "${FONTS.times}"`;
  ctx.fillStyle = "#000";
  const hsize = fitText(ctx, doc.heirloom ?? "", hs, italic, "center");
  const heirloom = lineField(ctx, doc.heirloom ? R.heirloom : R.heirloomEmpty, doc.heirloom ?? "", hs.x, hs.baseline, hsize, "center");

  // text box: white text on Night cards
  const textStyle = { ...withSetSymbols(DEFAULT_TEXT_STYLE, setStyle), ...setStyle?.portrait, ...(doc.heirloom ? HEIRLOOM_TEXT : {}), ...doc.textStyle };
  const blocks = doc.blocks ?? (doc.text?.trim() ? parseMarkup(doc.text) : []);
  const layout = blocks.length ? layoutText(blocks, canvasMeasurer(ctx), textStyle) : null;
  if (layout) paintText(ctx, layout, res.symbols, colors.night ? "#fff" : "#000");

  // credits: white Times in the black margin
  ctx.fillStyle = "#fff";
  const times = (s: number) => `400 ${s}px "${FONTS.times}"`;
  const leftText = doc.creditLeft ?? (doc.illustrator ? `Illustration: ${doc.illustrator}` : "");
  const lsize = fitText(ctx, leftText, L.creditLeft, times, "left");
  const creditLeft = lineField(ctx, R.creditLeft, leftText, L.creditLeft.x, L.creditLeft.baseline, lsize, "left");
  const credit = doc.credit ?? `© ${doc.year ?? new Date().getFullYear()} Rio Grande Games`;
  const rsize = fitText(ctx, credit, L.creditRight, times, "right");
  const creditRight = lineField(ctx, R.creditRight, credit, L.creditRight.x, L.creditRight.baseline, rsize, "right");

  ctx.restore();
  const half = textStyle.maxWidth / 2;
  return {
    width: CARD_W,
    height: CARD_H,
    title,
    types,
    creditLeft,
    creditRight,
    cost: valueField(costRect, costBoxes, L.cost),
    cornerLeft: valueField(R.cornerLeft, leftBoxes, L.cornerLeft),
    cornerRight: valueField(R.cornerRight, rightBoxes, L.cornerRight),
    heirloom,
    text: {
      rect: { x0: textStyle.centerX - half - 10, y0: textStyle.top - 8, x1: textStyle.centerX + half + 10, y1: textStyle.bottom + 10 },
      layout,
      style: textStyle,
    },
    art: R.art,
  };
}

export type { ColorName };
