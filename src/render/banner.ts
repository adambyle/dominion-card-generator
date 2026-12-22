// Bottom (type) banner: a small set of tunable settings per card color instead of a fitted lookup
// table, so the look can be tuned by eye (tune.html) and custom colors become possible.
//
// Per color, in the banner band (BANNER_BAND rows, full width):
//   texture  T = luminance of the color's own banner texture ("own", extracted from its scans by
//               tools/extract/banner.py) or of the Action frame ("action": Treasure reuses it)
//   detail   t = blur(T) + detail · (T − blur(T))                  texture contrast
//   levels   t = clamp((t − black) / (white − black)) ^ gamma
//   tint     multiply: t · C   |   color: C's hue and saturation at luminance t   |   overlay
//   sat      rgb = l + saturation · (rgb − l)
//   shadows  below `shadow` (± shadowSoft) the texture stays neutral grey (no tint in deep shadows)
//   mask     soft per-color mask (mask_<color>.png, hand-editable), grown / feathered globally,
//            times `amount`; two-color banners mix the two by split.png.
//
// Pure (pixel arrays), so it runs in the browser and in Node. tools/extract/banner.py fits the
// starting values with the same formulas (multiply mode); keep them in step.

import type { ColorName } from "./colors";

export const BANNER_BAND = { y0: 1630, y1: 1970 };
export const DETAIL_SIGMA = 3;

export type BlendMode = "multiply" | "color" | "overlay";
type RGB = [number, number, number];

export interface BannerParams {
  texture: "action" | "own";
  mode: BlendMode;
  color: RGB;
  black: number;
  white: number;
  gamma: number;
  detail: number;
  saturation: number;
  amount: number;
  shadow: number;
  shadowSoft: number;
}

export interface BannerMaskParams {
  /** px: positive grows the mask, negative shrinks it */
  grow: number;
  /** px: Gaussian softening of the mask edge */
  feather: number;
}

export interface TypeLineTuning {
  size: number;
  x: number;
  baseline: number;
  maxWidth: number;
}

export interface BannerTuning {
  colors: Partial<Record<ColorName, BannerParams>>;
  mask: BannerMaskParams;
  typeLine?: Partial<TypeLineTuning>;
}

export interface BannerAssets {
  tuning: BannerTuning;
  /** band-sized (CARD_W × band height) 0–255 */
  masks: Partial<Record<ColorName, Uint8Array>>;
  textures: Partial<Record<ColorName, Uint8Array>>;
}

export const DEFAULT_MASK: BannerMaskParams = { grow: 0, feather: 0 };

export function bandHeight(): number {
  return BANNER_BAND.y1 - BANNER_BAND.y0;
}

// --- small image helpers (band-sized float planes) ---------------------------------------------

/** Separable Gaussian blur of a w × h plane (edges replicated). */
export function gaussian(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
  if (sigma <= 0) return src.slice();
  const r = Math.max(1, Math.ceil(sigma * 3));
  const k = new Float32Array(2 * r + 1);
  let sum = 0;
  for (let i = -r; i <= r; i++) sum += k[i + r] = Math.exp((-i * i) / (2 * sigma * sigma));
  for (let i = 0; i < k.length; i++) k[i]! /= sum;
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let v = 0;
      for (let i = -r; i <= r; i++) v += k[i + r]! * src[row + Math.min(w - 1, Math.max(0, x + i))]!;
      tmp[row + x] = v;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = 0;
      for (let i = -r; i <= r; i++) v += k[i + r]! * tmp[Math.min(h - 1, Math.max(0, y + i)) * w + x]!;
      out[y * w + x] = v;
    }
  }
  return out;
}

