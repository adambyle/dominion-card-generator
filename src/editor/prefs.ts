// What the editor does by itself, which characters make a symbol, and what the checks look for, as set in the Preferences window. These only act
// at the moment of a change, or on what is suggested: how a card is drawn never depends on them, so it looks the same everywhere.

import type { OwnSym, Sym } from "../text/markup";

interface PrefText {
  /** `**` around what is bold. */
  label: string;
  title: string;
}
const text = (label: string, title = ""): PrefText => ({ label, title });

const TEXTS = {
  "coin-cost": text("Automatic $ cost", "Entering a number in an empty value field defaults to a $ value"),
  numerals: text("Numerals in all symbols", "Allow a number inside symbols that otherwise don’t support it, such as VP"),
  quotes: text("Smart quotes and apostrophes", "Replace straight quotes and apostrophes with curly ones"),
  copyright: text("Automatic © symbol", "Replace (c) with © in credits"),
  large: text("Enlarge standalone symbols", "Large symbols such as $ on their own line"),

  "type-colors": text("Automatic type coloring", "Changing a card’s type can overwrite the card color. If disabled, new cards have the Action color"),

  overpay: text("Automatic **Overpay**", "Add + to the cost when **Overpay** is on the card"),
  asterisk: text("Automatic cost asterisk", "Add * to the cost for “This is not in the Supply” and other indicators"),
  treasure: text("Automatic Treasure value", "Show the value of a Treasure in its top corners"),

  shadow: text("Automatic Shadow text", "Add the standard text to cards with the Shadow type"),
  "type-liaison": text("Automatic Liaison type", "Add the Liaison type when +Favors is included"),
  "type-omen": text("Automatic Omen type", "Add the Omen type when +Sun is included"),
  "type-looter": text("Automatic Looter type", "Add the Looter type when Ruins are mentioned"),
  "type-fate": text("Automatic Fate type", "Add the Fate type when Boons are mentioned"),
  "type-doom": text("Automatic Doom type", "Add the Doom type when Hexes are mentioned"),
  "type-reserve": text("Automatic Reserve type", "Add the Reserve type for “Put this on your Tavern mat”"),
  "type-traveller": text("Automatic Traveller type", "Add the Traveller type for “When you discard this from play, you may exchange it for…”"),
  "type-duration": text("Automatic Duration type", "Add the Duration type for “At the start of your next turn”"),
  "type-learning": text("Automatic Learning type", "Add the Learning type when the Book symbol is included"),

  "missing-title": text("Title"),
  "missing-types": text("Types"),
  "missing-cost": text("Cost"),
  "missing-text": text("Text"),
  "missing-art": text("Art"),
  "missing-credit": text("Illustration credit"),
  "check-types": text("Types from card text", "Types indicated by the card text, such as Liaison for +1 Favor"),
  "check-type-order": text("Type order", "Action or Treasure first"),
  "check-overpay": text("Overpay cost", "Missing + in the cost of Overpay cards"),
  "check-asterisk": text("Cost asterisk", "Missing * in the cost of cards that are not in the Supply or change their own cost"),
  "check-corners": text("Variable Treasure value", "Missing ? in the corners of Treasures with a variable value"),
  "check-bonuses": text("Bonus order", "Cards, Actions, Buys, then coins"),
  "check-lists": text("Lists", "Options that should be a left-aligned list"),
  "check-lines": text("Dividing lines", "Unnecessary dividing lines"),
  "check-fit": text("Text size", "Text that doesn’t fit"),
  "check-art": text("Art resolution", "Art that is too small for printing"),
  "check-twins": text("Duplicate titles", "Cards with the same title (only in Check all cards)"),
  "wording-symbols": text("Bonuses and symbols", "Such as “+2 card” or “2 coins”"),
  "wording-terms": text("Game terms", "Such as “graveyard” or “opponent”"),
  "wording-capitals": text("Capitalization", "Such as “supply” or “action card”"),
  "wording-grammar": text("Grammar and punctuation", "Repeated words, extra spaces, missing periods, and a/an"),
} as const;
export type Pref = keyof typeof TEXTS;

interface PrefGroup {
  heading: string;
  prefs: readonly Pref[];
}
/** The sections of the window; the first also has the shortcuts. */
export const PREF_GROUPS: readonly PrefGroup[] = [
  { heading: "Card symbols", prefs: ["coin-cost", "numerals", "quotes", "copyright", "large"] },
  { heading: "Types and colors", prefs: ["type-colors"] },
  { heading: "Cost, value, and text", prefs: ["overpay", "asterisk", "treasure"] },
  { heading: "Type shortcuts", prefs: ["shadow", "type-liaison", "type-omen", "type-looter", "type-fate", "type-doom", "type-reserve", "type-traveller", "type-duration", "type-learning"] },
];
export const CHECK_GROUPS: readonly PrefGroup[] = [
  { heading: "Missing parts", prefs: ["missing-title", "missing-types", "missing-cost", "missing-text", "missing-art", "missing-credit"] },
  { heading: "Types, cost, and value", prefs: ["check-types", "check-type-order", "check-overpay", "check-asterisk", "check-corners"] },
  { heading: "Text and art", prefs: ["check-bonuses", "check-lists", "check-lines", "check-fit", "check-art", "check-twins"] },
  { heading: "Wording", prefs: ["wording-symbols", "wording-terms", "wording-capitals", "wording-grammar"] },
];
export const prefText = (id: Pref): PrefText => TEXTS[id];

