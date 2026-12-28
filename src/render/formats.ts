// Cards with full art (like the basic Treasures, Victory cards and Curse), pile markers and player mats.
// Geometry measured on scans: docs/card-formatting.md. The frames come from tools/extract/full_art.py,
// pile_marker.py and mat_banners.py.

import { DEFAULT_TEXT_STYLE, layoutText, type TextBoxStyle, type TextLayout } from "../text/layout";
import { canvasMeasurer, paintText, paintTextShadow, type SymbolImages } from "../text/paint";
import { cardColors, drawIcon, drawTypeLine, ownAnchor, PORTRAIT_REGIONS, valueField, type CardDoc, type IconSource, type TextSpec } from "./card";
import type { CardColors } from "./colors";
import { costPieces, drawValueRow, type CostAnchor } from "./cost";
import { FONTS } from "./fonts";
import { drawLine, lineField, lineWidth, type LineField, type Rect, type RenderInfo } from "./info";
import { bannerInk, isHex, lightness, rgbOf, type Ink, type Looks } from "./recolor";
import { drawScaled } from "./scale";
import { withCardText } from "./sets";
import { DRAWN, type Shape } from "./shapes";
import { asPart, lineSize, placeArt, textField, withBox } from "./tweak";

/** Where the text of a card with full art stands by itself. */
export const TEXT_PLACES = ["top", "middle", "bottom"] as const;
export type TextPlace = (typeof TEXT_PLACES)[number];

/** What these shapes have besides the parts of other cards. */
export interface FormatDoc extends CardDoc {
  shape: Shape;
  /** A shadow behind the rules text, white for black letters and black for white ones (full art). */
  textShadow?: boolean;
  textAt?: TextPlace;
  /** The color of a pile marker's frame, "#rrggbb". */
  marker?: string;
  /** The outline of a mat, in the color of its player. */
  outline?: string;
}

export interface FormatResources {
  /** The frame around full art. */
  fullArt(colors: CardColors, looks?: Looks): Promise<ImageBitmap>;
  marker(color: string): Promise<ImageBitmap>;
  banner(name: "title" | "text"): Promise<ImageBitmap>;
  symbols: SymbolImages & { coin: ImageBitmap };
  icons?: IconSource;
}
type Picture = CanvasImageSource & { width: number; height: number };

const trajan = (s: number) => `700 ${s}px "${FONTS.trajan}"`;
const times = (s: number) => `400 ${s}px "${FONTS.times}"`;
const inkColor = (i: Ink) => (i === "white" ? "#fff" : "#000");

/** A black card with its art behind the window. */
function start(ctx: CanvasRenderingContext2D, shape: Shape, doc: FormatDoc, window: Rect, art: Picture | undefined): RenderInfo["picture"] {
  const [w, h] = DRAWN[shape];
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);
  if (!art) return undefined;
  const rect = placeArt(art, window, doc.art);
  drawScaled(ctx, art, rect.x0, rect.y0, rect.x1 - rect.x0, rect.y1 - rect.y0);
  return { window, rect };
}

const textInfo = (style: TextBoxStyle, box: Rect, autoBox: Rect, layout: TextLayout | null, light: boolean, bare: boolean): NonNullable<RenderInfo["text"]> =>
  ({ rect: { x0: box.x0 - 10, y0: box.y0 - 8, x1: box.x1 + 10, y1: box.y1 + 10 }, box, autoBox, layout, style, light, bare });

// --- full art ------------------------------------------------------------------------------------------

