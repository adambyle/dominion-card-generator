// Landscape cards (2016 × 1260): Events, Landmarks, Projects, Ways, Allies, Traits, Prophecies,
// States, Artifacts, Boons, Hexes, Studies. One color per type, like the real cards (user decision), so
// each type has its own finished plate (assets/landscape/<type>.jpg, built by
// tools/extract/landscape_fill.py) drawn over the art through a shared opacity mask.
//
// Geometry measured on scans (Alms, Aqueduct, Way of the Frog, Cheap, …):
//   title plate x 579–1416, y 42–131: title Trajan ≈ 100 px (Ways: 63 px), shrunk to fit ≈ 790 px,
//   letters centered on y ≈ 86.5; corner ribbon x 1646–1949, y 57–360 (type name ≈ 76 px at 45°);
//   Trait panels: the name at ≈ 97 px, centered on y ≈ 645
//   text box x 80–1929, y 895–1189 (Traits: x 155–1873, y 909–1189, side panels at x 33–135 and
//   1892–1993, y 214–1075); cost coin like the portrait one, centered (136, 140)
//   credits: bold Times on the bar below the box, baseline 1223 (≈ 1218 in print; lower by choice), x 112 … 1906

import { drawScaled } from "./scale";
import { DEFAULT_TEXT_STYLE, layoutText, type TextBoxStyle } from "../text/layout";
import { parseMarkup, type Block } from "../text/markup";
import { canvasMeasurer, paintText, type SymbolImages, type SymbolSizes } from "../text/paint";
import { costPieces, drawValueRow, type Cost, type CostAnchor, type ValuePiece } from "./cost";
import { drawIcon, ownAnchor, valueField, type IconSource } from "./card";
import { SET_STYLE, withCardText, withSetSymbols } from "./sets";
import { FONTS } from "./fonts";
import type { ColorName } from "./colors";
import { bannerInk, lightness, rgbOf, wideInk, type ColorLook, type Ink } from "./recolor";
import { lineField, drawLine, lineWidth, type LineField, type RenderInfo } from "./info";
import { asPart, boxOf, lineSize, placeArt, textField, withBox, type ArtPlacement, type PartLayout, type Tweak } from "./tweak";

export const LANDSCAPE_W = 2016;
export const LANDSCAPE_H = 1260;

export const LANDSCAPE_TYPES = [
  "event", "landmark", "project", "way", "ally", "trait", "prophecy", "state", "artifact", "boon", "hex", "study",
] as const;
export type LandscapeType = (typeof LANDSCAPE_TYPES)[number];

/** The user's own pictures are drawn as they are. */
const isOwnIcon = (key: string): boolean => key.startsWith("own:");

const TYPE_OF: Record<string, LandscapeType> = Object.fromEntries(
  LANDSCAPE_TYPES.map((t) => [t[0]!.toUpperCase() + t.slice(1), t]),
);

/** The landscape type of a type list (first landscape type found), or null for portrait cards. */
export function landscapeType(types: readonly string[]): LandscapeType | null {
  for (const t of types) if (TYPE_OF[t]) return TYPE_OF[t]!;
  return null;
}

/** Main colors of the types' plates (title plate, text box, metal where it isn't silver), for frames that
 *  have no plate in that color and for colors that start from one. */
export const LANDSCAPE_LOOKS: Record<LandscapeType, ColorLook> = {
  event: { texture: "action", banner: "#b9bdbd" },
  landmark: { texture: "action", banner: "#7daa79" },
  project: { texture: "action", banner: "#dea9a4", wide: "#dd958f" },
  way: { texture: "action", banner: "#afdbf3", wide: "#94d3ed" },
  ally: { texture: "action", banner: "#c7bda4" },
  trait: { texture: "action", banner: "#b8b1cc" },
  prophecy: { texture: "action", banner: "#32a1b8", wide: "#3ea6bd" },
  state: { texture: "action", banner: "#e7e4e0", metal: "#b67e65" },
  artifact: { texture: "action", banner: "#e0b98d", wide: "#c5966e" },
  boon: { texture: "action", banner: "#e6d065", wide: "#ead365", metal: "#ad8e2c" },
  hex: { texture: "action", banner: "#8671a2" },
  study: { texture: "action", banner: "#7267a1", ink: "white", textInk: "white" },
};

