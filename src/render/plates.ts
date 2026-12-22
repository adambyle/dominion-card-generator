// Portrait frame from finished plates: one real blank card per color, extracted from aligned scans
// (tools/extract/{stack,fill,matte,publish}.py → assets/portrait/plates/<color>.jpg).
//
//   one color:   the plate itself
//   two colors:  banners and ribbons switch from plate 1 to plate 2 at the printed line (split.png);
//                metal, rods and margins come from plate 1
//   text box     (box.png): Action's parchment + each color's tint field, "edge" or "fill" style;
//                Night cards take the Night box, tinted at the edges by their other color
//
// Pure: works on pixel arrays, so it runs the same in the browser and in Node.

import type { CardColors, ColorName } from "./colors";
import { UpsampledField } from "./resample";

export const CARD_W = 1260;
export const CARD_H = 2016;

type RGB = [number, number, number];

export interface SmallImage {
  width: number;
  height: number;
  rgb: Uint8Array; // width × height × 3
}

export type BoxStyle = "edge" | "fill";

export interface FrameOptions {
  /** Two-color text box style; default depends on the color pair (spec.box.fillPairs). */
  boxStyle?: BoxStyle;
}

export interface PlateSpec {
  /** Opacity image of each color's banner layout, moved `dy` rows down. */
  plates: Partial<Record<ColorName, { alpha: string; dy: number }>>;
  box: {
    side: { y0: number; y1: number };
    /** "Fill" style: each color's flat tint over Action's parchment, and the share of color 2 by
     *  row ([y, share] points; by color 1, or "shelter" when that is color 2). */
    fill: { flat: Partial<Record<ColorName, RGB>>; ramp: Record<string, [number, number][]> };
    fillPairs: [ColorName, ColorName][];
    nightEdge: number;
    colors: Partial<Record<ColorName, { field: string; center: RGB; edge: RGB }>>;
  };
}

/** What the compositor needs; images load on first use. Planes are one byte per pixel. */
export interface PlateSource {
  spec: PlateSpec;
  split: Uint8Array;
  box: Uint8Array;
  fields: Record<string, SmallImage>;
  plate(c: ColorName): Promise<ArrayLike<number>>; // RGBA
  alpha(file: string): Promise<Uint8Array>;
}

/** Below this row nothing shows through the frame, and the banner layouts no longer differ. */
const ALPHA_MOVE_END = 940;

