// The properties pane while the overview is open: the selected cards, and the set.

import { chars, plain, SET_ICONS } from "../editor/model";
import type { CardRecord, SetRecord } from "../library/library";
import { statsOf } from "../library/stats";
import { choice, type Control, type Section } from "./controls";
import { LEVEL_HINT } from "./inspector";

export interface SetPaneActions {
  rename(name: string): void;
  setDefaults(d: SetRecord["defaults"]): void;
  addIcon(): void;
  /** Absent when the set has no icons of its own. */
  manageIcons?: () => void;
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

export function inspectSet(set: SetRecord, cards: readonly CardRecord[], ids: string[], icons: [string, string][], act: SetPaneActions): Section[] {
  const out: Section[] = [];
  const d = set.defaults ?? {};
  const has = Object.keys(d).length > 0;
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

  const change = (part: Partial<typeof d>) => {
    const next = Object.fromEntries(Object.entries({ ...d, ...part }).filter(([, v]) => v !== undefined));
    act.setDefaults(next);
  };
  const credit = (key: "creditLeft" | "creditRight", label: string, placeholder: string): Control => ({
    id: `set.${key}`, type: "text", label, placeholder, value: plain(d[key] ?? []),
    set: (v) => change({ [key]: v ? chars(v.replace(/\(c\)/gi, "©")) : undefined }),
  });
  const defaults: Control[] = [
    ...choice({
      id: "set.icon", label: "Set icon", customLabel: "Custom icon", value: d.icon ?? "", builtIn: [["", "None"], ...SET_ICONS], custom: icons, none: "", addLabel: "Add an icon…",
      add: () => act.addIcon(), set: (v) => change({ icon: v || undefined }),
    }),
    ...(act.manageIcons ? [{ id: "set.icons", type: "buttons" as const, buttons: [{ label: "Manage custom icons…", title: "Rename or delete the set icons you added", on: act.manageIcons }] }] : []),
    {
      id: "set.level", type: "segments", label: "Cost symbols", title: LEVEL_HINT, value: d.level ? "level" : "print", options: [["print", "Printed"], ["level", "Level"]],
      set: (v) => change({ level: v === "level" }),
    },
    credit("creditLeft", "Illustration", "Illustration: …"),
    credit("creditRight", "Copyright", "(c) …"),
  ];
  if (has) {
    const some = ids.length > 1 || (ids.length === 1 && cards.length === 1) ? ids : undefined;
    defaults.push({ id: "set.use", type: "buttons", buttons: [
      { label: "Use on all cards", title: "Give every card of the set these values", on: () => act.useDefaults() },
      ...(some && some.length < cards.length ? [{ label: `Use on ${some.length} selected`, title: "Give the selected cards these values", on: () => act.useDefaults(some) }] : []),
    ] });
  }
  defaults.push({ id: "set.note", type: "note", text: has ? "Cards you already have only change when you press the button." : "What you fill in here is on every new card of this set." });
  out.push({ title: "New cards start with", controls: defaults });

  if (cards.length) {
    const s = statsOf(cards.map((c) => c.doc));
    if (s.costs.length) out.push({ title: s.landscape ? "Costs (portrait cards)" : "Costs", controls: [{ id: "set.costs", type: "bars", items: s.costs }] });
    if (s.types.length) out.push({ title: "Types", controls: [{ id: "set.types", type: "bars", items: s.types }] });
  }
  return out;
}
