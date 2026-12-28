// Portrait card renderer: art → frame → title, Treasure corner values, type line, cost, text box,
// credits. All coordinates are in proof space (1260 × 2016, the wiki scan size); constants were
// measured on 2nd-edition scans (docs/card-formatting.md); `CardDoc.layout` holds what the user changed.
// Returns where everything went (RenderInfo), which the editor uses for hit testing and the caret.

import { drawScaled } from "./scale";
import { layoutText, DEFAULT_TEXT_STYLE, type TextBoxStyle } from "../text/layout";
import { parseMarkup, type Block } from "../text/markup";
import { canvasMeasurer, paintText, type SymbolImages, type SymbolSizes } from "../text/paint";
import { resolveColors, type CardColors, type ColorName } from "./colors";
import { bannerInk, boxInk, frameKey, type Ink, type Looks } from "./recolor";
import { bitmapOf } from "./bitmap";
import { costPieces, drawValueRow, PORTRAIT_COST, type Cost, type CostAnchor, type ValuePiece } from "./cost";
import { SET_STYLE, withCardText, withSetSymbols } from "./sets";
import { FONTS } from "./fonts";
import { CARD_H, CARD_W, type BoxStyle, type PlateCompositor } from "./plates";
import { prefixStops, type LineField, type PartInfo, type Rect, type RenderInfo, type ValueField } from "./info";
import { asPart, boxOf, lineSize, MIDDLE, partRect, placeArt, textField, withBox, type ArtPlacement, type PartLayout, type Tweak } from "./tweak";

export interface CardDoc {
  title: string;
  types: string[];
  /** The type line as typed (default: types joined with " - "); separators are " - ". */
  typeLine?: string;
  cost: Cost;
  /** The cost as a row of pieces (editor); overrides `cost`. */
  costRow?: ValuePiece[];
  /** Several symbols of a cost or corner value stand level (default: as printed). */
  level?: boolean;
  /** How large the own symbols are, compared to a coin. */
  symbolSizes?: SymbolSizes;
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
  /** Text on the yellow Heirloom banner at the bottom of the text box ("Heirloom: Goat"); absent = no banner. */
  heirloom?: string;
  /** Which banner that is: Nocturne's yellow one, or Arcana's purple one that names a Learning card's Study. */
  scroll?: ScrollKind;
  /** The Traveller arrow under the text; absent = when the types include Traveller. */
  arrow?: boolean;
  /** Set icon (a key of assets/icons/icons.json). */
  icon?: string;
  /** Follow this set's printed sizes (real cards; a key of SET_STYLE). */
  printing?: string;
  colors?: Partial<CardColors>;
  /** The user's own colors it uses, by key. */
  looks?: Looks;
  boxStyle?: BoxStyle;
  /** Lettering of the title and types, and of the rules text (default: by the colors). */
  titleInk?: Ink;
  textInk?: Ink;
  art?: ArtPlacement;
  /** Sizes and places set by hand. */
  layout?: PartLayout;
}

export type ScrollKind = "heirloom" | "study";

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

/** Arcana's banner is wider and starts higher. */
const STUDY_TEXT: Partial<TextBoxStyle> = { bottom: 1650, centerY: 1375 };
const STUDY_LINE: TextSpec = { size: 82.4, x: 635, baseline: 1755, maxWidth: 980 };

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
};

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
  compositor: PlateCompositor;
  symbols: SymbolImages & { coin: ImageBitmap };
  overlays?: { heirloom: Overlay; study: Overlay; traveller: Overlay };
  icons?: IconSource;
}

const frameCache = new Map<string, ImageBitmap>();
/** Frames kept, of 10 MB each: tuning a color makes many. */
export const frames = { most: 24 };

/** The tinted frame for a color scheme, composited once and cached as a bitmap. */
export async function frameFor(res: Resources, colors: CardColors, boxStyle?: BoxStyle, looks?: Looks): Promise<ImageBitmap> {
  // own colors by what they look like, so a change of theirs makes a new frame
  const names = [colors.banner1, colors.banner2, colors.box1, colors.box2];
  const own = names.map((c) => (c && looks?.[c] ? frameKey(looks[c]) : c));
  const key = JSON.stringify([own, colors.night, boxStyle ?? null, colors.box?.color ?? null]);
  let bmp = frameCache.get(key);
  if (!bmp) {
    const px = await res.compositor.compose(colors, { boxStyle, looks });
    bmp = bitmapOf(new Uint8ClampedArray(px), CARD_W, CARD_H);
    if (frameCache.size >= frames.most) frameCache.delete(frameCache.keys().next().value!);
    frameCache.set(key, bmp);
  }
  return bmp;
}

