import { describe, expect, it } from "vitest";
import { CARD_MM, DPMM, gridFor } from "../library/sheet";
import { px } from "./faces";
import type { PdfPage } from "./pdf";
import { counted, dominionBack, layOut, pictureFiles, SERVICE_SIZE, type Job } from "./print";

const job = (name: string, copies: number, land = false, back = dominionBack(land ? "landscape" : "portrait")): Job => ({ name, front: `card:${name}`, back, cut: land ? "landscape" : "portrait", copies });
const PT = 72 / 25.4;

/** The pictures on a page: the box in mm from the top left, and where the top of the picture points. */
function placed(p: PdfPage): { i: number; x: number; y: number; w: number; h: number; top: string }[] {
  return p.ops.flatMap((op) => {
    const m = /^q (.*) cm \/P(\d+) Do Q$/.exec(op);
    if (!m) return [];
    const [a, b, c, d, e, f] = m[1]!.split(" ").map(Number) as [number, number, number, number, number, number];
    const xs = [e, e + a, e + c, e + a + c], ys = [f, f + b, f + d, f + b + d];
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)].map((v) => v / PT) as [number, number, number, number];
    return [{ i: Number(m[2]), x: x0, y: p.h - y1, w: x1 - x0, h: y1 - y0, top: d > 0 ? "up" : c > 0 ? "right" : c < 0 ? "left" : "down" }];
  });
}

describe("printed cards", () => {
  it("have the size of real ones", () => {
    expect([px(CARD_MM.w), px(CARD_MM.h)]).toEqual([1394, 2150]);
    // the drawing, 1260 x 2016, leaves the same margin on all sides
    expect([(CARD_MM.w - 1260 / DPMM) / 2, (CARD_MM.h - 2016 / DPMM) / 2].map((v) => v.toFixed(2))).toEqual(["2.83", "2.83"]);
    expect(SERVICE_SIZE).toMatchObject({ mm: [65, 97], px: [1536, 2292] }); // twice MeinSpiel's 768 x 1146
  });

  it("have their back behind them, on both papers", () => {
    const jobs = [job("A", 4), job("B", 3, true, "card:C"), job("D", 5, false, "portrait:x")], names = [...new Set(jobs.flatMap((j) => [j.front, j.back]))];
    for (const paper of ["a4", "letter"] as const) for (const bleed of [false, true]) {
      const pages = layOut(jobs, { paper, bleed, marks: true, backs: "both" }, (s) => names.indexOf(s)), g = gridFor({ paper, bleed: 0 });
      expect(pages).toHaveLength(4);
      const seen: string[] = [];
      for (let k = 0; k < pages.length; k += 2) {
        const [fronts, backs] = [placed(pages[k]!), placed(pages[k + 1]!)];
        expect(backs).toHaveLength(fronts.length);
        fronts.forEach((f, n) => {
          const b = backs[n]!, j = jobs.find((x) => x.front === names[f.i])!;
          seen.push(j.name);
          expect(names[b.i]).toBe(j.back);
          // seen through the paper it covers the front
          expect(g.w - b.x - b.w).toBeCloseTo(f.x, 2);
          expect(b.y).toBeCloseTo(f.y, 2);
          expect([f.w, f.h].sort((a, c) => a - c).map((v) => Math.round(v * 100) / 100)).toEqual(bleed ? [61, 93] : [59, 91]);
          // the same end of the card is up on both sides
          expect([f.top, b.top]).toEqual((j.cut === "landscape") === g.lying ? ["up", "up"] : ["right", "left"]);
          expect(f.w > f.h).toBe(g.lying);
        });
      }
      expect(seen.join("")).toBe("AAAABBBDDDDD");
    }
  });

  it("can have the backs last, or none", () => {
    const jobs = [job("A", 20)], at = (s: string) => Number(s !== "card:A");
    const kinds = (backs: "after" | "none") => layOut(jobs, { paper: "a4", bleed: false, marks: false, backs }, at).map((p) => placed(p)[0]!.i);
    expect([kinds("after"), kinds("none")]).toEqual([[0, 0, 0, 1, 1, 1], [0, 0, 0]]);
  });

  it("are counted as asked", () => {
    const jobs = [job("A", 10), job("None", 0)];
    expect(counted(jobs, "game").map((j) => j.copies)).toEqual([10]);
    expect(counted(jobs, "one").map((j) => j.copies)).toEqual([1, 1]);
  });
});

describe("pictures for a service", () => {
  it("have one back when all cards share it, landscapes too", () => {
    expect(pictureFiles([job("A", 10), job("Fair", 1, true)], false)).toEqual([
      { name: "fronts/1 A, 10 copies.jpg", side: "card:A", turn: 0 }, { name: "fronts/2 Fair.jpg", side: "card:Fair", turn: 1 }, { name: "back.jpg", side: "dominion:portrait", turn: 0 },
    ]);
  });
  it("have fronts and backs under the same names, for each copy if asked", () => {
    const files = pictureFiles([job("A", 2), job("Mild", 1, true, "card:Worse")], true);
    expect(files.map((f) => f.name)).toEqual(["fronts/1 A.jpg", "fronts/2 A.jpg", "fronts/3 Mild.jpg", "backs/1 A.jpg", "backs/2 A.jpg", "backs/3 Mild.jpg"]);
    expect(files.at(-1)).toMatchObject({ side: "card:Worse", turn: -1 });
  });
});
