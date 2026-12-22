import { describe, expect, it } from "vitest";
import { bannerInk, boxColors, boxInk, frameKey, hexOf, recolorLandscape, recolorPlate, rgbOf, type ColorLook, type RGB } from "./recolor";

// one row: two banner pixels (light, dark), one of metal, one of the text box
const px = (...c: RGB[]) => c.flatMap((p) => [...p, 255]);
const plate = px([140, 170, 125], [70, 85, 62], [120, 120, 124], [150, 160, 150]);
const parchment = px([240, 240, 230], [120, 120, 115], [120, 120, 124], [188, 188, 187]);
const masks = px([255, 0, 0], [255, 0, 0], [0, 255, 0], [0, 0, 0]);
const from: RGB = [140, 170, 125];
const run = (look: Partial<ColorLook>, tint: RGB = [0, 0, 0]) => {
  const out = recolorPlate(plate, parchment, masks, from, { texture: "victory", banner: hexOf(from), ...look }, 4, () => [0, 1, 2, 3].flatMap(() => tint), [0, 1]);
  return [0, 1, 2, 3].map((i) => [...out.slice(i * 4, i * 4 + 3)]);
};
const near = (a: number[], b: number[], by = 1) => a.forEach((v, i) => expect(Math.abs(v - b[i]!)).toBeLessThanOrEqual(by));

describe("recolorPlate", () => {
  it("leaves the banners and metal alone with the texture's own color", () => {
    const [light, dark, metal, box] = run({});
    near(light!, [140, 170, 125]);
    near(dark!, [70, 85, 62]);
    expect(metal).toEqual([120, 120, 124]);
    expect(box).toEqual([188, 188, 187]);
  });

  it("gives the banners the new color and keeps light and dark", () => {
    const [light, dark, metal] = run({ banner: "#4060c0" });
    near(light!, [64, 96, 192], 2);
    near(dark!, [32, 48, 96], 2);
    expect(metal).toEqual([120, 120, 124]);
  });

  it("flattens the texture, tints the box and colors metal only when asked", () => {
    const [light, dark] = run({ banner: "#4060c0", grain: 0 });
    near(light!, dark!);
    const [, , metal, box] = run({ metal: "#d0a030" }, [-88, 0, 0]);
    expect(metal![0]).toBeGreaterThan(metal![2]! * 2);
    near(box!, [100, 188, 187]);
  });
});

describe("automatic values", () => {
  it("tints the box like real cards do", () => {
    // Victory's printed edges are about (158, 183, 159)
    near([...boxColors({ texture: "victory", banner: "#accb96" }).edge], [158, 183, 159], 11);
    expect(boxColors({ texture: "action", banner: "#accb96", edge: "#102030" }).edge).toEqual(rgbOf("#102030"));
  });

  it("prints white on dark colors only", () => {
    expect([bannerInk({ texture: "action", banner: "#845c38" }), bannerInk({ texture: "action", banner: "#20243a" })]).toEqual(["black", "white"]);
    expect([boxInk({ texture: "action", banner: "#20243a" }), boxInk({ texture: "action", banner: "#20243a", center: "#303030" })]).toEqual(["black", "white"]);
    expect(bannerInk({ texture: "action", banner: "#20243a", ink: "black" })).toBe("black");
  });

  it("knows which values change the frame", () => {
    const a: ColorLook = { texture: "action", banner: "#8040a0" };
    expect(frameKey({ ...a, ink: "white" })).toBe(frameKey(a));
    expect(frameKey({ ...a, spread: 2 })).not.toBe(frameKey(a));
  });
});

describe("landscape plates", () => {
  // title plate, text box, metal
  const four = (c: number[]) => [c, c, c, c].flat(); // colors are measured on every fourth pixel
  const plate = [[100, 100, 100, 255], [200, 200, 200, 255], [140, 140, 140, 255]].flatMap(four);
  const masks = [[255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 0, 255]].flatMap(four);
  const rgb = (d: ArrayLike<number>, i: number) => [...Array.from(d).slice(i * 16, i * 16 + 3)];

  it("get the banner color on both parts, and keep their metal", () => {
    const d = recolorLandscape(plate, masks, { texture: "action", banner: "#204060" });
    expect(rgb(d, 0)).toEqual([32, 64, 96]);
    expect(rgb(d, 1)).toEqual([32, 64, 96]);
    expect(rgb(d, 2)).toEqual([140, 140, 140]);
  });

  it("can have a box and metal of other colors", () => {
    const d = recolorLandscape(plate, masks, { texture: "action", banner: "#204060", wide: "#ffeedd", metal: "#d0a040" });
    expect(rgb(d, 0)).toEqual([32, 64, 96]);
    expect(rgb(d, 1)).toEqual([255, 238, 221]);
    expect(rgb(d, 2)).toEqual([208, 160, 64]);
  });
});