const FULL = {
  art: { x0: 40, y0: 225, x1: 1220, y1: 1765 },
  title: { size: 114, x: 631, baseline: 206, maxWidth: 1010 },
  /** Between Treasure values in the corners. */
  titleBesideCorners: 780,
  // one type: Treasure stands between the coin and the set icon, the others in the middle of the card
  type: { size: 79, x: 676, baseline: 1836, maxWidth: 850 },
  treasureX: 667, typeX: 630,
  cost: { cx: 137, cy: 1814, d: 141, numberSize: 148.5 },
  cornerLeft: { cx: 137, cy: 173, d: 141, numberSize: 148.5 },
  cornerRight: { cx: 1114, cy: 173, d: 141, numberSize: 148.5 },
  creditLeft: { size: 38, x: 86, baseline: 1979, maxWidth: 520 },
  creditRight: { size: 38, x: 1170, baseline: 1979, maxWidth: 520 },
  /** The set icon from its place on portrait cards. */
  icon: { dx: -18, dy: -39 },
};
const FULL_TEXT: TextBoxStyle = {
  ...DEFAULT_TEXT_STYLE, centerX: 630, maxWidth: 1010, top: 340, bottom: 1637, centerY: 988,
  coin: { ...DEFAULT_TEXT_STYLE.coin, big: 482, bigNumber: 0.83 },
  bigVp: { shield: 360, numberSize: 480, gap: 22, dx: 5 },
};
const FULL_REGIONS = {
  title: { x0: 230, y0: 96, x1: 1020, y1: 246 },
  cornerLeft: { x0: 64, y0: 100, x1: 210, y1: 246 },
  cornerRight: { x0: 1041, y0: 100, x1: 1187, y1: 246 },
  cost: { x0: 64, y0: 1741, x1: 222, y1: 1887 },
  creditLeft: { x0: 78, y0: 1940, x1: 624, y1: 2000 },
  creditRight: { x0: 634, y0: 1940, x1: 1180, y1: 2000 },
};