export function cardColors(doc: CardDoc): CardColors {
  return { ...resolveColors(doc.types), ...doc.colors };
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

export function drawTypeLine(ctx: CanvasRenderingContext2D, model: string, spec: TextSpec, rect: Rect, singleX = SINGLE_TYPE_X, t?: Tweak): LineField {
  const trajan = (s: number) => `700 ${s}px "${FONTS.trajan}"`;
  const typeCount = model.split(SEP).filter((t) => t.trim()).length;
  const wrap = typeCount >= 4;
  const size0 = wrap ? TWO_LINE_TYPES.size : spec.size;
  ctx.font = trajan(size0);
  const widest = (lines: { text: string }[]) => Math.max(...lines.map((l) => ctx.measureText(l.text).width));
  const lines = typeLineDisplay(model, false, wrap);
  const w = widest(lines);
  const fit = lineSize(size0, spec.maxWidth, w, t);
  const { size, auto } = fit;
  ctx.font = trajan(size);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  // smaller lines stay centered on the banner; wide ones make room for the set icon
  const two = TWO_LINE_TYPES.baselines.map((b) => b + spec.baseline - DEFAULT_LAYOUT.type.baseline), mid = (two[0]! + two[1]!) / 2 - MIDDLE * auto;
  const dy = t?.dy ?? 0;
  const baselines = wrap ? two.map((b) => mid + (b - mid) * (size / auto) + dy) : [spec.baseline - 0.31 * (size0 - size) + dy];
  const right = (w * size) / size0 / 2;
  const x = (t?.dx ?? 0) + (typeCount <= 1 && Math.abs(spec.x - DEFAULT_LAYOUT.type.x) < 3 ? singleX : Math.min(spec.x, Math.max(TYPES_RIGHT, spec.x) - right));
  const part: PartInfo = { ...fit, x, y: (baselines[0]! + baselines[baselines.length - 1]!) / 2 - MIDDLE * size, align: "center" };
  const field: LineField = { rect, lines: [], stops: [], part };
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
  return asPart(field, t, part);
}

/** A value row's anchor with the row's own size and place. */
export function ownAnchor(a: CostAnchor, t: Tweak | undefined): CostAnchor {
  if (!t) return a;
  const d = t.size ?? a.d;
  return { cx: a.cx + (t.dx ?? 0), cy: a.cy + (t.dy ?? 0), d, numberSize: (a.numberSize * d) / a.d };
}

/** A drawn value row for the editor; `a` is its anchor in effect. */
export function valueField(rect: Rect, pieces: ValueField["pieces"], a: CostAnchor, auto: CostAnchor, t: Tweak | undefined): ValueField {
  const part: PartInfo = { size: a.d, auto: auto.d, x: a.cx, y: a.cy };
  const ink = pieces.length
    ? { x0: Math.min(...pieces.map((b) => b.x0)), y0: Math.min(...pieces.map((b) => b.y0)), x1: Math.max(...pieces.map((b) => b.x1)), y1: Math.max(...pieces.map((b) => b.y1)) }
    : null;
  let r = partRect(rect, t, part, ink);
  // symbols moved by themselves can be anywhere
  if (ink && pieces.some((b) => b.dx || b.dy)) r = { x0: Math.min(r.x0, ink.x0 - 8), y0: Math.min(r.y0, ink.y0 - 8), x1: Math.max(r.x1, ink.x1 + 8), y1: Math.max(r.y1, ink.y1 + 8) };
  return { rect: r, part, pieces, empty: { x: a.cx, y: a.cy, h: a.d * 0.8 } };
}

const whites = new WeakMap<ImageBitmap, HTMLCanvasElement>();
/** The icon's dark parts in white, the rest left out (Studies). */
function whiteIcon(image: ImageBitmap): HTMLCanvasElement {
  let c = whites.get(image);
  if (!c) {
    c = document.createElement("canvas");
    c.width = image.width;
    c.height = image.height;
    const g = c.getContext("2d")!;
    g.drawImage(image, 0, 0);
    const px = g.getImageData(0, 0, c.width, c.height), d = px.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i + 3] = (d[i + 3]! * (255 - (0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!))) / 255;
      d[i] = d[i + 1] = d[i + 2] = 255;
    }
    g.putImageData(px, 0, 0);
    whites.set(image, c);
  }
  return c;
}

