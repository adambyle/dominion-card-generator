// Words in the text of a card that go with a type or a mark on its cost. The checks ask about them (library/check.ts), and the additions
// follow them (shortcuts.ts). English only.

import { plain, type EditorDoc } from "./model";

/** The word on cards that can be overpaid. */
export const OVERPAY = /\boverpay\b/i;

/** Words of the text that go with a type. Each finds nothing on the real cards without that type (tested). */
export const TYPE_WORDS: [type: string, re: RegExp, why: string][] = [
  ["Duration", /^(?!.*(?:discard|this turn)).*\bAt the start of your next turn\b/m, "It does something on your next turn."],
  ["Attack", /\bEach other player (?:(?:with [^.]*? )?discards|gains a Curse)\b/i, "It hurts the other players."],
  ["Reaction", /\breveal this from your hand\b/, "It can be revealed from your hand."],
  ["Liaison", /\+\d+ Favors?\b/, "It gives Favors."],
  ["Fate", /\bBoons?\b/, "It uses Boons."],
  ["Doom", /\bHex(?:es)?\b/, "It uses Hexes."],
  ["Looter", /\bgains? (?:a|\d+) Ruins\b/, "It gives out Ruins."],
  ["Reserve", /\bput this on(?:to)? your Tavern mat\b/i, "It goes on the Tavern mat."],
  ["Traveller", /\bdiscard this from play, you may exchange it for\b/, "It can be exchanged for another card."],
  ["Command", /\bnon-Command\b/, "It plays a non-Command card."],
  ["Shadow", /\bfrom your deck as if in your hand\b/, "It can be played from your deck."],
  ["Victory", /^Worth\b/m, "It is worth VP."],
];
export const typeWords = (type: string): RegExp => TYPE_WORDS.find(([t]) => t === type)![1];

/** What the card says about its own cost or about buying it. The real cards with a * that are in the Supply all do (Grand Market, Peddler). */
export const OWN_COST = /\b(?:can(?:['’]t|not) buy this|this costs|this has the same cost|this card['’]s cost)\b/i;

export const textOf = (doc: EditorDoc): string => doc.elements.map((e) => plain(e.nodes)).join("\n");
/** "This is not in the Supply.", as Horses, Prizes and later Travellers say. */
export const notInSupply = (doc: EditorDoc): boolean => doc.elements.some((e) => /\bThis (?:is not|isn’t|isn't) in the Supply\b/.test(plain(e.nodes)));
