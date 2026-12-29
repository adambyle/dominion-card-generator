// What the editor does by itself, and which of it the user turned off in the Preferences menu. These only act at the
// moment of typing, or on what is suggested: how a card is drawn never depends on them, so it looks the same everywhere.

const LABELS = {
  symbols: "Convert $, @, and VP to symbols",
  quotes: "Convert straight quotes to curly quotes",
  rules: "Convert --- to a dividing line",
  large: "Enlarge standalone symbols",
  overpay: "Add + to the cost of Overpay cards",
  shadow: "Add the standard text of Shadow cards",
  missing: "List missing parts",
  types: "Check types, costs, and bonuses",
  wording: "Suggest wording",
} as const;
export type Pref = keyof typeof LABELS;

export const PREF_GROUPS: { heading: string; prefs: { id: Pref; label: string }[] }[] = [
  { heading: "While typing", prefs: named("symbols", "quotes", "rules", "large", "overpay", "shadow") },
  { heading: "In the Check section", prefs: named("missing", "types", "wording") },
];
function named(...ids: Pref[]) {
  return ids.map((id) => ({ id, label: LABELS[id] }));
}

const off = new Set<Pref>();
export const pref = (id: Pref): boolean => !off.has(id);

export function setPref(id: Pref, on: boolean): void {
  if (on) off.delete(id);
  else off.add(id);
}
export const resetPrefs = (): void => off.clear();

/** Only what is off is kept, so that new behavior starts on. */
export const writePrefs = (): string => JSON.stringify([...off]);
export function readPrefs(saved: string | null): void {
  off.clear();
  try {
    const list = JSON.parse(saved ?? "[]") as unknown;
    if (Array.isArray(list)) for (const id of list) if (typeof id === "string" && Object.hasOwn(LABELS, id)) off.add(id as Pref);
  } catch { /* everything on */ }
}
