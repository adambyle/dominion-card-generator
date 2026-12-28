// The Randomizer of a split pile: one card that stands for all of them, made like those of the real piles. It is an ordinary
// card of the set, linked with the pile, whose document says `randomizer`. A pile without one gets it when it is printed.

import { cardTypes, chars, isEmpty, newElement, plain, shapeOf, shownTypes, TYPE_SEP, type EditorDoc } from "../editor/model";
import { cardName, type CardRecord, type Counts, type Library } from "./library";
import { KNOWN_TYPES } from "./realcards";
import { copiesOf, inKingdom, splitPile } from "./sheet";
import { costOf } from "./stats";

/** The types that say how a card is used; a pile has one of its top card's only if the others don't contradict it. */
const BASIC = ["Action", "Treasure", "Victory", "Night", "Curse"];
/** Types that only the cards of one pile have. */
const OF_PILE = ["Knight", "Castle", "Augur", "Clash", "Fort", "Odyssey", "Townsfolk", "Wizard"];

const IRREGULAR: [RegExp, string][] = [[/(folk|sheep|fish|deer)$/i, "$1"], [/([^aeiou])y$/i, "$1ies"], [/([a-z])man$/, "$1men"], [/(thie|el|wol|dwar|shel|hal)f$/i, "$1ves"], [/(kni|li|wi)fe$/i, "$1ves"], [/(s|x|z|ch|sh)$/i, "$1es"]];
/** "Augur" → "Augurs", "Odyssey" → "Odysseys", "Townsfolk" stays. */
export function plural(word: string): string {
  if (/[^su]s$/i.test(word)) return word; // Ruins
  const rule = IRREGULAR.find(([re]) => re.test(word));
  return rule ? word.replace(...rule) : `${word}s`;
}

/** The type that makes these cards a pile (Castle, Augur), as they show it: all of them have it, and no other pile does. */
export function pileType(pile: readonly CardRecord[], all: readonly CardRecord[]): string | undefined {
  const rest = all.filter((c) => !pile.some((x) => x.id === c.id) && inKingdom(c.doc)), top = cardTypes(pile[0]!.doc);
  const at = top.findIndex((t) => (OF_PILE.includes(t) || !KNOWN_TYPES.has(t)) && pile.every((c) => cardTypes(c.doc).includes(t)) && !rest.some((c) => cardTypes(c.doc).includes(t)));
  return at < 0 ? undefined : shownTypes(pile[0]!.doc)[at];
}

/** The top card's types. If the cards have one of the basic types in common, the top card's others go: the Castles are Victory - Castle, though the
 *  first is a Treasure too. */
function typesOf(pile: readonly CardRecord[]): string[] {
  const top = pile[0]!.doc, names = cardTypes(top), common = (t: string) => pile.every((c) => cardTypes(c.doc).includes(t));
  const some = names.some((t) => BASIC.includes(t) && common(t));
  return shownTypes(top).filter((_, i) => !some || !BASIC.includes(names[i]!) || common(names[i]!));
}

