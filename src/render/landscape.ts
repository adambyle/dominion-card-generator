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

import { layoutText, type TextBoxStyle, type TextLayout } from "../text/layout";
import { parseMarkup } from "../text/markup";
import { canvasMeasurer, paintText, type SymbolImages } from "../text/paint";
import { drawCost, type Cost, type CostAnchor } from "./cost";
import { FONTS } from "./fonts";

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
  text?: string;
  textStyle?: Partial<TextBoxStyle>;
  illustrator?: string;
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

function fit(ctx: CanvasRenderingContext2D, text: string, size: number, maxWidth: number, font: (s: number) => string): void {
  ctx.font = font(fitSize(ctx, text, size, maxWidth, font));
}

/** The size at which `text` fits `maxWidth` (never larger than `size`). */
function fitSize(ctx: CanvasRenderingContext2D, text: string, size: number, maxWidth: number, font: (s: number) => string): number {
  ctx.font = font(size);
  const w = ctx.measureText(text).width;
  return w > maxWidth ? (size * maxWidth) / w : size;
}

/** Every Way ("Way of the …") is set at this smaller title size (measured on 6 Ways). */
const WAY_TITLE_SIZE = 63;

export async function renderLandscape(
  ctx: CanvasRenderingContext2D,
  doc: LandscapeDoc,
  res: LandscapeResources,
  art?: CanvasImageSource & { width: number; height: number },
): Promise<TextLayout | null> {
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
  const title = t === "trait" ? typeName : doc.title;
  const titleSize = fitSize(ctx, title, t === "way" && !o.title?.size ? WAY_TITLE_SIZE : L.title.size, L.title.maxWidth, trajan);
  ctx.font = trajan(titleSize);
  ctx.fillText(title, L.title.x, L.title.cy + 0.39 * titleSize);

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
    }
  } else {
    // corner ribbon: the type, reading down at 45°
    const r = L.ribbon;
    ctx.save();
    ctx.translate(r.cx, r.cy);
    ctx.rotate(r.angle);
    fit(ctx, typeName, r.size, r.maxWidth, trajan);
    ctx.fillText(typeName, 0, 0.2 * r.size);
    ctx.restore();
  }

  drawCost(ctx, doc.cost, L.cost, res.symbols);

  let text: TextLayout | null = null;
  if (doc.text?.trim()) {
    text = layoutText(parseMarkup(doc.text), canvasMeasurer(ctx), { ...landscapeStyleFor(t), ...doc.textStyle });
    paintText(ctx, text, res.symbols, "#000");
  }

  // credits: bold Times on the bar under the box (white on the dark Prophecy bar)
  const c = L.credits;
  ctx.fillStyle = t === "prophecy" ? "#fff" : "#000";
  const times = (s: number) => `700 ${s}px "${FONTS.times}"`;
  if (doc.illustrator) {
    ctx.textAlign = "left";
    fit(ctx, `Illustration: ${doc.illustrator}`, c.size, c.maxWidth, times);
    ctx.fillText(`Illustration: ${doc.illustrator}`, c.left, c.baseline);
  }
  const credit = doc.credit ?? `© ${doc.year ?? new Date().getFullYear()} Rio Grande Games`;
  if (credit) {
    ctx.textAlign = "right";
    fit(ctx, credit, c.size, c.maxWidth, times);
    ctx.fillText(credit, c.right, c.baseline);
  }
  ctx.restore();
  return text;
}