/** Grayscale dilation (r > 0) or erosion (r < 0) with a (2|r|+1) square, separable. */
export function morph(src: Float32Array, w: number, h: number, r: number): Float32Array {
  if (r === 0) return src.slice();
  const n = Math.abs(Math.round(r));
  const pick = r > 0 ? Math.max : Math.min;
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = src[y * w + x]!;
      for (let i = -n; i <= n; i++) v = pick(v, src[y * w + Math.min(w - 1, Math.max(0, x + i))]!);
      tmp[y * w + x] = v;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = tmp[y * w + x]!;
      for (let i = -n; i <= n; i++) v = pick(v, tmp[Math.min(h - 1, Math.max(0, y + i)) * w + x]!);
      out[y * w + x] = v;
    }
  }
  return out;
}

function smoothstep(v: number, a: number, b: number): number {
  if (b <= a) return v < a ? 0 : 1;
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

const LR = 0.299, LG = 0.587, LB = 0.114;

/** W3C "color" blend: C's hue and saturation at luminance l (all 0..1). */
function setLum(c: RGB, l: number, out: RGB): void {
  const d = l - (c[0] * LR + c[1] * LG + c[2] * LB);
  let r = c[0] + d, g = c[1] + d, b = c[2] + d;
  const L = r * LR + g * LG + b * LB;
  const n = Math.min(r, g, b), x = Math.max(r, g, b);
  if (n < 0) {
    r = L + ((r - L) * L) / (L - n); g = L + ((g - L) * L) / (L - n); b = L + ((b - L) * L) / (L - n);
  }
  if (x > 1) {
    r = L + ((r - L) * (1 - L)) / (x - L); g = L + ((g - L) * (1 - L)) / (x - L); b = L + ((b - L) * (1 - L)) / (x - L);
  }
  out[0] = r; out[1] = g; out[2] = b;
}

/** One banner pixel (0..255 RGB) from texture luminance T and its blur Tb (0..255). */
export function bannerPixel(p: BannerParams, T: number, Tb: number, out: RGB): void {
  let t = (Tb + p.detail * (T - Tb)) / 255;
  const span = Math.max(1e-3, (p.white - p.black) / 255);
  t = Math.min(1, Math.max(0, (t - p.black / 255) / span)) ** p.gamma;
  const c0 = p.color[0] / 255, c1 = p.color[1] / 255, c2 = p.color[2] / 255;
  let r: number, g: number, b: number;
  if (p.mode === "multiply") {
    r = t * c0; g = t * c1; b = t * c2;
  } else if (p.mode === "color") {
    setLum([c0, c1, c2], t, out);
    [r, g, b] = out;
  } else {
    const ov = (c: number) => (t < 0.5 ? 2 * t * c : 1 - 2 * (1 - t) * (1 - c));
    r = ov(c0); g = ov(c1); b = ov(c2);
  }
  if (p.saturation !== 1) {
    const l = r * LR + g * LG + b * LB;
    r = l + p.saturation * (r - l); g = l + p.saturation * (g - l); b = l + p.saturation * (b - l);
  }
  if (p.shadow > 0) {
    const k = 1 - smoothstep(T, p.shadow - p.shadowSoft, p.shadow + p.shadowSoft);
    const n = T / 255;
    r += k * (n - r); g += k * (n - g); b += k * (n - b);
  }
  out[0] = r * 255; out[1] = g * 255; out[2] = b * 255;
}

/**
 * Paints banners into composed frames. Holds the texture planes and caches processed masks.
 */
export class BannerModel {
  readonly w: number;
  readonly h: number;
  private readonly actionL: Float32Array;
  private readonly planes = new Map<string, { T: Float32Array; Tb: Float32Array }>();
  private readonly maskCache = new Map<string, Float32Array>();

  constructor(
    actionRGBA: ArrayLike<number>,
    readonly cardW: number,
    public assets: BannerAssets,
  ) {
    this.w = cardW;
    this.h = bandHeight();
    const n = this.w * this.h;
    this.actionL = new Float32Array(n);
    const o = BANNER_BAND.y0 * cardW * 4;
    for (let i = 0; i < n; i++) {
      const p = o + i * 4;
      this.actionL[i] = actionRGBA[p]! * LR + actionRGBA[p + 1]! * LG + actionRGBA[p + 2]! * LB;
    }
  }

  get tuning(): BannerTuning {
    return this.assets.tuning;
  }

  has(color: ColorName | null): boolean {
    return !!color && !!this.assets.tuning.colors[color];
  }

  /** Call after editing a mask in place (assets.masks[color]). */
  invalidateMask(color?: ColorName): void {
    for (const k of [...this.maskCache.keys()]) if (!color || k.startsWith(`${color}|`)) this.maskCache.delete(k);
  }

  setTexture(color: ColorName, tex: Uint8Array): void {
    this.assets.textures[color] = tex;
    this.planes.delete(color);
  }

  private plane(color: ColorName, source: "action" | "own"): { T: Float32Array; Tb: Float32Array } {
    const key = source === "own" && this.assets.textures[color] ? color : "action";
    let p = this.planes.get(key);
    if (!p) {
      let T: Float32Array;
      if (key === "action") T = this.actionL;
      else {
        const tex = this.assets.textures[color]!;
        T = new Float32Array(tex.length);
        for (let i = 0; i < tex.length; i++) T[i] = tex[i]!;
      }
      p = { T, Tb: gaussian(T, this.w, this.h, DETAIL_SIGMA) };
      this.planes.set(key, p);
    }
    return p;
  }

  /** The color's mask after grow / feather, 0..1. */
  mask(color: ColorName): Float32Array {
    const m = this.assets.tuning.mask;
    const key = `${color}|${m.grow}|${m.feather}`;
    let a = this.maskCache.get(key);
    if (!a) {
      const raw = this.assets.masks[color] ?? this.assets.masks.duration;
      a = new Float32Array(this.w * this.h);
      if (raw) for (let i = 0; i < a.length; i++) a[i] = raw[i]! / 255;
      if (m.grow) a = morph(a, this.w, this.h, m.grow);
      if (m.feather > 0) a = gaussian(a, this.w, this.h, m.feather);
      this.maskCache.set(key, a);
    }
    return a;
  }

  /** Paints the banner(s) over `out` (full-card RGBA). `split` is full-card, 0–255 (color 2). */
  paint(out: Uint8ClampedArray, c1: ColorName, c2: ColorName | null, split: Uint8Array | null): void {
    const p1 = this.assets.tuning.colors[c1];
    const p2 = c2 ? this.assets.tuning.colors[c2] : undefined;
    if (!p1) return;
    const W = this.w;
    const y0 = BANNER_BAND.y0;
    const m1 = this.mask(c1);
    const m2 = c2 && p2 ? this.mask(c2) : null;
    const t1 = this.plane(c1, p1.texture);
    const t2 = c2 && p2 ? this.plane(c2, p2.texture) : null;
    const v1: RGB = [0, 0, 0], v2: RGB = [0, 0, 0];
    for (let i = 0; i < W * this.h; i++) {
      const s = m2 && split ? split[(y0 * W) + i]! / 255 : 0;
      const a1 = m1[i]! * p1.amount * (1 - s);
      const a2 = m2 ? m2[i]! * p2!.amount * s : 0;
      const a = a1 + a2;
      if (a <= 0.002) continue;
      bannerPixel(p1, t1.T[i]!, t1.Tb[i]!, v1);
      if (m2 && t2 && a2 > 0) {
        bannerPixel(p2!, t2.T[i]!, t2.Tb[i]!, v2);
        const k = a2 / a;
        v1[0] += k * (v2[0] - v1[0]); v1[1] += k * (v2[1] - v1[1]); v1[2] += k * (v2[2] - v1[2]);
      }
      const q = (y0 * W + i) * 4;
      const A = Math.min(1, a);
      out[q] = Math.floor(Math.min(255, Math.max(0, out[q]! + A * (v1[0] - out[q]!) + 0.5)));
      out[q + 1] = Math.floor(Math.min(255, Math.max(0, out[q + 1]! + A * (v1[1] - out[q + 1]!) + 0.5)));
      out[q + 2] = Math.floor(Math.min(255, Math.max(0, out[q + 2]! + A * (v1[2] - out[q + 2]!) + 0.5)));
    }
  }
}
