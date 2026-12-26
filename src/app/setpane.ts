// The properties pane beside the views of the set: in All cards what the check finds and the set in numbers, in Style the set icon
// and what new cards start with, in Print the usual numbers and backs, in Cloud what to know about it.

import { chars, plain, SET_ICONS } from "../editor/model";
import { MAX_COPIES } from "../library/clean";
import { sameType, type CardRecord, type Counts, type SetRecord } from "../library/library";
import { COUNTS } from "../library/sheet";
import { statsOf } from "../library/stats";
import { choice, type Control, type Section } from "./controls";
import { LEVEL_HINT } from "./inspector";
import type { Tab } from "./overview";

export interface SetPaneActions {
  setDefaults(d: SetRecord["defaults"]): void;
  /** Changes the set's icon, also on the cards that have the one it had. */
  setIcon(icon: string): void;
  addIcon(): void;
  setCounts(c: Counts): void;
  /** The picture of the set's back, or of the usual one. */
  backSrc(side: "portrait" | "landscape"): string;
  chooseBack(side: "portrait" | "landscape"): void;
  removeBack(side: "portrait" | "landscape"): void;
  /** Gives cards the defaults; without ids, all of them. */
  useDefaults(ids?: string[]): void;
  open(id: string): void;
  /** What the check found; null until it is asked for. */
  found: { id: string; name: string; problems: string[] }[] | null;
  checking: boolean;
  check(): void;
}

/** `ownTypes`: types on the cards that real games don't have, and the usual number of such a card. */
export function inspectSet(tab: Tab, set: SetRecord, ownTypes: ReadonlyMap<string, number>, cards: readonly CardRecord[], icons: [string, string][], act: SetPaneActions): Section[] {
  if (tab === "style") return styleSections(set, cards, icons, act);
  if (tab === "print") return printSections(set, ownTypes, act);
  if (tab === "cloud") return CLOUD;
  const out: Section[] = [];
  if (!cards.length) out.push({ title: "Set", controls: [{ id: "set.empty", type: "note", text: "This set has no cards yet." }] });
  if (cards.length) {
    const { found } = act;
    out.push({
      title: "Check", controls: found ? [
        ...(found.length ? [{ id: "set.found", type: "hints" as const, items: found.map((f) => ({ text: `${f.name}: ${f.problems.join("; ")}`, button: "Open", title: `Edit ${f.name}`, on: () => act.open(f.id) })) }] : []),
        ...(act.checking ? [{ id: "set.checking", type: "note" as const, text: "Checking…" }] : found.length ? [] : [{ id: "set.fine", type: "note" as const, text: "Nothing to fix on these cards." }]),
      ] : [{ id: "set.check", type: "buttons", buttons: [{ does: "check-set", label: "Check all cards", title: "Look for missing parts, wording, text that doesn't fit and small art", on: () => act.check() }] }],
    });
  }

  if (cards.length) {
    const s = statsOf(cards.map((c) => c.doc));
    if (s.costs.length) out.push({ title: s.landscape ? "Costs (portrait cards)" : "Costs", controls: [{ id: "set.costs", type: "bars", items: s.costs }] });
    if (s.types.length) out.push({ title: "Types", controls: [{ id: "set.types", type: "bars", items: s.types }] });
  }
  return out;
}

