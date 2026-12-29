// Suggestions that bring rules text in line with how current Dominion cards are worded. They only
// suggest: nothing changes until the user takes one. Every rule leaves the real cards alone (tested
// against all of them), so a suggestion is worth reading.

import { boldAt, autoBold, type EditorDoc, type Node, type TextElement } from "./model";
import { pref, type Pref } from "./prefs";
import type { Sym } from "../text/markup";

export interface Hint {
  /** Rule and words: what an ignored suggestion is remembered by. */
  key: string;
  /** The element and the range of its nodes to replace. */
  el: number;
  from: number;
  to: number;
  put: Node[];
  /** What it says now and what it could say, for display ("$2" for symbols). */
  was: string;
  now: string;
}

const SIGN: Record<string, string> = { coin: "$", debt: "debt", potion: "potion", vp: "VP", sun: "Sun", book: "Book" };
/** One character per node, so that places in the text are places in the nodes. */
const flat = (nodes: readonly Node[]) => nodes.map((n) => (n.t === "c" ? n.c[0]! : "\uE000")).join("");
const say = (nodes: readonly Node[]) => nodes.map((n) => (n.t === "c" ? n.c : n.s === "coin" ? `$${n.v}` : `${n.v}${SIGN[n.s] ?? "(symbol)"}`)).join("");

type Put = string | Node;
interface Rule {
  id: string;
  re: RegExp;
  /** What takes the place of the match; null = fine as it is. */
  put: (m: RegExpExecArray) => Put[] | null;
}

const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
/** Follows the capital of the word it replaces. */
const like = (was: string, now: string) => (/^\p{Lu}/u.test(was) ? cap(now) : now);
const swap = (id: string, re: RegExp, now: string): Rule => ({ id, re, put: (m) => [like(m[0], now)] });
const CARDS = "Copper|Silver|Gold|Platinum|Estate|Duchy|Province|Colony|Curse";
const sym = (s: Sym, v = ""): Node => ({ t: "s", s, v });

const RULES: Rule[] = [
  { id: "bonus", re: /\+(\d+) ?(card|action|buy|villager)(s?)\b/gi, put: (m) => [`+${m[1]} ${cap(m[2]!.toLowerCase())}${m[1] === "1" ? "" : "s"}`] },
  { id: "bonus", re: /\+(\d+) ?coffers?\b/gi, put: (m) => [`+${m[1]} Coffers`] },
  { id: "draw", re: /(?<=^|[.:\n] ?)Draw (a|\d+) cards?(?=[.\n]|$)/g, put: (m) => [m[1] === "a" || m[1] === "1" ? "+1 Card" : `+${m[1]} Cards`] },
  { id: "coins", re: /(\d+) coins?\b(?! tokens?)/gi, put: (m) => [sym("coin", m[1])] },
  { id: "vp", re: /(?<=\d ?)(?:victory points?|VPs?)\b/gi, put: () => [sym("vp")] },
  swap("trash", /\bgraveyard\b|\btrash pile\b/gi, "trash"),
  swap("discard", /\bdiscard deck\b/gi, "discard pile"),
  swap("deck", /\b(?:draw pile|draw deck|library)\b/gi, "deck"),
  { id: "buy", re: /\bpurchas(?:es?|ed|ing)\b/gi, put: (m) => [like(m[0], { e: "buy", es: "buys", ed: "bought", ing: "buying" }[m[0].slice(7).toLowerCase()]!)] },
  swap("others", /\b(?:each opponent|every opponent|(?:all|every) other players?)\b/gi, "each other player"),
  swap("others", /\b(?:your|all) opponents\b/gi, "the other players"),
  swap("they", /\b(?:he or she|he\/she|s\/he)\b/gi, "they"),
  swap("they", /\b(?:his or her|his\/her)\b/gi, "their"),
  { id: "name", re: new RegExp(`\\b(${CARDS}) card\\b`, "gi"), put: (m) => [cap(m[1]!.toLowerCase())] },
  { id: "capital", re: /\b(action|treasure|victory|attack|reaction|duration|night) (?=cards?\b|phases?\b)/g, put: (m) => [`${cap(m[1]!)} `] },
  { id: "capital", re: /\b(copper|silver|gold|platinum|estate|duchy|duchies|province|colony|colonies|curse|treasure)(s?)\b/g, put: (m) => [cap(m[0])] },
  { id: "capital", re: /\bsupply\b(?! pile)/g, put: () => ["Supply"] },
  { id: "phase", re: /\b(?:buy|clean[- ]?up) phase\b/gi, put: (m) => [/^b/i.test(m[0]) ? "Buy phase" : "Clean-up phase"] },
  { id: "costing", re: /\b(?:worth|(?:that|which) costs?|with a cost of) up to\b/gi, put: () => ["costing up to"] },
  { id: "costing", re: /\b(?:that|which) costs? exactly\b/gi, put: () => ["costing exactly"] },
  { id: "start", re: /\bbeginning of\b/gi, put: () => ["start of"] },
  { id: "play", re: /\bin (?:your|the) play area\b/gi, put: () => ["in play"] },
  { id: "this", re: /\b((?:play|plays|discard|gain|trash|trashing|reveal|buy|exchange) this) card\b/gi, put: (m) => [m[1]!] },
  { id: "an", re: /\b(a|A) (?=[AEIO][a-z]|[aeio][a-z]+ card)(?!One\b|one\b)/g, put: (m) => [`${m[1]}n `] },
  { id: "an", re: /\b(a|A)n (?=[BCDFGJKLMNPQRSTVWXYZbcdfgjklmnpqrstvwxyz][a-z])/g, put: (m) => [`${m[1]} `] },
  { id: "twice", re: /\b([a-z]+) \1\b/gi, put: (m) => [m[1]!] },
  { id: "space", re: / {2,}/g, put: () => [" "] },
  { id: "space", re: / +(?=[.,;:])/g, put: () => [""] },
];

