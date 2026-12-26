// The only place of the statistics that looks at a set, and all it tells is how many of its cards have something, as a range.

import { shapeOf } from "../editor/model";
import type { CardRecord, SetRecord } from "../library/library";
import { rangeOf, type Range, type Value } from "./catalog";

export type SetShape = Record<Value<"set">, Range>;

/** Anything in it was given a place or a size by hand. */
const some = (o: object | undefined): boolean => !!o && Object.values(o).some((v) => (typeof v === "object" && v ? some(v as object) : v !== undefined));

export function shapeOfSet(set: SetRecord, cards: readonly CardRecord[]): SetShape {
  const n = (test: (c: CardRecord) => boolean) => rangeOf(cards.filter(test).length);
  return {
    cards: rangeOf(cards.length), landscapes: n((c) => shapeOf(c.doc) === "landscape"), "with-art": n((c) => !!c.doc.art),
    "own-colors": rangeOf(set.colors?.length ?? 0), "type-colors": rangeOf(set.typeColors?.length ?? 0), "own-symbols": rangeOf(set.symbols?.length ?? 0), "own-icons": rangeOf(set.icons?.length ?? 0),
    "own-backs": n((c) => !!c.doc.back && c.doc.back !== "dominion" && c.doc.back !== "self" && c.doc.back !== "set"),
    linked: n((c) => !!c.link), "with-rules": n((c) => !!c.doc.rules?.length),
    "moved-by-hand": n((c) => some(c.doc.layout)), "own-sizes": n((c) => some(c.doc.text) || c.doc.elements.some((e) => e.k !== undefined)),
  };
}

export const shapeOfLibrary = (sets: readonly SetRecord[], cards: number): Record<Value<"library">, Range> =>
  ({ sets: rangeOf(sets.length), folders: rangeOf(new Set(sets.map((s) => s.folder).filter(Boolean)).size), cards: rangeOf(cards) });
