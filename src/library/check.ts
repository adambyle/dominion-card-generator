// Looks a card over before it is shared: what is missing, and what will look wrong.

import { pref } from "../editor/prefs";
import { OVERPAY } from "../editor/shortcuts";
import { cardTypes, cornerNodes, isEmpty, isPlain, lies, plain, shapeOf, type EditorDoc, type FieldId } from "../editor/model";
import type { RenderInfo } from "../render/info";
import { NO_COST } from "./realcards";
import { DPMM, notInSupply } from "./sheet";

export interface Issue {
  text: string;
  /** The part of the card it is about. */
  at?: FieldId | "text" | "art";
  /** What it is remembered by when it is ignored on a card (`EditorDoc.ignore`); only for questions. */
  key?: string;
}

/** Card pixels per inch at print size. */
const DPI = DPMM * 25.4;
/** Below this a picture looks soft at the size of a real card. */
const MIN_DPI = 200;

/** Landscapes have a cost only if they are bought; those of a type of the user's own mostly aren't. */
const hasCost = (doc: EditorDoc, types: readonly string[]) => (shapeOf(doc) === "landscape" ? types.some((t) => t === "Event" || t === "Project") : !types.some((t) => NO_COST.has(t)));

/** What a card still needs, as names of parts. */
export function missing(doc: EditorDoc): { name: string; at: Issue["at"] }[] {
  const types = cardTypes(doc);
  const out: { name: string; at: Issue["at"] }[] = [];
  const need = (ok: boolean, name: string, at: Issue["at"]) => void (ok || out.push({ name, at }));
  // a mat can do without title and text (Tavern)
  if (isPlain(doc)) {
    need(shapeOf(doc) === "mat" || !!plain(doc.title).trim(), "title", "title");
    need(!!doc.art, "art", "art");
    return out;
  }
  need(!!plain(doc.title).trim(), "title", "title");
  need(types.length > 0, "types", "types");
  need(doc.cost.length > 0 || !hasCost(doc, types), "cost", "cost");
  need(doc.elements.some((e) => e.kind !== "rule" && !isEmpty(e)), "text", "text");
  need(!!doc.art, "art", "art");
  if (doc.art) need(!!plain(doc.creditLeft).trim(), "illustration credit", "creditLeft");
  return out;
}

const textOf = (doc: EditorDoc) => doc.elements.map((e) => plain(e.nodes)).join("\n");

