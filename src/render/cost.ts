// Value rows: the cost in the bottom-left corner, and the Treasure values in the title banner's
// corners. Pieces are coins, debt hexagons, potions and VP shields, in the arrangements printed on
// real cards (measured on Fortune, Engineer, Overlord, Alchemist, Vineyard, Peddler):
//   coin only            coin at the anchor
//   debt only            hexagon at the anchor (≈ 4 px left, 12 px up)        Engineer, Overlord
//   coin + debt          hexagon 21 px right of the coin                       Fortune
//   coin + potion        potion 17 px right of the coin, slightly lower        Alchemist
//   potion only          potion at the anchor ($0 + potion)                    Vineyard, Transmute
// Positions are relative to the coin anchor and scale with it, so landscape cards reuse this.
// A right-aligned row (the top-right corner) ends on the anchor instead of starting there.
// The user can have the pieces of a row level instead, and move each one by itself.

import { numeralSize, OWN_NUMBER } from "../text/layout";
import { isOwnSym, type OwnSym } from "../text/markup";
import { drawNumber, drawSymbol, inkOn, NUMERAL, NUMERAL_INK, ownSymbol, type SymbolImages, type SymbolSizes } from "../text/paint";
import { FONTS, minionFont } from "./fonts";

export interface Cost {
  /** Coin cost; a string may carry a mark: "8*", "4+". Empty / null = no coin. */
  coin?: number | string | null;
  debt?: number | null;
  potion?: boolean;
}

export interface CostAnchor {
  /** Center of the coin and its diameter (portrait: (144, 1854), 141 px). */
  cx: number;
  cy: number;
  d: number;
  /** Minion Black size of the number in a coin of this diameter (portrait: 148.5). */
  numberSize: number;
}

export const PORTRAIT_COST: CostAnchor = { cx: 144, cy: 1854, d: 141, numberSize: 148.5 };

/** One piece of a value row. Coins and debt carry their number inside; a VP shield's number precedes it. */
export interface ValuePiece {
  sym: "coin" | "debt" | "potion" | "vp" | OwnSym;
  value: string;
  /** A number inside a Potion, which no real card has. */
  inside?: string;
  /** Editor: content index of the symbol, and of the first character of a VP's number. */
  src?: number;
  valueSrc?: number;
  /** Moved by the user, in px at the portrait cost's size (a larger row moves it further). */
  dx?: number;
  dy?: number;
}

/** Where a piece was drawn, and its number (for the editor's caret). */
export interface PieceBox {
  piece: ValuePiece;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** How far the user moved it, in card px (the box includes it). */
  dx: number;
  dy: number;
  /** The number: its left edge, per-character advances, font and vertical extent. */
  number?: { x0: number; advances: number[]; top: number; bottom: number };
}

/** The old Cost record as a row (dev tools and tests still build cards from it). */
export function costPieces(cost: Cost): ValuePiece[] {
  const out: ValuePiece[] = [];
  const coin = cost.coin === undefined || cost.coin === null ? "" : String(cost.coin).trim();
  const debt = cost.debt ? String(cost.debt) : "";
  // $0 is left out next to debt or a potion (Engineer, Vineyard)
  if (coin !== "" && !(coin === "0" && (debt || cost.potion))) out.push({ sym: "coin", value: coin });
  if (debt) out.push({ sym: "debt", value: debt });
  if (cost.potion) out.push({ sym: "potion", value: "" });
  return out;
}

/** Card px per unit of a piece's own move. */
export const pieceScale = (d: number): number => d / PORTRAIT_COST.d;

/** Draws a row of pieces; returns each piece's box. Nothing is drawn for an empty row.
 *  `level` puts the middles of several pieces on one line, which the print doesn't. */
