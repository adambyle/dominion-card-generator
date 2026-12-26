// Quick search (Ctrl+K): type a few letters to open a card, run a command or start from a real card.

import type { Command } from "../usage/catalog";
import { command } from "../usage/count";
import { h } from "./ui";

export interface Entry {
  /** A command, by its name in the usage statistics. */
  id?: Command;
  label: string;
  /** Shown muted after the label. */
  detail?: string;
  /** Other words that find it. */
  also?: string;
  keys?: string;
  /** A picture before the label. */
  src?: string;
  /** Heading it is listed under; entries of a group come together. */
  group: string;
  on: () => void;
}

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f'’]/g, "").toLowerCase();

/** How well an entry fits: lower is better, null = not at all. Names count before other words. */
export function fit(query: string, e: Pick<Entry, "label" | "detail" | "also">): number | null {
  const q = fold(query).trim(), label = fold(e.label);
  if (!q) return 0;
  if (label === q) return 0;
  if (label.startsWith(q)) return 1;
  if (label.includes(` ${q}`)) return 2;
  if (label.includes(q)) return 3;
  const all = `${label} ${fold(e.detail ?? "")} ${fold(e.also ?? "")}`;
  const words = q.split(/\s+/);
  if (words.every((w) => label.includes(w))) return 4;
  return words.every((w) => all.includes(` ${w}`) || all.startsWith(w)) ? 5 : null;
}

/** The entries to list, best first within their group; the group with the best entry comes first. */
export function find(query: string, entries: readonly Entry[], perGroup = 7): Entry[] {
  const groups = new Map<string, { e: Entry; score: number; i: number }[]>();
  entries.forEach((e, i) => {
    const score = fit(query, e);
    if (score !== null) groups.set(e.group, [...(groups.get(e.group) ?? []), { e, score, i }]);
  });
  const lists = [...groups.values()].map((g) => g.sort((a, b) => a.score - b.score || a.i - b.i));
  if (query.trim()) lists.sort((a, b) => a[0]!.score - b[0]!.score);
  return lists.flatMap((g) => g.slice(0, groups.size === 1 ? Math.max(60, perGroup) : perGroup)).map((x) => x.e);
}

/** `later`: entries that take a moment to load. `tiles`: all of them side by side, for choosing by the picture. */
export function openPalette(placeholder: string, entries: Entry[], later?: Promise<Entry[]>, tiles = false): void {
  if (document.querySelector("dialog[open]")) return;
  const input = h("input", { type: "text", placeholder, spellcheck: false, autocomplete: "off", autofocus: true });
  const list = h("div", { className: "results", id: "palette-results" });
  const d = h("dialog", { className: `palette${tiles ? " pictures" : ""}`, data: { keepFocus: "" } }, input, list);
  d.setAttribute("aria-label", placeholder);
  list.setAttribute("role", "listbox");
  for (const [k, v] of [["role", "combobox"], ["aria-expanded", "true"], ["aria-controls", list.id], ["aria-label", placeholder]] as const) input.setAttribute(k, v);

  let shown: { e: Entry; el: HTMLElement }[] = [], at = 0, waiting = !!later, failed = "";
  const mark = () => {
    shown.forEach(({ el }, i) => el.setAttribute("aria-selected", String(i === at)));
    const el = shown[at]?.el;
    input.setAttribute("aria-activedescendant", el?.id ?? "");
    el?.scrollIntoView({ block: "nearest" });
  };
  const run = (e: Entry | undefined) => {
    if (!e) return;
    d.close();
    if (e.id) command(e.id, "search", "search");
    e.on();
  };
  const draw = () => {
    let group = "";
    list.replaceChildren();
    shown = find(input.value, entries, tiles ? Infinity : undefined).map((e, i) => {
      if (e.group !== group) list.append(h("p", { className: "heading" }, (group = e.group)));
      const el = h("div", { id: `palette-${i}`, className: "result", title: tiles ? e.label : "", onclick: () => run(e) }, e.src ? h("img", { src: e.src, alt: "", draggable: false }) : null,
        h("span", { className: "label" }, e.label), e.detail ? h("span", { className: "detail" }, e.detail) : null, e.keys ? h("kbd", {}, e.keys) : null);
      el.setAttribute("role", "option");
      el.addEventListener("pointermove", () => {
        if (at !== i) [at] = [i], mark();
      });
      list.append(el);
      return { e, el };
    });
    if (failed || waiting || !shown.length) list.append(h("p", { className: "note" }, failed || (waiting ? "Loading the real cards…" : "Nothing found")));
    at = 0;
    mark();
  };
  input.addEventListener("input", draw);
  d.addEventListener("keydown", (e) => {
    const columns = tiles ? Math.max(1, shown.filter(({ el }) => el.offsetTop === shown[0]!.el.offsetTop).length) : 1;
    const steps: Record<string, number> = { ArrowDown: columns, ArrowUp: -columns, PageDown: 8, PageUp: -8, ...(tiles ? { ArrowRight: 1, ArrowLeft: -1, PageDown: 4 * columns, PageUp: -4 * columns } : {}) };
    const step = steps[e.key];
    if (step && shown.length) {
      at = Math.abs(step) === 1 ? (at + step + shown.length) % shown.length : Math.max(0, Math.min(shown.length - 1, at + step));
      mark();
    } else if (e.key === "Enter") run(shown[at]?.e);
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") d.close();
    else return;
    e.preventDefault();
  });
  d.addEventListener("pointerdown", (e) => {
    if (e.target === d) d.close(); // the backdrop
  });
  d.addEventListener("close", () => d.remove());
  document.body.append(d);
  d.showModal();
  draw();
  later?.then((more) => entries.push(...more), (e: unknown) => (failed = e instanceof Error ? e.message : String(e))).then(() => {
    waiting = false;
    if (d.isConnected) draw();
  });
}