/** What turns a rule off. */
const KINDS: Record<string, Pref> = {
  bonus: "wording-symbols", draw: "wording-symbols", coins: "wording-symbols", vp: "wording-symbols", capital: "wording-capitals", phase: "wording-capitals", name: "wording-capitals",
  an: "wording-grammar", twice: "wording-grammar", space: "wording-grammar", end: "wording-grammar",
};
const wanted = (id: string) => pref(KINDS[id] ?? "wording-terms");

/** A sentence without its period: five words or more that end in a plain word. */
function endHint(el: TextElement, text: string): Hint | null {
  const end = text.trimEnd().length;
  if (el.kind !== "para" || el.align === "left" || !/[\p{L}\d]$/u.test(text.slice(0, end)) || text.trim().split(/\s+/).length < 5) return null;
  const auto = autoBold(el.nodes);
  if (boldAt(el.nodes, auto, end - 1) || /card, .*$/.test(text)) return null; // a bonus, or one of a list of outcomes
  const at = text.lastIndexOf(" ", end - 1) + 1;
  const last = el.nodes.slice(at, end);
  return { key: "end:", el: el.id, from: at, to: end, put: [...last, { ...last.at(-1)!, t: "c", c: "." } as Node], was: say(last), now: `${say(last)}.` };
}

/** Suggestions for a card, in reading order. `typing`: the element being typed in, whose end isn't judged yet. */
export function wordingHints(doc: EditorDoc, typing?: number): Hint[] {
  const out: Hint[] = [];
  const rules = RULES.filter((r) => wanted(r.id));
  for (const el of doc.elements) {
    if (el.kind === "rule") continue;
    const text = flat(el.nodes), mine: Hint[] = [];
    for (const { id, re, put } of rules) {
      for (const m of text.matchAll(re)) {
        const from = m.index, to = from + m[0].length;
        const parts = put(m as RegExpExecArray);
        if (!parts || mine.some((h) => from < h.to && to > h.from) || (el.id === typing && to === text.length)) continue;
        // new letters look like the ones they replace
        const { b, i } = el.nodes[from]!;
        const style = { ...(b === undefined ? {} : { b }), ...(i === undefined ? {} : { i }) };
        const nodes = parts.flatMap((p): Node[] => (typeof p === "string" ? [...p].map((c) => ({ t: "c", c, ...style })) : [{ ...p, ...style }]));
        const was = el.nodes.slice(from, to);
        if (JSON.stringify(nodes) === JSON.stringify(was)) continue;
        mine.push({ key: `${id}:${m[0].toLowerCase()}`, el: el.id, from, to, put: nodes, was: say(was), now: say(nodes) === say(was) ? `the ${say(nodes)} symbol` : say(nodes) });
      }
    }
    const end = el.id === typing || !wanted("end") ? null : endHint(el, text);
    if (end && !mine.some((h) => h.to > end.from)) mine.push(end);
    out.push(...mine.sort((a, b) => a.from - b.from));
  }
  return out.filter((h) => !doc.ignore?.includes(h.key));
}

/** Takes suggestions: all of the same document, in any order. */
export function applyHints(doc: EditorDoc, hints: readonly Hint[]): void {
  for (const h of [...hints].sort((a, b) => b.from - a.from)) doc.elements.find((e) => e.id === h.el)?.nodes.splice(h.from, h.to - h.from, ...h.put);
}
