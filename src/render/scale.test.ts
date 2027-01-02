import { afterEach, describe, expect, it, vi } from "vitest";
import { drawScaled } from "./scale";

afterEach(() => void vi.unstubAllGlobals());

/** What is drawn of a picture onto a canvas, without the picture itself. */
function drawn(size: [number, number], w: number, h: number, shadow: boolean): number[] {
  vi.stubGlobal("OffscreenCanvas", class {
    constructor(readonly width: number, readonly height: number) {}
    getContext = () => ({ drawImage: () => {} });
  });
  let seen: number[] = [];
  const ctx = { getTransform: () => ({ a: 1, b: 0, c: 0, d: 1 }), drawImage: (_: unknown, ...at: number[]) => (seen = at) };
  drawScaled(ctx as unknown as CanvasRenderingContext2D, { width: size[0], height: size[1] } as ImageBitmap, 10, 20, w, h, shadow);
  return seen;
}

describe("shrunk pictures", () => {
  it("leave out the half pixel that an odd size has over", () => {
    expect(drawn([400, 389], 100, 97.25, false)).toEqual([0, 0, 100, 97.25, 10, 20, 100, 97.25]);
  });
  it("with a shadow are drawn whole, for Safari, and no piece of them moves", () => {
    // 389 halves to 194.5 and is kept in 195 pixels: each is as large as before
    const [x, y, w, h, ...rest] = drawn([400, 389], 106, 103, true);
    expect([x, y, w, rest]).toEqual([10, 20, 106, []]);
    expect(h! / 195).toBeCloseTo(103 / 194.5);
    expect(drawn([159, 137], 120, 103, true)).toEqual([10, 20, 120, 103]);
  });
});