const note = (id: string, text: string): Control => ({ id: `cloud.${id}`, type: "note", text });
const CLOUD: Section[] = [
  { title: "Good to know", controls: [
    note("works", "Cards are always saved in this browser first. Without a connection you can go on, and the cloud catches up later."),
    note("versions", "Saved versions of a card, folders and what you deleted are kept only on each computer."),
  ] },
  { title: "Set files", controls: [
    note("backup", "A set file (File → Save set to file) holds the whole set with the pictures that are in this browser. It is the best backup of a set whose pictures aren’t in the cloud."),
    note("replace", "Opening a file in place of a set changes it on all your computers. Whether its pictures are in the cloud stays as it is."),
  ] },
];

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
      id: "set.level", type: "segments", label: "Cost symbols", title: LEVEL_HINT, value: d.level ? "level" : "print", options: [["print", "As printed"], ["level", "Level"]],
      set: (v) => change({ level: v === "level" }),
    },
    credit("creditLeft", "Illustration", "Illustration: …"),
    credit("creditRight", "Copyright", "(c) …"),
  ];
  if (has && cards.length) {
    defaults.push({ id: "set.use", type: "buttons", buttons: [
      { does: "use-defaults", label: "Use on all cards", title: "Give every card of the set these values, and its icon", on: () => act.useDefaults() },
    ] });
  }
  defaults.push({ id: "set.note", type: "note", text: has ? "Cards you already have only change when you press the button." : "What you fill in here is on every new card of this set." });
  return [{ title: "Set icon", controls: icon }, { title: "New cards start with", controls: defaults }];
}

function printSections(set: SetRecord, ownTypes: ReadonlyMap<string, number>, act: SetPaneActions): Section[] {
  const now = set.counts ?? {};
  // also those whose cards are gone, so that they can be reset
  const sizes = Object.entries(now.types ?? {}), types = [...sizes.map(([t]) => t), ...[...ownTypes.keys()].filter((t) => !sizes.some(([k]) => sameType(k, t)))].sort((a, b) => a.localeCompare(b));
  const ofType = (type: string): Control => {
    const own = now.types?.[type], put = (n?: number) => {
      const next = [...sizes.filter(([t]) => t !== type), ...(n === undefined ? [] : [[type, n] as const])], { types: _, ...rest } = now;
      act.setCounts(next.length ? { ...rest, types: Object.fromEntries(next) } : rest);
    };
    return {
      id: `count.type.${type}`, type: "number", label: type, title: `Cards of the type ${type}, whatever else they are. Drag to change`, min: 0, max: MAX_COPIES, step: 1, value: own ?? ownTypes.get(type) ?? COUNTS.standard, own: own !== undefined,
      set: put, reset: () => put(),
    };
  };
  const count = (key: keyof typeof COUNTS, label: string, title: string): Control => {
    const put = (v: number | undefined) => act.setCounts(Object.fromEntries(Object.entries({ ...now, [key]: v }).filter(([, n]) => n !== undefined)));
    return {
      id: `count.${key}`, type: "number", label, title: `${title}. Drag to change`, min: 0, max: MAX_COPIES, step: 1, value: now[key] ?? COUNTS[key], own: now[key] !== undefined,
      set: put, reset: () => put(undefined),
    };
  };
  const back = (side: "portrait" | "landscape", title: string): Section => {
    const id = set.backs?.[side];
    return { title, controls: [
      { id: `back.${side}`, type: "picture", src: act.backSrc(side), alt: title, card: side },
      { id: `back.${side}.do`, type: "buttons", buttons: [
        { does: "choose-set-back", label: id ? "Replace…" : "Custom…", title: "A picture of the whole back, 59 × 91 mm. It is cut to that shape", on: () => act.chooseBack(side) },
        ...(id ? [{ does: "remove-set-back" as const, label: "Remove", title: "Use the Dominion back", danger: true, on: () => act.removeBack(side) }] : []),
      ] },
    ] };
  };
  return [
    { title: "Usual number of cards", controls: [
      count("standard", "Kingdom cards", "And all others that aren't named here"), count("victory", "Victory cards", "Cards of the type Victory"), count("landscape", "Landscapes", "Events, Landmarks and other landscape cards"),
      { id: "count.note", type: "note", text: "Split piles share one pile, and Travellers after the first come in half as many. Heirlooms, Prizes, Curses and other special cards have the numbers of real games." },
    ] },
    ...(types.length ? [{ title: "Your own types", controls: types.map(ofType) }] : []),
    back("portrait", "Back of portrait cards"), back("landscape", "Back of landscapes"),
  ];
}
