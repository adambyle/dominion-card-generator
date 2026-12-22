// The user's own card colors. A color is a few values (`ColorLook`); its frame is made from a real
// color's finished plate, which gives the texture:
//
//   banners   the texture's light and dark, in the chosen color. With the texture's own color and full
//             grain every pixel stays as it was
//   text box  Action's parchment, tinted from the middle to the edges the way the real plates are
//   metal     as printed, or the same light and dark in another color
//
// Which pixel belongs to what comes from masks.png (tools/extract/masks.py). Pure, like plates.ts.

import type { ColorName } from "./colors";

export type RGB = [number, number, number];
export type Ink = "black" | "white";

/** Absent values are automatic. Colors are "#rrggbb". */
export interface ColorLook {
  /** The real color whose texture and metal are used. */
  texture: ColorName;
  banner: string;
  /** Strength of the texture (1 = as printed). */
  grain?: number;
  /** The text box at its edges and in its middle, and how far the edges reach in (1 = as printed). */
  edge?: string;
  center?: string;
  spread?: number;
  metal?: string;
  /** The text box of landscape cards; automatic is the banner color. */
  wide?: string;
  /** Lettering on the banners, and in the text box. */
  ink?: Ink;
  textInk?: Ink;
}

/** A color of a set. Cards refer to it by its key. */
export interface OwnColor {
  id: string;
  name: string;
  look: ColorLook;
}
export type OwnColorKey = `own:${string}`;
export type Looks = Record<string, ColorLook>;

export const ownColorKey = (id: string): OwnColorKey => `own:${id}`;
export const isOwnColor = (key: string): key is OwnColorKey => key.startsWith("own:");

export const isHex = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
export const rgbOf = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
export const hexOf = (c: ArrayLike<number>): string =>
  `#${[0, 1, 2].map((i) => Math.round(Math.min(255, Math.max(0, c[i]!))).toString(16).padStart(2, "0")).join("")}`;
export const lightness = (c: ArrayLike<number>): number => 0.299 * c[0]! + 0.587 * c[1]! + 0.114 * c[2]!;

/** The middle of Action's text box. */
export const PARCHMENT: RGB = [188, 188, 187];

/** Real text boxes are tinted at the edges by half of what sets the banner apart from this grey
 *  (fitted to Treasure, Victory, Reaction and Duration; off by under 5 levels on average). */
const EDGE = { share: 0.455, grey: 215 };

export function boxColors(look: ColorLook): { center: RGB; edge: RGB } {
  const b = rgbOf(look.banner);
  return {
    center: look.center ? rgbOf(look.center) : PARCHMENT,
    edge: look.edge ? rgbOf(look.edge) : (PARCHMENT.map((p, i) => Math.min(255, Math.max(0, p + EDGE.share * (b[i]! - EDGE.grey)))) as RGB),
  };
}

/** Black lettering, as on every real card but Night, unless the color is as dark as that. */
export const bannerInk = (look: ColorLook): Ink => look.ink ?? (lightness(rgbOf(look.banner)) < 88 ? "white" : "black");
export const boxInk = (look: ColorLook): Ink => look.textInk ?? (lightness(boxColors(look).center) < 100 ? "white" : "black");

export const wideColor = (look: ColorLook): string => look.wide ?? look.banner;
export const wideInk = (look: ColorLook): Ink => look.textInk ?? (lightness(rgbOf(wideColor(look))) < 100 ? "white" : "black");

/** What decides how the frame looks (the lettering doesn't). */
export const frameKey = (l: ColorLook): string => JSON.stringify([l.texture, l.banner, l.grain ?? 1, l.edge ?? 0, l.center ?? 0, l.spread ?? 1, l.metal ?? 0, l.wide ?? 0]);

/** The color a plate's banners mostly have, leaving out their dark rims and stains: what the user picks
 *  is then what they see. */
export function bannerColor(plate: ArrayLike<number>, masks: ArrayLike<number>): RGB {
  const average = (from: number): RGB => {
    const sum = [0, 0, 0];
    let n = 0;
    for (let p = 0; p < masks.length; p += 16) { // every fourth pixel
      if (masks[p]! < 250 || 0.299 * plate[p]! + 0.587 * plate[p + 1]! + 0.114 * plate[p + 2]! < from) continue;
      n++;
      for (let c = 0; c < 3; c++) sum[c]! += plate[p + c]!;
    }
    return sum.map((v) => v / Math.max(1, n)) as RGB;
  };
  return average(lightness(average(0)));
}

/** The light and dark of grey metal, in the middle of its range. */
const METAL = 140;

/**
 * A plate in another color. `masks` is RGBA (red banners, green metal); `tint(y)` gives the text box's
 * offsets from PARCHMENT for a row, 3 per pixel.
 */
