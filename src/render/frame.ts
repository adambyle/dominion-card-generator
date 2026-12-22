// Portrait frame compositor: a blank card frame (banners, ribbons, rods, text box) for a color
// scheme, built only from assets/portrait. A port of tools/extract/compose.py; keep the two in
// step (scripts/check-frame.ts compares them pixel for pixel).
//
//   texture = frame_action.png
//   for color k: tinted_k[region] = LUT_k,region(lum(texture)) + upsampled field_k,region
//   bottom banner: when both banner colors have tunable settings (banner.ts), the banner is left
//                untinted here and painted afterwards by BannerModel (soft masks, own textures);
//                compose.py no longer matches the type banner then (check-frame skips it)
//                (Action = the texture itself)
//   banners + ribbons: mix(tinted_c1, tinted_c2, split)        (split = 0 for one color)
//   text box: neutral parchment + smooth color fields, "edge" or "fill" two-color style;
//             Night: the parchment goes through the Night LUT and other colors only tint its edges.
//
// Pure: works on pixel arrays, so it runs the same in the browser and in Node.

import type { CardColors, ColorName } from "./colors";
import { BannerModel, type BannerAssets } from "./banner";
import { UpsampledField } from "./resample";

export const CARD_W = 1260;
export const CARD_H = 2016;

type RegionName = "title" | "type" | "ribbons" | "box";
type RGB = [number, number, number];

export interface FrameSpec {
  regions: Record<RegionName, number>;
  fieldScale: number;
  colors: Partial<Record<ColorName, Partial<Record<RegionName, { lut: RGB[]; field: string }>>>>;
  box: {
    side: { y0: number; y1: number };
    fill: { y0: number; y1: number; strength: number };
    fillPairs: [ColorName, ColorName][];
    colors: Partial<Record<ColorName, { field: string; center: RGB; edge: RGB }>>;
    night: { lut: RGB[]; edgeStrength: number };
  };
}

export interface SmallImage {
  width: number;
  height: number;
  rgb: Uint8Array; // width × height × 3
}

export interface FrameAssets {
  spec: FrameSpec;
  texture: Uint8ClampedArray | Uint8Array; // CARD_W × CARD_H × 4 (RGBA)
  regions: Uint8Array; // CARD_W × CARD_H labels (spec.regions)
  split: Uint8Array; // CARD_W × CARD_H, amount of color 2 on banners/ribbons (0–255)
  fields: Record<string, SmallImage>; // keyed by the path in colors.json, e.g. "fields/duration_box.png"
  /** Tunable bottom-banner model (assets/portrait/banner); without it the LUTs are used. */
  banner?: BannerAssets;
}

export type BoxStyle = "edge" | "fill";

export interface FrameOptions {
  /** Two-color text box style; default depends on the color pair (spec.box.fillPairs). */
  boxStyle?: BoxStyle;
}

/** Banner/ribbon tint of one color in one region: LUT over texture luminance + smooth field. */
interface Tint {
  lut: Float32Array; // 256 × 3
  field: UpsampledField;
  rows: [number, number]; // y range of the region
}

