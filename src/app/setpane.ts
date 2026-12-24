// The properties pane beside the set page: on its Cards tab the selected cards and the set, on Style the set icon
// and what new cards start with, on Print the usual numbers and backs.

import { chars, plain, SET_ICONS } from "../editor/model";
import { MAX_COPIES } from "../library/clean";
import type { CardRecord, Counts, SetRecord } from "../library/library";
import { COUNTS } from "../library/sheet";
import { statsOf } from "../library/stats";
import { choice, type Control, type Section } from "./controls";
import { LEVEL_HINT } from "./inspector";
import type { Tab } from "./overview";

export interface SetPaneActions {
  rename(name: string): void;
  setDefaults(d: SetRecord["defaults"]): void;
  /** Changes the set's icon, also on the cards that have the one it had. */
  setIcon(icon: string): void;
  addIcon(): void;
  setCounts(c: Counts): void;
  picture(id: string): string;
  chooseBack(side: "portrait" | "landscape"): void;
  removeBack(side: "portrait" | "landscape"): void;
  /** Gives cards the defaults; without ids, all of them. */
  useDefaults(ids?: string[]): void;
  open(id: string): void;
  export(ids: string[]): void;
  duplicate(ids: string[]): void;
  move(ids: string[]): void;
  remove(ids: string[]): void;
  /** Absent while printing is hidden. */
  print?: (ids?: string[]) => void;
  /** What the check found; null until it is asked for. */
  found: { id: string; name: string; problems: string[] }[] | null;
  checking: boolean;
  check(): void;
}

export function inspectSet(tab: Tab, set: SetRecord, cards: readonly CardRecord[], ids: string[], icons: [string, string][], act: SetPaneActions): Section[] {
  if (tab === "style") return styleSections(set, cards, icons, act);
  if (tab === "print") return printSections(set, act);
  const out: Section[] = [];
  if (ids.length) {
    const one = ids.length === 1 ? ids[0]! : null;
    out.push({
      title: one ? "Selected card" : `${ids.length} selected cards`,
      controls: [{
        id: "sel", type: "buttons", buttons: [
          ...(one ? [{ label: "Open", title: "Edit this card (Enter, or double-click it)", on: () => act.open(one) }] : []),
          { label: "Export…", title: "As an image, SVG or PDF, as text, or in one file", on: () => act.export(ids) },
          ...(act.print ? [{ label: "Print…", title: "Make a PDF to print (Ctrl+P)", on: () => act.print!(ids) }] : []),
          { label: "Duplicate", title: "Add copies to this set", on: () => act.duplicate(ids) },
          { label: "Move to…", title: "Move to another set", on: () => act.move(ids) },
          { label: "Delete", title: "Delete (Del)", danger: true, on: () => act.remove(ids) },
        ],
      }],
    });
  }
  out.push({ title: "Set", controls: [{ id: "set.name", type: "text", label: "Name", value: set.name, set: (v) => { if (v) act.rename(v); } }] });

  if (cards.length) {
    const { found } = act;
    out.push({
      title: "Check", controls: found ? [
        ...(found.length ? [{ id: "set.found", type: "hints" as const, items: found.map((f) => ({ text: `${f.name}: ${f.problems.join("; ")}`, button: "Open", title: `Edit ${f.name}`, on: () => act.open(f.id) })) }] : []),
        ...(act.checking ? [{ id: "set.checking", type: "note" as const, text: "Checking…" }] : found.length ? [] : [{ id: "set.fine", type: "note" as const, text: "Nothing to fix on these cards." }]),
      ] : [{ id: "set.check", type: "buttons", buttons: [{ label: "Check all cards", title: "Look for missing parts, wording, text that doesn't fit and small art", on: () => act.check() }] }],
    });
  }

  if (cards.length) {
    const s = statsOf(cards.map((c) => c.doc));
    if (s.costs.length) out.push({ title: s.landscape ? "Costs (portrait cards)" : "Costs", controls: [{ id: "set.costs", type: "bars", items: s.costs }] });
    if (s.types.length) out.push({ title: "Types", controls: [{ id: "set.types", type: "bars", items: s.types }] });
  }
  return out;
}

