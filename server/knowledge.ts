// What agents can look up (mcp.ts): the real cards, the rules, what the app's checks say about the user's cards, and a skill for designing cards,
// with the Fan Card Creation Guide. The texts are in server/skill.

import { cardTypes } from "../src/editor/model";
import { cardJson } from "../src/library/cardfile";
import { memoryStore } from "../src/library/db";
import { missing } from "../src/library/check";
import { cardName, Library, type CardRecord } from "../src/library/library";
import { ById } from "../src/library/patch";
import { cleanText, docFor, type RealCards } from "../src/library/realcards";
import { EDIT_LIMITS, open } from "./edit";
import { Fail, type Context, type Raw } from "./http";
import { looked } from "./looked";
import { flat, FORMER, nameSays, REAL, ROLES } from "./names";
import GUIDE from "./skill/guide.txt";
import RULINGS from "./skill/rulings.txt";
import RULES from "./skill/rules.txt";
import SKILL from "./skill/skill.txt";

export const FOUND = 40;
/** Cards with their rulings in one answer. */
export const RULED = 10;
/** Characters of the guide or the rules in one answer: agents take only so much at once. */
export const PAGE = 60_000;

const EMPTY = new Library(memoryStore()), FOLDER = new ById(EMPTY);
const strings = (v: unknown, most = 100): string[] => (typeof v === "string" ? [v] : Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, most) : []).map((s) => flat(s.slice(0, 100)).trim()).filter(Boolean);

type Real = RealCards["cards"][number];
async function told(rec: Real): Promise<Raw> {
  const doc = docFor({ ...rec, text: cleanText(rec.text ?? ""), text2: rec.text2 ? cleanText(rec.text2) : rec.text2 });
  const { title, types, cost, text, scroll } = await cardJson(FOLDER, EMPTY, { id: "real", setId: "real", doc } as CardRecord, true);
  return { title, set: REAL.sets[rec.set] ?? rec.set, types, role: ROLES.get(flat(rec.name)), ...(cost ? { cost } : {}), ...(text ? { text } : {}), ...(scroll ? { scroll } : {}) };
}
/** What is searched: symbols as people write them. */
const words = new Map<Real, string>();
function wordsOf(rec: Real): string {
  let w = words.get(rec);
  if (w === undefined) {
    w = flat([rec.name, rec.text, rec.text2 ?? ""].join("\n").replace(/\*/g, "").replace(/\{(?:coin|cost):([+]?)([^}]*)\}/g, "$1$$$2").replace(/\{vp:?([^}]*)\}/g, "$1 VP").replace(/\{(\w+):?([^}]*)\}/g, "$2 $1").replace(/[ \n]+/g, " "));
    words.set(rec, w);
  }
  return w;
}

/** The official questions and answers about real cards, and what is known about them besides, by the names of the cards. */
export const CARD_RULINGS: ReadonlyMap<string, string> = new Map(RULINGS.split(/^(?=## )/m).slice(1).map((part) => {
  const end = part.indexOf("\n");
  return [flat(part.slice(3, end).trim()), part.slice(end + 1).trim()];
}));

/** The names of sets that somebody asks for, or an error that lists them. */
function setsOf(v: unknown): string[] {
  const sets = strings(v, 30), unknown = sets.filter((s) => !Object.entries(REAL.sets).some(([k, n]) => k === s || flat(n) === s));
  if (unknown.length) throw new Fail(400, "sets", `There is no set "${unknown.join('", "')}". There is: ${Object.values(REAL.sets).join(", ")}.`);
  return sets;
}
const inSets = (r: Real, sets: readonly string[]) => !sets.length || sets.includes(r.set) || sets.includes(flat(REAL.sets[r.set] ?? ""));
const hasTypes = (r: Real, types: readonly string[]) => types.every((t) => r.types.some((x) => flat(x) === t));

