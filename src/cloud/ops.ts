// What is sent while a set is edited live: small changes to a set, made by the browser from what differs between the set as the
// server had it and as it is now, and applied in one order by everybody, the room (server/room.ts) and the browsers (live.ts).

import { applyChanges, changesOf, copy, diffProps, same, setAt, settled, type Change, type Raw } from "../editor/changes";
import { cleanCloudCard, isId, type CloudCard, type CloudSet } from "./records";

/** These lists change entry by entry. */
const LISTS = ["icons", "colors", "typeColors", "symbols"] as const;
type List = (typeof LISTS)[number];

export type SetOp =
  /** A property of the set. No `value`: it is absent from then on. */
  | { do: "prop"; path: string[]; value?: unknown }
  /** An entry of a list. No `value`: it goes. `after`: the entry before it, null for the first; absent: it stays where it is, or comes last. */
  | { do: "entry"; list: List; key: string; value?: unknown; after?: string | null }
  /** A new card, or all of one that is there; `after` as above. `seen`: it is new to the browser, and this is the number it had: if
   *  somebody else brought the card meanwhile, that one stays. */
  | { do: "card"; id: string; card: CloudCard; after?: string | null; seen?: number }
  | { do: "edit"; id: string; changes: Change[]; link?: string | null; reverse?: string | null; modified: number }
  | { do: "move"; id: string; after: string | null }
  /** `seen`: it was moved to another set, and this is the number that the browser had then. A card that has changed since stays, until
   *  the browser knows of that change too: else it would be in neither set. */
  | { do: "gone"; id: string; seen?: number }
  /** All of the set's own document: the room had to correct it. */
  | { do: "set"; doc: CloudSet };

/** Messages of the browser. `client`: this connection's browser, `after`: the number it has; `want`: cards whose documents it
 *  needs again, "" for the set's own. */
export type ToRoom =
  | { t: "hello"; client: string; after: number; want: string[] }
  /** Where the user is in the set now; null: it isn't open. */
  | { t: "at"; at: Place | null }
  | { t: "op"; n: number; ops: SetOp[] }
  /** Pictures arrived on the server that are on cards already. */
  | { t: "pictures" };

/** Messages of the room. */
export type FromRoom =
  /** What the browser missed, in parts. */
  | { t: "news"; more: boolean; seq: number; set: { seq: number; doc: CloudSet } | null; cards: { id: string; seq: number; doc: unknown; by?: string }[] }
  /** A change. `was` and `seq`: the set's number before and after it, `at`: those of its cards; `client` and `n`: who sent it.
   *  `own`: the owner did it; `agent`: one of the owner's agents, and versions may have been kept (server/edit.ts). */
  | { t: "op"; was: number; seq: number; at: Record<string, number>; set?: number; client: string; n: number; who: string; own: boolean; agent?: true; ops: SetOp[] }
  /** A change that isn't taken. `lines`: somebody else is typing there; `cards`: what it is about. */
  | { t: "no"; n: number; code: string; message: string; lines?: { line: string; who: string }[]; cards?: string[] }
  | { t: "pictures" }
  /** Everybody who has the set open, the receiver too. */
  | { t: "people"; people: Person[] }
  /** The set isn't edited live any more, or not by this user. */
  | { t: "end" };

/** Where somebody is in a set: on a card, or on none. */
export interface Place {
  card?: string;
  /** What is chosen on the card: a field, a paragraph by its id, "text" (the text box) or "art". */
  part?: string | number;
  /** The caret, if it is in the text of that part; `anchor`: the other end of what is selected. */
  caret?: { i: number; inner?: number };
  anchor?: number;
}
/** Somebody who has the set open. `color`: a number, the same for all that this user has it open in. */
export interface Person {
  client: string;
  name: string;
  color: number;
  at: Place;
}
const count = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
export function cleanPlace(v: unknown): Place | null {
  if (!v || typeof v !== "object") return null;
  const { card, part, caret, anchor } = v as Record<string, unknown>, out: Place = {};
  if (!isId(card)) return out;
  out.card = card;
  if (!count(part) && !(typeof part === "string" && part.length <= 20)) return out;
  out.part = part;
  const { i, inner } = (caret ?? {}) as Record<string, unknown>;
  if (!count(i)) return out;
  out.caret = { i, ...(count(inner) ? { inner } : {}) };
  if (count(anchor)) out.anchor = anchor;
  return out;
}

