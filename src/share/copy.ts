// Makes a copy of a shared set in the viewer's own library. Without an account: it is a set like any other in this browser.

import { renew, setPictures, picturesOf, type Library } from "../library/library";
import type { SharedSet } from "./load";

/** Its id there. The pictures go first: they are what may not fit. */
export async function copyShared({ set, cards, picture }: SharedSet, lib: Library): Promise<string> {
  const { order: _, noPictures: __, ...parts } = set, now = Date.now();
  const b = renew({
    sets: [{ id: "shared", ...parts, created: now, modified: now }],
    cards: cards.map((c, i) => ({ ...c, setId: "shared", pos: i + 1 })), versions: [],
  });
  for (const id of new Set([...b.cards.flatMap((c) => picturesOf(c.doc)), ...setPictures(b.sets[0]!)])) {
    const blob = await picture(id);
    if (blob) await lib.addArt(blob);
  }
  await lib.addBundle(b);
  return b.sets[0]!.id;
}