export async function renderFullArt(ctx: CanvasRenderingContext2D, doc: FormatDoc, res: FormatResources, art?: Picture): Promise<RenderInfo> {
  const T = doc.layout?.parts ?? {}, R = FULL_REGIONS, colors = cardColors(doc), look = doc.looks?.[colors.banner1];
  const frame = await res.fullArt(colors, doc.looks);
  ctx.save();
  const picture = start(ctx, "full-art", doc, FULL.art, art);
  ctx.drawImage(frame, 0, 0);

  const value = (rect: Rect, row: NonNullable<CardDoc["costRow"]>, auto: CostAnchor, id: "cost" | "cornerLeft" | "cornerRight", side: "left" | "right" = "left") => {
    const at = ownAnchor(auto, T[id]);
    return valueField(rect, drawValueRow(ctx, row, at, res.symbols, side, doc.level, doc.symbolSizes), at, auto, T[id]);
  };
  const left = doc.corners?.left ?? [], right = doc.corners?.right ?? [];
  const cornerLeft = value(R.cornerLeft, left, FULL.cornerLeft, "cornerLeft"), cornerRight = value(R.cornerRight, right, FULL.cornerRight, "cornerRight", "right");
  const ink = inkColor(doc.titleInk ?? (look ? bannerInk(look) : colors.banner1 === "night" ? "white" : "black")), light = ink === "#fff";
  ctx.fillStyle = ink;
  const title = textField(ctx, R.title, doc.title, { ...FULL.title, ...(left.length || right.length ? { maxWidth: FULL.titleBesideCorners } : {}) }, trajan, "center", T.title);

  let cost = value(R.cost, doc.costRow ?? costPieces(doc.cost), FULL.cost, "cost");
  const costRight = Math.max(FULL.cost.cx + 70.5, ...cost.pieces.map((b) => b.x1 - b.dx - (T.cost?.dx ?? 0))), push = costRight - FULL.cost.cx - 70.5;
  if (push) cost = { ...cost, rect: { ...cost.rect, x1: Math.max(cost.rect.x1, costRight + 8) } };
  const typeSpec: TextSpec = { ...FULL.type, x: FULL.type.x + 0.42 * push, maxWidth: FULL.type.maxWidth - push };
  ctx.fillStyle = ink;
  const types = drawTypeLine(ctx, doc.typeLine ?? doc.types.join(" - "), typeSpec, { x0: Math.max(R.cost.x1, costRight + 8), y0: R.cost.y0, x1: PORTRAIT_REGIONS.typesRight, y1: R.cost.y1 }, colors.banner1 === "treasure" ? FULL.treasureX : FULL.typeX, T.types);

  ctx.imageSmoothingQuality = "high";
  const icons: IconSource | undefined = res.icons && {
    at: async (set, shape) => {
      const i = await res.icons!.at(set, shape);
      return i && { ...i, cx: i.cx + FULL.icon.dx, cy: i.cy + FULL.icon.dy };
    },
  };
  const icon = doc.icon ? await drawIcon(ctx, icons, doc.icon, "portrait", T.icon) : undefined;

  const st = withCardText(FULL_TEXT, doc.textStyle), place = doc.textAt ?? autoTextPlace(doc.types);
  // the area is as high as its text, so that the art around it can be clicked; more text may go on to the end of the window
  const own = doc.layout?.box, hold = (b: Rect): number => (place === "top" ? b.y0 : place === "bottom" ? b.y1 : (b.y0 + b.y1) / 2);
  const window: Rect = { x0: st.centerX - st.maxWidth / 2, y0: st.top, x1: st.centerX + st.maxWidth / 2, y1: st.bottom }, at = hold(own ?? window);
  const reach = Math.max(120, Math.min(at - st.top, st.bottom - at));
  const textStyle: TextBoxStyle = {
    ...withBox(st, own), centerY: at,
    top: place === "top" ? at : place === "bottom" ? Math.min(st.top, own?.y0 ?? at) : at - reach, bottom: place === "bottom" ? at : place === "top" ? Math.max(st.bottom, own?.y1 ?? at) : at + reach,
  };
  const layout = doc.blocks?.length ? layoutText(doc.blocks, canvasMeasurer(ctx, res.symbols, doc.symbolSizes), textStyle) : null;
  const white = doc.textInk === "white";
  const around = (b: Rect, least: number): Rect => {
    const h = Math.max(least, layout ? layout.bottom - layout.top : 0), y = hold(b), y0 = place === "top" ? y : place === "bottom" ? y - h : y - h / 2;
    return { ...b, y0, y1: y0 + h };
  };
  const autoBox = around(window, 240), box = own ? around(own, own.y1 - own.y0) : autoBox;
  if (layout) {
    if (doc.textShadow) paintTextShadow(ctx, layout, white ? "#000" : "#fff");
    paintText(ctx, layout, res.symbols, white ? "#fff" : "#000");
  }

  ctx.fillStyle = "#fff";
  const creditLeft = textField(ctx, R.creditLeft, doc.creditLeft ?? "", FULL.creditLeft, times, "left", T.creditLeft);
  const creditRight = textField(ctx, R.creditRight, doc.credit ?? "", FULL.creditRight, times, "right", T.creditRight);
  ctx.restore();
  const [width, height] = DRAWN["full-art"];
  return {
    width, height, title: { ...title, light }, types: { ...types, light }, creditLeft, creditRight, cost, cornerLeft, cornerRight, icon, picture,
    text: textInfo(textStyle, box, autoBox, layout, white, true), art: FULL.art,
  };
}

/** A Curse has its value at the bottom, the others at the top. */
export const autoTextPlace = (types: readonly string[]): TextPlace => (types.includes("Curse") ? "bottom" : "top");

// --- pile markers ----------------------------------------------------------------------------------------

/** The blue of the Bane marker. */
export const MARKER_COLOR = "#758aa7";
/** About the paper of a mat's banners. */
export const MAT_COLOR = "#d6b077";
const MARKER = {
  art: { x0: 380, y0: 208, x1: 1625, y1: 1069 },
  title: { size: 136, left: 156, right: 1862, cy: 631, maxWidth: 500 },
  plate: { x0: 70, y0: 300, x1: 262, y1: 962 },
};