/** Off until the user turns them on: they change what is typed in ways that not everyone expects. */
const OFF: readonly Pref[] = ["numerals", "asterisk", "type-liaison", "type-omen", "type-looter", "type-fate", "type-doom", "type-reserve", "type-traveller", "type-duration", "type-learning"];

/** What the user set differently. */
const changed = new Map<Pref, boolean>();
export const pref = (id: Pref): boolean => changed.get(id) ?? !OFF.includes(id);
export function setPref(id: Pref, on: boolean): void {
  if (on === !OFF.includes(id)) changed.delete(id);
  else changed.set(id, on);
}

// --- characters that make a symbol --------------------------------------------------------------------

export type KeyTarget = Exclude<Sym, OwnSym> | "rule";
export const KEY_TARGETS: readonly KeyTarget[] = ["coin", "debt", "potion", "vp", "sun", "book", "rule"];
export interface SymbolKey {
  text: string;
  to: KeyTarget;
}
/** % and ^ are from the first Dominion generator, so that its texts can be pasted. */
const KEYS: readonly SymbolKey[] = [
  { text: "$", to: "coin" }, { text: "@", to: "debt" }, { text: "VP", to: "vp" }, { text: "---", to: "rule" }, { text: "%", to: "vp" }, { text: "^", to: "potion" },
];
export const MOST_KEYS = 40, LONGEST_KEY = 12;
let keys: readonly SymbolKey[] = KEYS;
export const symbolKeys = (): readonly SymbolKey[] => keys;
/** What to type for a symbol: the first of its shortcuts. */
export const keyOf = (to: KeyTarget): string | undefined => keys.find((k) => k.to === to)?.text;

const same = (s: string) => s.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
const endsWith = (typed: string, key: string) => {
  const s = same(typed), k = same(key), before = [...s.slice(0, s.length - k.length)].at(-1);
  // not at the end of a word
  return s.endsWith(k) && !(before && /\p{L}/u.test(before) && /^\p{L}/u.test(k));
};
/** The shortcut that a text ends with, the longest first; capitals don't matter. */
export const typedKey = (typed: string): SymbolKey | undefined => keys.filter((k) => k.to !== "rule" && endsWith(typed, k.text)).sort((a, b) => b.text.length - a.text.length)[0];
export const isRuleKey = (typed: string): boolean => keys.some((k) => k.to === "rule" && same(k.text) === same(typed));

/** Why a shortcut can't be used beside the others. */
export function keyProblem(text: string, others: readonly SymbolKey[]): string | null {
  if (!text) return "Enter at least one character.";
  if (/\s/.test(text)) return "Shortcuts can’t contain spaces.";
  if (others.some((k) => same(k.text) === same(text))) return `“${text}” is already in use.`;
  // a shorter one that comes first is replaced before the longer one is typed
  const hides = (short: string, long: string) => [...long].some((_, i, all) => i + 1 < all.length && endsWith(all.slice(0, i + 1).join(""), short));
  const clash = others.find((k) => hides(k.text, text) || hides(text, k.text));
  return clash ? `“${text}” conflicts with “${clash.text}”.` : null;
}
export function setSymbolKeys(list: readonly SymbolKey[]): void {
  keys = list.map(({ text, to }) => ({ text, to }));
}

// --- keeping them ----------------------------------------------------------------------------------------

export function resetPrefs(): void {
  changed.clear();
  keys = KEYS;
}

/** Only what differs is kept, so that later defaults apply. */
export const writePrefs = (): string => JSON.stringify({
  ...(changed.size ? { set: Object.fromEntries(changed) } : {}), ...(JSON.stringify(keys) === JSON.stringify(KEYS) ? {} : { keys: keys.map((k) => [k.text, k.to]) }),
});

/** Until 2026-12 it was a list of what was off, in broader groups. */
const OLD: Record<string, readonly Pref[]> = {
  quotes: ["quotes"], large: ["large"], overpay: ["overpay"], shadow: ["shadow"], symbols: [], rules: [],
  missing: CHECK_GROUPS[0]!.prefs, types: ["check-types", "check-type-order", "check-overpay", "check-asterisk", "check-corners", "check-bonuses", "check-lists", "check-lines"], wording: CHECK_GROUPS[3]!.prefs,
};
export function readPrefs(saved: string | null): void {
  resetPrefs();
  try {
    const v = JSON.parse(saved ?? "{}") as unknown;
    if (Array.isArray(v)) {
      for (const id of v) if (typeof id === "string" && Object.hasOwn(OLD, id)) for (const p of OLD[id]!) setPref(p, false);
      keys = KEYS.filter((k) => !v.includes(k.to === "rule" ? "rules" : "symbols"));
      return;
    }
    if (!v || typeof v !== "object") return;
    const { set, keys: list } = v as { set?: unknown; keys?: unknown };
    if (set && typeof set === "object") for (const [id, on] of Object.entries(set)) if (Object.hasOwn(TEXTS, id) && typeof on === "boolean") setPref(id as Pref, on);
    if (!Array.isArray(list)) return;
    const good: SymbolKey[] = [];
    for (const k of list.slice(0, MOST_KEYS) as unknown[]) {
      if (!Array.isArray(k) || typeof k[0] !== "string" || k[0].length > LONGEST_KEY || !KEY_TARGETS.includes(k[1] as KeyTarget) || keyProblem(k[0], good)) continue;
      good.push({ text: k[0], to: k[1] as KeyTarget });
    }
    keys = good;
  } catch { /* the defaults */ }
}
