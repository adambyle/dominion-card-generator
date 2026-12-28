// What differs between two states of a card, as small changes that can be made to another state of it too. That is how what
// somebody else changed gets into the open card, and into the undo steps, without taking back what was done here.
//
// The smallest thing that changes is one property: a line or paragraph is changed as a whole. Paragraphs are known by their ids,
// not by where they are.

import type { EditorDoc, Node, TextElement } from "./model";

export type Change =
  /** No `value`: it is absent from then on. */
  | { do: "set"; path: string[]; value?: unknown }
  | { do: "part"; id: number; key: string; value?: unknown }
  /** `after`: the paragraph before it; null for the first. */
  | { do: "add"; element: TextElement; after: number | null }
  | { do: "move"; id: number; after: number | null }
  | { do: "remove"; id: number };

export type Raw = Record<string, unknown>;
/** These hold properties that change one by one; anything else changes as a whole. */
const OPEN = [/^layout$/, /^layout\.[\w-]+$/, /^layout\.[\w-]+\.parts$/, /^layout\.[\w-]+\.parts\.\w+$/, /^text$/];
export const isRaw = (v: unknown): v is Raw => !!v && typeof v === "object" && !Array.isArray(v);
export const copy = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

/** Whether two values say the same, in whatever order. Something absent and something undefined are the same. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (!isRaw(a) || !isRaw(b)) return false;
  for (const k in a) if (!same(a[k], b[k])) return false;
  for (const k in b) if (b[k] !== undefined && a[k] === undefined) return false;
  return true;
}

export interface PropChange {
  path: string[];
  value?: unknown;
}
/** The properties that differ. `open`: those whose own properties are looked at one by one; `skip`: what isn't looked at. */
export function diffProps(a: Raw, b: Raw, open: readonly RegExp[], skip: readonly string[], path: string[] = []): PropChange[] {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k): PropChange[] => {
    if (!path.length && skip.includes(k)) return [];
    const at = [...path, k], [x, y] = [a[k], b[k]];
    if (open.some((r) => r.test(at.join(".")))) return diffProps(isRaw(x) ? x : {}, isRaw(y) ? y : {}, open, skip, at);
    return same(x, y) ? [] : [{ path: at, ...(y === undefined ? {} : { value: copy(y) }) }];
  });
}

/** The ids of the longest part of `now` that is in the order of `next` already. */
export function settled<T>(now: readonly T[], next: readonly T[]): Set<T> {
  const at = now.map((id) => next.indexOf(id)), best = at.map(() => 1), from = at.map(() => -1);
  let end = -1;
  for (let i = 0; i < at.length; i++) {
    for (let j = 0; j < i; j++) if (at[j]! < at[i]! && best[j]! + 1 > best[i]!) [best[i], from[i]] = [best[j]! + 1, j];
    if (end < 0 || best[i]! > best[end]!) end = i;
  }
  const out = new Set<T>();
  for (; end >= 0; end = from[end]!) out.add(now[end]!);
  return out;
}

/** What makes `b` of `a`. */
export function changesOf(a: EditorDoc, b: EditorDoc): Change[] {
  const out: Change[] = diffProps(a as unknown as Raw, b as unknown as Raw, OPEN, ["elements"]).map((c) => ({ do: "set", ...c }));
  const was = new Map(a.elements.map((e) => [e.id, e])), ids = b.elements.map((e) => e.id);
  for (const id of was.keys()) if (!ids.includes(id)) out.push({ do: "remove", id });
  const stay = settled(a.elements.map((e) => e.id).filter((id) => ids.includes(id)), ids);
  b.elements.forEach((e, i) => {
    const old = was.get(e.id), after = ids[i - 1] ?? null;
    if (!old) return out.push({ do: "add", element: copy(e), after });
    if (!stay.has(e.id)) out.push({ do: "move", id: e.id, after });
    const [x, y] = [old, e] as unknown as Raw[];
    for (const key of new Set([...Object.keys(x!), ...Object.keys(y!)])) if (!same(x![key], y![key])) out.push({ do: "part", id: e.id, key, ...(y![key] === undefined ? {} : { value: copy(y![key]) }) });
  });
  return out;
}

function put(o: Raw, key: string, value: unknown): void {
  if (key === "__proto__") return; // changes come from other people too
  const old = o[key];
  if (value === undefined) delete o[key];
  else if (Array.isArray(old) && Array.isArray(value)) old.splice(0, old.length, ...(copy(value) as unknown[])); // who edits it goes on with the same list
  else o[key] = copy(value);
}

/** Changes one property; what is empty after it goes. */
export function setAt(o: Raw, [key, ...rest]: readonly string[], value: unknown): void {
  if (key === "__proto__") return;
  if (!rest.length) return put(o, key!, value);
  if (!isRaw(o[key!])) {
    if (value === undefined) return;
    o[key!] = {};
  }
  const inner = o[key!] as Raw;
  setAt(inner, rest, value);
  if (!Object.keys(inner).length) delete o[key!];
}

/** Makes changes to a card. What they are about may be gone from it: those do nothing. */
export function applyChanges(doc: EditorDoc, changes: readonly Change[]): void {
  const { elements } = doc, at = (id: number) => elements.findIndex((e) => e.id === id);
  /** Behind a paragraph that isn't here: at the end. */
  const insert = (e: TextElement, after: number | null) => {
    const i = after === null ? -1 : at(after);
    elements.splice(after !== null && i < 0 ? elements.length : i + 1, 0, e);
  };
  for (const c of changes) {
    if (c.do === "set") setAt(doc as unknown as Raw, c.path, c.value);
    else if (c.do === "add") {
      if (at(c.element.id) >= 0) elements.splice(at(c.element.id), 1);
      insert(copy(c.element), c.after);
    } else {
      const i = at(c.id);
      if (i < 0) continue;
      if (c.do === "part") put(elements[i] as unknown as Raw, c.key, c.value);
      else if (c.do === "remove") elements.splice(i, 1);
      else insert(elements.splice(i, 1)[0]!, c.after);
    }
  }
}

/** Puts what is in `doc` in the order it has in `like`, which says the same: what compares them as text finds no difference. */
export function arrangeLike(doc: EditorDoc, like: EditorDoc): void {
  const go = (a: unknown, b: unknown): void => {
    if (Array.isArray(a) && Array.isArray(b)) return a.forEach((x, i) => go(x, b[i]));
    if (!isRaw(a) || !isRaw(b)) return;
    for (const k of Object.keys(a)) if (b[k] === undefined) delete a[k];
    for (const k of Object.keys(b)) {
      const v = a[k];
      delete a[k];
      a[k] = v;
      go(v, b[k]);
    }
  };
  go(doc, like);
}

/** Where a place in a line is after the line was changed by somebody else: it stays with the letters around it. */
export function placeAfter(before: readonly Node[], after: readonly Node[], i: number): number {
  const least = Math.min(before.length, after.length);
  let start = 0, end = 0;
  while (start < least && same(before[start], after[start])) start++;
  while (end < least - start && same(before[before.length - 1 - end], after[after.length - 1 - end])) end++;
  return i <= start ? i : Math.max(start, i >= before.length - end ? i + after.length - before.length : after.length - end);
}
