// Cards that belong with another one: what a new one starts with, and what the first gets for it.

import { cardTypes, chars, costNodes, elementsFromMarkup, newElement, plain, TYPE_SEP, type EditorDoc } from "../editor/model";
import { costOf } from "./stats";

export type Partner = "heirloom" | "traveller" | "pile";
const HEIRLOOM = /^\s*Heirloom:\s*/i;

/** The name on a card's Heirloom scroll. */
export const heirloomOf = (doc: EditorDoc): string => plain(doc.heirloom).replace(HEIRLOOM, "").trim();

const curly = (s: string) => s.replace(/'/g, "’");
const withType = (doc: EditorDoc, type: string) => {
  const types = cardTypes(doc);
  return types.includes(type) ? doc.types : chars([...(types.length ? types : ["Action"]), type].join(TYPE_SEP));
};

/** The new card; `blank` is what new cards of the set start with. */
export function partnerOf(doc: EditorDoc, kind: Partner, name: string, blank: EditorDoc): EditorDoc {
  const title = chars(curly(name));
  if (kind === "heirloom") return { ...blank, title, types: chars("Treasure - Heirloom"), cost: costNodes({ coin: 2, debt: 0, potion: false }) };
  if (kind === "pile") return { ...blank, title, types: structuredClone(doc.types) };
  // each Traveller costs $1 more than the one before
  const { coin } = costOf(doc);
  return { ...blank, title, types: chars("Action - Traveller"), cost: doc.cost.length ? costNodes({ coin: coin + 1, debt: 0, potion: false }) : [] };
}

/** Makes the first card name the new one, unless it does already. */
export function mention(doc: EditorDoc, kind: Partner, name: string): void {
  if (kind === "heirloom") {
    doc.scroll = true;
    if (!heirloomOf(doc)) doc.heirloom = chars(`Heirloom: ${curly(name)}`);
  } else if (kind === "traveller") {
    doc.types = withType(doc, "Traveller");
    if (doc.elements.some((e) => /exchange (it|this) for/.test(plain(e.nodes)))) return;
    const an = /^[aeiou]/i.test(name) ? "an" : "a";
    if (doc.elements.length && !doc.elements.some((e) => e.kind === "rule")) doc.elements.push(newElement("rule"));
    doc.elements.push(...elementsFromMarkup(`When you discard this from play, you may exchange it for ${an} ${curly(name)}.`));
  }
}
