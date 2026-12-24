// Lays cards out on sheets of paper, at the size of real ones. All in millimeters, from the top left.

import { cardTypes, shapeOf, type EditorDoc } from "../editor/model";
import type { CardRecord, Counts } from "./library";

export const CARD_MM = { w: 59, h: 91 };
export const PAPERS = { a4: { name: "A4", w: 210, h: 297 }, letter: { name: "Letter", w: 215.9, h: 279.4 } };
export type Paper = keyof typeof PAPERS;

export interface SheetOptions {
  paper: Paper;
  /** Black around each card beyond where it is cut, or 0. */
  bleed: number;
  /** Lines in the margin that show where to cut. */
  marks: boolean;
}

/** Most printers can't print closer to the edge. */
const MARGIN = 3;

export interface Grid {
  /** Page size, turned to hold the most cards. */
  w: number;
  h: number;
  /** The cards' cut edges. */
  xs: number[];
  ys: number[];
}

export function gridFor({ paper, bleed }: SheetOptions): Grid {
  const { w, h } = PAPERS[paper];
  const step = { x: CARD_MM.w + 2 * bleed, y: CARD_MM.h + 2 * bleed };
  const fit = (pw: number, ph: number) => {
    const nx = Math.floor((pw - 2 * MARGIN) / step.x), ny = Math.floor((ph - 2 * MARGIN) / step.y);
    const at = (n: number, size: number, s: number) => Array.from({ length: n }, (_, i) => (size - n * s) / 2 + i * s + bleed);
    return { w: pw, h: ph, xs: at(nx, pw, step.x), ys: at(ny, ph, step.y) };
  };
  const [tall, wide] = [fit(w, h), fit(h, w)];
  return wide.xs.length * wide.ys.length > tall.xs.length * tall.ys.length ? wide : tall;
}

export const perPage = (g: Grid): number => g.xs.length * g.ys.length;

/** As in real games: Kingdom cards, Victory cards, and Events and other landscapes. */
export const COUNTS: Required<Counts> = { standard: 10, victory: 12, landscape: 1 };

/** How many of a card the game would come with. `partners`: how many cards share its pile, itself included. */
export function copiesInGame(doc: EditorDoc, partners = 1, counts: Counts = {}): number {
  const { standard, victory, landscape } = { ...COUNTS, ...counts };
  const t = cardTypes(doc);
  if (shapeOf(doc) === "landscape") return landscape;
  if (t.includes("Knight") || t.includes("Castle")) return 1;
  if (t.includes("Heirloom") || t.includes("Shelter")) return 6;
  if (t.includes("Reward") || t.includes("Loot")) return 2;
  if (t.includes("Traveller")) return standard;
  if (t.includes("Victory")) return victory;
  return partners === 2 ? Math.ceil(standard / 2) : partners === 4 ? Math.ceil(standard * 0.4) : standard;
}

/** The copies of a card by its type and the cards it is linked with: the later cards of a Traveller line come in
 *  fives and a split pile shares its ten. The back of a double-sided card isn't a card of its own: 0. */
export function usualCopies(c: CardRecord, all: readonly CardRecord[], counts?: Counts): number {
  const group = c.link ? all.filter((x) => x.link === c.link) : [c];
  const backs = new Set(group.map((x) => x.reverse));
  if (backs.has(c.id)) return 0;
  const has = (x: CardRecord, type: string) => cardTypes(x.doc).includes(type);
  const line = group.filter((x) => has(x, "Traveller") && !backs.has(x.id));
  if (line.length > 1 && line.includes(c)) return copiesInGame(c.doc, 1, line[0] === c ? counts : { ...counts, standard: Math.ceil((counts?.standard ?? COUNTS.standard) / 2) });
  const pile = group.filter((x) => !has(x, "Heirloom") && !has(x, "Traveller") && !backs.has(x.id) && shapeOf(x.doc) === "portrait");
  return copiesInGame(c.doc, line.length || !pile.includes(c) ? 1 : pile.length, counts);
}

/** The copies of each card: its own number, or the usual one; or (`copies`) the same number of all. */
export function copiesOf(cards: readonly CardRecord[], all: readonly CardRecord[], copies: number | null, counts?: Counts): number[] {
  return cards.map((c) => {
    if (copies !== null) return copies;
    const usual = usualCopies(c, all, counts);
    return c.link && all.some((x) => x.reverse === c.id && x.link === c.link) ? 0 : c.doc.copies ?? usual;
  });
}