/** Words of the text that go with a type. Each finds nothing on the real cards without that type (tested). */
const TYPE_WORDS: [type: string, re: RegExp, why: string][] = [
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

/** The order of the bonuses at the top of a card; Treasures start with their coins. Coffers, Villagers and VP come after
 *  these, but not always (Patron). */
const BONUSES = ["Card", "Action", "Buy", "$"];
function bonusesInOrder(doc: EditorDoc): boolean {
  let at = 0;
  for (const e of doc.elements) {
    if (e.kind !== "para") break;
    for (const line of e.nodes.map((n) => (n.t === "c" ? n.c : n.s === "coin" ? "$" : "¤")).join("").split("\n")) {
      const m = /^\+ ?(?:\d+ (Card|Action|Buy)s?|(\$))$/.exec(line.trim());
      if (!m) return true;
      const now = BONUSES.indexOf(m[1] ?? "$");
      if (now < at) return false;
      at = now;
    }
  }
  return true;
}

/** Whether options or cases stand on lines of their own, or several cases are strung together, without being a list aligned left, as on Ironworks and Aristocrat.
 *  "Choose one: …; or …" within a sentence is as real cards have it, and so are the centered lines of Broker ("or…") and Devil's Workshop ("2+, …"). */
function wantsList(doc: EditorDoc): boolean {
  const lines = doc.elements.flatMap((e) => (e.kind === "rule" ? ["---"] : plain(e.nodes).split("\n").map((l) => (e.align ? "> " : "") + l.trim()))).filter(Boolean);
  const stands = lines.some((lead, i) => {
    if (!/\b(?:choose|if|depending|based on)\b.*(?::|…|\.\.\.)$/i.test(lead) || lead.startsWith("> ")) return false;
    const rest = lines.slice(i + 1), end = rest.findIndex((l) => /^(?:---|\(|> )/.test(l)), options = end < 0 ? rest : rest.slice(0, end);
    return options.length > 1 && !options.some((l) => /^or\b/i.test(l)) && !/^\d+\+?, /.test(options[0]!);
  });
  // "1 or 5: +3 Actions; 2 or 6: +3 Cards; …", or "If it's an Action, … If it's a Treasure, … If it's a Victory, …"
  const strung = lines.some((l) => !l.startsWith("> ") && (l.split(/[;.] */).filter((s) => /^(?:.*(?::|…) )?[^:;,]{1,24}: \S/.test(s)).length > 2 || (l.match(/(?:^|[.;] )If (?:it|that card|the card)(?:['’]s| is| was) an? /g) ?? []).length > 2));
  return stands || strung;
}

/** Whether playing a Treasure gives coins that its text makes depend on something: "+$1 per…", "for +$2", "If…, +$1". Not what only comes later or when
 *  something else happens (Buried Treasure), nor lines of plain bonuses, which are the same each time. */
function coinsVary(doc: EditorDoc): boolean {
  const end = doc.elements.findIndex((e) => e.kind === "rule"), onPlay = end < 0 ? doc.elements : doc.elements.slice(0, end);
  const text = onPlay.filter((e) => e.kind === "para").map((e) => e.nodes.map((n) => (n.t === "c" ? n.c : n.s === "coin" ? "$" : "¤")).join("")).join("\n");
  return text.split(/(?<=\.)\s+|\n/).some((s) => /\+ ?\$|\bworth \$/i.test(s) && !/^\(?(?:at the start of|at the end of|the (?:next|first|second|third) time|when|this turn, when)\b/i.test(s.trim())
    && s.replace(/\+ ?(?:\$|\d+ \p{L}+)|\band\b|[\s,.;]/gu, "") !== "");
}
/** The corners say that the value isn't fixed: a ?, or ×2 as on Fortune. */
const cornersOpen = (doc: EditorDoc) => (["cornerLeft", "cornerRight"] as const).some((k) => cornerNodes(doc, k).some((n) => n.t === "s" && n.s === "coin" && !/^\d*$/.test(n.v)));

/** What the card says about its own cost or about buying it. The real cards with a * that are in the Supply all do (Grand Market, Peddler). */
const OWN_COST = /\b(?:can(?:['’]t|not) buy this|this costs|this has the same cost|this card['’]s cost)\b/i;

/** Why a dividing line shouldn't be there: what follows it happens on play too, or is only a reminder. Real cards have none like these (tested). */
function needlessLine(doc: EditorDoc): string | undefined {
  const parts: string[][] = [[]];
  for (const e of doc.elements) {
    if (e.kind === "rule") parts.push([]);
    else if (!isEmpty(e)) parts.at(-1)!.push(plain(e.nodes).trim());
  }
  for (const part of parts.slice(1)) {
    if (!part.length) continue; // still being written
    if (part.every((t) => /^\(.*\)$/s.test(t))) return "What is below it is only a reminder, not an effect.";
    if (/^(?:\+|(?:Now and )?at the start of your next turn\b)/i.test(part[0]!)) return "What is below it comes from playing the card too.";
  }
  return undefined;
}

/** Types and marks on the cost that the text of a card asks for. English only, like the texts it looks for. */
function questions(doc: EditorDoc): Issue[] {
  const out: Issue[] = [];
  const types = cardTypes(doc), text = textOf(doc);
  const ask = (type: string, why: string) => {
    if (types.includes(type) || out.some((i) => i.key === `type:${type}`)) return;
    out.push({ text: `Is it ${/^[AEIOU]/.test(type) ? "an" : "a"} ${type}? ${why}`, at: "types", key: `type:${type}` });
  };
  if (types.length) {
    const first = ["Action", "Treasure"].find((t) => types.includes(t));
    if (first && types[0] !== first) out.push({ text: `Should ${first} come first in the types? It does on real cards.`, at: "types", key: "types:order" });
    for (const [type, re, why] of TYPE_WORDS) if (re.test(text)) ask(type, why);
    const has = (sym: string, large = false) => doc.elements.some((e) => (!large || e.kind === "value") && e.nodes.some((n) => n.t === "s" && n.s === sym));
    if (has("sun")) ask("Omen", "It has a Sun.");
    if (has("book")) ask("Learning", "It has a Book.");
    if (has("coin", true)) ask("Treasure", "It is worth coins.");
    if (has("vp", true) && !types.includes("Curse")) ask("Victory", "It is worth VP.");
  }
  if (!types.includes("Treasure") && !bonusesInOrder(doc)) out.push({ text: "Should the bonuses be in the usual order? Real cards have Cards, Actions, Buys, then coins.", at: "text", key: "bonuses:order" });
  if (types.includes("Treasure") && coinsVary(doc) && !cornersOpen(doc)) out.push({ text: "Should its corners show a ? as the value? How many coins it gives isn’t always the same.", at: "cornerLeft", key: "corners:?" });
  if (wantsList(doc)) out.push({ text: "Should the options be a list, aligned left? Real cards set cases that way, one on each line, as on Ironworks.", at: "text", key: "text:list" });
  const line = needlessLine(doc);
  if (line) out.push({ text: `Should the dividing line go? ${line}`, at: "text", key: "line:needless" });
  // a plain number of coins, without a mark
  if (doc.cost.some((n) => n.t === "s" && n.s === "coin" && /^\d+$/.test(n.v))) {
    if (OVERPAY.test(text)) out.push({ text: "Should the cost have a +? The text says Overpay.", at: "cost", key: "cost:+" });
    if (notInSupply(doc)) out.push({ text: "Should the cost have a *? It isn’t in the Supply.", at: "cost", key: "cost:*" });
    else if (OWN_COST.test(text)) out.push({ text: "Should the cost have a *? The text changes what it costs or when it can be bought.", at: "cost", key: "cost:*" });
  }
  return out.filter((i) => !doc.ignore?.includes(i.key!));
}

/** `drawn`: how the card came out and the size of its art; without it only the words are checked. */
export function checkCard(doc: EditorDoc, drawn?: { info: RenderInfo; art?: { width: number; height: number } }): Issue[] {
  const out: Issue[] = [];
  const gone = missing(doc);
  if (gone.length && pref("missing")) out.push({ text: `Missing: ${gone.map((g) => g.name).join(", ")}`, at: gone[0]!.at });

  if (lies(doc) === "portrait" && !doc.randomizer && pref("types")) out.push(...questions(doc));
  if (!drawn) return out;
  const { info, art } = drawn;
  if (info.text?.layout && !info.text.layout.fits) out.push({ text: "The text doesn't fit its box", at: "text" });
  if (art && info.picture) {
    const { rect } = info.picture;
    const dpi = (DPI * art.width) / (rect.x1 - rect.x0);
    if (dpi < MIN_DPI) out.push({ text: `The art is small and will look blurry (${art.width} pixels wide; ${Math.ceil((art.width * 300) / dpi / 50) * 50} is sharp)`, at: "art" });
  }
  return out;
}
