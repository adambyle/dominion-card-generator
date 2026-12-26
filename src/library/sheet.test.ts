import { describe, expect, it } from "vitest";
import { PdfPage, writePdf } from "../app/pdf";
import { chars, elementsFromMarkup, newDoc } from "../editor/model";
import type { CardRecord } from "./library";
import { copiesOf, gridFor, kingdomPiles, perPage, usualCopies } from "./sheet";

const rec = (types: string, link?: string): CardRecord => ({ id: types, setId: "s", pos: 1, doc: { ...newDoc(), types: chars(types) }, created: 0, modified: 0, ...(link ? { link } : {}) });

describe("print sheets", () => {
  it("fit nine cards on A4 and eight on Letter, inside the paper", () => {
    for (const paper of ["a4", "letter"] as const) for (const bleed of [0, 1]) {
      const g = gridFor({ paper, bleed });
      expect(g.w).toBeLessThan(g.h);
      expect(g.xs[0]! - bleed).toBeGreaterThanOrEqual(5);
      expect(g.xs.at(-1)! + g.card.w + bleed).toBeLessThanOrEqual(g.w - 5);
      expect(g.ys[0]! - bleed).toBeGreaterThanOrEqual(5);
      expect(g.ys.at(-1)! + g.card.h + bleed).toBeLessThanOrEqual(g.h - 5);
    }
    expect([0, 1].map((bleed) => perPage(gridFor({ paper: "a4", bleed })))).toEqual([9, 9]);
    expect([0, 1].map((bleed) => perPage(gridFor({ paper: "letter", bleed })))).toEqual([8, 8]); // lying on their side
    // 4 mm of cut marks beside the cards can be printed too
    for (const paper of ["a4", "letter"] as const) for (const bleed of [0, 1]) {
      const g = gridFor({ paper, bleed });
      expect(Math.min(g.xs[0]!, g.ys[0]!) - bleed - 4).toBeGreaterThanOrEqual(5);
    }
  });

  it("count the copies the game has", () => {
    const cards = [rec("Action"), rec("Victory"), rec("Event"), rec("Action - Traveller", "t"), rec("Action - Traveller - Attack", "t"), rec("Action - Fate", "h"), rec("Treasure - Heirloom", "h"), rec("Action - Townsfolk", "p"), rec("Treasure - Townsfolk", "p")];
    expect(copiesOf(cards, cards, null)).toEqual([10, 12, 1, 10, 5, 10, 6, 5, 5]);
    expect(copiesOf(cards, cards, 1)).toEqual(cards.map(() => 1));
    expect(cards.map((c) => usualCopies({ ...c }, cards))).toEqual(copiesOf(cards, cards, null)); // also of a copy of the card
  });

  it("count special piles, and the last of a line of Travellers", () => {
    const cards = [rec("Action - Prize"), rec("Action - Reward"), rec("Treasure - Loot"), rec("Action - Zombie"), rec("Curse"), rec("State"), rec("Boon"), rec("Action - Traveller", "t"), rec("Action - Traveller - Attack", "t"), rec("Action", "t"), rec("Action - Clash", "p"), rec("Victory - Clash", "p")];
    expect(copiesOf(cards, cards, null)).toEqual([1, 2, 2, 1, 30, 6, 1, 10, 5, 5, 5, 5]);
  });

  it("give each Liaison of an Ally a pile of its own, but not the cards of its split pile", () => {
    const two = [rec("Action - Liaison", "a"), rec("Action - Attack - Liaison", "a"), rec("Ally", "a")];
    expect(copiesOf(two, two, null)).toEqual([10, 10, 1]);
    expect(kingdomPiles(two, two)).toHaveLength(2);
    const split = [rec("Action - Liaison", "a"), rec("Action", "a"), rec("Ally", "a")];
    expect(copiesOf(split, split, null)).toEqual([5, 5, 1]);
    expect(kingdomPiles(split, split)).toHaveLength(1);
  });

  it("take the pile size of the user's own types, also shared or halved", () => {
    const counts = { victory: 8, types: { fairy: 6, Quest: 3 } };
    const cards = [rec("Action - Fairy"), rec("Victory - Fairy"), rec("Quest - Fairy"), rec("Victory"), rec("Action - Fairy - Traveller", "t"), rec("Night - Fairy - Traveller", "t"), rec("Treasure - Fairy", "p"), rec("Night - Fairy", "p")];
    expect(copiesOf(cards, cards, null, counts)).toEqual([6, 6, 3, 8, 6, 3, 3, 3]);
    expect(copiesOf([{ ...cards[0]!, doc: { ...cards[0]!.doc, copies: 1 } }], cards, null, counts)).toEqual([1]); // by hand
  });

  it("have a randomizer for each Kingdom pile", () => {
    const mild = { ...rec("Action", "d"), id: "mild", reverse: "worse" }, worse = { ...rec("Action", "d"), id: "worse" };
    const cards = [rec("Action"), rec("Event"), rec("Action - Traveller", "t"), rec("Action - Traveller - Attack", "t"), rec("Treasure - Heirloom", "h"), rec("Action - Fate", "h"), rec("Action - Townsfolk", "p"), rec("Treasure - Townsfolk", "p"), mild, worse];
    expect(kingdomPiles(cards, cards).map((c) => c.id)).toEqual(["Action", "Action - Traveller", "Action - Fate", "Action - Townsfolk", "mild"]);
    expect(kingdomPiles([cards[7]!], cards).map((c) => c.id)).toEqual(["Action - Townsfolk"]); // the pile's first card, whichever is chosen
    const horse = rec("Action");
    horse.doc.elements = elementsFromMarkup("+2 Cards\n\n*(This is not in the Supply.)*");
    expect(kingdomPiles([horse], [horse])).toEqual([]);
  });

  it("make a well-formed PDF", async () => {
    const p = new PdfPage(210, 297);
    p.box(10, 10, 59, 91);
    p.image(0, 10, 10, 59, 91, 1);
    const bytes = new Uint8Array(await writePdf([p], [{ data: new Uint8Array([255, 216, 255, 217]), width: 1, height: 1 }]).arrayBuffer());
    const text = new TextDecoder("latin1").decode(bytes);
    const start = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(start, start + 4)).toBe("xref");
    [...text.slice(start).matchAll(/^(\d{10}) 00000 n /gm)].forEach((m, i) => expect(text.slice(Number(m[1])).startsWith(`${i + 1} 0 obj`)).toBe(true));
  });
});
