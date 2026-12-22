import { describe, expect, it } from "vitest";
import { drawValueRow, PORTRAIT_COST, type ValuePiece } from "./cost";

/** A context that only measures. */
const ctx = new Proxy({} as Record<string, unknown>, {
  get: (o, k: string) => (k === "getTransform" ? () => ({ a: 1, b: 0, c: 0, d: 1 }) : k === "measureText" ? (t: string) => ({ width: 50 * t.length, actualBoundingBoxLeft: 0, actualBoundingBoxRight: 50, actualBoundingBoxAscent: 60, actualBoundingBoxDescent: 0 }) : k in o ? o[k] : () => {}),
}) as unknown as CanvasRenderingContext2D;
const picture = { width: 1, height: 1 } as ImageBitmap;
const images = { coin: picture, debt: picture, potion: picture, vp: picture, sun: picture, book: picture };
const row = (pieces: ValuePiece[], level = false, d = 141) => drawValueRow(ctx, pieces, { ...PORTRAIT_COST, d }, images, "left", level);
const mid = (b: { y0: number; y1: number }) => (b.y0 + b.y1) / 2;
const coin: ValuePiece = { sym: "coin", value: "8" }, debt: ValuePiece = { sym: "debt", value: "8" };

describe("value rows", () => {
  it("prints debt higher than the coin, or level", () => {
    const [a, b] = row([coin, debt]);
    expect(mid(b!) - mid(a!)).toBeCloseTo(-6);
    const [c, d] = row([coin, debt], true);
    expect(mid(d!)).toBeCloseTo(mid(c!));
    expect(d!.x0).toBeCloseTo(b!.x0); // only the height changes
    expect(row([debt], true)).toEqual(row([debt])); // alone it stays as printed
  });

  it("moves one symbol and leaves the others", () => {
    const [a, b] = row([coin, debt]), [c, d] = row([{ ...coin, dx: 10, dy: 20 }, debt]);
    expect([c!.x0 - a!.x0, c!.y0 - a!.y0]).toEqual([10, 20]);
    expect(d).toEqual(b);
    const [e] = row([coin], false, 282), [f] = row([{ ...coin, dx: 10 }], false, 282);
    expect(f!.x0 - e!.x0).toBeCloseTo(20); // a larger row moves it further
  });
});
