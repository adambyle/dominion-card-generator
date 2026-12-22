import { describe, expect, it } from "vitest";
import { PdfPage, writePdf } from "../app/pdf";
import { chars, newDoc } from "../editor/model";
import type { CardRecord } from "./library";
import { copiesOf, gridFor, perPage } from "./sheet";

const rec = (types: string, link?: string): CardRecord => ({ id: types, setId: "s", pos: 1, doc: { ...newDoc(), types: chars(types) }, created: 0, modified: 0, ...(link ? { link } : {}) });

describe("print sheets", () => {
  it("fit nine cards on A4 and Letter, inside the paper", () => {
    for (const paper of ["a4", "letter"] as const) for (const bleed of [0, 2]) {
      const g = gridFor({ paper, bleed, marks: true });
      expect(g.xs[0]! - bleed).toBeGreaterThanOrEqual(3);
      expect(g.xs.at(-1)! + 59 + bleed).toBeLessThanOrEqual(g.w - 3);
      expect(g.ys[0]! - bleed).toBeGreaterThanOrEqual(3);
      expect(g.ys.at(-1)! + 91 + bleed).toBeLessThanOrEqual(g.h - 3);
    }
    expect(perPage(gridFor({ paper: "a4", bleed: 0, marks: true }))).toBe(9);
    expect(perPage(gridFor({ paper: "letter", bleed: 0, marks: true }))).toBe(9);
  });

  it("count the copies the game has", () => {
    const cards = [rec("Action"), rec("Victory"), rec("Event"), rec("Action - Traveller", "t"), rec("Action - Traveller - Attack", "t"), rec("Action - Fate", "h"), rec("Treasure - Heirloom", "h"), rec("Action - Townsfolk", "p"), rec("Treasure - Townsfolk", "p")];
    expect(copiesOf(cards, cards, null)).toEqual([10, 12, 1, 10, 5, 10, 6, 5, 5]);
    expect(copiesOf(cards, cards, 1)).toEqual(cards.map(() => 1));
  });

  it("make a well-formed PDF", async () => {
    const p = new PdfPage(210, 297);
    p.box(10, 10, 59, 91);
    p.image(0, 10, 10, 59, 91, true);
    const bytes = new Uint8Array(await writePdf([p], [{ data: new Uint8Array([255, 216, 255, 217]), width: 1, height: 1 }]).arrayBuffer());
    const text = new TextDecoder("latin1").decode(bytes);
    const start = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(start, start + 4)).toBe("xref");
    [...text.slice(start).matchAll(/^(\d{10}) 00000 n /gm)].forEach((m, i) => expect(text.slice(Number(m[1])).startsWith(`${i + 1} 0 obj`)).toBe(true));
  });
});
