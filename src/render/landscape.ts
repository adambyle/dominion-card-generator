// Landscape cards (2016 × 1260): Events, Landmarks, Projects, Ways, Allies, Traits, Prophecies,
// States, Artifacts, Boons, Hexes. One color per type, like the real cards (user decision), so
// each type has its own finished plate (assets/landscape/<type>.jpg, built by
// tools/extract/landscape_fill.py) drawn over the art through a shared opacity mask.
//
// Geometry measured on scans (Alms, Aqueduct, Way of the Frog, Cheap, …):
//   title plate x 579–1416, y 42–131: title Trajan ≈ 100 px (Ways: 63 px), shrunk to fit ≈ 790 px,
//   letters centered on y ≈ 86.5; corner ribbon x 1646–1949, y 57–360 (type name ≈ 76 px at 45°);
//   Trait panels: the name at ≈ 97 px, centered on y ≈ 645
//   text box x 80–1929, y 895–1189 (Traits: x 155–1873, y 909–1189, side panels at x 33–135 and
//   1892–1993, y 214–1075); cost coin like the portrait one, centered (136, 140)
//   credits: bold Times on the bar below the box, baseline ≈ 1218, x 112 … 1906

import { DEFAULT_TEXT_STYLE, layoutText, type TextBoxStyle } from "../text/layout";
import { parseMarkup, type Block } from "../text/markup";
import { canvasMeasurer, paintText, type SymbolImages } from "../text/paint";
import { costPieces, drawValueRow, type Cost, type CostAnchor, type ValuePiece } from "./cost";
import { drawIcon, type IconSource } from "./card";
import { SET_STYLE, withSetSymbols } from "./sets";
import { FONTS } from "./fonts";
import { lineField, drawLine, lineWidth, type LineField, type RenderInfo } from "./info";

export const LANDSCAPE_W = 2016;
export const LANDSCAPE_H = 1260;

export const LANDSCAPE_TYPES = [
  "event", "landmark", "project", "way", "ally", "trait", "prophecy", "state", "artifact", "boon", "hex",
] as const;
export type LandscapeType = (typeof LANDSCAPE_TYPES)[number];

const TYPE_OF: Record<string, LandscapeType> = Object.fromEntries(
  LANDSCAPE_TYPES.map((t) => [t[0]!.toUpperCase() + t.slice(1), t]),
);

/** The landscape type of a type list (first landscape type found), or null for portrait cards. */
export function landscapeType(types: readonly string[]): LandscapeType | null {
  for (const t of types) if (TYPE_OF[t]) return TYPE_OF[t]!;
  return null;
}

interface RibbonWord { size: number; stretch: number; along: number; base: number }

/**
 * Every type's ribbon word is set by hand on the real cards, and is the same on all cards of the
 * type in every set. Fitted to the scans with the ribbon turned level.
 */
const RIBBON_WORD: Record<Exclude<LandscapeType, "trait">, RibbonWord> = {
  event: { size: 66.8, stretch: 1.255, along: 9.2, base: 24.6 },
  way: { size: 67.8, stretch: 0.974, along: 7.5, base: 24 },
  ally: { size: 67.6, stretch: 1.256, along: 1.5, base: 28 },
  landmark: { size: 41, stretch: 1.214, along: 8.2, base: 13.5 },
  project: { size: 45, stretch: 1.314, along: 4.6, base: 17 },
  prophecy: { size: 41.2, stretch: 1.227, along: 9.6, base: 17.9 },
  boon: { size: 67.3, stretch: 1.26, along: 7.1, base: 24.8 },
  hex: { size: 66.8, stretch: 1.246, along: 2.8, base: 19.8 },
  state: { size: 67.2, stretch: 1.313, along: 9.5, base: 23.3 },
  artifact: { size: 48.2, stretch: 1.234, along: 5.4, base: 15.7 },
};

