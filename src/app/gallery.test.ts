import { describe, expect, it } from "vitest";
import type { Cut } from "../render/shapes";
import { galleries, readTiling, TILING, writeTiling } from "./gallery";

const upright = (n: number) => Array<Cut>(n).fill("portrait");

describe("galleries", () => {
  it("hold 2 rows of 4 cards, and the rest in another", () => {
    const all = galleries(upright(20), TILING);
    expect(all.map((g) => g.places.map((p) => p.card))).toEqual([[0, 1, 2, 3, 4, 5, 6, 7], [8, 9, 10, 11, 12, 13, 14, 15], [16, 17, 18, 19]]);
    expect(new Set(all[0]!.places.map((p) => p.y)).size).toBe(2);
    expect(new Set(all[0]!.places.map((p) => p.x)).size).toBe(4);
    expect(all[2]!.w).toBe(all[0]!.w);
    expect(all[2]!.h).toBeLessThan(all[0]!.h); // no empty row
  });

  it("are only as wide as their cards, and center a last row", () => {
    const [, few] = galleries(upright(10), TILING), [five] = galleries(upright(5), TILING);
    expect(few!.places).toHaveLength(2);
    expect(few!.w).toBeLessThan(five!.w / 1.9);
    const last = five!.places[4]!;
    expect(Math.abs(last.x + last.w / 2 - five!.w / 2)).toBeLessThanOrEqual(1);
  });

  it("have landscapes apart, turned with their rows and columns, at the same size", () => {
    const [tall, wide] = galleries(["landscape", "portrait", ...Array<Cut>(7).fill("landscape"), ...upright(7)], TILING);
    expect(tall!.places.map((p) => p.card)).toEqual([1, 9, 10, 11, 12, 13, 14, 15]);
    expect(wide!.places.map((p) => p.card)).toEqual([0, 2, 3, 4, 5, 6, 7, 8]);
    expect([wide!.w, wide!.h]).toEqual([tall!.h, tall!.w]);
    expect([wide!.places[0]!.w, wide!.places[0]!.h]).toEqual([tall!.places[0]!.h, tall!.places[0]!.w]);
  });

  it("keep every card inside, apart from the others, and the picture small enough", () => {
    for (const rows of [1, 2, 3, 6]) for (const columns of [1, 2, 4, 6]) for (const land of [false, true]) {
      const [g] = galleries(Array<Cut>(rows * columns).fill(land ? "landscape" : "portrait"), { rows, columns });
      expect(g!.w * g!.h).toBeLessThan(5_000_000);
      for (const [i, a] of g!.places.entries()) {
        expect(a.x > 0 && a.y > 0 && a.x + a.w < g!.w && a.y + a.h < g!.h).toBe(true);
        for (const b of g!.places.slice(i + 1)) expect(a.x + a.w < b.x || b.x + b.w < a.x || a.y + a.h < b.y || b.y + b.h < a.y).toBe(true);
      }
    }
  });

  it("make the cards larger when there are only a few", () => expect(galleries(upright(2), TILING)[0]!.places[0]!.w).toBeGreaterThan(galleries(upright(8), TILING)[0]!.places[0]!.w * 1.9));

  it("have mats last, apart from landscapes", () => {
    const [, wide, mat] = galleries(["mat", "landscape", "portrait"], TILING);
    expect([wide!.places[0]!.card, mat!.places[0]!.card]).toEqual([1, 0]);
    expect(mat!.places[0]!.w / mat!.places[0]!.h).toBeCloseTo(125 / 81, 2);
  });

  it("never draw a card larger than it is", () => expect(galleries(["portrait"], { rows: 1, columns: 1 })[0]!.places[0]).toMatchObject({ w: 1260, h: 2016 }));

  it("remember the tiling, and nothing else", () => {
    expect(readTiling(writeTiling({ rows: 3, columns: 5 }))).toEqual({ rows: 3, columns: 5 });
    for (const bad of [null, "", "0 x 4", "7 x 2", "2 x 40", "{}"]) expect(readTiling(bad)).toEqual(TILING);
  });
});