function smoothstep(v: number, a: number, b: number): number {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function flatLut(lut: RGB[]): Float32Array {
  const out = new Float32Array(256 * 3);
  lut.forEach((c, i) => out.set(c, i * 3));
  return out;
}

/** Every field image colors.json refers to (paths relative to the asset folder). */
export function fieldPaths(spec: FrameSpec): string[] {
  const paths = new Set<string>();
  for (const regions of Object.values(spec.colors)) for (const e of Object.values(regions ?? {})) if (e) paths.add(e.field);
  for (const e of Object.values(spec.box.colors)) if (e) paths.add(e.field);
  return [...paths];
}

export function defaultBoxStyle(spec: FrameSpec, c1: ColorName, c2: ColorName): BoxStyle {
  return spec.box.fillPairs.some(([a, b]) => a === c1 && b === c2) ? "fill" : "edge";
}

/** Above this row the old type region is flaps and box parchment, not banner body. */
const TYPE_BODY_TOP = 1800;

export class FrameCompositor {
  private readonly lum: Uint8Array;
  private readonly regionRows = new Map<number, [number, number]>();
  private readonly fieldCache = new Map<string, UpsampledField>();
  private readonly nightLut: Float32Array;
  private readonly bases = new Map<string, Uint8ClampedArray>();
  readonly banner: BannerModel | null;

  constructor(private readonly assets: FrameAssets) {
    const { texture, regions } = assets;
    const n = CARD_W * CARD_H;
    this.lum = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const t = i * 4;
      this.lum[i] = Math.floor((texture[t]! * 299 + texture[t + 1]! * 587 + texture[t + 2]! * 114) / 1000);
    }
    for (let y = 0; y < CARD_H; y++) {
      for (let x = 0; x < CARD_W; x++) {
        const id = regions[y * CARD_W + x]!;
        const r = this.regionRows.get(id);
        if (!r) this.regionRows.set(id, [y, y]);
        else r[1] = y;
      }
    }
    this.nightLut = flatLut(assets.spec.box.night.lut);
    this.banner = assets.banner ? new BannerModel(texture, CARD_W, assets.banner) : null;
  }

  /** True when the bottom banner of this scheme is painted by the tunable banner model. */
  usesBannerModel(colors: CardColors): boolean {
    const b = this.banner;
    return !!b && b.has(colors.banner1) && (!colors.banner2 || b.has(colors.banner2));
  }

  private field(path: string): UpsampledField {
    let f = this.fieldCache.get(path);
    if (!f) {
      const img = this.assets.fields[path];
      if (!img) throw new Error(`missing field image ${path}`);
      const off = new Float32Array(img.rgb.length);
      for (let i = 0; i < off.length; i++) off[i] = img.rgb[i]! - 128;
      f = new UpsampledField(off, img.width, img.height, CARD_W, CARD_H);
      this.fieldCache.set(path, f);
    }
    return f;
  }

  /** Per region id: the tint for `color`, or undefined where the color keeps the texture. */
  private tints(color: ColorName): Map<number, Tint> {
    const out = new Map<number, Tint>();
    const entries = this.assets.spec.colors[color];
    if (!entries || color === "action") return out;
    for (const [name, id] of Object.entries(this.assets.spec.regions) as [RegionName, number][]) {
      const e = entries[name];
      const rows = this.regionRows.get(id);
      if (!e || !rows) continue;
      out.set(id, { lut: flatLut(e.lut), field: this.field(e.field), rows });
    }
    return out;
  }

  compose(colors: CardColors, opts: FrameOptions = {}): Uint8ClampedArray {
    if (!this.usesBannerModel(colors)) return this.composeBase(colors, opts, false);
    // the frame without the bottom banner is cached (a few schemes), so retuning the banner is fast
    const key = JSON.stringify([colors, opts.boxStyle ?? null]);
    let base = this.bases.get(key);
    if (!base) {
      base = this.composeBase(colors, opts, true);
      this.bases.set(key, base);
      if (this.bases.size > 4) this.bases.delete(this.bases.keys().next().value!);
    }
    const out = base.slice();
    this.banner!.paint(out, colors.banner1, colors.banner2, this.assets.split);
    return out;
  }

  private composeBase(colors: CardColors, opts: FrameOptions, bannerModel: boolean): Uint8ClampedArray {
    const { spec, texture, regions, split } = this.assets;
    const typeId = spec.regions.type;
    const W = CARD_W;
    const boxId = spec.regions.box;
    const t1 = this.tints(colors.banner1);
    const t2 = colors.banner2 ? this.tints(colors.banner2) : null;

    // --- text box setup -----------------------------------------------------------------------
    const b = spec.box;
    const night = colors.night;
    const c1 = colors.box1;
    const c2 = colors.box2;
    const boxField = (c: ColorName | null) => {
      const e = c ? b.colors[c] : undefined;
      return e ? { f: this.field(e.field), center: e.center, edge: e.edge } : null;
    };
    type Mode = "plain" | "single" | "nightEdge" | "fill" | "edge";
    let mode: Mode;
    let bf1 = boxField(c1);
    let bf2 = boxField(c2);
    if (night) {
      const other = [c1, c2].find((c) => c && c !== "night" && c !== "action") ?? null;
      bf1 = boxField(other);
      bf2 = null;
      mode = bf1 ? "nightEdge" : "plain";
    } else if (!c2) {
      mode = bf1 ? "single" : "plain";
    } else {
      mode = opts.boxStyle ?? defaultBoxStyle(spec, c1, c2);
    }
    const boxRows = this.regionRows.get(boxId) ?? [0, -1];

    // --- per-row composition ------------------------------------------------------------------
    const out = new Uint8ClampedArray(W * CARD_H * 4);
    const rowBufs = new Map<UpsampledField, Float32Array>();
    const rowOf = (f: UpsampledField, y: number) => {
      let buf = rowBufs.get(f);
      if (!buf) rowBufs.set(f, (buf = new Float32Array(W * 3)));
      f.row(y, buf);
      return buf;
    };
    const zero = new Float32Array(W * 3);
    const v1: RGB = [0, 0, 0];
    const v2: RGB = [0, 0, 0];

    for (let y = 0; y < CARD_H; y++) {
      // field rows needed on this row
      const rows1 = new Map<number, Float32Array>();
      const rows2 = new Map<number, Float32Array>();
      for (const [id, t] of t1) if (y >= t.rows[0] && y <= t.rows[1]) rows1.set(id, rowOf(t.field, y));
      if (t2) for (const [id, t] of t2) if (y >= t.rows[0] && y <= t.rows[1]) rows2.set(id, rowOf(t.field, y));
      const inBox = y >= boxRows[0] && y <= boxRows[1];
      const f1 = inBox && bf1 ? rowOf(bf1.f, y) : zero;
      const f2 = inBox && bf2 ? rowOf(bf2.f, y) : zero;
      const rSide = smoothstep(y, b.side.y0, b.side.y1);
      const rFill = smoothstep(y, b.fill.y0, b.fill.y1);

      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const p = i * 4;
        let id = regions[i]!;
        const L = this.lum[i]!;
        // banner model: the old hard type region is left as plain texture (the model paints over
        // it with soft masks); above the banner body it is the text box's parchment
        if (bannerModel && id === typeId) id = y < TYPE_BODY_TOP && x > 60 && x < 1200 ? boxId : -1;
        const x3 = x * 3;
        let r: number, g: number, bl: number;

        if (id === boxId) {
          let n0 = texture[p]!, n1 = texture[p + 1]!, n2 = texture[p + 2]!;
          if (night) {
            n0 = this.nightLut[L * 3]!;
            n1 = this.nightLut[L * 3 + 1]!;
            n2 = this.nightLut[L * 3 + 2]!;
          }
          if (mode === "plain") {
            r = n0; g = n1; bl = n2;
          } else if (mode === "single") {
            r = n0 + f1[x3]!; g = n1 + f1[x3 + 1]!; bl = n2 + f1[x3 + 2]!;
          } else if (mode === "nightEdge") {
            const k = b.night.edgeStrength, c = bf1!.center;
            r = n0 + k * (f1[x3]! - c[0]);
            g = n1 + k * (f1[x3 + 1]! - c[1]);
            bl = n2 + k * (f1[x3 + 2]! - c[2]);
          } else if (mode === "fill") {
            const s = b.fill.strength;
            const fill = (bf: typeof bf1, f: Float32Array, out: RGB) => {
              if (!bf) { out[0] = n0; out[1] = n1; out[2] = n2; return; }
              out[0] = n0 + f[x3]! * (1 - s) + bf.edge[0] * s;
              out[1] = n1 + f[x3 + 1]! * (1 - s) + bf.edge[1] * s;
              out[2] = n2 + f[x3 + 2]! * (1 - s) + bf.edge[2] * s;
            };
            fill(bf1, f1, v1);
            fill(bf2, f2, v2);
            r = v1[0] * (1 - rFill) + v2[0] * rFill;
            g = v1[1] * (1 - rFill) + v2[1] * rFill;
            bl = v1[2] * (1 - rFill) + v2[2] * rFill;
          } else {
            // edge style: each color only on the edges, color 1 above, color 2 below
            const e1 = bf1 ? bf1.center : null, e2 = bf2 ? bf2.center : null;
            const a = 1 - rSide;
            r = n0 + (e1 ? a * (f1[x3]! - e1[0]) : 0) + (e2 ? rSide * (f2[x3]! - e2[0]) : 0);
            g = n1 + (e1 ? a * (f1[x3 + 1]! - e1[1]) : 0) + (e2 ? rSide * (f2[x3 + 1]! - e2[1]) : 0);
            bl = n2 + (e1 ? a * (f1[x3 + 2]! - e1[2]) : 0) + (e2 ? rSide * (f2[x3 + 2]! - e2[2]) : 0);
          }
        } else {
          tintAt(t1.get(id), rows1.get(id), texture, p, L, x3, v1);
          if (t2) {
            tintAt(t2.get(id), rows2.get(id), texture, p, L, x3, v2);
            const s = split[i]! / 255;
            r = v1[0] * (1 - s) + v2[0] * s;
            g = v1[1] * (1 - s) + v2[1] * s;
            bl = v1[2] * (1 - s) + v2[2] * s;
          } else {
            r = v1[0]; g = v1[1]; bl = v1[2];
          }
        }
        // same rounding as compose.py: clip(v + 0.5) then truncate
        out[p] = Math.floor(Math.min(255, Math.max(0, r + 0.5)));
        out[p + 1] = Math.floor(Math.min(255, Math.max(0, g + 0.5)));
        out[p + 2] = Math.floor(Math.min(255, Math.max(0, bl + 0.5)));
        out[p + 3] = texture[p + 3]!;
      }
    }
    return out;
  }
}

function tintAt(
  t: Tint | undefined,
  fieldRow: Float32Array | undefined,
  texture: ArrayLike<number>,
  p: number,
  L: number,
  x3: number,
  out: RGB,
): void {
  if (!t || !fieldRow) {
    out[0] = texture[p]!;
    out[1] = texture[p + 1]!;
    out[2] = texture[p + 2]!;
    return;
  }
  out[0] = t.lut[L * 3]! + fieldRow[x3]!;
  out[1] = t.lut[L * 3 + 1]! + fieldRow[x3 + 1]!;
  out[2] = t.lut[L * 3 + 2]! + fieldRow[x3 + 2]!;
}
