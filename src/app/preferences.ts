// The Preferences window: which characters make a symbol, what the editor does by itself, and what the checks look for. Kept in this browser, for all cards.

import { ASSET_BASE } from "../assets/paths";
import { CHECK_GROUPS, KEY_TARGETS, keyProblem, LONGEST_KEY, MOST_KEYS, pref, PREF_GROUPS, prefText, readPrefs, resetPrefs, setPref, setSymbolKeys, symbolKeys, writePrefs, type KeyTarget, type Pref } from "../editor/prefs";
import { SYMBOLS } from "../editor/symbols";
import { count } from "../usage/count";
import { h, icon, showPage } from "./ui";

const KEY = "dcg.prefs";
export const loadPrefs = (): void => readPrefs(localStorage.getItem(KEY));

const nameOf = (to: KeyTarget) => SYMBOLS.find((s) => s.sym === to)?.name ?? "Dividing line";
/** `**` around what is bold. */
const rich = (s: string) => s.split("**").map((t, i) => (i % 2 ? h("strong", {}, t) : t));

/** The list of characters and what they become. What can't be used stays on screen with the reason, and isn't kept. */
function shortcutList(save: () => void): HTMLElement {
  let rows = symbolKeys().map((k) => ({ ...k }));
  const list = h("ul", { className: "shortcuts" });
  const keep = () => {
    const good: typeof rows = [];
    rows.forEach((row, i) => {
      const why = keyProblem(row.text, good), note = list.children[i]!.querySelector<HTMLElement>(".warn")!;
      note.textContent = why ?? "";
      note.hidden = !why;
      list.children[i]!.querySelector("input")!.setAttribute("aria-invalid", String(!!why));
      if (!why) good.push(row);
    });
    if (JSON.stringify(good) === JSON.stringify(symbolKeys())) return;
    setSymbolKeys(good);
    count("preference", "shortcuts");
    save();
  };
  const draw = (focus?: number) => {
    list.replaceChildren(...rows.map((row) => {
      const text = h("input", { type: "text", value: row.text, maxLength: LONGEST_KEY, spellcheck: false, autocomplete: "off" }), to = h("select", {}, ...KEY_TARGETS.map((t) => h("option", { value: t, selected: t === row.to }, nameOf(t))));
      const picture = h("span", { className: "sign" }), show = () => picture.replaceChildren(row.to === "rule" ? h("i", { className: "rule" }) : h("img", { src: `${ASSET_BASE}/symbols/${row.to}.png`, alt: "" }));
      text.setAttribute("aria-label", "Characters");
      to.setAttribute("aria-label", "Symbol");
      text.addEventListener("input", () => {
        row.text = text.value.trim();
        keep();
      });
      to.addEventListener("change", () => {
        row.to = to.value as KeyTarget;
        show();
        keep();
      });
      show();
      const remove = h("button", { type: "button", className: "icon-button", title: "Remove shortcut", onclick: () => {
        rows = rows.filter((r) => r !== row);
        draw();
        keep();
      } }, icon("close"));
      remove.setAttribute("aria-label", "Remove shortcut");
      return h("li", {}, text, picture, to, remove, h("p", { className: "warn", hidden: true }));
    }));
    if (focus !== undefined) list.children[focus]?.querySelector("input")?.focus();
  };
  draw();
  return h("div", {}, h("p", { className: "muted" }, "Characters replaced by a symbol or dividing line while typing"), list, h("button", { type: "button", onclick: () => {
    if (rows.length >= MOST_KEYS) return;
    rows.push({ text: "", to: "coin" });
    draw(rows.length - 1);
  } }, "Add shortcut"));
}

/** `changed`: what is suggested may be different now. */
export function showPreferences(changed: () => void): void {
  const save = () => {
    localStorage.setItem(KEY, writePrefs());
    changed();
  };
  const box = (id: Pref) => {
    const { label, title } = prefText(id), input = h("input", { type: "checkbox", checked: pref(id) });
    input.addEventListener("change", () => {
      setPref(id, input.checked);
      count("preference", id, input.checked ? "on" : "off");
      save();
    });
    return h("label", { className: "check", title: title.replaceAll("**", "") }, input, h("span", {}, ...rich(label)));
  };
  const boxes = (prefs: readonly Pref[]) => h("div", { className: "checks" }, ...prefs.map(box));
  const body = h("div", {});
  const draw = () => body.replaceChildren(
    ...PREF_GROUPS.map((g, i) => h("section", {}, h("h3", {}, g.heading), ...(i ? [] : [shortcutList(save)]), boxes(g.prefs))),
    h("section", {}, h("h3", {}, "Error checks"), ...CHECK_GROUPS.flatMap((g) => [h("h4", {}, g.heading), boxes(g.prefs)])),
    h("button", { type: "button", onclick: () => {
      resetPrefs();
      count("preference", "defaults");
      save();
      draw();
    } }, "Restore defaults"),
  );
  draw();
  showPage("Preferences", [body], "preferences");
}
