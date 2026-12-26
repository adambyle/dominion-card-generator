// Cards that belong with another one: what a new one starts with, and what the first gets for it.

import { cardTypes, chars, costNodes, elementsFromMarkup, newElement, plain, SCROLL_START, scrollOf, setScrollKind, shownTypes, TYPE_SEP, type EditorDoc } from "../editor/model";
import type { ScrollKind } from "../render/card";
import { notInSupply } from "./sheet";
import { costOf } from "./stats";

/** "reverse": the other side of a double-sided card. */
export type Partner = "heirloom" | "study" | "traveller" | "pile" | "reverse";

/** The name on a card's Heirloom banner or Study banner, "" if it has another one or none. */
export const scrollName = (doc: EditorDoc, kind: ScrollKind): string => (scrollOf(doc) === kind ? plain(doc.heirloom).replace(/^\s*(Heirloom|Study):\s*/i, "").trim() : "");

const curly = (s: string) => s.replace(/'/g, "’");
const withType = (doc: EditorDoc, type: string) => {
  const types = shownTypes(doc);
  return cardTypes(doc).includes(type) ? doc.types : chars([...(types.length ? types : ["Action"]), type].join(TYPE_SEP));
};

/** The new card; `blank` is what new cards of the set start with. */
export function partnerOf(doc: EditorDoc, kind: Partner, name: string, blank: EditorDoc): EditorDoc {
  const title = chars(curly(name));
  if (kind === "heirloom") return { ...blank, title, types: chars("Treasure - Heirloom"), cost: costNodes({ coin: 2, debt: 0, potion: false }) };
  if (kind === "study") return { ...blank, title, types: chars("Study"), cost: [] };
  if (kind === "pile") return { ...blank, title, types: structuredClone(doc.types) };
  if (kind === "reverse") return { ...blank, title, types: structuredClone(doc.types), cost: structuredClone(doc.cost), ...(doc.shape ? { shape: doc.shape } : {}), ...(doc.plate ? { plate: doc.plate } : {}) };
  // each Traveller costs $1 more than the one before; only the first is in the Supply
  const cost = doc.cost.length ? costNodes({ coin: costOf(doc).coin + 1, debt: 0, potion: false }) : [];
  for (const n of cost) if (n.t === "s") n.v += "*";
  return { ...blank, title, types: chars("Action - Traveller"), cost, elements: elementsFromMarkup("*(This is not in the Supply.)*") };
}

/** Makes the first card name the new one, unless it does already. */
export function mention(doc: EditorDoc, kind: Partner, name: string): void {
  if (kind === "heirloom" || kind === "study") {
    if (kind === "study") doc.types = withType(doc, "Learning");
    if (!scrollName(doc, kind)) doc.heirloom = chars(SCROLL_START[kind] + curly(name));
    setScrollKind(doc, kind);
  } else if (kind === "traveller") {
    doc.types = withType(doc, "Traveller");
    if (doc.elements.some((e) => /exchange (it|this) for/.test(plain(e.nodes)))) return;
    const an = /^[aeiou]/i.test(name) ? "an" : "a";
    // "(This is not in the Supply.)" stays the last line
    const last = doc.elements.findIndex((e) => notInSupply({ ...doc, elements: [e] })), at = last < 0 ? doc.elements.length : last;
    const line = at > 0 && !doc.elements.some((e) => e.kind === "rule") ? [newElement("rule")] : [];
    doc.elements.splice(at, 0, ...line, ...elementsFromMarkup(`When you discard this from play, you may exchange it for ${an} ${curly(name)}.`));
  }
}
