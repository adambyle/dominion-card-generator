// What the editor adds by itself when something is typed that real cards always print with something else. Each
// addition is an undo step of its own, made once, at the moment the word is completed: undone or deleted, it stays
// away until the word is typed again. English only.

import { notInSupply, OVERPAY, OWN_COST, textOf, typeWords } from "./cardwords";
import { pref, type Pref } from "./prefs";
import { cardTypes, chars, lies, newElement, plain, shownTypes, TYPE_SEP, typesOf, type EditorDoc } from "./model";

const SHADOW_TEXT = "You can play this from your deck as if in your hand.";

interface Shortcut {
  /** What turns it off. */
  id: Pref;
  /** The name of the undo step. */
  label: string;
  /** The part that it changes, if that has to be there first: it is made up for once that part is filled in. */
  into?: "cost" | "types";
  /** The card says the word. */
  word: (doc: EditorDoc) => boolean;
  /** The card has room for the addition and doesn't have it yet. */
  fits: (doc: EditorDoc) => boolean;
  add: (doc: EditorDoc) => void;
}

/** The coin of a cost that is nothing but a plain number of coins. */
const plainCoin = (doc: EditorDoc) => {
  const [n] = doc.cost;
  return doc.cost.length === 1 && n?.t === "s" && n.s === "coin" && /^\d+$/.test(n.v) ? n : null;
};
const mark = (id: Pref, sign: "+" | "*", label: string, word: Shortcut["word"]): Shortcut => ({
  id, label, into: "cost", word, fits: (doc) => !!plainCoin(doc),
  add: (doc) => {
    const coin = plainCoin(doc);
    if (coin) coin.v += sign;
  },
});

const says = (re: RegExp) => (doc: EditorDoc) => re.test(textOf(doc));
const hasSymbol = (sym: "sun" | "book", plus: boolean) => (doc: EditorDoc) =>
  doc.elements.some((e) => e.nodes.some((n, i) => n.t === "s" && n.s === sym && (!plus || /\+\d* ?$/.test(plain(e.nodes.slice(0, i))))));
const type = (id: Pref, name: string, word: Shortcut["word"], not?: string): Shortcut => ({
  id, label: `Add the ${name} type`, into: "types", word,
  fits: (doc) => {
    const types = cardTypes(doc);
    return lies(doc) === "portrait" && !doc.randomizer && types.length > 0 && !types.includes(name) && !(not && types.includes(not));
  },
  add: (doc) => void (doc.types = chars([...shownTypes(doc), name].join(TYPE_SEP))),
});

const SHORTCUTS: Shortcut[] = [
  mark("overpay", "+", "Add + to the cost (Overpay)", says(OVERPAY)),
  mark("asterisk", "*", "Add * to the cost", (doc) => notInSupply(doc) || OWN_COST.test(textOf(doc))),
  {
    id: "shadow",
    label: "Add the Shadow text",
    word: (doc) => typesOf(doc).some((t) => /^shadow$/i.test(t)),
    fits: (doc) => !doc.elements.some((e) => e.kind === "rule" || /from your deck as if/i.test(plain(e.nodes))),
    add: (doc) => void doc.elements.push(newElement("rule"), newElement("para", chars(SHADOW_TEXT))),
  },
  type("type-liaison", "Liaison", says(/\+(?:\d+ )?Favors?\b/)),
  type("type-omen", "Omen", hasSymbol("sun", true)),
  type("type-looter", "Looter", says(/\bRuins\b/), "Ruins"),
  type("type-fate", "Fate", says(typeWords("Fate")), "Boon"),
  type("type-doom", "Doom", says(typeWords("Doom")), "Hex"),
  type("type-reserve", "Reserve", says(typeWords("Reserve"))),
  type("type-traveller", "Traveller", says(typeWords("Traveller"))),
  type("type-duration", "Duration", says(typeWords("Duration"))),
  type("type-learning", "Learning", hasSymbol("book", false)),
];

/** The shortcuts whose word the card says. */
export const wordsIn = (doc: EditorDoc): Shortcut[] => SHORTCUTS.filter((s) => s.word(doc));
/** What to add now; `before`: `wordsIn` before the edit. Ask again after each addition, as it can take the room of the next. */
export const nextAddition = (doc: EditorDoc, before: readonly Shortcut[]): Shortcut | undefined => wordsIn(doc).find((s) => pref(s.id) && !before.includes(s) && s.fits(doc));
/** What to add once a cost or types that were empty have been filled in: the words were there first. */
export const lateAddition = (doc: EditorDoc, part: string): Shortcut | undefined => wordsIn(doc).find((s) => pref(s.id) && s.into === part && s.fits(doc));
export type { Shortcut };