function smoothstep(v: number, a: number, b: number): number {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Piecewise-linear curve through [y, share] points. */
function curveAt(pts: readonly [number, number][], y: number): number {
  if (y <= pts[0]![0]) return pts[0]![1];
  for (let i = 1; i < pts.length; i++) {
    const [ya, a] = pts[i - 1]!, [yb, b] = pts[i]!;
    if (y <= yb) return a + ((b - a) * (y - ya)) / (yb - ya);
  }
  return pts[pts.length - 1]![1];
}

export class PlateCompositor {
  private readonly fieldCache = new Map<string, UpsampledField>();

  constructor(private readonly src: PlateSource) {}

  /** The color itself, or Action for one without a plate. */
  private known(c: ColorName): ColorName {
    return this.src.spec.plates[c] ? c : "action";
  }

  private tint(c: ColorName | null) {
    const e = c ? this.src.spec.box.colors[c] : undefined;
    if (!e) return null;
    let f = this.fieldCache.get(e.field);
    if (!f) {
      const img = this.src.fields[e.field];
      if (!img) throw new Error(`missing field image ${e.field}`);
      const off = Float32Array.from(img.rgb, (v) => v - 128);
      f = new UpsampledField(off, img.width, img.height, CARD_W, CARD_H);
      this.fieldCache.set(e.field, f);
    }
    return { f, center: e.center, edge: e.edge, row: new Float32Array(CARD_W * 3) };
  }

  private async opacity(c: ColorName): Promise<(x: number, y: number) => number> {
    const { alpha, dy } = this.src.spec.plates[c]!;
    const a = await this.src.alpha(alpha);
    return (x, y) => a[(y < ALPHA_MOVE_END ? Math.max(0, y - dy) : y) * CARD_W + x]!;
  }

  async compose(colors: CardColors, opts: FrameOptions = {}): Promise<Uint8ClampedArray> {
    const { spec, split, box } = this.src;
    const b = spec.box;
    const k1 = this.known(colors.banner1);
    const k2 = colors.banner2 ? this.known(colors.banner2) : null;
    const box1 = colors.box1, box2 = colors.box2;
    const [p1, p2, a1, a2] = await Promise.all([
      this.src.plate(k1), k2 ? this.src.plate(k2) : null, this.opacity(k1), k2 ? this.opacity(k2) : null,
    ]);

    // the parchment: a plate's own box where one color fills it, else Action (Night) plus tints
    let base: ArrayLike<number>;
    let t1: ReturnType<PlateCompositor["tint"]> = null;
    let t2: ReturnType<PlateCompositor["tint"]> = null;
    let style: BoxStyle | "plain" = "plain";
    const night = colors.night || box1 === "night";
    if (night) {
      base = await this.src.plate("night");
      t1 = this.tint([box1, box2].find((c) => c && c !== "night" && c !== "action") ?? null);
    } else if (!box2 || box2 === "night") {
      base = await this.src.plate(this.known(box1));
    } else {
      base = await this.src.plate("action");
      t1 = this.tint(box1);
      t2 = this.tint(box2);
      style = opts.boxStyle ?? (b.fillPairs.some(([x, y]) => x === box1 && y === box2) ? "fill" : "edge");
    }

    const flat = (c: ColorName | null): RGB => (c && (b.fill.flat[c] ?? b.colors[c]?.edge)) || [0, 0, 0];
    const flat1 = flat(box1), flat2 = flat(box2);
    const ramp = b.fill.ramp[box2 === "shelter" ? "shelter" : box1] ?? b.fill.ramp.other!;

    const W = CARD_W;
    const out = new Uint8ClampedArray(W * CARD_H * 4);
    const add: RGB = [0, 0, 0];
    for (let y = 0; y < CARD_H; y++) {
      const inBox = y > 1050 && y < 1830;
      if (inBox) {
        t1?.f.row(y, t1.row);
        t2?.f.row(y, t2.row);
      }
      const rSide = smoothstep(y, b.side.y0, b.side.y1);
      const rFill = curveAt(ramp, y);
      for (let x = 0; x < W; x++) {
        const i = y * W + x, p = i * 4, x3 = x * 3;
        const s = p2 ? split[i]! / 255 : 0;
        const m = inBox ? box[i]! / 255 : 0;
        if (m > 0) {
          for (let c = 0; c < 3; c++) {
            const v1 = t1 ? t1.row[x3 + c]! : 0, v2 = t2 ? t2.row[x3 + c]! : 0;
            if (night) add[c] = t1 ? b.nightEdge * (v1 - t1.center[c]!) : 0;
            else if (style === "edge") add[c] = (t1 ? (1 - rSide) * (v1 - t1.center[c]!) : 0) + (t2 ? rSide * (v2 - t2.center[c]!) : 0);
            else if (style === "fill") add[c] = (1 - rFill) * flat1[c]! + rFill * flat2[c]!;
            else add[c] = 0;
          }
        }
        for (let c = 0; c < 3; c++) {
          let v = p1[p + c]!;
          if (s > 0) v += (p2![p + c]! - v) * s;
          if (m > 0) v += (base[p + c]! + add[c]! - v) * m;
          out[p + c] = v;
        }
        let a = a1(x, y);
        if (s > 0) a += (a2!(x, y) - a) * s;
        out[p + 3] = a;
      }
    }
    return out;
  }
}
