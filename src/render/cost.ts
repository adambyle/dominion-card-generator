// Card costs: coin, debt hexagon, potion, and the "*" / "+" marks, in the arrangements printed on
// real cards (measured on Fortune, Engineer, Overlord, Alchemist, Vineyard, Peddler):
//   coin only            coin at the anchor
//   debt only            hexagon at the anchor (≈ 4 px left, 12 px up)        Engineer, Overlord
//   coin + debt          hexagon 21 px right of the coin                       Fortune
//   coin + potion        potion 17 px right of the coin, slightly lower        Alchemist
//   potion only          potion at the anchor ($0 + potion)                    Vineyard, Transmute
// Positions are relative to the coin anchor and scale with it, so landscape cards reuse this.

import type { SymbolImages } from "../text/paint";
import { drawSymbol } from "../text/paint";
import { minionFont } from "./fonts";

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
  /** Minion Black size of the number in a coin of this diameter (portrait: 150). */
  numberSize: number;
}

export const PORTRAIT_COST: CostAnchor = { cx: 144, cy: 1854, d: 141, numberSize: 150 };

interface ParsedCoin {
  value: string;
  mark: "" | "*" | "+";
}

function parseCoin(c: Cost["coin"]): ParsedCoin | null {
  if (c === undefined || c === null) return null;
  const s = String(c).trim();
  if (s === "") return null;
  const m = /^(.*?)([*+]?)$/.exec(s)!;
  return { value: m[1] ?? "", mark: (m[2] ?? "") as ParsedCoin["mark"] };
}

export function drawCost(ctx: CanvasRenderingContext2D, cost: Cost, a: CostAnchor, images: SymbolImages & { coin: ImageBitmap }): void {
  const k = a.d / 141; // scale relative to the portrait measurements
  const coin = parseCoin(cost.coin);
  const debt = cost.debt ? String(cost.debt) : "";
  const potion = !!cost.potion;
  // $0 is left out next to debt or a potion (Engineer, Vineyard)
  const showCoin = !!coin && !(coin.value === "0" && !coin.mark && (debt || potion));

  let right: number; // right edge of the last drawn piece
  if (showCoin) {
    const h = a.d;
    const w = h * ((images.coin.width as number) / (images.coin.height as number));
    ctx.drawImage(images.coin, a.cx - w / 2, a.cy - h / 2, w, h);
    drawCoinNumber(ctx, coin!, a.cx - 3 * k, a.cy + 4 * k, a.numberSize);
    right = a.cx + 70 * k;
  } else {
    right = a.cx - 70 * k - 21 * k; // so the next piece lands on the anchor
  }

  if (debt) {
    const h = 137 * k;
    const w = h * (159 / 137);
    const cx = showCoin ? right + 21 * k + 153 * k / 2 : a.cx - 4 * k;
    const cy = showCoin ? a.cy - 6 * k : a.cy - 12 * k;
    drawSymbol(ctx, images, "debt", "", cx, cy, w, h, 0);
    ctx.fillStyle = "#fff";
    inkCentered(ctx, debt, minionFont(a.numberSize), cx - 2 * k, cy);
    right = cx + 153 * k / 2;
  }

  if (potion) {
    const h = 122 * k;
    const w = h * (167 / 270);
    const alone = !showCoin && !debt;
    const cx = alone ? a.cx - 7 * k : right + 17 * k + w / 2;
    const cy = a.cy + (alone ? 3.5 : 4.5) * k;
    drawSymbol(ctx, images, "potion", "", cx, cy, w, h, 0);
  }
}

/** The coin's number; with a mark, the digit moves left and a small "*" / "+" sits at its upper right. */
function drawCoinNumber(ctx: CanvasRenderingContext2D, coin: ParsedCoin, cx: number, cy: number, size: number): void {
  ctx.fillStyle = "#000";
  if (!coin.mark) {
    inkCentered(ctx, coin.value, minionFont(size), cx, cy);
    return;
  }
  const box = inkCentered(ctx, coin.value, minionFont(size), cx - 0.08 * size, cy);
  ctx.font = minionFont(size * 0.55);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const m = ctx.measureText(coin.mark);
  const x = box.right + 0.02 * size + m.actualBoundingBoxLeft;
  const top = box.top - 0.03 * size;
  ctx.fillText(coin.mark, x, top + m.actualBoundingBoxAscent + (coin.mark === "+" ? 0.05 * size : 0));
}

/** Draws text with its ink box centered on (cx, cy); returns the ink box. */
function inkCentered(ctx: CanvasRenderingContext2D, text: string, font: string, cx: number, cy: number) {
  ctx.font = font;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const m = ctx.measureText(text);
  const w = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
  const h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
  const x = cx - w / 2 + m.actualBoundingBoxLeft;
  const y = cy - h / 2 + m.actualBoundingBoxAscent;
  ctx.fillText(text, x, y);
  return { left: cx - w / 2, right: cx + w / 2, top: cy - h / 2, bottom: cy + h / 2 };
}
