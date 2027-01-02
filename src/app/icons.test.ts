import { expect, it } from "vitest";
import { clearAround, clearPaper, hasClear, inkBounds } from "./icons";

it("makes white paper clear and keeps the ink", () => {
  const px = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 255, 128, 128, 128, 255]);
  clearPaper(px);
  expect([...px]).toEqual([0, 0, 0, 0, 0, 0, 0, 255, 255, 0, 0, 255, 0, 0, 0, 127]);
  expect(inkBounds(px, 4, 1)).toEqual({ x: 1, y: 0, w: 3, h: 1 });
});

it("leaves a picture with clear parts alone", () => {
  const px = new Uint8ClampedArray([255, 255, 255, 255, 9, 9, 9, 0]);
  clearPaper(px);
  expect([...px]).toEqual([255, 255, 255, 255, 9, 9, 9, 0]);
});

it("clears the paper around a symbol but not the white inside it", () => {
  // white paper, a ring of black with a grey edge, white in the middle
  const row = (...v: number[]) => v.flatMap((x) => [x, x, x, 255]);
  const px = new Uint8ClampedArray([...row(255, 255, 255, 255, 255), ...row(255, 0, 0, 0, 255), ...row(153, 0, 255, 0, 255), ...row(255, 0, 0, 0, 255), ...row(255, 255, 255, 255, 255)]);
  clearAround(px, 5, 5);
  const alpha = (i: number) => px[i * 4 + 3];
  expect([alpha(0), alpha(6), alpha(12), alpha(14), alpha(10)]).toEqual([0, 255, 255, 0, 102]);
});

it("keeps the faint edge of a soft shadow when asked to, and trims what shows nothing", () => {
  const px = new Uint8ClampedArray([0, 1, 10, 200, 255, 10, 0].flatMap((a) => [0, 0, 0, a]));
  expect(hasClear(px)).toBe(true);
  expect(inkBounds(px, 7, 1, 2)).toEqual({ x: 2, y: 0, w: 4, h: 1 });
  expect(inkBounds(px, 7, 1)).toEqual({ x: 3, y: 0, w: 2, h: 1 }); // specks of paper
  expect(hasClear(new Uint8ClampedArray([255, 255, 255, 255]))).toBe(false);
});