/** A card in one line, as short as it can be understood. */
function line(r: Real): string {
  const c = r.cost, cost = c ? [c.coin || !(c.debt || c.potion) ? `$${c.coin}${c.extra ?? ""}` : "", c.debt ? `${c.debt} debt` : "", c.potion ? "Potion" : ""].filter(Boolean).join(" ") : "";
  const text = [r.text, r.text2].filter(Boolean).join("\n---\n").replace(/\*\*?|'''/g, "").replace(/\{(?:coin|cost):([+]?)([^}]*)\}/g, "$1$$$2").replace(/\{vp:?([^}]*)\}/g, "$1 VP").replace(/\{debt:([+]?)([^}]*)\}/g, "$1$2 debt").replace(/\{br\}|[ \n]*\n[ \n]*/g, " / ").replace(/\{(\w+):?([^}]*)\}/g, "$2$1");
  return `${r.name} | ${[REAL.sets[r.set], cost, text].filter(Boolean).join(" | ")}`;
}

/** All real cards at once, by their types: names with roles, or the whole texts, in parts. */
export function listRealCards(args: Raw): unknown {
  const types = strings(args.types, 10), sets = setsOf(args.sets), texts = args.texts === true;
  const cards = REAL.cards.filter((r) => hasTypes(r, types) && inSets(r, sets)), groups = new Map<string, string[]>();
  for (const r of cards) {
    const k = r.types.join(" - "), l = texts ? line(r) : `${r.name}: ${ROLES.get(flat(r.name))}`;
    groups.set(k, [...(groups.get(k) ?? []), l]);
  }
  const parts = [""];
  for (const [k, lines] of [...groups].sort((a, b) => b[1].length - a[1].length)) {
    let head = `## ${k}\n`;
    for (const l of lines) {
      if (parts.at(-1)!.length + head.length + l.length > PAGE) {
        parts.push("");
        head = `## ${k}\n`;
      }
      parts[parts.length - 1] += `${head}${l}\n`;
      head = "";
    }
  }
  const part = args.part === undefined ? 1 : Number(args.part);
  if (!Number.isInteger(part) || part < 1 || part > parts.length) throw new Fail(400, "part", `There ${parts.length > 1 ? `are parts 1 to ${parts.length}` : "is only part 1"}.`);
  return {
    count: cards.length, cards: parts[part - 1]!.trim(), part, parts: parts.length,
    ...(texts ? { note: "Written short: / is a new line, --- the dividing line. find_real_cards has the texts as they are written on cards here." } : {}),
    ...(!texts && !types.length && !sets.length ? { alsoTaken: `Names of cards that only first editions have: ${FORMER.join(", ")}.` } : {}),
  };
}

export async function findRealCards(args: Raw): Promise<unknown> {
  const names = strings(args.names), has = strings(args.words, 10), types = strings(args.types, 10), sets = setsOf(args.sets);
  const cost = typeof args.cost === "number" ? args.cost : undefined;
  if (!names.length && !has.length && !types.length && !sets.length && cost === undefined) throw new Fail(400, "what", "Say what to look for: names, words, types, sets or cost.");
  const found = REAL.cards.filter((r) =>
    (!names.length || names.includes(flat(r.name))) && has.every((w) => wordsOf(r).includes(w)) && hasTypes(r, types)
    && inSets(r, sets) && (cost === undefined || (r.cost?.coin === cost && !r.cost.potion && !r.cost.debt)));
  const missing = names.filter((n) => !REAL.cards.some((r) => flat(r.name) === n));
  const most = args.rulings === true ? RULED : FOUND, shown = found.slice(0, most), cards = await Promise.all(shown.map(told));
  if (args.rulings === true) shown.forEach((r, i) => (cards[i]!.rulings = CARD_RULINGS.get(flat(r.name)) ?? "None are known."));
  return { found: found.length, cards, ...(args.rulings === true ? { credit: RULES_CREDIT } : {}), ...(found.length > most ? { note: `Only the first ${most}. Look for something narrower, or take list_real_cards.` } : {}), ...(missing.length ? { missing } : {}) };
}

export async function checkCards(c: Context, args: Raw): Promise<unknown> {
  const only = args.cards === undefined ? undefined : Array.isArray(args.cards) ? [...new Set(args.cards.filter((x): x is string => typeof x === "string"))] : [];
  if (only && (!only.length || only.length > EDIT_LIMITS.cards)) throw new Fail(400, "cards", `Name 1 to ${EDIT_LIMITS.cards} cards by their ids, or none for the whole set.`);
  const { lib, id } = await open(c, args.set, only), cards = lib.cardsOf(id), seen = new Map<string, string[]>();
  for (const x of cards) {
    const name = flat(cardName(x.doc));
    seen.set(name, [...(seen.get(name) ?? []), x.id]);
  }
  // the same on many cards, and mostly not for the agent to do: told by part, apart from the questions
  const needs = new Map<string, string[]>();
  for (const x of cards) for (const { name } of missing(x.doc)) needs.set(name, [...(needs.get(name) ?? []), x.id]);
  const out = cards.flatMap((x) => {
    const title = cardName(x.doc), name = flat(title), says = looked(x.doc).filter((s) => s.key);
    const taken = x.doc.title.length ? nameSays(title) : undefined;
    if (taken) says.push({ says: taken });
    if (x.doc.title.length && seen.get(name)!.length > 1) says.push({ says: "Another card has this name." });
    return says.length ? [{ id: x.id, title, types: cardTypes(x.doc).join(" - "), says }] : [];
  });
  const unknown = only?.filter((x) => !lib.card(x));
  return {
    checked: cards.length, cards: out, ...(needs.size ? { stillNeed: Object.fromEntries([...needs].map(([part, ids]) => [part, ids.length > 1 && ids.length === cards.length ? "all of them" : ids])) } : {}), ...(unknown?.length ? { missing: unknown } : {}),
    note: `Types, marks on the cost, corners of Treasures, dividing lines, lists, wording and names were checked: ${out.length ? "cards that aren't listed raised no question" : "no card raised a question"}. see_cards tells whether the text fits and the art is sharp.`,
  };
}

/** The guide by its headings, each with what is under it. */
export const SECTIONS: ReadonlyMap<string, string> = (() => {
  const out = new Map<string, string>();
  for (const part of GUIDE.split(/^(?=#{2,3} )/m)) {
    const title = /^#+ (.*)/.exec(part)?.[1]?.trim() ?? "About this guide", text = part.trim();
    // a heading with nothing of its own
    if (text.includes("\n")) out.set(title, text);
  }
  return out;
})();
/** The texts that fit in one answer, and the names of the others. */
function upTo(titles: readonly string[], from: ReadonlyMap<string, string>): { text: string; later: string[] } {
  const texts: string[] = [], later: string[] = [];
  let size = 0;
  for (const t of titles) {
    const text = from.get(t)!;
    if (texts.length && size + text.length > PAGE) later.push(t);
    else {
      texts.push(text);
      size += text.length;
    }
  }
  return { text: texts.join("\n\n"), later };
}
const CREDIT = "Fan Card Creation Guide, by rinkworks, Aquila and other authors of the Dominion Strategy Wiki, December 2026. License: Creative Commons Attribution-NonCommercial-ShareAlike.";

export function readSkill(args: Raw): unknown {
  if (args.sections === undefined) return { skill: SKILL, guide: { credit: CREDIT, sections: [...SECTIONS.keys()] } };
  const asked = strings(args.sections), titles = [...SECTIONS.keys()].filter((t) => asked.includes(flat(t))), no = asked.filter((a) => !titles.some((t) => flat(t) === a));
  if (!asked.length || no.length) throw new Fail(400, "sections", `There is no section "${no.join('", "')}". There is: ${[...SECTIONS.keys()].join("; ")}.`);
  const { text, later } = upTo(titles, SECTIONS);
  return { credit: CREDIT, guide: text, ...(later.length ? { later, note: "Ask for these sections by themselves." } : {}) };
}

/** The rules by their pages. */
export const RULE_PAGES: ReadonlyMap<string, string> = new Map(RULES.split(/^(?=## )/m).slice(1).map((part) => [/^## (.*)/.exec(part)![1]!.trim(), part.trim()]));
const RULES_CREDIT = "Rules and rulings from the Dominion Strategy Wiki, by its authors, December 2026, with official rules by Donald X. Vaccarino and Rio Grande Games. License: Creative Commons Attribution-NonCommercial-ShareAlike.";
/** Characters of what a search finds. */
export const RULES_FOUND = 20_000;

/** Each heading of each page with its text: what a search looks through. */
const PARTS = [...RULE_PAGES].flatMap(([page, text]) => {
  const path: string[] = [];
  return text.split(/^(?=#{2,6} )/m).map((part) => {
    const [, marks, title] = /^(#+) (.*)/.exec(part)!, body = part.slice(part.indexOf("\n") + 1).trim(), depth = marks!.length - 2;
    path.length = Math.min(path.length, depth);
    path.push(title!.trim());
    return { page, where: path.join(" › "), title: flat(path.join(" ")), body, flat: flat(body) };
  });
}).filter((p) => p.body);

const RULED_CARDS: typeof PARTS = REAL.cards.flatMap((r) => {
  const body = CARD_RULINGS.get(flat(r.name));
  // some cards have a page among the rules, with the same text
  return body && !RULE_PAGES.has(r.name) ? [{ page: r.name, where: `Rulings on ${r.name}`, title: flat(r.name), body, flat: flat(body) }] : [];
});

/** Pages of the rules, or the places that have all of the words: first where the heading has them, then where they are said most densely. */
export function lookUpRules(args: Raw): unknown {
  const pages = strings(args.pages, 20), words = strings(args.words, 10);
  if (!pages.length && !words.length) return { credit: RULES_CREDIT, pages: [...RULE_PAGES.keys()], note: "Give words to look for, or names of pages." };
  if (pages.length) {
    const titles = [...RULE_PAGES.keys()].filter((t) => pages.includes(flat(t))), no = pages.filter((p) => !titles.some((t) => flat(t) === p));
    if (no.length) throw new Fail(400, "pages", `There is no page "${no.join('", "')}". There is: ${[...RULE_PAGES.keys()].join("; ")}.`);
    if (!words.length) {
      const { text, later } = upTo(titles, RULE_PAGES);
      return { credit: RULES_CREDIT, rules: text, ...(later.length ? { later, note: "Ask for these pages by themselves." } : {}) };
    }
  }
  const score = (p: (typeof PARTS)[number]) => words.reduce((n, w) => n + (p.title.includes(w) ? 100 : 0) + (1000 * (p.flat.split(w).length - 1)) / (p.flat.length + 500), 0);
  const found = [...PARTS, ...RULED_CARDS].filter((p) => (!pages.length || pages.includes(flat(p.page))) && words.every((w) => p.title.includes(w) || p.flat.includes(w))).map((p) => ({ p, n: score(p) })).sort((a, b) => b.n - a.n);
  const out: Raw[] = [], told = new Set<string>();
  let size = 0;
  for (const { p } of found) {
    if (out.length && size + p.body.length > RULES_FOUND) continue;
    out.push({ where: p.where, text: p.body });
    told.add(p.page);
    size += p.body.length;
  }
  return { credit: RULES_CREDIT, found: found.length, rules: out, ...(out.length < found.length ? { note: "Not all of it: look for more words, or read the pages, or cards with their rulings (find_real_cards).", alsoOn: [...new Set(found.map(({ p }) => p.page))].filter((t) => !told.has(t)).slice(0, 30) } : {}) };
}