/** So long after the last letter, a line is held for whoever types in it. */
export const HOLD = 4000;
const LINES = ["title", "types", "cost", "cornerLeft", "cornerRight", "creditLeft", "creditRight", "heirloom"];
/** Where somebody types in the rules of the set. */
export const SET_RULES = " rules";
/** The lines and paragraphs of a card that a change types in, or the rules of the set. */
export const linesOf = (op: SetOp): string[] =>
  op.do === "prop" && op.path[0] === "rules" ? [SET_RULES] : op.do !== "edit" ? [] : op.changes.flatMap((c) => (c.do === "set" && c.path.length === 1 && LINES.includes(c.path[0]!) ? [lineOf(op.id, c.path[0]!)] : c.do === "part" && c.key === "nodes" ? [lineOf(op.id, c.id)] : []));
export const lineOf = (card: string, part: string | number): string => `${card} ${part}`;

// --- order ---------------------------------------------------------------------------------------------

/** The order with every card in it once: one that is missing comes last. */
export function fullOrder(order: readonly string[], cards: Iterable<string>): string[] {
  const there = new Set(cards), out = [...new Set(order)].filter((id) => there.has(id)), has = new Set(out);
  return [...out, ...[...there].filter((id) => !has.has(id))];
}
function place<T>(list: T[], x: T, after: T | null | undefined): void {
  const i = after === null || after === undefined ? -1 : list.indexOf(after);
  list.splice(after === null ? 0 : i < 0 ? list.length : i + 1, 0, x);
}
/** Moves that make the order `b` of `a`, which has the same entries. */
export function movesOf(a: readonly string[], b: readonly string[]): { id: string; after: string | null }[] {
  const stay = settled(a, b);
  return b.flatMap((id, i) => (stay.has(id) ? [] : [{ id, after: b[i - 1] ?? null }]));
}
/** The order of the server with the moves made here since `base`. Both have the same cards, but for those that only one of them has. */
export function mergeOrder(base: readonly string[], mine: readonly string[], theirs: readonly string[]): string[] {
  const known = new Set(base), here = new Set(mine), out = [...theirs];
  for (const { id, after } of movesOf(base.filter((id) => here.has(id)), mine.filter((id) => known.has(id)))) {
    if (!out.includes(id)) continue;
    out.splice(out.indexOf(id), 1);
    place(out, id, after);
  }
  return out;
}

// --- the set's own document ------------------------------------------------------------------------------

const OPEN = [/^counts$/, /^counts\.types$/, /^backs$/, /^defaults$/];
/** Whether its pictures are in the cloud, the owner says in another way: that ends the sharing. */
const SKIP = [...LISTS, "order", "created", "noPictures"];
const PROPS = ["name", "counts", "backs", "defaults", "rules"];
type Entry = { id?: string; type?: string };
const keyOf = (e: Entry): string => e.id ?? e.type?.toLowerCase() ?? "";
const listOf = (s: CloudSet, list: List): Entry[] => (s[list] ?? []) as Entry[];

/** What differs in the set's own document, but for the order of its cards. */
export function diffSet(a: CloudSet, b: CloudSet): SetOp[] {
  const out: SetOp[] = diffProps(a as unknown as Raw, b as unknown as Raw, OPEN, SKIP).map((c) => ({ do: "prop", ...c }));
  for (const list of LISTS) {
    const was = new Map(listOf(a, list).map((e) => [keyOf(e), e])), now = listOf(b, list), keys = now.map(keyOf);
    for (const key of was.keys()) if (!keys.includes(key)) out.push({ do: "entry", list, key });
    const stay = settled([...was.keys()].filter((k) => keys.includes(k)), keys);
    now.forEach((e, i) => {
      const key = keys[i]!, moved = !stay.has(key);
      if (moved || !same(was.get(key), e)) out.push({ do: "entry", list, key, value: copy(e), ...(moved ? { after: keys[i - 1] ?? null } : {}) });
    });
  }
  return out;
}