export interface LandscapeLayout {
  /** Title: Trajan, letters centered on y = cy. */
  title: { size: number; stretch: number; x: number; cy: number; maxWidth: number };
  /** Type name on the corner ribbon: letters `stretch` times as wide as Trajan's, centered `along`
   *  px down the ribbon from (cx, cy), with the baseline `base` px below its center line. */
  ribbon: { cx: number; cy: number; angle: number; maxWidth: number } & RibbonWord;
  traitPanel: { size: number; stretch: number; left: number; right: number; cy: number; maxWidth: number };
  cost: CostAnchor;
  credits: { size: number; left: number; right: number; baseline: number; maxWidth: number };
  art: { x0: number; y0: number; x1: number; y1: number };
}

export const LANDSCAPE_LAYOUT: LandscapeLayout = {
  title: { size: 100, stretch: 1, x: 1005, cy: 86.5, maxWidth: 790 },
  ribbon: { cx: 1830, cy: 168, angle: Math.PI / 4, maxWidth: 300, ...RIBBON_WORD.event },
  traitPanel: { size: 97, stretch: 1.03, left: 85, right: 1943, cy: 648.5, maxWidth: 800 },
  cost: { cx: 136, cy: 140, d: 141, numberSize: 148.5 },
  credits: { size: 44, left: 112, right: 1906, baseline: 1218, maxWidth: 820 },
  art: { x0: 80, y0: 140, x1: 1935, y1: 896 },
};

/** Text-box area per layout (the trait box is narrower). */
export function landscapeStyleFor(t: LandscapeType): Partial<TextBoxStyle> {
  const trait = t === "trait";
  return {
    centerX: trait ? 1014 : 1004,
    maxWidth: trait ? 1640 : 1760,
    top: trait ? 925 : 912,
    bottom: 1172,
    centerY: trait ? 1046 : 1043,
    // the wide, short box: real landscapes mostly fill the first line (Alms, Lost in the Woods,
    // Deluded) rather than balancing the lines
    lastLineWeight: 0,
    // measured on Miserable / Twice Miserable
    bigVp: { ...DEFAULT_TEXT_STYLE.bigVp, dx: 2 },
    // Ways print their coins smaller
    ...(t === "way" ? { coin: { ...DEFAULT_TEXT_STYLE.coin, inline: 87, vanilla: 87 } } : {}),
  };
}

export interface LandscapeDoc {
  title: string;
  types: string[];
  /** Ribbon text (default: the landscape type, e.g. "Event"). */
  typeLine?: string;
  /** Overrides the plate color (default: from the types). */
  color?: LandscapeType;
  cost: Cost;
  /** The cost as a row of pieces (editor); overrides `cost`. */
  costRow?: ValuePiece[];
  text?: string;
  /** Text-box blocks (editor); override `text`. */
  blocks?: Block[];
  textStyle?: Partial<TextBoxStyle>;
  illustrator?: string;
  /** Left-hand credit as printed (editor); overrides "Illustration: <illustrator>". */
  creditLeft?: string;
  credit?: string;
  year?: number;
  /** Set icon (a key of assets/icons/icons.json). */
  icon?: string;
  /** Fine control over landscape positions and sizes (portrait cards use `overrides`). */
  landscape?: Partial<LandscapeLayout>;
}

export interface LandscapeResources {
  /** Finished plate per type, with the art window transparent. */
  plate(t: LandscapeType): Promise<ImageBitmap>;
  symbols: SymbolImages & { coin: ImageBitmap };
  icons?: IconSource;
}

/** The size at which `text` fits `maxWidth` (never larger than `size`). */
function fitSize(ctx: CanvasRenderingContext2D, text: string, size: number, maxWidth: number, font: (s: number) => string): number {
  ctx.font = font(size);
  const w = lineWidth(ctx, text);
  return w > maxWidth ? (size * maxWidth) / w : size;
}

/** Hover / click regions of the editable parts. */
const REGIONS = {
  titlePlate: { x0: 579, y0: 40, x1: 1416, y1: 134 },
  traitPanel: { x0: 33, y0: 214, x1: 135, y1: 1075 },
  ribbon: { x0: 1680, y0: 46, x1: 1962, y1: 330 },
  cost: { x0: 66, y0: 70, x1: 206, y1: 210 },
  creditLeft: { x0: 100, y0: 1186, x1: 1000, y1: 1244 },
  creditRight: { x0: 1010, y0: 1186, x1: 1916, y1: 1244 },
};

