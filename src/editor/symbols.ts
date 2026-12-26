// What the app calls the built-in symbols, in one place for the strip beside the card and the menus.

import type { OwnSym, Sym } from "../text/markup";

export interface SymbolName {
  sym: Exclude<Sym, OwnSym>;
  name: string;
  /** What to type for it. */
  keys?: string;
  /** The one set whose cards have it; absent when several do (Debt is in Empires and in Rising Sun). */
  set?: string;
}

export const SYMBOLS: readonly SymbolName[] = [
  { sym: "coin", name: "Coin", keys: "$" },
  { sym: "debt", name: "Debt", keys: "@" },
  { sym: "potion", name: "Potion", set: "Alchemy" },
  { sym: "vp", name: "Victory points", keys: "VP" },
  { sym: "sun", name: "Sun", set: "Rising Sun" },
  { sym: "book", name: "Book", set: "Arcana" },
];

/** "type $", or "Rising Sun". */
export const symbolHint = ({ keys, set }: SymbolName): string | undefined => (keys ? `type ${keys}` : set);
/** Where there is only a picture: "Coin (type $)", "Sun (Rising Sun)". */
export const symbolTitle = (s: SymbolName): string => (symbolHint(s) ? `${s.name} (${symbolHint(s)})` : s.name);