const list = (names: readonly string[]): string => (names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")}, and ${names.at(-1)}`);
const copiesText = (n: number) => `${n} ${n === 1 ? "copy" : "copies"}`;

/** Knights: one of each, and most cost the same, so there is no order from cheap to expensive. */
function shuffled(pile: readonly CardRecord[], copies: readonly number[]): boolean {
  const costs = pile.map((c) => costOf(c.doc).label);
  return pile.length > 2 && copies.every((n) => n === 1) && costs.some((x) => costs.filter((y) => y === x).length >= pile.length - 1);
}

/** How the pile is set up, in the words of real Randomizers. */
function textOf(pile: readonly CardRecord[], copies: readonly number[], type: string | undefined): string {
  const names = pile.map((c) => cardName(c.doc)), types = type && plural(type);
  if (shuffled(pile, copies)) {
    return `Shuffle ${types ? `the ${types} pile before each game with the ${types}` : "this pile before each game with it"}. Keep it face down except for the top card, which is the only one that can be bought or gained.`;
  }
  // the Castles: too many to name, by cost
  if (type && pile.length > 4 && copies.every((n) => n <= 2)) {
    return `Sort the ${type} pile by cost, putting the more expensive ${types} on the bottom. ${copies.includes(2) ? `For a 2-player game, use only one of each ${type}. ` : ""}Only the top card of the pile can be gained or bought.`;
  }
  const same = copies.every((n) => n === copies[0]);
  return `This pile starts the game with ${same ? `${copiesText(copies[0]!)} each of ${list(names)}` : list(names.map((n, i) => `${copiesText(copies[i]!)} of ${n}`))}, in that order. Only the top card can be gained or bought.`;
}

/** The cost of the top card, or what most Knights cost. */
function costFrom(pile: readonly CardRecord[], copies: readonly number[]): CardRecord {
  if (!shuffled(pile, copies)) return pile[0]!;
  const labels = pile.map((c) => costOf(c.doc).label), often = (x: string) => labels.filter((y) => y === x).length;
  return pile[labels.findIndex((x) => labels.every((y) => often(y) <= often(x)))]!;
}

export type FromPile = Pick<EditorDoc, "title" | "types" | "cost" | "elements">;
/** What the Randomizer says about its pile as it is now; `pile` is in the order of the set, the top card first. */
export function sayPile(pile: readonly CardRecord[], all: readonly CardRecord[], counts?: Counts): FromPile {
  const copies = copiesOf(pile, all, null, counts), type = pileType(pile, all);
  return {
    title: chars(type ? plural(type) : pile.map((c) => cardName(c.doc)).join("/")), types: chars(typesOf(pile).join(TYPE_SEP)),
    cost: structuredClone(costFrom(pile, copies).doc.cost), elements: [newElement("para", chars(textOf(pile, copies, type)))],
  };
}

/** The top card's art, as it lies there, and who made it. */
export function topArt(pile: readonly CardRecord[]): Pick<EditorDoc, "art" | "creditLeft"> {
  const { art, creditLeft } = pile[0]!.doc;
  return structuredClone({ art: art && (shapeOf(pile[0]!.doc) === "portrait" ? art : { id: art.id }), creditLeft });
}
/** All who made the art of these cards: "Illustration: Hans Krill, Julien Delval". */
export function allCredits(docs: readonly EditorDoc[]): EditorDoc["creditLeft"] {
  const said = [...new Set(docs.map((d) => plain(d.creditLeft).trim()).filter(Boolean))], lead = /^[^:]+:\s*/;
  return chars(said.length < 2 ? said[0] ?? "" : (lead.exec(said[0]!)?.[0] ?? "") + [...new Set(said.map((s) => s.replace(lead, "")))].join(", "));
}

/** A new Randomizer for the pile. `blank` is what new cards of the set start with. */
export function randomizerFor(pile: readonly CardRecord[], all: readonly CardRecord[], blank: EditorDoc, counts?: Counts): EditorDoc {
  const top = pile[0]!.doc, { art, creditLeft } = topArt(pile), doc: EditorDoc = { ...blank, ...sayPile(pile, all, counts), randomizer: true, creditLeft, creditRight: structuredClone(top.creditRight), icon: top.icon };
  if (art) doc.art = art;
  // colors by hand go along when they are for the same types
  if (plain(doc.types) === shownTypes(top).join(TYPE_SEP)) Object.assign(doc, { color1: top.color1, color2: top.color2, boxStyle: top.boxStyle, ...(top.boxColor ? { boxColor: top.boxColor } : {}) });
  if (top.level !== undefined) doc.level = top.level;
  return doc;
}

/** The split pile that a card of the library is in, or is the Randomizer of; [] for others. */
export const pileIn = (lib: Library, id: string): CardRecord[] => splitPile(lib.card(id)!, lib.cardsOf(lib.card(id)!.setId));
export const randomizerIn = (lib: Library, id: string): CardRecord | undefined => lib.linked(id).find((c) => c.doc.randomizer);
/** The Randomizer that a pile gets when it is printed without one of its own. */
export function autoRandomizer(lib: Library, id: string): EditorDoc {
  const { setId } = lib.card(id)!;
  return randomizerFor(pileIn(lib, id), lib.cardsOf(setId), lib.blankCard(setId), lib.set(setId)?.counts);
}

/** The cards that the Randomizer's text leaves out although it names others: the pile has changed since it was written. */
export function unnamed(doc: EditorDoc, pile: readonly CardRecord[]): string[] {
  const text = doc.elements.filter((e) => !isEmpty(e)).map((e) => plain(e.nodes)).join("\n"), names = pile.map((c) => cardName(c.doc)), out = names.filter((n) => !text.includes(n));
  return out.length < names.length ? out : [];
}
