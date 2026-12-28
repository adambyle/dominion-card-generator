import { beforeAll, describe, expect, it } from "vitest";
import type { CardColors, ColorName } from "./colors";
import { CARD_H, CARD_W, PlateCompositor, type PlateSource } from "./plates";

// flat plates; every mask is one block, so that a single pixel tells what a part gets
const N = CARD_W * CARD_H;
const FLAT: Partial<Record<ColorName, [number, number, number]>> = {
  action: [230, 230, 220], treasure: [240, 220, 140], victory: [160, 200, 150], duration: [220, 170, 110], reaction: [160, 180, 220], night: [76, 76, 76],
};
const at = (x: number, y: number) => y * CARD_W + x;
/** A twirl as split.png has it, one as twirls.png has it, the lower banner, the text box. */
const LOW = at(20, 450), HIGH = at(24, 400), BANNER = at(600, 1790), BOX = at(600, 1400), TITLE = at(600, 150);

function source(): PlateSource {
  const plates = new Map<string, Uint8ClampedArray>();
  const plane = (...on: number[]) => {
    const a = new Uint8Array(N);
    for (const i of on) a[i] = 255;
    return a;
  };
  const rgba = (...on: [number, number][]) => {
    const a = new Uint8Array(N * 4);
    for (const [i, c] of on) a[i * 4 + c] = 255;
    return a;
  };
  const banner: [number, number][] = [BANNER, TITLE, LOW, HIGH].map((i) => [i, 0]);
  // `bannerColor` looks at every fourth pixel only
  for (let i = 0; i < 4000; i += 4) banner.push([i, 0]);
  const masks = rgba(...banner), twirls = rgba([LOW, 0], [HIGH, 1], [HIGH, 2]);
  return {
    spec: {
      plates: Object.fromEntries(Object.keys(FLAT).map((c) => [c, { alpha: ["duration", "reaction", "night"].includes(c) ? "alpha_b.png" : "alpha_a.png", dy: 0 }])),
      box: { side: { y0: 1340, y1: 1490 }, fill: { flat: {}, ramp: { other: [[1230, 0]] } }, fillPairs: [], nightEdge: 0.42, colors: {} },
    },
    split: plane(LOW, TITLE),
    box: plane(BOX, BANNER),
    fields: {},
    plate: async (c) => {
      let p = plates.get(c);
      if (!p) {
        p = new Uint8ClampedArray(N * 4);
        for (let i = 0; i < N; i++) p.set([...FLAT[c]!, 255], i * 4);
        plates.set(c, p);
      }
      return p;
    },
    alpha: async () => new Uint8Array(N).fill(255),
    masks: async () => masks,
    twirls: async () => twirls,
  };
}

let compositor: PlateCompositor;
beforeAll(() => { compositor = new PlateCompositor(source()); });
const frame = (c: Partial<CardColors>) => compositor.compose({ banner1: "action", banner2: null, box1: "action", box2: null, night: false, ...c } as CardColors);
const near = (f: ArrayLike<number>, i: number, c: ColorName) => FLAT[c]!.forEach((v, k) => expect(Math.abs(f[i * 4 + k]! - v)).toBeLessThanOrEqual(8));

describe("frames", () => {
  it("Night with one other color has grey twirls, on either banner shape", async () => {
    const low = await frame({ banner1: "treasure", box1: "treasure", night: true });
    near(low, LOW, "night");
    near(low, TITLE, "treasure");
    const high = await frame({ banner1: "duration", box1: "duration", night: true });
    near(high, HIGH, "night");
    near(high, LOW, "duration");
  });

  it("Night's black box stays off the lower banner", async () => {
    const f = await frame({ banner1: "treasure", banner2: "victory", box1: "treasure", box2: "victory", night: true });
    near(f, BOX, "night");
    near(f, BANNER, "treasure");
    near(f, LOW, "victory"); // two other colors: no grey
  });

  it("paints the box and the ribbons in a color of their own", async () => {
    const f = await frame({ banner1: "treasure", box1: "treasure", night: true, box: { color: "#335577", ink: "white" } });
    // Night's flat 76 is 16 above the middle of its box
    expect([0, 1, 2].map((c) => f[BOX * 4 + c])).toEqual([0x33 + 16, 0x55 + 16, 0x77 + 16]);
    expect(f[LOW * 4 + 2]!).toBeGreaterThan(f[LOW * 4]!);
    expect([0, 1, 2].map((c) => f[TITLE * 4 + c])).toEqual(FLAT.treasure);
  });

  it("ribbons keep color 1's shape where the plates have theirs at different heights", async () => {
    const low = await frame({ banner1: "treasure", banner2: "duration", box1: "treasure", box2: "duration" });
    near(low, LOW, "duration");
    near(low, HIGH, "treasure");
    const high = await frame({ banner1: "duration", banner2: "reaction", box1: "duration", box2: "reaction" });
    near(high, HIGH, "reaction");
    near(high, LOW, "duration");
    near(high, TITLE, "reaction");
  });
});
