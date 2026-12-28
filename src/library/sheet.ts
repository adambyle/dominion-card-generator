// Lays cards out on sheets of paper, at the size of real ones. All in millimeters, from the top left.

import type { Cut } from "../render/shapes";
import { bigParts, cardTypes, isEmpty, lies, plain, shapeOf, type EditorDoc } from "../editor/model";
import { sameType, type CardRecord, type Counts } from "./library";

/** A real card. */
export const CARD_MM = { w: 59, h: 91 };
/** A player mat, measured on scans of real ones (docs/card-formatting.md). */
export const MAT_MM = { w: 125, h: 81 };
/** The size of each as it is held, in mm. */
export const SIZES: Record<Cut, { w: number; h: number }> = { portrait: CARD_MM, landscape: { w: CARD_MM.h, h: CARD_MM.w }, mat: MAT_MM };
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
  /** Whether portrait cards (or mats, which are wide) lie on their side, as more fit then. */
  lying: boolean;
  /** The size of a card as it lies here. */
  card: { w: number; h: number };
  /** The cards' cut edges. */
  xs: number[];
  ys: number[];
}

export function gridFor({ paper, bleed }: SheetOptions, piece: { w: number; h: number } = CARD_MM): Grid {
  const { w, h } = PAPERS[paper];
  const fit = (lying: boolean): Grid => {
    const card = lying ? { w: piece.h, h: piece.w } : piece;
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

/** "This is not in the Supply.", as Horses, Prizes and later Travellers say. */
export const notInSupply = (doc: EditorDoc): boolean => doc.elements.some((e) => /\bThis (?:is not|isn’t|isn't) in the Supply\b/.test(plain(e.nodes)));

/** Piles that a type gives its own size (docs/dominion.md). The first that fits counts. */
const TYPE_PILES: [types: string[], copies: number][] = [
  [["Knight", "Castle", "Prize", "Zombie"], 1], [["Reward", "Loot"], 2], [["Heirloom", "Shelter"], 6], [["Curse"], 30],
];

/** Of the cards that every game needs, and that have nothing but a picture (docs/dominion.md). */
const BASE_PILES: Record<string, number> = { copper: 60, silver: 40, gold: 30, platinum: 12, potion: 16, estate: 24, duchy: 12, province: 12, colony: 12, curse: 30 };
/** A full-art card with nothing but what it is worth, like the base cards. */
const isBase = (doc: EditorDoc): boolean => shapeOf(doc) === "full-art" && doc.elements.every((e) => e.kind === "value" || !!bigParts(e.nodes) || isEmpty(e));

/** How many of a card the game would come with. `partners`: how many cards share its pile, itself included. */
export function copiesInGame(doc: EditorDoc, partners = 1, counts: Counts = {}): number {
  const { standard, victory, landscape } = { ...COUNTS, ...counts };
  const t = cardTypes(doc), own = ownPile(doc, counts), share = (pile: number) => (partners === 2 ? Math.ceil(pile / 2) : partners === 4 ? Math.ceil(pile * 0.4) : pile);
  // of a split pile (randomizer.ts)
  if (doc.randomizer) return 1;
  if (own !== undefined) return share(own);
  // one for each player
  if (shapeOf(doc) === "mat") return 6;
  if (shapeOf(doc) === "pile-marker") return 1;
  const base = isBase(doc) && BASE_PILES[plain(doc.title).trim().toLowerCase()];
  if (base) return base;
  // each player may need a State of their own
  if (shapeOf(doc) === "landscape") return t.includes("State") ? 6 : landscape;
  const special = TYPE_PILES.find(([types]) => types.some((x) => t.includes(x)));
  if (special) return special[1];
  // a Victory card of a split pile is one of its parts like the others (Territory)
  if (t.includes("Victory") && !t.includes("Traveller") && share(standard) === standard) return victory;
  return share(standard);
}

/** What the links of a card say about it. */
export type Linked = Pick<CardRecord, "id" | "doc" | "link" | "reverse">;

/** Whether these linked cards are Liaisons with the same Ally, or Omens with the same Prophecy: each has a pile of its own. */
export const apart = (group: readonly Linked[]): boolean => [["Ally", "Liaison"], ["Prophecy", "Omen"]].some(([land, kind]) =>
  group.some((x) => cardTypes(x.doc).includes(land!)) && group.filter((x) => !x.doc.randomizer && cardTypes(x.doc).includes(kind!) && !group.some((y) => y.reverse === x.id)).length > 1);

/** The copies of a card by its type and the cards it is linked with: the later cards of a Traveller line come in
 *  fives and a split pile shares its ten. The back of a double-sided card isn't a card of its own: 0. */
export function usualCopies(c: CardRecord, all: readonly CardRecord[], counts?: Counts): number {
  const group = c.link ? all.filter((x) => x.link === c.link) : [c];
  const backs = new Set(group.map((x) => x.reverse));
  if (backs.has(c.id)) return 0;
  if (c.doc.randomizer) return 1;
  const has = (x: CardRecord, type: string) => cardTypes(x.doc).includes(type) && !x.doc.randomizer;
  const line = group.filter((x) => has(x, "Traveller") && !backs.has(x.id));
  // by id: `c` may be a newer state of the one in the list
  const isIt = (x: CardRecord) => x.id === c.id;
  const pile = group.filter((x) => !has(x, "Heirloom") && !has(x, "Traveller") && !backs.has(x.id) && !x.doc.randomizer && lies(x.doc) === "portrait");
  // the last of a line is no Traveller itself (Champion, Teacher)
  if (line.length > 1 && [...line, ...pile].some(isIt)) return Math.ceil(copiesInGame(c.doc, 1, counts) / (isIt(line[0]!) ? 1 : 2));
  return copiesInGame(c.doc, line.length || !pile.some(isIt) || apart(group) ? 1 : pile.length, counts);
}

/** Types of cards that are not in a Kingdom pile. */
const NOT_KINGDOM = ["Heirloom", "Shelter", "Reward", "Prize", "Loot", "Spirit", "Zombie", "Ruins", "Curse"];

/** Whether a card is in a Kingdom pile by its own look; later Travellers are, as they lead to the first of their line. */
export const inKingdom = (doc: EditorDoc): boolean => lies(doc) === "portrait" && !doc.randomizer && !isBase(doc) && !cardTypes(doc).some((t) => NOT_KINGDOM.includes(t)) && (!notInSupply(doc) || cardTypes(doc).includes("Traveller"));

/** The cards of the split pile that a card is in, or is the Randomizer of, the top one first; [] if it isn't in one. */
export function splitPile<T extends Linked>(c: T, all: readonly T[]): T[] {
  const group = c.link ? all.filter((x) => x.link === c.link) : [], backs = new Set(group.map((x) => x.reverse));
  if (apart(group) || group.some((x) => cardTypes(x.doc).includes("Traveller"))) return [];
  const pile = group.filter((x) => !backs.has(x.id) && inKingdom(x.doc));
  return pile.length > 1 && (c.doc.randomizer || pile.some((x) => x.id === c.id)) ? pile : [];
}

/** The Kingdom piles that these cards are from, each by its first card: a split pile or a Traveller line is one pile.
 *  Unless a split pile has a Randomizer of its own (randomizer.ts), that card is what stands for it. */
export function kingdomPiles(cards: readonly CardRecord[], all: readonly CardRecord[]): CardRecord[] {
  const backs = new Set(all.map((x) => x.reverse));
  const inPile = (x: CardRecord) => !backs.has(x.id) && inKingdom(x.doc);
  return [...new Set(cards.filter(inPile).map((c) => (c.link && !apart(all.filter((x) => x.link === c.link)) && all.find((x) => x.link === c.link && inPile(x))) || c))];
}

/** The copies of each card: its own number, or the usual one; or (`copies`) the same number of all. */
export function copiesOf(cards: readonly CardRecord[], all: readonly CardRecord[], copies: number | null, counts?: Counts): number[] {
  return cards.map((c) => {
    if (copies !== null) return copies;
    const usual = usualCopies(c, all, counts);
    return c.link && all.some((x) => x.reverse === c.id && x.link === c.link) ? 0 : c.doc.copies ?? usual;
  });
}
