// The Preferences menu: turns off what the editor does by itself. Kept in this browser, for all cards.

import { pref, PREF_GROUPS, readPrefs, resetPrefs, setPref, writePrefs } from "../editor/prefs";
import { count } from "../usage/count";
import type { MenuItem } from "./ui";

const KEY = "dcg.prefs";
export const loadPrefs = (): void => readPrefs(localStorage.getItem(KEY));

/** `changed`: what is suggested may be different now. */
export function preferencesMenu(changed: () => void): MenuItem[] {
  const save = () => {
    localStorage.setItem(KEY, writePrefs());
    changed();
  };
  return [
    ...PREF_GROUPS.flatMap(({ heading, prefs }): MenuItem[] => [
      { heading },
      ...prefs.map(({ id, label }): MenuItem => ({ toggle: label, value: () => pref(id), on: () => { setPref(id, !pref(id)); count("preference", id, pref(id) ? "on" : "off"); save(); } })),
      "line",
    ]),
    { id: "all-preferences-on", label: "Turn everything on", on: () => { resetPrefs(); save(); } },
  ];
}
