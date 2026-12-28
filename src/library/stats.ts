// Facts about the cards of a set: what they cost, how many there are of each kind, and orders to
// look at them in.

import { CUTS } from "../render/shapes";
import { cutOf, lies, shapeOf, shownTypes, valuePieces, type EditorDoc } from "../editor/model";
import { isOwnSym } from "../text/markup";
import { cardName, type CardRecord } from "./library";

export type Sort = "set" | "name" | "cost" | "type" | "added";

export interface Cost {
  coin: number;
  debt: number;
  potion: number;
  /** "4", "3P", "8D", "4 8D"; "None" without a cost. */
  label: string;
}

export function costOf(doc: EditorDoc): Cost {
  const pieces = valuePieces(doc.cost).filter((p) => p.sym !== "vp");
  const sum = (sym: string) => pieces.filter((p) => p.sym === sym).reduce((n, p) => n + (parseInt(p.value.replace(/^\D+/, ""), 10) || 0), 0);
  const potion = pieces.filter((p) => p.sym === "potion").length;
  const [coin, debt] = [sum("coin"), sum("debt")];
  const has = (sym: string) => pieces.some((p) => p.sym === sym);
  // costs that go together are one label: "3P"; debt and symbols of one's own stand apart: "4 8D", "4 2★"
  const others = pieces.filter((p) => isOwnSym(p.sym)).map((p) => `${p.value}★`);
  const label = [`${has("coin") ? coin : ""}${"P".repeat(potion)}`, has("debt") ? `${debt}D` : "", ...others].filter(Boolean).join(" ");
  return { coin, debt, potion, label: label || "None" };
}

const byCost = (a: Cost, b: Cost) => Number(a.label === "None") - Number(b.label === "None") || a.coin - b.coin || a.potion - b.potion || a.debt - b.debt;
const byName = (a: EditorDoc, b: EditorDoc) => cardName(a).localeCompare(cardName(b), undefined, { numeric: true, sensitivity: "base" });

/** `apart` puts landscapes after the portrait cards, and mats last, except in the set's own order. */
export function sortCards(cards: readonly CardRecord[], sort: Sort, apart = true): CardRecord[] {
  if (sort === "set") return [...cards];
  const key = new Map(cards.map((c) => [c, { cost: costOf(c.doc), land: apart ? CUTS.indexOf(cutOf(c.doc)) : 0, types: shownTypes(c.doc).join(" - ") }]));
  return [...cards].sort((a, b) => {
    const [x, y] = [key.get(a)!, key.get(b)!];
    if (sort === "added") return x.land - y.land || a.created - b.created;
    const first = x.land - y.land || (sort === "cost" ? byCost(x.cost, y.cost) : sort === "type" ? x.types.localeCompare(y.types) || byCost(x.cost, y.cost) : 0);
    return first || byName(a.doc, b.doc);
  });
}

/** The cards in a new order for the set. Linked cards stay together in their own order, where the first of them
 *  belongs. */
export function arrange(cards: readonly CardRecord[], by: "name" | "cost" | "type" | "added"): CardRecord[] {
  const groups = new Map<string, CardRecord[]>();
  for (const c of cards) groups.set(c.link ?? c.id, [...(groups.get(c.link ?? c.id) ?? []), c]);
  const first = [...groups.values()].map((g) => g[0]!);
  const sorted = by === "added" ? first.sort((a, b) => a.created - b.created) : sortCards(first, by);
  return sorted.flatMap((c) => groups.get(c.link ?? c.id)!);
}

export interface Stats {
  portrait: number;
  landscape: number;
  /** Portrait cards per cost, cheapest first. */
  costs: [label: string, count: number][];
  /** Cards per type, most common first; a card with two types counts for both. */
  types: [label: string, count: number][];
}

export function statsOf(all: readonly EditorDoc[]): Stats {
  const docs = all.filter((d) => !d.randomizer); // it stands for cards that are counted
  const portrait = docs.filter((d) => lies(d) === "portrait");
  const count = (labels: string[]) => {
    const n = new Map<string, number>();
    for (const l of labels) n.set(l, (n.get(l) ?? 0) + 1);
    return [...n];
  };
  return {
    portrait: portrait.length,
    landscape: docs.filter((d) => shapeOf(d) === "landscape").length,
    costs: count(portrait.map((d) => costOf(d)).sort(byCost).map((c) => c.label)),
    types: count(docs.flatMap((d) => [...new Set(shownTypes(d))])).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
  };
}
