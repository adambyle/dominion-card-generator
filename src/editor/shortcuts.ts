// What the editor adds by itself when a word is typed that real cards always print with something else. Each
// addition is an undo step of its own, made once, at the moment the word is completed: undone or deleted, it stays
// away until the word is typed again. English only.

import { pref } from "./prefs";
import { chars, newElement, plain, typesOf, type EditorDoc } from "./model";

/** The word on cards that can be overpaid. */
export const OVERPAY = /\boverpay\b/i;
const SHADOW_TEXT = "You can play this from your deck as if in your hand.";

interface Shortcut {
  /** What turns it off. */
  id: "overpay" | "shadow";
  /** The name of the undo step. */
  label: string;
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

const SHORTCUTS: Shortcut[] = [
  {
    id: "overpay",
    label: "Add + to the cost (Overpay)",
    word: (doc) => doc.elements.some((e) => OVERPAY.test(plain(e.nodes))),
    fits: (doc) => !!plainCoin(doc),
    add: (doc) => {
      const coin = plainCoin(doc);
      if (coin) coin.v += "+";
    },
  },
  {
    id: "shadow",
    label: "Add the Shadow text",
    word: (doc) => typesOf(doc).some((t) => /^shadow$/i.test(t)),
    fits: (doc) => !doc.elements.some((e) => e.kind === "rule" || /from your deck as if/i.test(plain(e.nodes))),
    add: (doc) => void doc.elements.push(newElement("rule"), newElement("para", chars(SHADOW_TEXT))),
  },
];

/** The shortcuts whose word the card says. */
export const wordsIn = (doc: EditorDoc): Shortcut[] => SHORTCUTS.filter((s) => s.word(doc));
/** What to add now; `before`: `wordsIn` before the edit. */
export const additions = (doc: EditorDoc, before: readonly Shortcut[]): Shortcut[] => wordsIn(doc).filter((s) => pref(s.id) && !before.includes(s) && s.fits(doc));
export type { Shortcut };
