// Portrait frame from finished plates: one real blank card per color, extracted from aligned scans
// (tools/extract/{stack,fill,matte,publish}.py → assets/portrait/plates/<color>.jpg).
//
//   one color:   the plate itself
//   two colors:  banners and ribbons switch from plate 1 to plate 2 at the printed line (split.png);
//                metal, rods and margins come from plate 1; so do the ribbons, painted in color 2, where the
//                two plates have theirs at different heights
//   own colors   a plate recolored first (recolor.ts), then used like the others
//   text box     (box.png): Action's parchment + each color's tint field, "edge" or "fill" style;
//                Night cards take the Night box, tinted at the edges by their other color, and with one
//                other color the ribbons of color 2 are grey (twirls.png)
//
// Pure: works on pixel arrays, so it runs the same in the browser and in Node.

import type { CardColors, ColorKey, ColorName } from "./colors";
import { bannerColor, boxColors, frameKey, hexOf, isOwnColor, lightness, PARCHMENT, recolorPlate, rgbOf, type ColorLook, type Looks, type RGB } from "./recolor";
import { UpsampledField } from "./resample";

export const CARD_W = 1260;
export const CARD_H = 2016;

export interface SmallImage {
  width: number;
  height: number;
  rgb: Uint8Array; // width × height × 3
}

export type BoxStyle = "edge" | "fill";

export interface FrameOptions {
  /** Two-color text box style; default depends on the color pair (spec.box.fillPairs). */
  boxStyle?: BoxStyle;
  /** The user's own colors, by key. */
  looks?: Looks;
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
  /** RGBA: which pixels are banner (red) and metal (green). */
  masks(): Promise<ArrayLike<number>>;
  /** RGBA, the ribbons of color 2: grey ones on Night cards, for plates with alpha_a (red) and alpha_b (green),
   *  and any color on plates with alpha_b (blue). */
  twirls(): Promise<ArrayLike<number>>;
}

/** Below this row nothing shows through the frame, and the banner layouts no longer differ. */
const ALPHA_MOVE_END = 940;

function smoothstep(v: number, a: number, b: number): number {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Rows of the ribbons that wind around the rods. */
const RIBBON_ROWS: [number, number] = [232, 950];
/** Rows the text box lies in, with room to spare. */
const BOX_ROWS: [number, number] = [1051, 1830];
/** The light of Night's text box; what differs from it is its grain, which stays in another color. */
const NIGHT_BOX = 60;
/** Real colors whose text box has the usual tinted edges. */
const EDGED: ColorName[] = ["treasure", "victory", "duration", "reaction"];

/** Piecewise-linear curve through [y, share] points. */
function curveAt(pts: readonly [number, number][], y: number): number {
  if (y <= pts[0]![0]) return pts[0]![1];
  for (let i = 1; i < pts.length; i++) {
    const [ya, a] = pts[i - 1]!, [yb, b] = pts[i]!;
    if (y <= yb) return a + ((b - a) * (y - ya)) / (yb - ya);
  }
  return pts[pts.length - 1]![1];
}

/** A small image averaged over 5 × 5 pixels. */
function smooth(w: Float32Array, width: number, height: number): Float32Array {
  const at = (x: number, y: number) => w[Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))]!;
  return w.map((_, i) => {
    let s = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) s += at((i % width) + dx, Math.floor(i / width) + dy);
    return s / 25;
  });
}

export class PlateCompositor {
  private readonly fieldCache = new Map<string, UpsampledField>();

  /** The last recolored plates: colors in use together, and the one being tuned. */
  private readonly recolored = new Map<string, Promise<ArrayLike<number>>>();
  private readonly means = new Map<ColorName, Promise<RGB>>();
  private reach: { width: number; height: number; w: Float32Array } | null = null;

  constructor(private readonly src: PlateSource) {}

  /** The color itself, or Action for one without a plate. */
  private known(c: ColorKey, looks: Looks): ColorKey {
    return (isOwnColor(c) ? looks[c] : this.src.spec.plates[c]) ? c : "action";
  }

  /** The values an own color starts with to look like a built-in one. */
  async lookOf(c: ColorName): Promise<ColorLook> {
    const look: ColorLook = { texture: c, banner: hexOf(await this.mean(c)) };
    if (c === "night") return { ...look, center: "#3c3c3c", edge: "#383838" };
    const e = this.src.spec.box.colors[c];
    // the others' boxes follow from the banner color
    if (e && !EDGED.includes(c)) Object.assign(look, { center: hexOf(PARCHMENT.map((p, i) => p + e.center[i]!)), edge: hexOf(PARCHMENT.map((p, i) => p + e.edge[i]!)) });
    return look;
  }

  private mean(c: ColorName): Promise<RGB> {
    let m = this.means.get(c);
    if (!m) this.means.set(c, (m = Promise.all([this.src.plate(c), this.src.masks()]).then(([p, k]) => bannerColor(p, k))));
    return m;
  }

