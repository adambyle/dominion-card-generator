// What agents can look up (mcp.ts): the real cards, what the app's checks say about the user's cards, and a skill for designing cards,
// with the Fan Card Creation Guide. The texts are in server/skill.

import data from "../assets/cards.json";
import { cardTypes, type EditorDoc } from "../src/editor/model";
import { wordingHints } from "../src/editor/wording";
import { cardJson } from "../src/library/cardfile";
import { checkCard } from "../src/library/check";
import { memoryStore } from "../src/library/db";
import { cardName, Library, type CardRecord } from "../src/library/library";
import { ById } from "../src/library/patch";
import { cleanText, docFor, type RealCards } from "../src/library/realcards";
import { EDIT_LIMITS, open } from "./edit";
import { Fail, type Context, type Raw } from "./http";
import GUIDE from "./skill/guide.txt";
import SKILL from "./skill/skill.txt";

export const FOUND = 40;
/** Characters of the guide in one answer: agents take only so much at once. */
export const PAGE = 60_000;

const REAL = data as unknown as RealCards;
const EMPTY = new Library(memoryStore()), FOLDER = new ById(EMPTY);
/** For comparing: without accents, case and curly quotes. */
const flat = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/’/g, "'").toLowerCase();
const strings = (v: unknown, most = 100): string[] => (typeof v === "string" ? [v] : Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, most) : []).map((s) => flat(s.slice(0, 100)).trim()).filter(Boolean);

type Real = RealCards["cards"][number];
async function told(rec: Real): Promise<Raw> {
  const doc = docFor({ ...rec, text: cleanText(rec.text ?? ""), text2: rec.text2 ? cleanText(rec.text2) : rec.text2 });
  const { title, types, cost, text, scroll } = await cardJson(FOLDER, EMPTY, { id: "real", setId: "real", doc } as CardRecord, true);
  return { title, set: REAL.sets[rec.set] ?? rec.set, types, ...(cost ? { cost } : {}), ...(text ? { text } : {}), ...(scroll ? { scroll } : {}) };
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

export async function findRealCards(args: Raw): Promise<unknown> {
  const names = strings(args.names), has = strings(args.words, 10), types = strings(args.types, 10), sets = strings(args.sets, 30);
  const cost = typeof args.cost === "number" ? args.cost : undefined;
  if (!names.length && !has.length && !types.length && !sets.length && cost === undefined) throw new Fail(400, "what", "Say what to look for: names, words, types, sets or cost.");
  const unknown = sets.filter((s) => !Object.entries(REAL.sets).some(([k, n]) => k === s || flat(n) === s));
  if (unknown.length) throw new Fail(400, "sets", `There is no set "${unknown.join('", "')}". There is: ${Object.values(REAL.sets).join(", ")}.`);
  const found = REAL.cards.filter((r) =>
    (!names.length || names.includes(flat(r.name))) && has.every((w) => wordsOf(r).includes(w)) && types.every((t) => r.types.some((x) => flat(x) === t))
    && (!sets.length || sets.includes(r.set) || sets.includes(flat(REAL.sets[r.set] ?? ""))) && (cost === undefined || (r.cost?.coin === cost && !r.cost.potion && !r.cost.debt)));
  const missing = names.filter((n) => !REAL.cards.some((r) => flat(r.name) === n));
  return { found: found.length, cards: await Promise.all(found.slice(0, FOUND).map(told)), ...(found.length > FOUND ? { note: `Only the first ${FOUND}. Look for something narrower.` } : {}), ...(missing.length ? { missing } : {}) };
}

/** What the Check section of the app says, apart from how the card comes out. */
function looked(doc: EditorDoc): Raw[] {
  const hints = new Map(wordingHints(doc).map((h) => [h.key, h]));
  return [...checkCard(doc).map(({ text, key }) => ({ says: text, ...(key ? { key } : {}) })), ...[...hints.values()].map((h) => ({ says: `Wording: "${h.was}" is "${h.now}" on real cards.`, key: h.key }))];
}
export async function checkCards(c: Context, args: Raw): Promise<unknown> {
  const only = args.cards === undefined ? undefined : Array.isArray(args.cards) ? [...new Set(args.cards.filter((x): x is string => typeof x === "string"))] : [];
  if (only && (!only.length || only.length > EDIT_LIMITS.cards)) throw new Fail(400, "cards", `Name 1 to ${EDIT_LIMITS.cards} cards by their ids, or none for the whole set.`);
  const { lib, id } = await open(c, args.set, only), cards = lib.cardsOf(id), seen = new Map<string, string[]>();
  const real = new Set(REAL.cards.map((r) => flat(r.name)));
  for (const x of cards) {
    const name = flat(cardName(x.doc));
    seen.set(name, [...(seen.get(name) ?? []), x.id]);
  }
  const out = cards.flatMap((x) => {
    const title = cardName(x.doc), name = flat(title), says = looked(x.doc);
    if (real.has(name)) says.push({ says: "A real card has this name." });
    if (x.doc.title.length && seen.get(name)!.length > 1) says.push({ says: "Another card has this name." });
    return says.length ? [{ id: x.id, title, types: cardTypes(x.doc).join(" - "), says }] : [];
  });
  const missing = only?.filter((x) => !lib.card(x));
  return { checked: cards.length, cards: out, ...(missing?.length ? { missing } : {}), note: "Only the words were checked. see_cards tells whether the text fits and the art is sharp." };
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
const CREDIT = "Fan Card Creation Guide, by rinkworks, Aquila and other authors of the Dominion Strategy Wiki, December 2026. License: Creative Commons Attribution-NonCommercial-ShareAlike.";

export function readSkill(args: Raw): unknown {
  if (args.sections === undefined) return { skill: SKILL, guide: { credit: CREDIT, sections: [...SECTIONS.keys()] } };
  const asked = strings(args.sections), titles = [...SECTIONS.keys()].filter((t) => asked.includes(flat(t))), no = asked.filter((a) => !titles.some((t) => flat(t) === a));
  if (!asked.length || no.length) throw new Fail(400, "sections", `There is no section "${no.join('", "')}". There is: ${[...SECTIONS.keys()].join("; ")}.`);
  const texts: string[] = [], later: string[] = [];
  let size = 0;
  for (const t of titles) {
    const text = SECTIONS.get(t)!;
    if (texts.length && size + text.length > PAGE) later.push(t);
    else {
      texts.push(text);
      size += text.length;
    }
  }
  return { credit: CREDIT, guide: texts.join("\n\n"), ...(later.length ? { later, note: "Ask for these sections by themselves." } : {}) };
}
