// The rules about cards as text: a line for each line, with the markup of cardtext.ts, "- " in front of a bullet. Card files have
// them this way, and a set keeps its own rules (`SetRecord.rules`) as this text.

import type { Node } from "../editor/model";
import { joinLines, ruleLines, tidy, type RuleLine } from "../editor/rules";
import { isOwnSym, type OwnSym } from "../text/markup";
import { readText, writeText, type SymbolNames } from "./cardtext";

/** Letters that the rules of a set may have, markup included. */
export const RULES_MOST = 30_000;

/** A line of rules; "- " in front makes a list. */
export function writeRule({ bullet, nodes }: RuleLine, names?: SymbolNames): string {
  const text = writeText(nodes, true, names);
  return bullet ? `- ${text}` : text.replace(/^- /, "\\- ");
}
const readRule = (v: unknown) => {
  const raw = typeof v === "string" ? v : typeof v === "number" ? String(v) : "", bullet = raw.startsWith("- ");
  return { bullet, nodes: readText(bullet ? raw.slice(2) : raw, true) };
};
/** From one text, or a list of its lines. */
export function readRules(v: unknown): Node[] {
  const lines = typeof v === "string" ? v.split(/\r?\n/) : Array.isArray(v) ? v : [], nodes = joinLines(lines.map(readRule));
  tidy({ nodes, caret: { i: 0 }, anchor: null, pending: null });
  return nodes;
}
export const writeRules = (nodes: readonly Node[], names?: SymbolNames): string => (nodes.length ? ruleLines(nodes).map((l) => writeRule(l, names)).join("\n") : "");

export const symbolsInRules = (rules: string | undefined): OwnSym[] => [...new Set(readRules(rules).flatMap((n) => (n.t === "s" && isOwnSym(n.s) ? [n.s] : [])))];
/** The same rules with other names or ids for the set's own symbols; those without one go. */
export function renameSymbols(rules: string, nameOf: (id: string) => string | undefined): string {
  return writeRules(readRules(rules).flatMap((n): Node[] => {
    if (n.t !== "s" || !isOwnSym(n.s)) return [n];
    const name = nameOf(n.s.slice(4));
    return name ? [{ ...n, s: `own:${name}` }] : [];
  }));
}

/** Rules that were changed in two places since `was`: theirs, with the lines that came and went here. No new line is lost. */
export function mergeRules(was = "", mine = "", theirs = ""): string {
  if (mine === was || mine === theirs) return theirs;
  if (theirs === was) return mine;
  const lines = (s: string) => (s ? s.split("\n") : []), old = new Set(lines(was)), own = lines(mine), there = lines(theirs), has = new Set(there);
  const out = there.filter((l) => !l || !old.has(l) || own.includes(l));
  own.forEach((l, i) => {
    if (!l || old.has(l) || has.has(l)) return;
    const before = own.slice(0, i).reverse().find((x) => x && out.includes(x));
    out.splice(before === undefined ? (i ? out.length : 0) : out.lastIndexOf(before) + 1, 0, l);
  });
  return out.join("\n");
}