/** The portrait colors, for landscapes that use one. */
export const CARD_LOOKS: Record<ColorName, ColorLook> = Object.fromEntries(Object.entries({
  action: "#e9e6da", treasure: "#f1da8d", victory: "#accb96", curse: "#b193b9", reaction: "#93abcf", duration: "#dead69",
  reserve: "#ceb380", ruins: "#845c38", shelter: "#e47c69", night: "#4d4d4e",
}).map(([c, banner]) => [c, { texture: c, banner }])) as Record<ColorName, ColorLook>;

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
  study: { size: 53.5, stretch: 1.217, along: 5, base: 19 },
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
  credits: { size: 44, left: 112, right: 1906, baseline: 1223, maxWidth: 820 },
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
  /** The frame, for types that have none of their own. */
  frame?: LandscapeType;
  /** Colors the frame like another type, or in an own color (default: as the type is). */
  tint?: LandscapeType | ColorLook;
  /** Lettering of the title and type, and of the rules text (default: by the colors). */
  titleInk?: Ink;
  textInk?: Ink;
  cost: Cost;
  /** The cost as a row of pieces (editor); overrides `cost`. */
  costRow?: ValuePiece[];
  /** Several symbols of a cost stand level (default: as printed). */
  level?: boolean;
  /** How large the own symbols are, compared to a coin. */
  symbolSizes?: SymbolSizes;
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
  /** Follow this set's printed sizes (real cards; a key of SET_STYLE). */
  printing?: string;
  art?: ArtPlacement;
  /** Sizes and places set by hand. */
  layout?: PartLayout;
  /** Fine control over landscape positions and sizes (portrait cards use `overrides`). */
  landscape?: Partial<LandscapeLayout>;
}

export interface LandscapeResources {
  /** Finished plate per type, with the art window transparent; or a frame in another color. */
  plate(t: LandscapeType, look?: ColorLook): Promise<ImageBitmap>;
  symbols: SymbolImages & { coin: ImageBitmap };
  icons?: IconSource;
}