export function recolorPlate(
  plate: ArrayLike<number>, parchment: ArrayLike<number>, masks: ArrayLike<number>, from: RGB, look: ColorLook,
  width: number, tint: (y: number) => ArrayLike<number>, boxRows: [number, number],
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(plate); // also right wherever nothing changes
  const to = rgbOf(look.banner), metal = look.metal ? rgbOf(look.metal) : null;
  const [f0, f1, f2] = from, [t0, t1, t2] = to;
  const light = Math.max(1, lightness(from));
  // the plate's light and dark, strengthened or weakened
  const shade = Float32Array.from({ length: 256 }, (_, l) => Math.pow(l / light, look.grain ?? 1));
  // what differs in hue within the texture (green flecks on Victory) only fits a color near its own
  const far = Math.hypot(t0 - f0, t1 - f1, t2 - f2);
  const own = Math.max(0, 1 - far / 70) * Math.min(1, look.grain ?? 1);
  const height = plate.length / 4 / width;
  const [q0, q1, q2] = PARCHMENT;
  for (let y = 0; y < height; y++) {
    const box = y >= boxRows[0] && y < boxRows[1] ? tint(y) : null;
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4;
      const mb = masks[p]!, mm = masks[p + 1]!;
      if (mb === 0 && mm === 0 && box) {
        // text box only (most pixels are all one thing, and this is by far the slowest part)
        const x3 = x * 3;
        out[p] = parchment[p]! * (1 + box[x3]! / q0);
        out[p + 1] = parchment[p + 1]! * (1 + box[x3 + 1]! / q1);
        out[p + 2] = parchment[p + 2]! * (1 + box[x3 + 2]! / q2);
        continue;
      }
      if (mb === 0 && !metal && (!box || mm === 255)) continue;
      const v0 = plate[p]!, v1 = plate[p + 1]!, v2 = plate[p + 2]!;
      const l = 0.299 * v0 + 0.587 * v1 + 0.114 * v2;
      const b = mb / 255, inBox = box ? Math.max(0, 1 - b - mm / 255) : 0, rest = 1 - b - inBox;
      let o0 = 0, o1 = 0, o2 = 0;
      if (b > 0) {
        const s = shade[(l + 0.5) | 0]!, r = l / light;
        o0 = b * (t0 * s + own * (v0 - f0 * r));
        o1 = b * (t1 * s + own * (v1 - f1 * r));
        o2 = b * (t2 * s + own * (v2 - f2 * r));
      }
      if (inBox > 0) {
        const x3 = x * 3;
        o0 += inBox * parchment[p]! * (1 + box![x3]! / q0);
        o1 += inBox * parchment[p + 1]! * (1 + box![x3 + 1]! / q1);
        o2 += inBox * parchment[p + 2]! * (1 + box![x3 + 2]! / q2);
      }
      if (rest > 0) {
        const s = l / METAL;
        o0 += rest * (metal ? metal[0] * s : v0);
        o1 += rest * (metal ? metal[1] * s : v1);
        o2 += rest * (metal ? metal[2] * s : v2);
      }
      out[p] = o0;
      out[p + 1] = o1;
      out[p + 2] = o2;
    }
  }
  return out;
}

/**
 * A landscape plate in another color: title plate and ribbon (red in `masks`) in the banner color, the
 * text box (green) in its own, metal as it is or colored.
 */
export function recolorLandscape(plate: ArrayLike<number>, masks: ArrayLike<number>, look: ColorLook): Uint8ClampedArray {
  const out = new Uint8ClampedArray(plate);
  const green = new Uint8Array(masks.length); // the box, where bannerColor looks for red
  for (let p = 0; p < masks.length; p += 4) green[p] = masks[p + 1]!;
  const grain = look.grain ?? 1;
  const part = (from: RGB, to: RGB) => {
    const light = Math.max(1, lightness(from));
    return { to, shade: Float32Array.from({ length: 256 }, (_, l) => Math.pow(l / light, grain)) };
  };
  const top = part(bannerColor(plate, masks), rgbOf(look.banner)), box = part(bannerColor(plate, green), rgbOf(wideColor(look)));
  const metal = look.metal ? rgbOf(look.metal) : null;
  for (let p = 0; p < masks.length; p += 4) {
    const a = masks[p]! / 255, b = masks[p + 1]! / 255, rest = Math.max(0, 1 - a - b);
    if (a === 0 && b === 0 && !metal) continue;
    const l = 0.299 * plate[p]! + 0.587 * plate[p + 1]! + 0.114 * plate[p + 2]!;
    const i = (l + 0.5) | 0, sa = a * top.shade[i]!, sb = b * box.shade[i]!, sm = (rest * l) / METAL;
    for (let c = 0; c < 3; c++) out[p + c] = sa * top.to[c]! + sb * box.to[c]! + (metal ? sm * metal[c]! : rest * plate[p + c]!);
  }
  return out;
}