/** Types with a title size of their own, whatever the set (medians over all their scans). */
const TYPE_TITLE: Partial<Record<LandscapeType, Partial<LandscapeLayout["title"]>>> = {
  way: { size: 63 },
  prophecy: { size: 91.5, cy: 87, maxWidth: 770 },
  state: { size: 83.9, cy: 84.3 },
  boon: { size: 84.8, cy: 85.1 },
};

export async function renderLandscape(
  ctx: CanvasRenderingContext2D,
  doc: LandscapeDoc,
  res: LandscapeResources,
  art?: CanvasImageSource & { width: number; height: number },
): Promise<RenderInfo> {
  const t = doc.color ?? landscapeType(doc.types) ?? "event";
  const o = doc.landscape ?? {};
  const setStyle = doc.icon ? SET_STYLE[doc.icon] : undefined;
  const L: LandscapeLayout = {
    title: { ...LANDSCAPE_LAYOUT.title, ...(t === "trait" ? {} : setStyle?.landscapeTitle), ...TYPE_TITLE[t], ...o.title },
    ribbon: { ...LANDSCAPE_LAYOUT.ribbon, ...(t === "trait" ? {} : RIBBON_WORD[t]), ...o.ribbon },
    traitPanel: { ...LANDSCAPE_LAYOUT.traitPanel, ...o.traitPanel },
    cost: { ...LANDSCAPE_LAYOUT.cost, ...o.cost },
    credits: { ...LANDSCAPE_LAYOUT.credits, ...o.credits },
    art: { ...LANDSCAPE_LAYOUT.art, ...o.art },
  };
  const plate = await res.plate(t);

  ctx.save();
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, LANDSCAPE_W, LANDSCAPE_H);
  if (art) {
    const a = L.art;
    const ww = a.x1 - a.x0, wh = a.y1 - a.y0;
    const s = Math.max(ww / art.width, wh / art.height);
    ctx.drawImage(art, a.x0 + (ww - art.width * s) / 2, a.y0 + (wh - art.height * s) / 2, art.width * s, art.height * s);
  }
  ctx.drawImage(plate, 0, 0);

  const trajan = (s: number) => `700 ${s}px "${FONTS.trajan}"`;
  // Allies print theirs in full capitals
  const typeLine = doc.typeLine ?? t[0]!.toUpperCase() + t.slice(1);
  const typeName = t === "ally" ? typeLine.toUpperCase() : typeLine;
  ctx.fillStyle = "#000";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";

  // title plate: the card name (Traits: the word "Trait"; the name goes on the side panels)
  // the letters are centered vertically on the plate (cap height 0.78 em), so a title shrunk to
  // fit stays centered; Ways use a smaller title on every card
  const plateText = t === "trait" ? typeName : doc.title;
  const titleSize = fitSize(ctx, plateText, L.title.size, L.title.maxWidth / L.title.stretch, trajan);
  const titleBase = L.title.cy + 0.39 * titleSize;
  ctx.font = trajan(titleSize);
  ctx.save();
  ctx.translate(L.title.x, titleBase);
  ctx.scale(L.title.stretch, 1);
  drawLine(ctx, plateText, 0, 0, "center");
  ctx.restore();
  const plateField = lineField(ctx, REGIONS.titlePlate, plateText, L.title.x, titleBase, titleSize, "center", 0, L.title.stretch);

  let title: LineField = plateField;
  let types: LineField;
  if (t === "trait") {
    const p = L.traitPanel;
    for (const [x, angle] of [[p.left, Math.PI / 2], [p.right, -Math.PI / 2]] as const) {
      ctx.save();
      ctx.translate(x, p.cy);
      ctx.rotate(angle);
      const size = fitSize(ctx, doc.title, p.size, p.maxWidth / p.stretch, trajan);
      ctx.font = trajan(size);
      ctx.scale(p.stretch, 1);
      drawLine(ctx, doc.title, 0, 0.39 * size, "center");
      ctx.restore();
      if (x === p.left) {
        // the baseline origin: (x, cy) moved 0.39 em along the rotated y axis
        ctx.font = trajan(size);
        const ox = x - Math.sin(angle) * 0.39 * size, oy = p.cy + Math.cos(angle) * 0.39 * size;
        title = lineField(ctx, REGIONS.traitPanel, doc.title, ox, oy, size, "center", angle, p.stretch);
      }
    }
    types = plateField;
  } else {
    // corner ribbon: the type, reading down at 45°
    const r = L.ribbon;
    const size = fitSize(ctx, typeName, r.size, r.maxWidth / r.stretch, trajan);
    const cos = Math.cos(r.angle), sin = Math.sin(r.angle);
    const ox = r.cx + r.along * cos - r.base * sin, oy = r.cy + r.along * sin + r.base * cos;
    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate(r.angle);
    ctx.scale(r.stretch, 1);
    ctx.font = trajan(size);
    ctx.fillText(typeName, 0, 0);
    ctx.restore();
    ctx.font = trajan(size);
    types = lineField(ctx, REGIONS.ribbon, typeName, ox, oy, size, "center", r.angle, r.stretch);
  }

  if (doc.icon) await drawIcon(ctx, res.icons, doc.icon, t === "way" ? "way" : "landscape");

  const costBoxes = drawValueRow(ctx, doc.costRow ?? costPieces(doc.cost), L.cost, res.symbols);

  const textStyle = { ...withSetSymbols({ ...DEFAULT_TEXT_STYLE, ...landscapeStyleFor(t) }, setStyle), ...setStyle?.landscape, ...doc.textStyle };
  const blocks = doc.blocks ?? (doc.text?.trim() ? parseMarkup(doc.text) : []);
  const layout = blocks.length ? layoutText(blocks, canvasMeasurer(ctx), textStyle) : null;
  if (layout) paintText(ctx, layout, res.symbols, "#000");

  // credits: bold Times on the bar under the box (white on the dark Prophecy bar)
  const c = L.credits;
  ctx.fillStyle = t === "prophecy" ? "#fff" : "#000";
  const times = (s: number) => `700 ${s}px "${FONTS.times}"`;
  const leftText = doc.creditLeft ?? (doc.illustrator ? `Illustration: ${doc.illustrator}` : "");
  ctx.textAlign = "left";
  const ls = fitSize(ctx, leftText, c.size, c.maxWidth, times);
  ctx.font = times(ls);
  drawLine(ctx, leftText, c.left, c.baseline, "left");
  const creditLeft = lineField(ctx, REGIONS.creditLeft, leftText, c.left, c.baseline, ls, "left");
  const credit = doc.credit ?? `© ${doc.year ?? new Date().getFullYear()} Rio Grande Games`;
  ctx.textAlign = "right";
  const rs = fitSize(ctx, credit, c.size, c.maxWidth, times);
  ctx.font = times(rs);
  drawLine(ctx, credit, c.right, c.baseline, "right");
  const creditRight = lineField(ctx, REGIONS.creditRight, credit, c.right, c.baseline, rs, "right");
  ctx.restore();

  const half = textStyle.maxWidth / 2;
  const costRight = Math.max(REGIONS.cost.x1, ...costBoxes.map((b) => b.x1 + 8));
  return {
    width: LANDSCAPE_W,
    height: LANDSCAPE_H,
    title,
    types,
    creditLeft,
    creditRight,
    cost: { rect: { ...REGIONS.cost, x1: costRight }, pieces: costBoxes, empty: { x: L.cost.cx, y: L.cost.cy, h: L.cost.d * 0.8 } },
    text: {
      rect: { x0: textStyle.centerX - half - 10, y0: textStyle.top - 8, x1: textStyle.centerX + half + 10, y1: textStyle.bottom + 10 },
      layout,
      style: textStyle,
    },
    art: { x0: L.art.x0 + 4, y0: L.art.y0 + 4, x1: L.art.x1 - 4, y1: L.art.y1 - 4 },
  };
}