/** Hover / click regions of the editable parts. */
const REGIONS = {
  titlePlate: { x0: 579, y0: 40, x1: 1416, y1: 134 },
  traitPanel: { x0: 33, y0: 214, x1: 135, y1: 1075 },
  ribbon: { x0: 1680, y0: 46, x1: 1962, y1: 330 },
  cost: { x0: 66, y0: 70, x1: 206, y1: 210 },
  creditLeft: { x0: 100, y0: 1191, x1: 1000, y1: 1249 },
  creditRight: { x0: 1010, y0: 1191, x1: 1916, y1: 1249 },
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
  const t = doc.frame ?? landscapeType(doc.types) ?? "event";
  const o = doc.landscape ?? {};
  const setStyle = doc.printing ? SET_STYLE[doc.printing] : undefined;
  const L: LandscapeLayout = {
    title: { ...LANDSCAPE_LAYOUT.title, ...(t === "trait" ? {} : setStyle?.landscapeTitle), ...TYPE_TITLE[t], ...o.title },
    ribbon: { ...LANDSCAPE_LAYOUT.ribbon, ...(t === "trait" ? {} : RIBBON_WORD[t]), ...o.ribbon },
    traitPanel: { ...LANDSCAPE_LAYOUT.traitPanel, ...o.traitPanel },
    cost: { ...LANDSCAPE_LAYOUT.cost, ...o.cost },
    credits: { ...LANDSCAPE_LAYOUT.credits, ...o.credits },
    art: { ...LANDSCAPE_LAYOUT.art, ...o.art },
  };
  const T = doc.layout?.parts ?? {};
  // a type's own plate where the frames are alike (all but the Trait's), else this frame recolored
  const like = typeof doc.tint === "string" ? doc.tint : undefined;
  const swap = like && (like === t || (like !== "trait" && t !== "trait")) ? like : undefined;
  const look = swap ? undefined : like ? LANDSCAPE_LOOKS[like] : (doc.tint as ColorLook | undefined);
  const plate = await res.plate(swap ?? t, look);
  const inkOf = (ink: string) => (ink === "white" ? "#fff" : "#000");
  const printed = LANDSCAPE_LOOKS[swap ?? t]; // black on every type but the Study
  const bannerFill = inkOf(doc.titleInk ?? (look ? bannerInk(look) : (printed.ink ?? "black"))), boxFill = inkOf(doc.textInk ?? (look ? wideInk(look) : (printed.textInk ?? "black")));

  ctx.save();
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, LANDSCAPE_W, LANDSCAPE_H);
  const picture = art && { window: L.art, rect: placeArt(art, L.art, doc.art) };
  if (art && picture) {
    const { x0, y0, x1, y1 } = picture.rect;
    drawScaled(ctx, art, x0, y0, x1 - x0, y1 - y0);
  }
  ctx.drawImage(plate, 0, 0);

  const trajan = (s: number) => `700 ${s}px "${FONTS.trajan}"`;
  // Allies print theirs in full capitals, Studies in small ones only
  const typeLine = doc.typeLine ?? t[0]!.toUpperCase() + t.slice(1);
  const typeName = t === "ally" ? typeLine.toUpperCase() : t === "study" ? typeLine.toLowerCase() : typeLine;
  ctx.fillStyle = bannerFill;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";

  // title plate: the card name (Traits: the word "Trait"; the name goes on the side panels)
  // the letters are centered vertically on the plate (cap height 0.78 em), so a title shrunk to
  // fit stays centered; Ways use a smaller title on every card
  const plateText = t === "trait" ? typeName : doc.title;
  const fit = (text: string, spec: { size: number; stretch: number; maxWidth: number }, own?: Tweak) => {
    ctx.font = trajan(spec.size);
    return lineSize(spec.size, spec.maxWidth, lineWidth(ctx, text) * spec.stretch, own);
  };
  const plateOwn = t === "trait" ? T.types : T.title;
  const plateFit = fit(plateText, L.title, plateOwn);
  const titleSize = plateFit.size, titleX = L.title.x + (plateOwn?.dx ?? 0), titleY = L.title.cy + (plateOwn?.dy ?? 0);
  const titleBase = titleY + 0.39 * titleSize;
  ctx.font = trajan(titleSize);
  ctx.save();
  ctx.translate(titleX, titleBase);
  ctx.scale(L.title.stretch, 1);
  drawLine(ctx, plateText, 0, 0, "center");
  ctx.restore();
  const plateField = asPart(lineField(ctx, REGIONS.titlePlate, plateText, titleX, titleBase, titleSize, "center", 0, L.title.stretch), plateOwn, { ...plateFit, x: titleX, y: titleY, align: "center" });

  let title: LineField = plateField;
  let types: LineField;
  if (t === "trait") {
    const p = L.traitPanel;
    const own = T.title;
    const f = fit(doc.title, p, own);
    const { size } = f;
    const cy = p.cy + (own?.dy ?? 0);
    // both panels move alike, toward or away from the middle
    for (const [x, angle] of [[p.left + (own?.dx ?? 0), Math.PI / 2], [p.right - (own?.dx ?? 0), -Math.PI / 2]] as const) {
      ctx.save();
      ctx.translate(x, cy);
      ctx.rotate(angle);
      ctx.font = trajan(size);
      ctx.scale(p.stretch, 1);
      drawLine(ctx, doc.title, 0, 0.39 * size, "center");
      ctx.restore();
      if (angle > 0) {
        // the baseline origin: (x, cy) moved 0.39 em along the rotated y axis
        ctx.font = trajan(size);
        const ox = x - Math.sin(angle) * 0.39 * size, oy = cy + Math.cos(angle) * 0.39 * size;
        title = asPart(lineField(ctx, REGIONS.traitPanel, doc.title, ox, oy, size, "center", angle, p.stretch), own, { ...f, x, y: cy });
      }
    }
    types = plateField;
  } else {
    // corner ribbon: the type, reading down at 45°
    const r = L.ribbon;
    const f = fit(typeName, r, T.types);
    const { size } = f;
    const base = (r.base * size) / f.auto; // larger letters stay centered on the ribbon
    const rx = r.cx + (T.types?.dx ?? 0), ry = r.cy + (T.types?.dy ?? 0);
    const cos = Math.cos(r.angle), sin = Math.sin(r.angle);
    const ox = rx + r.along * cos - base * sin, oy = ry + r.along * sin + base * cos;
    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate(r.angle);
    ctx.scale(r.stretch, 1);
    ctx.font = trajan(size);
    ctx.fillText(typeName, 0, 0);
    ctx.restore();
    ctx.font = trajan(size);
    types = asPart(lineField(ctx, REGIONS.ribbon, typeName, ox, oy, size, "center", r.angle, r.stretch), T.types, { ...f, x: rx, y: ry });
  }

  ctx.imageSmoothingQuality = "high"; // for the symbols too, with or without an icon
  // the icon and the credits go with the lettering of the text box when that is set by hand; an own icon keeps its colors
  const whiteIcon = doc.textInk ? doc.textInk === "white" : (swap ?? t) === "study" && !look;
  const icon = doc.icon ? await drawIcon(ctx, res.icons, doc.icon, t === "way" ? "way" : "landscape", T.icon, whiteIcon && !isOwnIcon(doc.icon)) : undefined;

  const costAt = ownAnchor(L.cost, T.cost);
  const costBoxes = drawValueRow(ctx, doc.costRow ?? costPieces(doc.cost), costAt, res.symbols, "left", doc.level, doc.symbolSizes);

  const autoStyle = withCardText({ ...withSetSymbols({ ...DEFAULT_TEXT_STYLE, ...landscapeStyleFor(t) }, setStyle), ...setStyle?.landscape }, doc.textStyle);
  const textStyle = withBox(autoStyle, doc.layout?.box);
  const blocks = doc.blocks ?? (doc.text?.trim() ? parseMarkup(doc.text) : []);
  const layout = blocks.length ? layoutText(blocks, canvasMeasurer(ctx, res.symbols, doc.symbolSizes), textStyle) : null;
  if (layout) paintText(ctx, layout, res.symbols, boxFill);

  // credits: bold Times on the bar under the box (by themselves white on Prophecies, whose bar is dark, and on Studies)
  const c = L.credits;
  const creditFill = inkOf(doc.textInk ?? ((look ? !!look.metal && lightness(rgbOf(look.metal)) < 90 : ["prophecy", "study"].includes(swap ?? t)) ? "white" : "black"));
  ctx.fillStyle = creditFill;
  const times = (s: number) => `700 ${s}px "${FONTS.times}"`;
  const leftText = doc.creditLeft ?? (doc.illustrator ? `Illustration: ${doc.illustrator}` : "");
  const spec = { size: c.size, baseline: c.baseline, maxWidth: c.maxWidth };
  const creditLeft = textField(ctx, REGIONS.creditLeft, leftText, { ...spec, x: c.left }, times, "left", T.creditLeft);
  const credit = doc.credit ?? `© ${doc.year ?? new Date().getFullYear()} Rio Grande Games`;
  const creditRight = textField(ctx, REGIONS.creditRight, credit, { ...spec, x: c.right }, times, "right", T.creditRight);
  ctx.restore();

  const half = textStyle.maxWidth / 2;
  const costRight = Math.max(REGIONS.cost.x1, ...costBoxes.map((b) => b.x1 - b.dx + 8 - (T.cost?.dx ?? 0)));
  return {
    width: LANDSCAPE_W,
    height: LANDSCAPE_H,
    title: { ...title, light: bannerFill === "#fff" },
    types: { ...types, light: bannerFill === "#fff" },
    creditLeft: { ...creditLeft, light: creditFill === "#fff" },
    creditRight: { ...creditRight, light: creditFill === "#fff" },
    cost: valueField({ ...REGIONS.cost, x1: costRight }, costBoxes, costAt, L.cost, T.cost),
    icon,
    text: {
      rect: { x0: textStyle.centerX - half - 10, y0: textStyle.top - 8, x1: textStyle.centerX + half + 10, y1: textStyle.bottom + 10 },
      box: boxOf(textStyle),
      autoBox: boxOf(autoStyle),
      layout,
      style: textStyle,
      light: boxFill === "#fff",
    },
    art: { x0: L.art.x0 + 4, y0: L.art.y0 + 4, x1: L.art.x1 - 4, y1: L.art.y1 - 4 },
    picture,
  };
}
