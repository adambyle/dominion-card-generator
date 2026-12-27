// The undo steps of a card. Each keeps the card as it was before a change made here. What came from elsewhere since then (another
// person, tab or computer) is no step: it is put on top of the kept state when that is brought back, so undo leaves it alone.

import { applyChanges, changesOf, type Change } from "./changes";
import type { Pos } from "./edit";
import type { EditorDoc, FieldId } from "./model";

/** A part of the card with text. */
export type Target = { kind: "field"; id: FieldId } | { kind: "el"; id: number };

export interface Snapshot {
  doc: string;
  /** How much of `History.outside` is in it. */
  seen: number;
  focus: Target | null;
  caret: Pos;
  selected: number | null;
  /** The change made right after this state (undo) or leading to it (redo). */
  label: string;
  /** When that change was made. */
  time: number;
}

/** A card's undo and redo steps. */
export interface History {
  opened: number;
  undo: Snapshot[];
  redo: Snapshot[];
  /** What was changed elsewhere, in order. */
  outside: Change[][];
}

export const newHistory = (): History => ({ opened: Date.now(), undo: [], redo: [], outside: [] });

/** Adds a step to a card that isn't open; `before` is its document before the change. */
export function recordIn(history: History = newHistory(), label: string, before: EditorDoc): History {
  history.undo.push({ doc: JSON.stringify(before), seen: history.outside.length, focus: null, caret: { i: 0 }, selected: null, label, time: Date.now() });
  history.redo = [];
  return history;
}

/** Notes what was changed elsewhere. */
export function addOutside(h: History, changes: Change[]): void {
  if (!changes.length) return;
  const steps = [...h.undo, ...h.redo];
  if (!steps.length) return void (h.outside = []); // nothing it would have to go into
  const last = h.outside.at(-1);
  if (!last || steps.some((s) => s.seen === h.outside.length)) return void h.outside.push(changes);
  // no step lies between: of several values of one property, as somebody types, only the last counts
  const key = (c: Change) => (c.do === "set" ? c.path.join(".") : c.do === "part" ? `${c.id} ${c.key}` : "");
  for (const c of changes) {
    const k = key(c);
    let old = k ? last.length - 1 : -1;
    while (old >= 0 && key(last[old]!) !== k) old = last[old]!.do === "add" || last[old]!.do === "remove" ? -1 : old - 1;
    if (old >= 0) last.splice(old, 1);
    last.push(c);
  }
}

/** The card as a step has it, with what was changed elsewhere since. */
export function docOf(h: History, s: Snapshot): EditorDoc {
  const doc = JSON.parse(s.doc) as EditorDoc;
  for (const changes of h.outside.slice(s.seen)) applyChanges(doc, changes);
  return doc;
}

/** Whether a step leads to something else than the card as it is. */
export const differs = (h: History, s: Snapshot, doc: EditorDoc): boolean => changesOf(docOf(h, s), doc).length > 0;
