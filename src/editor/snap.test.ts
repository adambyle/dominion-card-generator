import { expect, it } from "vitest";
import { snapEdge, snapMove, type Guide } from "./snap";

const r = { x0: 100, y0: 100, x1: 200, y1: 140 };
const lines: Guide[] = [{ axis: "x", at: 630 }, { axis: "y", at: 300 }];
const far = { dx: -999, dy: -999 };

it("centers a moved part on a line it comes near", () => {
  expect(snapMove(r, 476, 50, far, lines, 8)).toEqual({ dx: 480, dy: 50, guides: [lines[0]] });
  expect(snapMove(r, 470, 158, far, lines, 8)).toEqual({ dx: 470, dy: 160, guides: [lines[1]] });
});

it("prefers the automatic place", () => {
  expect(snapMove(r, 3, -4, { dx: 0, dy: 0 }, [{ axis: "x", at: 104 }], 8)).toEqual({ dx: 0, dy: 0, guides: [] });
  expect(snapEdge(1160, "x", 1165, [{ axis: "x", at: 1159 }], 8)).toEqual({ at: 1165 });
  expect(snapEdge(700, "x", 1165, lines, 8)).toEqual({ at: 700 });
});
