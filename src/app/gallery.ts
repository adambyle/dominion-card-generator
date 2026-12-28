// Galleries: the cards of a set side by side in one picture, for posting. Only the arithmetic; share.ts draws it.

import { CARD_H, CARD_W } from "../render/plates";
import { CUTS, DRAWN, type Cut } from "../render/shapes";

export interface Tiling {
  rows: number;
  columns: number;
}
export const TILING: Tiling = { rows: 2, columns: 4 };
/** The most rows or columns. */
export const MOST = 6;
/** About the pixels of a full gallery: text can still be read at 2 × 4, and chats take the file (Discord: 10 MB). */
const PIXELS = 4_000_000;
/** Between the cards and around them, as a part of a card's shorter side: about the black margins of two real cards. */
const GAP = 0.05;

export interface Gallery {
  w: number;
  h: number;
  /** `card`: its place in the list of cards. */
  places: { card: number; x: number; y: number; w: number; h: number }[];
}

/** Lays the cards out in as many galleries as they need. `cuts`: what each card is cut to. Landscapes and
 *  then mats come last, in galleries of their own with rows and columns exchanged, so all cards have one size and all galleries hold
 *  as many. Mats are made as wide as a landscape. */
export function galleries(cuts: readonly Cut[], { rows, columns }: Tiling): Gallery[] {
  // the places in the fullest gallery: a set of a few cards gets larger ones
  const most = Math.max(1, ...CUTS.map((cut) => {
    const land = cut !== "portrait", n = cuts.filter((c) => c === cut).length, across = land ? rows : columns;
    return Math.min(across, n) * Math.min(land ? columns : rows, Math.ceil(n / across));
  }));
  const k = Math.min(1, Math.sqrt(PIXELS / (most * CARD_W * CARD_H))), gap = Math.round(CARD_W * k * GAP);
  return CUTS.flatMap((cut) => {
    const land = cut !== "portrait", cards = cuts.flatMap((c, i) => (c === cut ? [i] : []));
    const across = land ? rows : columns, each = rows * columns;
    const [w, h] = (cut === "mat" ? [CARD_H, (CARD_H * DRAWN.mat[1]) / DRAWN.mat[0]] : DRAWN[cut]).map((v) => Math.round(v * k)) as [number, number];
    return Array.from({ length: Math.ceil(cards.length / each) }, (_, p): Gallery => {
      const on = cards.slice(p * each, (p + 1) * each), wide = Math.min(across, on.length);
      const width = gap + wide * (w + gap);
      return {
        w: width, h: gap + Math.ceil(on.length / across) * (h + gap),
        places: on.map((card, i) => {
          const row = Math.floor(i / across), n = Math.min(across, on.length - row * across);
          // a last row that isn't full stands in the middle
          const left = Math.round((width - n * w - (n - 1) * gap) / 2);
          return { card, x: left + (i % across) * (w + gap), y: gap + row * (h + gap), w, h };
        }),
      };
    });
  });
}

/** The tiling used last, from what the browser kept; the usual one for anything else. */
export function readTiling(kept: string | null): Tiling {
  const m = /^([1-9]) x ([1-9])$/.exec(kept ?? ""), [rows, columns] = [Number(m?.[1]), Number(m?.[2])];
  return m && rows <= MOST && columns <= MOST ? { rows, columns } : TILING;
}
export const writeTiling = (t: Tiling): string => `${t.rows} x ${t.columns}`;