  private plate(c: ColorKey, looks: Looks): Promise<ArrayLike<number>> {
    if (!isOwnColor(c)) return this.src.plate(c);
    const look = looks[c]!, key = frameKey(look);
    let p = this.recolored.get(key);
    if (!p) {
      p = Promise.all([this.src.plate(look.texture), this.src.plate("action"), this.src.masks(), this.mean(look.texture)]).then(([plate, parchment, masks, from]) => {
        const { f, row } = this.ownTint(look);
        return recolorPlate(plate, parchment, masks, from, look, CARD_W, (y) => (f.row(y, row), row), BOX_ROWS);
      });
      if (this.recolored.size > 2) this.recolored.delete(this.recolored.keys().next().value!);
      this.recolored.set(key, p);
    }
    return p;
  }

  /** How far each place of the text box belongs to its edges (0..1), averaged over the real plates. */
  private edges() {
    if (this.reach) return this.reach;
    const real = EDGED.map((c) => this.src.spec.box.colors[c]!).map((e) => ({ e, img: this.src.fields[e.field]! }));
    const { width, height } = real[0]!.img;
    const w = new Float32Array(width * height);
    const same = real.filter(({ img }) => img.width === width && img.height === height);
    for (const { e, img } of same) {
      const d = e.edge.map((v, c) => v - e.center[c]!);
      const len = d.reduce((s, v) => s + v * v, 0) * same.length;
      for (let i = 0; i < w.length; i++) for (let c = 0; c < 3; c++) w[i]! += ((img.rgb[i * 3 + c]! - 128 - e.center[c]!) * d[c]!) / len;
    }
    // the scans' unevenness in the middle would show once the edges are made wider
    const soft = smooth(smooth(w, width, height), width, height);
    return (this.reach = { width, height, w: soft.map((v) => Math.min(1, Math.max(0, (v - 0.1) / 0.9))) });
  }

  private ownTint(look: ColorLook) {
    const { width, height, w } = this.edges();
    const own = boxColors(look);
    const center = own.center.map((v, i) => v - PARCHMENT[i]!) as RGB, edge = own.edge.map((v, i) => v - PARCHMENT[i]!) as RGB;
    const field = new Float32Array(w.length * 3);
    const reach = 1 / (look.spread ?? 1);
    for (let i = 0; i < w.length; i++) {
      const s = w[i]! ** reach;
      for (let c = 0; c < 3; c++) field[i * 3 + c] = center[c]! + s * (edge[c]! - center[c]!);
    }
    return { f: new UpsampledField(field, width, height, CARD_W, CARD_H), center, edge, row: new Float32Array(CARD_W * 3) };
  }