export async function renderMarker(ctx: CanvasRenderingContext2D, doc: FormatDoc, res: FormatResources, art?: Picture): Promise<RenderInfo> {
  const color = doc.marker ?? MARKER_COLOR, frame = await res.marker(color), own = doc.layout?.parts?.title, M = MARKER.title;
  ctx.save();
  const picture = start(ctx, "pile-marker", doc, MARKER.art, art);
  ctx.drawImage(frame, 0, 0);
  const ink = inkColor(doc.titleInk ?? (lightness(rgbOf(color)) < 88 ? "white" : "black"));
  ctx.fillStyle = ink;
  ctx.textBaseline = "alphabetic";
  ctx.font = trajan(M.size);
  const fit = lineSize(M.size, M.maxWidth, lineWidth(ctx, doc.title), own), { size } = fit, cy = M.cy + (own?.dy ?? 0), dx = own?.dx ?? 0;
  ctx.font = trajan(size);
  // the left one is read upward, the right one downward; moved, they stay alike
  const at = (x: number, angle: number): LineField => {
    const ox = x - Math.sin(angle) * 0.37 * size;
    ctx.save();
    ctx.translate(ox, cy);
    ctx.rotate(angle);
    drawLine(ctx, doc.title, 0, 0, "center");
    ctx.restore();
    return asPart(lineField(ctx, MARKER.plate, doc.title, ox, cy, size, "center", angle), own, { ...fit, x, y: cy });
  };
  const title = at(M.left + dx, -Math.PI / 2);
  at(M.right - dx, Math.PI / 2);
  ctx.restore();
  const [width, height] = DRAWN["pile-marker"];
  return { width, height, title: { ...title, light: ink === "#fff" }, art: { x0: 390, y0: 218, x1: 1615, y1: 1059 }, picture };
}

// --- player mats -----------------------------------------------------------------------------------------

/** How wide the outline of a mat is. */
const OUTLINE = 88;
const MAT = {
  title: { size: 226, x: 1476, baseline: 317, maxWidth: 1230 },
  /** The banner behind the title, with the transparent room around it. */
  titleBanner: { x0: 713, y0: 57, w: 1526, h: 366 },
  /** Its paper around the text area. */
  paper: { x: 70, top: 30, bottom: 23 },
  /** Room around the paper in the pictures, and how far the ends and edges reach that aren't stretched. */
  margin: 24, ends: 190, edges: 60,
  text: { x0: 420, y0: 1560, x1: 2546, y1: 1800 },
  /** The highest that long text pushes its banner. */
  top: 560,
};
const MAT_TEXT: TextBoxStyle = {
  ...DEFAULT_TEXT_STYLE, centerX: (MAT.text.x0 + MAT.text.x1) / 2, maxWidth: MAT.text.x1 - MAT.text.x0, top: MAT.top, bottom: MAT.text.y1 - 26, centerY: (MAT.text.y0 + MAT.text.y1) / 2,
  bodySize: 108, vanillaSize: 111, bodyPitch: 1.12, dividerWidth: 1300, lastLineWeight: 0.3,
};

/** Draws a banner over `r` (its paper): the ends and edges keep their size, the rest is stretched. */
function banner(ctx: CanvasRenderingContext2D, image: ImageBitmap, r: Rect): void {
  const m = MAT.margin, w = r.x1 - r.x0 + 2 * m, h = r.y1 - r.y0 + 2 * m;
  const kx = Math.min(1, w / (2 * MAT.ends)), ky = Math.min(1, h / (2 * MAT.edges));
  const cuts = (size: number, end: number, to: number, k: number) => [[0, end, 0, end * k], [end, size - 2 * end, end * k, to - 2 * end * k], [size - end, end, to - end * k, end * k]] as const;
  ctx.imageSmoothingQuality = "high";
  // pieces overlap by nothing and lie on whole pixels, so that no line shows between them
  const X = Math.round(r.x0 - m), Y = Math.round(r.y0 - m);
  for (const [sy, sh, dy, dh] of cuts(image.height, MAT.edges, Math.round(h), ky)) {
    for (const [sx, sw, dx, dw] of cuts(image.width, MAT.ends, Math.round(w), kx)) {
      const [x0, y0, x1, y1] = [Math.round(dx), Math.round(dy), Math.round(dx + dw), Math.round(dy + dh)];
      if (x1 > x0 && y1 > y0) ctx.drawImage(image, sx, sy, sw, sh, X + x0, Y + y0, x1 - x0, y1 - y0);
    }
  }
}

