import { describe, expect, it } from "vitest";
import { drawValueRow, PORTRAIT_COST, type ValuePiece } from "./cost";
import type { Sym } from "../text/markup";
import { drawSymbol, placeNumber } from "../text/paint";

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

describe("marks of costs", () => {
  it("are small in costs and in the text, with a place for the caret behind them", () => {
    const drawn: [string, number][] = [];
    const c = new Proxy({} as Record<string, unknown>, {
      get: (o, k: string) => (k === "fillText" ? (t: string) => drawn.push([t, parseFloat(/[\d.]+(?=px)/.exec(String(o.font))![0])]) : k in o ? o[k] : (ctx as unknown as Record<string, unknown>)[k]),
    }) as unknown as CanvasRenderingContext2D;
    for (const v of ["8*", "4+"]) {
      drawn.length = 0;
      drawValueRow(c, [{ sym: "coin", value: v }], { ...PORTRAIT_COST, numberSize: 100 }, images);
      drawSymbol(c, images, "coin", v, 0, 0, 100, 100, 100);
      const one = [[v[0], 100], [v[1], expect.closeTo(55)]];
      expect(drawn).toEqual([...one, ...one]);
      expect(placeNumber(c, v, 100, 0, 0).advances).toHaveLength(3);
    }
  });
});

describe("shadows of symbols", () => {
  /** The offset of the shadow under each picture drawn, on a canvas of twice the size. */
  const cast = (draw: (c: CanvasRenderingContext2D) => void): number[] => {
    const seen: number[] = [], stack: Record<string, unknown>[] = [];
    let now: Record<string, unknown> = { shadowOffsetY: 0 };
    draw(new Proxy({}, {
      get: (_, k: string) => k === "getTransform" ? () => ({ a: 2, b: 0, c: 0, d: 2 }) : k === "drawImage" ? () => seen.push(now.shadowOffsetY as number)
        : k === "save" ? () => stack.push({ ...now }) : k === "restore" ? () => (now = stack.pop()!) : k in now ? now[k] : (ctx as unknown as Record<string, unknown>)[k],
      set: (_, k: string, v) => ((now[k] = v), true),
    }) as CanvasRenderingContext2D);
    return seen;
  };
  it("are under coins, debt, VP and own symbols, and grow with them and the canvas", () => {
    const all = { ...images, "own:a": picture };
    const at = (sym: Sym, h: number, shadow = true) => cast((c) => drawSymbol(c, all, sym, "", 0, 0, h, h, 0, shadow))[0]!;
    expect(at("coin", 100)).toBeCloseTo(8.2);
    expect(at("coin", 200)).toBeCloseTo(16.4);
    expect(at("own:a", 100)).toBe(at("coin", 100));
    expect([at("debt", 100), at("vp", 100)].every((y) => y > 0)).toBe(true);
    expect([at("potion", 100), at("sun", 100), at("book", 100), at("coin", 100, false)]).toEqual([0, 0, 0, 0]);
  });
  it("are under the symbols of a cost, and not left on for what follows", () => {
    const [a, b, c] = cast((g) => {
      drawValueRow(g, [coin, { sym: "potion", value: "" }], PORTRAIT_COST, images);
      g.drawImage(picture, 0, 0);
    });
    expect(a).toBeGreaterThan(0);
    expect([b, c]).toEqual([0, 0]);
  });
});
