// How a set is made up, beside the real expansions: what its Kingdom cards cost, and how many of them do what every game needs.

import { plain, type EditorDoc } from "../src/editor/model";
import { cleanText, docFor } from "../src/library/realcards";
import { notInSupply } from "../src/editor/cardwords";
import { inKingdom } from "../src/library/sheet";
import { statsOf } from "../src/library/stats";
import { open } from "./edit";
import type { Context, Raw } from "./http";
import { REAL } from "./names";

/** Told from the text, in the same way for real cards and the user's. */
const DOES: [name: string, re: RegExp][] = [
  ["villages", /\+ ?[2-9] Actions\b|\+ ?\d+ Villagers?\b/],
  ["buys", /\+ ?\d+ Buys?\b/],
  ["draw", /\+ ?[2-9] Cards\b|\bdraw until\b/i],
  ["trashers", /(?<!\bthe |\bwhen you |\bwould )\btrash (?!this\b|it\b|pile)/i],
  ["gainers", /(?<!\bwhen you |\bwould )\bgain (?:an?|\d|two|up to|cards?)\b(?! Curse)/i],
];
/** Piles that are in every game, or come with a cost. */
const BASIC = ["Copper", "Silver", "Gold", "Platinum", "Estate", "Duchy", "Province", "Colony", "Curse", "Potion"];

interface Row {
  kingdomCards: number;
  costs: Record<string, number>;
  does: Record<string, number>;
  types: Record<string, number>;
  landscapes: Record<string, number>;
}
function rowOf(docs: readonly EditorDoc[]): Row {
  const kingdom = docs.filter((d) => inKingdom(d) && !notInSupply(d)), { costs, types } = statsOf(kingdom);
  const texts = kingdom.map((d) => d.elements.map((e) => plain(e.nodes)).join("\n"));
  // the labels aren't plain numbers, which would lose their order
  return {
    kingdomCards: kingdom.length, costs: Object.fromEntries(costs.map(([k, n]) => [/^\d+$/.test(k) ? `$${k}` : k, n])),
    does: Object.fromEntries(DOES.map(([k, re]) => [k, texts.filter((t) => re.test(t)).length])), types: Object.fromEntries(types),
    landscapes: Object.fromEntries(statsOf(docs.filter((d) => statsOf([d]).landscape)).types),
  };
}

let real: { rows: Record<string, Row>; all: Row } | undefined;
/** The expansions, and all of their cards together; worked out when first asked for. */
export function realStats(): { rows: Record<string, Row>; all: Row } {
  if (real) return real;
  const docs = REAL.cards.filter((r) => !BASIC.includes(r.name)).map((r) => ({ set: r.set, doc: docFor({ ...r, text: cleanText(r.text ?? ""), text2: r.text2 ? cleanText(r.text2) : r.text2 }) }));
  const rows = Object.entries(REAL.sets).map(([key, name]) => [name, rowOf(docs.filter((d) => d.set === key).map((d) => d.doc))] as const);
  return (real = { rows: Object.fromEntries(rows), all: rowOf(docs.map((d) => d.doc)) });
}

export async function setStats(c: Context, args: Raw): Promise<unknown> {
  const { rows, all } = realStats();
  const note = "Costs: $4 is coins, 8D debt, 3P coins and a Potion. \"does\" is told from the texts by simple patterns, so look at the cards before you rely on a small difference. Cards outside the Supply, basic cards and the backs of cards aren't counted; each card of a split pile is.";
  if (args.set === undefined) return { expansions: rows, note };
  const { lib, id } = await open(c, args.set), cards = lib.cardsOf(id), backs = new Set(cards.map((x) => x.reverse)), set = rowOf(cards.filter((x) => !backs.has(x.id)).map((x) => x.doc));
  // what as many real Kingdom cards would have
  const share = (r: Record<string, number>) => Object.fromEntries(Object.entries(r).map(([k, n]) => [k, Math.round((10 * n * set.kingdomCards) / all.kingdomCards) / 10] as const).filter(([, n]) => n >= 0.5));
  return { set, usual: { kingdomCards: set.kingdomCards, costs: share(all.costs), does: share(all.does), types: share(all.types) }, expansions: rows, note: `"usual" is what as many Kingdom cards of all expansions have on average. ${note}` };
}