  private tint(c: ColorKey | null, looks: Looks) {
    if (c && isOwnColor(c)) return looks[c] ? this.ownTint(looks[c]) : null;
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

  private async opacity(c: ColorKey, looks: Looks): Promise<(x: number, y: number) => number> {
    const { alpha, dy } = this.src.spec.plates[isOwnColor(c) ? looks[c]!.texture : c]!;
    const a = await this.src.alpha(alpha);
    return (x, y) => a[(y < ALPHA_MOVE_END ? Math.max(0, y - dy) : y) * CARD_W + x]!;
  }

  /**
   * How the ribbons of the second color are painted on plate 1 itself: on Night cards with one other color
   * (grey, or in the color of the box), and where the plates' ribbons lie at different heights. Null where plate 2 can simply show.
   */
  private async ribbons(k1: ColorKey, second: ColorKey, looks: Looks, box?: string) {
    const texture = (c: ColorKey) => (isOwnColor(c) ? looks[c]!.texture : c);
    const paint = async (c: ColorKey) => (isOwnColor(c) ? rgbOf(looks[c]!.banner) : this.mean(c));
    const { alpha, dy } = this.src.spec.plates[texture(k1)]!;
    const low = alpha === "alpha_a.png", grey = second === "night";
    if (!grey && low && this.src.spec.plates[texture(second)]!.alpha === alpha) return null;
    const [masks, from, to] = await Promise.all([!grey && low ? null : this.src.twirls(), paint(k1), grey && box ? rgbOf(box) : paint(second)]);
    const channel = !grey ? 2 : low ? 0 : 1, light = Math.max(1, lightness(from));
    return {
      to: to.map((v) => v / light) as RGB,
      share: (x: number, y: number) => {
        const i = Math.max(0, y - dy) * CARD_W + x;
        return (masks ? masks[i * 4 + channel]! : this.src.split[i]!) / 255;
      },
    };
  }

  async compose(colors: CardColors, opts: FrameOptions = {}): Promise<Uint8ClampedArray> {
    const { spec, split, box } = this.src;
    const b = spec.box;
    const looks = opts.looks ?? {};
    const k1 = this.known(colors.banner1, looks);
    const k2 = colors.banner2 ? this.known(colors.banner2, looks) : null;
    const box1 = colors.box1, box2 = colors.box2;
    const [p1, p2, a1, a2] = await Promise.all([
      this.plate(k1, looks), k2 ? this.plate(k2, looks) : null, this.opacity(k1, looks), k2 ? this.opacity(k2, looks) : null,
    ]);

    // one color all over: its plate as it is
    if (!p2 && box1 === colors.banner1 && !box2 && (!colors.night || k1 === "night") && !colors.box) {
      const out = new Uint8ClampedArray(p1);
      for (let y = 0, i = 0; y < CARD_H; y++) for (let x = 0; x < CARD_W; x++, i++) out[i * 4 + 3] = a1(x, y);
      return out;
    }

    // the box mask takes in a bit of the lower banner, which is kept out here; the split the rods' feet, and the
    // box mask the metal corners, which only shows beside an own color
    const masks = await this.src.masks();
    const own = isOwnColor(k1) || (!!k2 && isOwnColor(k2));

    const second = k2 ?? (colors.night && k1 !== "night" ? "night" : null);
    const ribbons = second ? await this.ribbons(k1, second, looks, colors.box?.color) : null;

    // the parchment: a plate's own box where one color fills it, else Action (Night) plus tints
    let base: ArrayLike<number>;
    let t1: ReturnType<PlateCompositor["tint"]> = null;
    let t2: ReturnType<PlateCompositor["tint"]> = null;
    let style: BoxStyle | "plain" = "plain";
    const night = colors.night || box1 === "night", boxed = night && colors.box ? rgbOf(colors.box.color) : null;
    if (night) {
      base = await this.src.plate("night");
      t1 = this.tint([box1, box2].find((c) => c && c !== "night" && c !== "action") ?? null, looks);
    } else if (!box2 || box2 === "night") {
      base = await this.plate(this.known(box1, looks), looks);
    } else {
      base = await this.src.plate("action");
      t1 = this.tint(box1, looks);
      t2 = this.tint(box2, looks);
      style = opts.boxStyle ?? (b.fillPairs.some(([x, y]) => x === box1 && y === box2) ? "fill" : "edge");
    }

    const flat = (c: ColorKey | null): RGB => {
      if (!c || !isOwnColor(c)) return (c && (b.fill.flat[c] ?? b.colors[c]?.edge)) || [0, 0, 0];
      return looks[c] ? (boxColors(looks[c]).edge.map((v, i) => v - PARCHMENT[i]!) as RGB) : [0, 0, 0];
    };
    const flat1 = flat(box1), flat2 = flat(box2);
    const ramp = b.fill.ramp[box2 === "shelter" ? "shelter" : box1] ?? b.fill.ramp.other!;

    const W = CARD_W;
    const out = new Uint8ClampedArray(W * CARD_H * 4);
    const add: RGB = [0, 0, 0];
    for (let y = 0; y < CARD_H; y++) {
      const inBox = y > 1050 && y < 1830;
      const painted = y >= RIBBON_ROWS[0] && y < RIBBON_ROWS[1] ? ribbons : null;
      if (inBox) {
        t1?.f.row(y, t1.row);
        t2?.f.row(y, t2.row);
      }
      const rSide = smoothstep(y, b.side.y0, b.side.y1);
      const rFill = curveAt(ramp, y);
      for (let x = 0; x < W; x++) {
        const i = y * W + x, p = i * 4, x3 = x * 3;
        const metal = own ? masks[p + 1]! : 0;
        const s = p2 && !painted ? (split[i]! / 255) * (1 - metal / 255) : 0;
        const m = inBox ? (box[i]! / 255) * Math.max(0, 1 - (masks[p]! + metal) / 255) : 0;
        if (m > 0) {
          for (let c = 0; c < 3; c++) {
            const v1 = t1 ? t1.row[x3 + c]! : 0, v2 = t2 ? t2.row[x3 + c]! : 0;
            if (night) add[c] = t1 ? b.nightEdge * (v1 - t1.center[c]!) : 0;
            else if (style === "edge") add[c] = (t1 ? (1 - rSide) * (v1 - t1.center[c]!) : 0) + (t2 ? rSide * (v2 - t2.center[c]!) : 0);
            else if (style === "fill") add[c] = (1 - rFill) * flat1[c]! + rFill * flat2[c]!;
            else add[c] = 0;
          }
        }
        const paper = boxed && m > 0 ? 0.299 * base[p]! + 0.587 * base[p + 1]! + 0.114 * base[p + 2]! : 0;
        const g = painted ? painted.share(x, y) : 0;
        const l = g > 0 ? 0.299 * p1[p]! + 0.587 * p1[p + 1]! + 0.114 * p1[p + 2]! : 0;
        for (let c = 0; c < 3; c++) {
          let v = p1[p + c]!;
          if (g > 0) v += (l * painted!.to[c]! - v) * g;
          if (s > 0) v += (p2![p + c]! - v) * s;
          if (m > 0) v += ((boxed ? boxed[c]! + paper - NIGHT_BOX : base[p + c]!) + add[c]! - v) * m;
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