function styleSections(set: SetRecord, cards: readonly CardRecord[], icons: [string, string][], act: SetPaneActions): Section[] {
  const d = set.defaults ?? {}, has = Object.keys(d).some((k) => k !== "icon");
  const change = (part: Partial<typeof d>) => {
    const next = Object.fromEntries(Object.entries({ ...d, ...part }).filter(([, v]) => v !== undefined));
    act.setDefaults(next);
  };
  const credit = (key: "creditLeft" | "creditRight", label: string, placeholder: string): Control => ({
    id: `set.${key}`, type: "text", label, placeholder, value: plain(d[key] ?? []),
    set: (v) => change({ [key]: v ? chars(v.replace(/\(c\)/gi, "©")) : undefined }),
  });
  const icon: Control[] = [
    ...choice({
      id: "set.icon", label: "Set icon", customLabel: "Custom icon", value: d.icon ?? "", builtIn: [["", "None"], ...SET_ICONS], custom: icons, none: "", addLabel: "Add an icon…",
      add: () => act.addIcon(), set: (v) => act.setIcon(v),
    }),
    { id: "set.icon.note", type: "note", text: "New cards get it, and cards change with it unless you gave them another one." },
  ];
  const defaults: Control[] = [
    {
      id: "set.level", type: "segments", label: "Cost symbols", title: LEVEL_HINT, value: d.level ? "level" : "print", options: [["print", "Printed"], ["level", "Level"]],
      set: (v) => change({ level: v === "level" }),
    },
    credit("creditLeft", "Illustration", "Illustration: …"),
    credit("creditRight", "Copyright", "(c) …"),
  ];
  if (has && cards.length) {
    defaults.push({ id: "set.use", type: "buttons", buttons: [
      { label: "Use on all cards", title: "Give every card of the set these values, and its icon", on: () => act.useDefaults() },
    ] });
  }
  defaults.push({ id: "set.note", type: "note", text: has ? "Cards you already have only change when you press the button." : "What you fill in here is on every new card of this set." });
  return [{ title: "Set icon", controls: icon }, { title: "New cards start with", controls: defaults }];
}

function printSections(set: SetRecord, act: SetPaneActions): Section[] {
  const now = set.counts ?? {};
  const count = (key: keyof Counts, label: string, title: string): Control => {
    const put = (v: number | undefined) => act.setCounts(Object.fromEntries(Object.entries({ ...now, [key]: v }).filter(([, n]) => n !== undefined)));
    return {
      id: `count.${key}`, type: "number", label, title: `${title}. Drag to change`, min: 0, max: MAX_COPIES, step: 1, value: now[key] ?? COUNTS[key], own: now[key] !== undefined,
      set: put, reset: () => put(undefined),
    };
  };
  const back = (side: "portrait" | "landscape", title: string): Section => {
    const id = set.backs?.[side];
    return { title, controls: [
      ...(id ? [{ id: `back.${side}`, type: "picture" as const, src: act.picture(id), alt: title, tall: true }] : [{ id: `back.${side}.usual`, type: "note" as const, text: "The usual back." }]),
      { id: `back.${side}.do`, type: "buttons", buttons: [
        { label: id ? "Replace…" : "Choose a picture…", title: "A picture of the whole back", on: () => act.chooseBack(side) },
        ...(id ? [{ label: "Remove", title: "Use the usual back", danger: true, on: () => act.removeBack(side) }] : []),
      ] },
    ] };
  };
  return [
    { title: "Usual number of cards", controls: [
      count("standard", "Kingdom cards", "And all others that aren't named here"), count("victory", "Victory cards", "Cards of the type Victory"), count("landscape", "Landscapes", "Events, Landmarks and other landscape cards"),
      { id: "count.note", type: "note", text: "Split piles share one pile, and Travellers after the first come in half as many. Knights, Heirlooms and Rewards have the numbers of real games." },
    ] },
    back("portrait", "Back of portrait cards"), back("landscape", "Back of landscapes"),
  ];
}
