import { expect, it } from "vitest";
import { clearPaper, inkBounds } from "./icons";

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