/** Makes a change to the set's own document; says whether it was about that. */
export function applyToSet(s: CloudSet, op: SetOp): boolean {
  if (op.do === "prop") {
    if (!PROPS.includes(op.path[0]!)) throw new Error("no such property");
    setAt(s as unknown as Raw, op.path, op.value);
  } else if (op.do === "entry") {
    if (!LISTS.includes(op.list)) throw new Error("no such list");
    const list = [...listOf(s, op.list)], i = list.findIndex((e) => keyOf(e) === op.key), value = copy(op.value) as Entry | undefined;
    if (value && i >= 0 && op.after === undefined) list[i] = value;
    else {
      if (i >= 0) list.splice(i, 1);
      if (value) list.splice(op.after === null ? 0 : op.after === undefined || !list.some((e) => keyOf(e) === op.after) ? list.length : list.findIndex((e) => keyOf(e) === op.after) + 1, 0, value);
    }
    if (list.length) Object.assign(s, { [op.list]: list });
    else delete s[op.list];
  } else if (op.do === "move") {
    if (!s.order.includes(op.id)) return false;
    s.order = s.order.filter((id) => id !== op.id);
    place(s.order, op.id, op.after);
  } else if (op.do === "card") {
    const there = s.order.includes(op.id);
    if (there && op.after === undefined) return false;
    s.order = s.order.filter((id) => id !== op.id);
    place(s.order, op.id, op.after);
  } else if (op.do === "gone") {
    if (!s.order.includes(op.id)) return false;
    s.order = s.order.filter((id) => id !== op.id);
  } else if (op.do === "set") {
    for (const k of [...LISTS, "counts", "backs", "defaults", "rules"] as const) delete s[k];
    Object.assign(s, copy(op.doc));
  } else return false;
  return true;
}

// --- cards -----------------------------------------------------------------------------------------------

/** What makes the card `b` of `a`; null if they say the same. */
export function diffCard(id: string, a: CloudCard, b: CloudCard): (SetOp & { do: "edit" }) | null {
  const changes = changesOf(a.doc, b.doc), link = a.link !== b.link, reverse = a.reverse !== b.reverse;
  if (!changes.length && !link && !reverse) return null;
  return { do: "edit", id, changes, ...(link ? { link: b.link ?? null } : {}), ...(reverse ? { reverse: b.reverse ?? null } : {}), modified: b.modified };
}

/** The card with a change made to it. */
export function applyToCard(card: CloudCard, op: SetOp & { do: "edit" }): CloudCard {
  const next: CloudCard = { ...card, doc: copy(card.doc), modified: Math.max(card.modified, op.modified) };
  applyChanges(next.doc, op.changes);
  for (const k of ["link", "reverse"] as const) {
    const v = op[k];
    if (v === null) delete next[k];
    else if (v !== undefined) next[k] = v;
  }
  return next;
}

/** The card of the server with what was changed here since `base`. */
export function mergeCard(id: string, base: CloudCard, mine: CloudCard, theirs: CloudCard): CloudCard {
  const op = diffCard(id, base, mine);
  if (!op) return theirs;
  const merged = applyToCard(theirs, op);
  return diffCard(id, theirs, merged) ? merged : theirs;
}

/** What makes the set `b` of `a`. Both may have only some of the cards; those that only `a` has are deleted. */
export function opsBetween(a: { set: CloudSet; cards: ReadonlyMap<string, CloudCard> }, b: { set: CloudSet; cards: ReadonlyMap<string, CloudCard> }): SetOp[] {
  const ops: SetOp[] = [...a.cards.keys()].filter((id) => !b.cards.has(id)).map((id) => ({ do: "gone", id }));
  const both = (order: readonly string[]) => order.filter((id) => a.cards.has(id) && b.cards.has(id));
  for (const m of movesOf(both(a.set.order), both(b.set.order))) ops.push({ do: "move", ...m });
  ops.push(...diffSet(a.set, b.set));
  let after: string | null = null;
  for (const id of b.set.order) {
    const card = b.cards.get(id), was = a.cards.get(id);
    const op: SetOp | null = !card ? null : was ? diffCard(id, was, card) : { do: "card", id, card, after };
    if (op) ops.push(op);
    after = id;
  }
  return ops;
}

/** Whether a card is as the app would clean it. */
export function cleaned(id: string, card: CloudCard): CloudCard | null {
  const clean = cleanCloudCard(card);
  return clean && !diffCard(id, card, clean) ? card : clean;
}