export function drawValueRow(
  ctx: CanvasRenderingContext2D,
  pieces: readonly ValuePiece[],
  a: CostAnchor,
  images: SymbolImages & { coin: ImageBitmap },
  align: "left" | "right" = "left",
  level = false,
  sizes?: SymbolSizes,
): PieceBox[] {
  const k = pieceScale(a.d); // scale relative to the portrait measurements
  // place the pieces first, then shift right-aligned rows so the last piece sits on the anchor
  type Placed = { p: ValuePiece; cx: number; cy: number; w: number; h: number };
  const placed: Placed[] = [];
  let right: number | null = null; // right edge of the previous piece
  for (const p of pieces) {
    let w: number, h: number, cx: number, cy: number;
    if (isOwnSym(p.sym)) {
      // like a coin
      const own = ownSymbol(images, sizes, p.sym);
      h = 1.02 * a.d * own.size;
      w = h * own.aspect;
      cx = right === null ? a.cx : right + 21 * k + w / 2;
      cy = a.cy;
    } else if (p.sym === "coin") {
      h = 1.02 * a.d;
      w = 0.99 * h;
      cx = right === null ? a.cx : right + 21 * k + w / 2;
      cy = a.cy;
    } else if (p.sym === "debt") {
      h = 137 * k;
      w = h * (159 / 137);
      cx = right === null ? a.cx - 4 * k : right + 21 * k + 153 * k / 2;
      cy = a.cy - (right === null ? 12 : 6) * k;
    } else if (p.sym === "potion") {
      h = 122 * k;
      w = h * (167 / 270);
      cx = right === null ? a.cx - 7 * k : right + 17 * k + w / 2;
      cy = a.cy + (right === null ? 3.5 : 4.5) * k;
    } else {
      // VP shield, its number in front (Times Bold, like the text box)
      h = 0.92 * a.d;
      const sw = h * (358 / 400);
      ctx.font = vpFont(a);
      const nw = p.value ? ctx.measureText(p.value).width + 10 * k : 0;
      w = nw + sw;
      cx = right === null ? a.cx - sw / 2 + w / 2 : right + 21 * k + w / 2;
      cy = a.cy;
    }
    placed.push({ p, cx, cy, w, h });
    right = cx + (p.sym === "debt" ? 153 * k / 2 : p.sym === "coin" ? 70 * k : w / 2);
  }
  if (align === "right" && placed.length) {
    const last = placed[placed.length - 1]!;
    const dx = a.cx - last.cx;
    for (const q of placed) q.cx += dx;
  }
  if (level && placed.length > 1) for (const q of placed) q.cy = a.cy;
  for (const q of placed) {
    q.cx += (q.p.dx ?? 0) * k;
    q.cy += (q.p.dy ?? 0) * k;
  }

  const out: PieceBox[] = [];
  for (const { p, cx, cy, w, h } of placed) {
    const box: PieceBox = { piece: p, x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2, dx: (p.dx ?? 0) * k, dy: (p.dy ?? 0) * k };
    if (isOwnSym(p.sym)) {
      drawSymbol(ctx, images, p.sym, "", cx, cy, w, h, 0, true);
      if (p.value) {
        ctx.fillStyle = images[p.sym] ? inkOn(images[p.sym]!) : "#000";
        box.number = drawNumber(ctx, p.value, a.numberSize * OWN_NUMBER * (h / (1.02 * a.d)), cx, cy);
      }
    } else if (p.sym === "coin") {
      drawSymbol(ctx, images, "coin", "", cx, cy, w, h, 0, true);
      if (p.value) box.number = drawCoinNumber(ctx, p.value, cx, cy - 1.5 * k, a.numberSize);
    } else if (p.sym === "debt") {
      drawSymbol(ctx, images, "debt", "", cx, cy, w, h, 0, true);
      if (p.value) {
        ctx.fillStyle = "#fff";
        box.number = drawNumber(ctx, p.value, a.numberSize, cx - 1.5 * k, cy - 2 * k);
      }
    } else if (p.sym === "potion") {
      drawSymbol(ctx, images, "potion", "", cx, cy, w, h, 0, true);
      if (p.inside) {
        ctx.fillStyle = NUMERAL_INK.potion;
        box.number = drawNumber(ctx, p.inside, numeralSize("potion", h), cx, cy + h * NUMERAL.potion.dy);
      }
    } else {
      const sw = h * (358 / 400);
      drawSymbol(ctx, images, "vp", "", cx + w / 2 - sw / 2, cy, sw, h, 0, true);
      if (p.value) {
        ctx.font = vpFont(a);
        ctx.fillStyle = "#000";
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
        const x0 = cx - w / 2;
        const size = 0.9 * a.numberSize;
        const baseline = cy + 0.34 * size;
        ctx.fillText(p.value, x0, baseline);
        box.number = { x0, advances: advances(ctx, p.value), top: baseline - 0.68 * size, bottom: baseline };
      }
    }
    out.push(box);
  }
  return out;
}

function vpFont(a: CostAnchor): string {
  return `700 ${0.9 * a.numberSize}px "${FONTS.times}"`;
}

/** Cumulative advance of each prefix of `text` (index 0 = 0) in the current font. */
function advances(ctx: CanvasRenderingContext2D, text: string): number[] {
  const out = [0];
  for (let i = 1; i <= text.length; i++) out.push(ctx.measureText(text.slice(0, i)).width);
  return out;
}

/** The coin's number; with a mark ("8*", "4+"), the digit moves left and a small mark sits at its upper right. */
function drawCoinNumber(ctx: CanvasRenderingContext2D, value: string, cx: number, cy: number, size: number): NonNullable<PieceBox["number"]> {
  ctx.fillStyle = "#000";
  const m = /^(.*?)([*+]?)$/.exec(value)!;
  const digits = m[1] ?? "";
  const mark = m[2] ?? "";
  if (!mark) return drawNumber(ctx, digits, size, cx, cy);
  const box = digits ? drawNumber(ctx, digits, size, cx - 0.08 * size, cy) : { x0: cx, advances: [0], top: cy - size / 3, bottom: cy + size / 3, right: cx };
  ctx.font = minionFont(size * 0.55);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const mm = ctx.measureText(mark);
  const x = box.right + 0.02 * size + mm.actualBoundingBoxLeft;
  const top = box.top - 0.03 * size;
  ctx.fillText(mark, x, top + mm.actualBoundingBoxAscent + (mark === "+" ? 0.05 * size : 0));
  const last = box.advances[box.advances.length - 1]!;
  return { ...box, advances: [...box.advances, last + (x + mm.width - box.right)] };
}
