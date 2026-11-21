// Landscape cards (2016 × 1260): Events, Landmarks, Projects, Ways, Allies, Traits, Prophecies,
// States, Artifacts, Boons, Hexes. One color per type, like the real cards (user decision), so
// each type has its own finished plate (assets/landscape/<type>.jpg, built by
// tools/extract/landscape.py) drawn over the art through a shared opacity mask.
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
import { FONTS } from "./fonts";
import { lineField, type LineField, type RenderInfo } from "./info";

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

export interface LandscapeLayout {
  /** Title: Trajan, letters centered on y = cy. */
  title: { size: number; x: number; cy: number; maxWidth: number };
  /** Type name on the corner ribbon; (cx, cy) is the ribbon's center line, the baseline sits 0.2 em below it. */
  ribbon: { size: number; cx: number; cy: number; angle: number; maxWidth: number };
  traitPanel: { size: number; left: number; right: number; cy: number; maxWidth: number };
  cost: CostAnchor;
  credits: { size: number; left: number; right: number; baseline: number; maxWidth: number };
  art: { x0: number; y0: number; x1: number; y1: number };
}

export const LANDSCAPE_LAYOUT: LandscapeLayout = {
  title: { size: 100, x: 1008, cy: 86.5, maxWidth: 790 },
  ribbon: { size: 76, cx: 1830, cy: 168, angle: Math.PI / 4, maxWidth: 300 },
  traitPanel: { size: 97, left: 85, right: 1943, cy: 645, maxWidth: 800 },
  cost: { cx: 136, cy: 140, d: 141, numberSize: 150 },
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
    centerY: trait ? 1046 : 1040,
    // the wide, short box: real landscapes mostly fill the first line (Alms, Lost in the Woods,
    // Deluded) rather than balancing the lines
    lastLineWeight: 0,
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
  /** Fine control over landscape positions and sizes (portrait cards use `overrides`). */
  landscape?: Partial<LandscapeLayout>;
}

export interface LandscapeResources {
  /** Finished plate per type, with the art window transparent. */
  plate(t: LandscapeType): Promise<ImageBitmap>;
  symbols: SymbolImages & { coin: ImageBitmap };
}

/** The size at which `text` fits `maxWidth` (never larger than `size`). */
function fitSize(ctx: CanvasRenderingContext2D, text: string, size: number, maxWidth: number, font: (s: number) => string): number {
  ctx.font = font(size);
  const w = ctx.measureText(text).width;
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

/** Every Way ("Way of the …") is set at this smaller title size (measured on 6 Ways). */
const WAY_TITLE_SIZE = 63;

export async function renderLandscape(
  ctx: CanvasRenderingContext2D,
  doc: LandscapeDoc,
  res: LandscapeResources,
  art?: CanvasImageSource & { width: number; height: number },
): Promise<RenderInfo> {
  const t = doc.color ?? landscapeType(doc.types) ?? "event";
  const o = doc.landscape ?? {};
  const L: LandscapeLayout = {
    title: { ...LANDSCAPE_LAYOUT.title, ...o.title },
    ribbon: { ...LANDSCAPE_LAYOUT.ribbon, ...o.ribbon },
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
  const typeName = doc.typeLine ?? t[0]!.toUpperCase() + t.slice(1);
  ctx.fillStyle = "#000";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";

  // title plate: the card name (Traits: the word "Trait"; the name goes on the side panels)
  // the letters are centered vertically on the plate (cap height 0.78 em), so a title shrunk to
  // fit stays centered; Ways use a smaller title on every card
  const plateText = t === "trait" ? typeName : doc.title;
  const titleSize = fitSize(ctx, plateText, t === "way" && !o.title?.size ? WAY_TITLE_SIZE : L.title.size, L.title.maxWidth, trajan);
  ctx.font = trajan(titleSize);
  ctx.fillText(plateText, L.title.x, L.title.cy + 0.39 * titleSize);
  const plateField = lineField(ctx, REGIONS.titlePlate, plateText, L.title.x, L.title.cy + 0.39 * titleSize, titleSize, "center");

  let title: LineField = plateField;
  let types: LineField;
  if (t === "trait") {
    const p = L.traitPanel;
    for (const [x, angle] of [[p.left, -Math.PI / 2], [p.right, Math.PI / 2]] as const) {
      ctx.save();
      ctx.translate(x, p.cy);
      ctx.rotate(angle);
      const size = fitSize(ctx, doc.title, p.size, p.maxWidth, trajan);
      ctx.font = trajan(size);
      ctx.fillText(doc.title, 0, 0.39 * size);
      ctx.restore();
      if (x === p.left) {
        // the baseline origin: (x, cy) moved 0.39 em along the rotated y axis
        ctx.font = trajan(size);
        const ox = x - Math.sin(angle) * 0.39 * size, oy = p.cy + Math.cos(angle) * 0.39 * size;
        title = lineField(ctx, REGIONS.traitPanel, doc.title, ox, oy, size, "center", angle);
      }
    }
    types = plateField;
  } else {
    // corner ribbon: the type, reading down at 45°
    const r = L.ribbon;
    ctx.save();
    ctx.translate(r.cx, r.cy);
    ctx.rotate(r.angle);
    const size = fitSize(ctx, typeName, r.size, r.maxWidth, trajan);
    ctx.font = trajan(size);
    ctx.fillText(typeName, 0, 0.2 * size);
    ctx.restore();
    ctx.font = trajan(size);
    const ox = r.cx - Math.sin(r.angle) * 0.2 * size, oy = r.cy + Math.cos(r.angle) * 0.2 * size;
    types = lineField(ctx, REGIONS.ribbon, typeName, ox, oy, size, "center", r.angle);
  }

  const costBoxes = drawValueRow(ctx, doc.costRow ?? costPieces(doc.cost), L.cost, res.symbols);

  const textStyle = { ...DEFAULT_TEXT_STYLE, ...landscapeStyleFor(t), ...doc.textStyle };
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
  ctx.fillText(leftText, c.left, c.baseline);
  const creditLeft = lineField(ctx, REGIONS.creditLeft, leftText, c.left, c.baseline, ls, "left");
  const credit = doc.credit ?? `© ${doc.year ?? new Date().getFullYear()} Rio Grande Games`;
  ctx.textAlign = "right";
  const rs = fitSize(ctx, credit, c.size, c.maxWidth, times);
  ctx.font = times(rs);
  ctx.fillText(credit, c.right, c.baseline);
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