export async function renderMat(ctx: CanvasRenderingContext2D, doc: FormatDoc, res: FormatResources, art?: Picture): Promise<RenderInfo> {
  const [width, height] = DRAWN.mat, edge = doc.outline && isHex(doc.outline) ? OUTLINE : 0, T = doc.layout?.parts ?? {};
  const blocks = doc.blocks ?? [], hasTitle = !!doc.title.trim();
  const [titleBanner, textBanner] = await Promise.all([hasTitle ? res.banner("title") : null, blocks.length ? res.banner("text") : null]);
  const window = { x0: edge, y0: edge, x1: width - edge, y1: height - edge };
  ctx.save();
  const picture = start(ctx, "mat", doc, window, art);
  if (edge) {
    ctx.fillStyle = doc.outline!;
    for (const [x, y, w, h] of [[0, 0, width, edge], [0, height - edge, width, edge], [0, edge, edge, height - 2 * edge], [width - edge, edge, edge, height - 2 * edge]] as const) ctx.fillRect(x, y, w, h);
  }

  // the banner keeps to the title when that is moved or made larger
  ctx.font = trajan(MAT.title.size);
  const down = edge ? 56 : 0, spec = { ...MAT.title, baseline: MAT.title.baseline + down }, b = MAT.titleBanner, m = MAT.margin;
  const own = T.title, fit = lineSize(spec.size, spec.maxWidth, lineWidth(ctx, doc.title), own);
  ctx.font = trajan(fit.size);
  const wide = own ? Math.max(b.w - 2 * m, lineWidth(ctx, doc.title) + 240) : b.w - 2 * m, high = (b.h - 2 * m) * Math.max(1, fit.size / spec.size);
  const cx = spec.x + (own?.dx ?? 0), cy = b.y0 + b.h / 2 + down + (own?.dy ?? 0);
  const paper = { x0: cx - wide / 2, y0: cy - high / 2, x1: cx + wide / 2, y1: cy + high / 2 };
  if (titleBanner) banner(ctx, titleBanner, paper);
  ctx.fillStyle = inkColor(doc.titleInk ?? "black");
  const title = { ...textField(ctx, paper, doc.title, spec, trajan, "center", own), rect: paper, light: doc.titleInk === "white", bare: !hasTitle };

  // text that needs more room than the banner has makes it higher, upward
  const up = edge ? 36 : 0;
  const st = withCardText({ ...MAT_TEXT, bottom: MAT_TEXT.bottom - up, centerY: MAT_TEXT.centerY - up }, doc.textStyle), ownBox = doc.layout?.box, textStyle = ownBox ? { ...withBox(st, ownBox), top: Math.min(ownBox.y0, MAT.top) } : st;
  const layout = blocks.length ? layoutText(blocks, canvasMeasurer(ctx, res.symbols, doc.symbolSizes), textStyle) : null;
  const usual: Rect = { x0: MAT.text.x0, y0: MAT.text.y0 - up, x1: MAT.text.x1, y1: MAT.text.y1 - up };
  const grown = (r: Rect): Rect => (layout ? { ...r, y0: Math.min(r.y0, r.y1 - (layout.bottom - layout.top) - 40) } : r), autoBox = grown(usual), box = ownBox ? grown(ownBox) : autoBox;
  const white = doc.textInk === "white";
  if (layout && textBanner) {
    banner(ctx, textBanner, { x0: box.x0 - MAT.paper.x, y0: box.y0 - MAT.paper.top, x1: box.x1 + MAT.paper.x, y1: box.y1 + MAT.paper.bottom });
    paintText(ctx, layout, res.symbols, white ? "#fff" : "#000");
  }
  ctx.restore();
  return { width, height, title, text: textInfo(textStyle, box, autoBox, layout, white, !layout), art: window, picture };
}