/** Draws the set icon at its printed place, or its own. */
export async function drawIcon(ctx: CanvasRenderingContext2D, icons: IconSource | undefined, set: string, shape: "portrait" | "landscape" | "way", t?: Tweak, white = false): Promise<RenderInfo["icon"]> {
  const i = await icons?.at(set, shape);
  if (!i) return undefined;
  const h = t?.size ?? i.h, x = i.cx + (t?.dx ?? 0), y = i.cy + (t?.dy ?? 0);
  const w = (h * i.image.width) / i.image.height;
  drawScaled(ctx, white ? whiteIcon(i.image) : i.image, x - w / 2, y - h / 2, w, h);
  return { rect: { x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2 }, part: { size: h, auto: i.h, x, y } };
}

export async function renderCard(
  ctx: CanvasRenderingContext2D,
  doc: CardDoc,
  res: Resources,
  art?: CanvasImageSource & { width: number; height: number },
): Promise<RenderInfo> {
  const L = DEFAULT_LAYOUT;
  const T = doc.layout?.parts ?? {};
  const R = PORTRAIT_REGIONS;
  const colors = cardColors(doc);
  const frame = await frameFor(res, colors, doc.boxStyle, doc.looks);

  ctx.save();
  ctx.clearRect(0, 0, CARD_W, CARD_H);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  // art, covering the art window
  const picture = art && { window: L.art, rect: placeArt(art, L.art, doc.art) };
  if (art && picture) {
    const { x0, y0, x1, y1 } = picture.rect;
    drawScaled(ctx, art, x0, y0, x1 - x0, y1 - y0);
  }

  ctx.drawImage(frame, 0, 0);
  // Travellers (or any card, by hand) carry an arrow under the text; the Heirloom scroll lies over the box
  const arrow = (doc.arrow ?? doc.types.includes("Traveller")) ? res.overlays?.traveller : undefined;
  if (arrow) ctx.drawImage(arrow.image, arrow.x, arrow.y);
  const study = doc.scroll === "study";
  const scroll = doc.heirloom !== undefined ? res.overlays?.[study ? "study" : "heirloom"] : undefined;
  if (scroll) ctx.drawImage(scroll.image, scroll.x, scroll.y);

  // Treasure values in the title banner's corners; the title keeps clear of them
  const left = doc.corners?.left ?? [];
  const right = doc.corners?.right ?? [];
  const leftAt = ownAnchor(L.cornerLeft, T.cornerLeft), rightAt = ownAnchor(L.cornerRight, T.cornerRight);
  const leftBoxes = drawValueRow(ctx, left, leftAt, res.symbols, "left", doc.level, doc.symbolSizes);
  const rightBoxes = drawValueRow(ctx, right, rightAt, res.symbols, "right", doc.level, doc.symbolSizes);

  // title and type line: Trajan, lowercase renders as small caps; white on Night's dark banners
  // (Monastery, Night Watchman), black otherwise (Night-Duration cards keep orange banners)
  const look1 = doc.looks?.[colors.banner1], boxLook = doc.looks?.[colors.box1];
  const ink = (doc.titleInk ? doc.titleInk === "white" : look1 ? bannerInk(look1) === "white" : colors.banner1 === "night") ? "#fff" : "#000";
  ctx.fillStyle = ink;
  const trajan = (s: number) => `700 ${s}px "${FONTS.trajan}"`;
  const titleSpec = left.length || right.length ? { ...L.title, maxWidth: Math.min(L.title.maxWidth, TITLE_WIDTH_WITH_CORNERS) } : L.title;
  const title = { ...textField(ctx, R.title, doc.title, titleSpec, trajan, "center", T.title), light: ink === "#fff" };

  const setStyle = doc.printing ? SET_STYLE[doc.printing] : undefined;

  // cost, then the type line centered in the room the cost leaves (Fortune's coin + debt)
  const costAt = ownAnchor(L.cost, T.cost);
  const costBoxes = drawValueRow(ctx, doc.costRow ?? costPieces(doc.cost), costAt, res.symbols, "left", doc.level, doc.symbolSizes);
  const costRight = Math.max(COIN_RIGHT, ...costBoxes.map((b) => b.x1 - b.dx - (T.cost?.dx ?? 0)));
  const push = costRight - COIN_RIGHT;
  const typeSpec: TextSpec = { ...L.type, x: L.type.x + 0.42 * push, maxWidth: L.type.maxWidth - push };
  ctx.fillStyle = ink;
  const costRect = { ...R.cost, x1: Math.max(R.cost.x1, costRight + 8) };
  const types = drawTypeLine(ctx, doc.typeLine ?? doc.types.join(SEP), typeSpec, { x0: costRect.x1, y0: R.cost.y0, x1: R.typesRight, y1: R.cost.y1 }, setStyle?.typeX, T.types);
  types.light = ink === "#fff";

  ctx.imageSmoothingQuality = "high"; // for the symbols too, with or without an icon
  const icon = doc.icon ? await drawIcon(ctx, res.icons, doc.icon, "portrait", T.icon) : undefined;

  // Heirloom scroll: italic Times
  const italic = (s: number) => `italic 400 ${s}px "${FONTS.times}"`;
  ctx.fillStyle = study ? "#fff" : "#000";
  const heirloom = doc.heirloom === undefined ? undefined : { ...textField(ctx, R.heirloom, doc.heirloom, study ? STUDY_LINE : L.heirloom, italic, "center", T.heirloom), light: study };

  // text box: white text on Night cards
  const autoStyle = withCardText({ ...withSetSymbols(DEFAULT_TEXT_STYLE, setStyle), ...setStyle?.portrait, ...(doc.heirloom !== undefined ? (study ? STUDY_TEXT : HEIRLOOM_TEXT) : {}) }, doc.textStyle);
  const textStyle = withBox(autoStyle, doc.layout?.box);
  const blocks = doc.blocks ?? (doc.text?.trim() ? parseMarkup(doc.text) : []);
  const layout = blocks.length ? layoutText(blocks, canvasMeasurer(ctx, res.symbols, doc.symbolSizes), textStyle) : null;
  // a second color leaves the middle of the box pale, unless the lettering is set by hand
  const whiteText = doc.textInk ? doc.textInk === "white" : colors.box ? colors.box.ink === "white" : colors.night || (boxLook && (colors.box2 ? boxLook.textInk === "white" : boxInk(boxLook) === "white"));
  if (layout) paintText(ctx, layout, res.symbols, whiteText ? "#fff" : "#000");

  // credits: white Times in the black margin
  ctx.fillStyle = "#fff";
  const times = (s: number) => `400 ${s}px "${FONTS.times}"`;
  const leftText = doc.creditLeft ?? (doc.illustrator ? `Illustration: ${doc.illustrator}` : "");
  const creditLeft = textField(ctx, R.creditLeft, leftText, L.creditLeft, times, "left", T.creditLeft);
  const credit = doc.credit ?? `© ${doc.year ?? new Date().getFullYear()} Rio Grande Games`;
  const creditRight = textField(ctx, R.creditRight, credit, L.creditRight, times, "right", T.creditRight);

  ctx.restore();
  const half = textStyle.maxWidth / 2;
  return {
    width: CARD_W,
    height: CARD_H,
    title,
    types,
    creditLeft,
    creditRight,
    cost: valueField(costRect, costBoxes, costAt, L.cost, T.cost),
    cornerLeft: valueField(R.cornerLeft, leftBoxes, leftAt, L.cornerLeft, T.cornerLeft),
    cornerRight: valueField(R.cornerRight, rightBoxes, rightAt, L.cornerRight, T.cornerRight),
    heirloom,
    icon,
    text: {
      rect: { x0: textStyle.centerX - half - 10, y0: textStyle.top - 8, x1: textStyle.centerX + half + 10, y1: textStyle.bottom + 10 },
      box: boxOf(textStyle),
      autoBox: boxOf(autoStyle),
      layout,
      style: textStyle,
      light: !!whiteText,
    },
    art: R.art,
    picture,
  };
}

export type { ColorName };
