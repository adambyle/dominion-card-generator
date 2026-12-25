// Lays cards out on sheets of paper, at the size of real ones. All in millimeters, from the top left.

import { cardTypes, shapeOf, type EditorDoc } from "../editor/model";
import { sameType, type CardRecord, type Counts } from "./library";

/** A real card. */
export const CARD_MM = { w: 59, h: 91 };
/** Card pixels in a millimeter. Cards are drawn like the wiki's scans: 600 dots per inch, without most of the black
 *  margin. So a drawing is 53.3 x 85.3 mm, and lies in the middle of the card with 2.8 mm of black around it (measured
 *  on a real card, docs/generator.md). */
export const DPMM = 600 / 25.4;
export const PAPERS = { a4: { name: "A4", w: 210, h: 297 }, letter: { name: "Letter", w: 215.9, h: 279.4 } };
export type Paper = keyof typeof PAPERS;

export interface SheetOptions {
  paper: Paper;
  /** More of each side beyond where it is cut, or 0. */
  bleed: number;
}

/** Most printers can't print closer to the edge. Cut marks are there too: they need 4 mm more beside the cards. */
const MARGIN = 5;

export interface Grid {
  /** The page, always upright. */
  w: number;
  h: number;
  /** Whether portrait cards lie on their side, as more fit then. */
  lying: boolean;
  /** The size of a card as it lies here. */
  card: { w: number; h: number };
  /** The cards' cut edges. */
  xs: number[];
  ys: number[];
}

export function gridFor({ paper, bleed }: SheetOptions): Grid {
  const { w, h } = PAPERS[paper];
  const fit = (lying: boolean): Grid => {
    const card = lying ? { w: CARD_MM.h, h: CARD_MM.w } : CARD_MM;
    const at = (room: number, size: number) => {
      const s = size + 2 * bleed, n = Math.floor((room - 2 * MARGIN) / s);
      return Array.from({ length: n }, (_, i) => (room - n * s) / 2 + i * s + bleed);
    };
    return { w, h, lying, card, xs: at(w, card.w), ys: at(h, card.h) };
  };
  const [up, lying] = [fit(false), fit(true)];
  return perPage(lying) > perPage(up) ? lying : up;
}

export const perPage = (g: Grid): number => g.xs.length * g.ys.length;

/** As in real games: Kingdom cards, Victory cards, and Events and other landscapes. */
export const COUNTS: Required<Omit<Counts, "types">> = { standard: 10, victory: 12, landscape: 1 };

/** The size of the pile that the set gives to a type of the card; the first such type counts. */
function ownPile(doc: EditorDoc, { types = {} }: Counts): number | undefined {
  const sizes = Object.entries(types);
  return cardTypes(doc).map((t) => sizes.find(([k]) => sameType(k, t))?.[1]).find((n) => n !== undefined);
}

/** How many of a card the game would come with. `partners`: how many cards share its pile, itself included. */
export function copiesInGame(doc: EditorDoc, partners = 1, counts: Counts = {}): number {
  const { standard, victory, landscape } = { ...COUNTS, ...counts };
  const t = cardTypes(doc), own = ownPile(doc, counts), share = (pile: number) => (partners === 2 ? Math.ceil(pile / 2) : partners === 4 ? Math.ceil(pile * 0.4) : pile);
  if (own !== undefined) return share(own);
  if (shapeOf(doc) === "landscape") return landscape;
  if (t.includes("Knight") || t.includes("Castle")) return 1;
  if (t.includes("Heirloom") || t.includes("Shelter")) return 6;
  if (t.includes("Reward") || t.includes("Loot")) return 2;
  if (t.includes("Traveller")) return standard;
  if (t.includes("Victory")) return victory;
  return share(standard);
}

/** The copies of a card by its type and the cards it is linked with: the later cards of a Traveller line come in
 *  fives and a split pile shares its ten. The back of a double-sided card isn't a card of its own: 0. */
export function usualCopies(c: CardRecord, all: readonly CardRecord[], counts?: Counts): number {
  const group = c.link ? all.filter((x) => x.link === c.link) : [c];
  const backs = new Set(group.map((x) => x.reverse));
  if (backs.has(c.id)) return 0;
  const has = (x: CardRecord, type: string) => cardTypes(x.doc).includes(type);
  const line = group.filter((x) => has(x, "Traveller") && !backs.has(x.id));
  // by id: `c` may be a newer state of the one in the list
  const isIt = (x: CardRecord) => x.id === c.id;
  if (line.length > 1 && line.some(isIt)) return Math.ceil(copiesInGame(c.doc, 1, counts) / (isIt(line[0]!) ? 1 : 2));
  const pile = group.filter((x) => !has(x, "Heirloom") && !has(x, "Traveller") && !backs.has(x.id) && shapeOf(x.doc) === "portrait");
  return copiesInGame(c.doc, line.length || !pile.some(isIt) ? 1 : pile.length, counts);
}

/** Types of cards that are not in a Kingdom pile. */
const NOT_KINGDOM = ["Heirloom", "Shelter", "Reward", "Prize", "Loot", "Spirit", "Zombie", "Ruins", "Curse"];

/** The Kingdom piles that these cards are from, each by its first card: a split pile or a Traveller line is one pile.
 *  That card is on the pile's randomizer. */
export function kingdomPiles(cards: readonly CardRecord[], all: readonly CardRecord[]): CardRecord[] {
  const backs = new Set(all.map((x) => x.reverse));
  const inPile = (x: CardRecord) => !backs.has(x.id) && shapeOf(x.doc) === "portrait" && !cardTypes(x.doc).some((t) => NOT_KINGDOM.includes(t));
  return [...new Set(cards.filter(inPile).map((c) => (c.link && all.find((x) => x.link === c.link && inPile(x))) || c))];
}

/** The copies of each card: its own number, or the usual one; or (`copies`) the same number of all. */
export function copiesOf(cards: readonly CardRecord[], all: readonly CardRecord[], copies: number | null, counts?: Counts): number[] {
  return cards.map((c) => {
    if (copies !== null) return copies;
    const usual = usualCopies(c, all, counts);
    return c.link && all.some((x) => x.reverse === c.id && x.link === c.link) ? 0 : c.doc.copies ?? usual;
  });
}
