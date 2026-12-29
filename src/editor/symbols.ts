// What the app calls the built-in symbols, in one place for the strip beside the card and the menus.

import type { OwnSym, Sym } from "../text/markup";
import { keyOf } from "./prefs";

export interface SymbolName {
  sym: Exclude<Sym, OwnSym>;
  name: string;
  /** The one set whose cards have it; absent when several do (Debt is in Empires and in Rising Sun). */
  set?: string;
}

export const SYMBOLS: readonly SymbolName[] = [
  { sym: "coin", name: "Coin" },
  { sym: "debt", name: "Debt" },
  { sym: "potion", name: "Potion", set: "Alchemy" },
  { sym: "vp", name: "Victory points" },
  { sym: "sun", name: "Sun", set: "Rising Sun" },
  { sym: "book", name: "Book", set: "Arcana" },
];

/** "type $", as set in the preferences, or "Rising Sun". */
export function symbolHint({ sym, set }: SymbolName): string | undefined {
  const key = keyOf(sym);
  return key ? `type ${key}` : set;
}
/** Where there is only a picture: "Coin (type $)", "Sun (Rising Sun)". */
export const symbolTitle = (s: SymbolName): string => (symbolHint(s) ? `${s.name} (${symbolHint(s)})` : s.name);
