// Browser loaders: frame assets as pixel arrays, images as bitmaps, fonts via the FontFace API.
import { FONT_FILES } from "../render/fonts";
import type { IconSource } from "../render/card";
import { bitmapOf } from "../render/bitmap";
import type { LandscapeType } from "../render/landscape";
import { frameKey, recolorLandscape, type ColorLook } from "../render/recolor";
import type { PlateSource, PlateSpec, SmallImage } from "../render/plates";
import { ASSET_BASE, FONT_BASE } from "./paths";

async function fetchOk(url: string): Promise<Response> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r;
}

export async function loadBitmap(url: string): Promise<ImageBitmap> {
  const blob = await (await fetchOk(url)).blob();
  return createImageBitmap(blob, { colorSpaceConversion: "none" });
}

async function pixels(url: string): Promise<{ width: number; height: number; data: Uint8ClampedArray }> {
  const bmp = await loadBitmap(url);
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  const { data } = ctx.getImageData(0, 0, bmp.width, bmp.height);
  return { width: bmp.width, height: bmp.height, data };
}

function channel(data: Uint8ClampedArray, c: number): Uint8Array {
  const out = new Uint8Array(data.length / 4);
  for (let i = 0; i < out.length; i++) out[i] = data[i * 4 + c]!;
  return out;
}

function rgb(p: { width: number; height: number; data: Uint8ClampedArray }): SmallImage {
  const n = p.width * p.height;
  const out = new Uint8Array(n * 3);
  for (let i = 0; i < n; i++) {
    out[i * 3] = p.data[i * 4]!;
    out[i * 3 + 1] = p.data[i * 4 + 1]!;
    out[i * 3 + 2] = p.data[i * 4 + 2]!;
  }
  return { width: p.width, height: p.height, rgb: out };
}

/**
 * Landscape plates: each type's JPEG with the shared art-window opacity mask applied (Traits and
 * Studies have their own), combined once per type and cached.
 */
export function landscapePlates(dir = `${ASSET_BASE}/landscape`): (t: LandscapeType, look?: ColorLook) => Promise<ImageBitmap> {
  const image = once((file) => pixels(`${dir}/${file}`));
  const finish = async (d: Uint8ClampedArray, t: LandscapeType, width: number, height: number) => {
    const a = (await image(t === "trait" || t === "study" ? `alpha_${t}.png` : "alpha.png")).data;
    for (let i = 0; i < d.length; i += 4) d[i + 3] = a[i]!;
    return bitmapOf(d, width, height);
  };
  const plain = once(async (t) => {
    const img = await image(`${t}.jpg`);
    return finish(new Uint8ClampedArray(img.data), t as LandscapeType, img.width, img.height);
  });
  /** The last few recolored ones. */
  const colored = new Map<string, Promise<ImageBitmap>>();
  return (t, look) => {
    if (!look) return plain(t);
    // Event's grey is the most neutral texture; Traits have a frame of their own
    const base: LandscapeType = t === "trait" ? "trait" : "event";
    const key = `${base} ${frameKey(look)}`;
    let p = colored.get(key);
    if (!p) {
      p = Promise.all([image(`${base}.jpg`), image(base === "trait" ? "masks_trait.png" : "masks.png")])
        .then(([img, masks]) => finish(recolorLandscape(img.data, masks.data, look), base, img.width, img.height));
      p.catch(() => colored.delete(key));
      if (colored.size >= 12) colored.delete(colored.keys().next().value!);
      colored.set(key, p);
    }
    return p;
  };
}

/** Symbol images for costs and the text box. */
export async function loadSymbols() {
  const [coin, vp, debt, potion, sun, book] = await Promise.all(
    ["coin", "vp", "debt", "potion", "sun", "book"].map((n) => loadBitmap(`${ASSET_BASE}/symbols/${n}.png`)),
  );
  return { coin: coin!, vp: vp!, debt: debt!, potion: potion!, sun: sun!, book: book! };
}

/** Loads each thing once; one that failed (a dropped connection) is tried again when next needed. */
function once<T>(f: (key: string) => Promise<T>): (key: string) => Promise<T> {
  const seen = new Map<string, Promise<T>>();
  return (k) => {
    let p = seen.get(k);
    if (!p) {
      seen.set(k, (p = f(k)));
      p.catch(() => seen.delete(k));
    }
    return p;
  };
}

/** The portrait plates; each color's image loads the first time a card needs it. */
export async function loadPlates(dir = `${ASSET_BASE}/portrait`): Promise<PlateSource> {
  const spec = (await (await fetchOk(`${dir}/plates.json`)).json()) as PlateSpec;
  const files = Object.values(spec.box.colors).map((e) => e!.field);
  const [split, box, ...px] = await Promise.all([
    pixels(`${dir}/split.png`), pixels(`${dir}/box.png`), ...files.map((f) => pixels(`${dir}/${f}`)),
  ]);
  const masks = once((file) => pixels(`${dir}/${file}`)); // cards of one plain color do without
  return {
    spec,
    split: channel(split!.data, 0),
    box: channel(box!.data, 0),
    fields: Object.fromEntries(files.map((f, i) => [f, rgb(px[i]!)])),
    plate: once(async (c) => (await pixels(`${dir}/plates/${c}.jpg`)).data),
    masks: () => masks("masks.png").then((p) => p.data),
    twirls: () => masks("twirls.png").then((p) => p.data),
    alpha: once(async (f) => channel((await pixels(`${dir}/${f}`)).data, 0)),
  };
}

/** The text-box overlays (Heirloom scroll, Study banner, Traveller arrow). */
export async function loadOverlays(dir = `${ASSET_BASE}/portrait`) {
  const spec = (await (await fetchOk(`${dir}/plates.json`)).json()) as { overlays: Record<"heirloom" | "study" | "traveller", { file: string; x: number; y: number }> };
  const get = async (o: { file: string; x: number; y: number }) => ({ image: await loadBitmap(`${dir}/${o.file}`), x: o.x, y: o.y });
  const [heirloom, study, traveller] = await Promise.all([get(spec.overlays.heirloom), get(spec.overlays.study), get(spec.overlays.traveller)]);
  return { heirloom, study, traveller };
}

/** The frame and banner over the art on the back of Shadow cards. */
export const loadShadowFrame = (): Promise<ImageBitmap> => loadBitmap(`${ASSET_BASE}/backs/shadow.webp`);

/** Set icons and their measured places (assets/icons); images load on first use. `own` finds the
 *  user's. */
export async function loadIcons(own?: (key: string) => Promise<ImageBitmap | undefined> | undefined, dir = `${ASSET_BASE}/icons`): Promise<IconSource> {
  type Place = [cx: number, cy: number, h: number];
  const spec = (await (await fetchOk(`${dir}/icons.json`)).json()) as Record<string, Partial<Record<"portrait" | "landscape" | "way", Place>>>;
  const image = once((s) => loadBitmap(`${dir}/${s}.png`));
  // sets without cards of a shape: where most sets print it
  const usual = { portrait: [1176, 1855, 78], landscape: [1874, 1150, 70], way: [1877, 946, 90] } as const;
  return {
    async at(set, shape) {
      const mine = await own?.(set);
      if (mine) {
        // as high as the others, unless it is very wide
        const [cx, cy, h] = usual[shape];
        return { image: mine, cx, cy, h: Math.min(h, (1.25 * h * mine.height) / mine.width) };
      }
      if (!spec[set]) return null;
      const [cx, cy, h] = spec[set]![shape] ?? usual[shape];
      return { image: await image(set), cx, cy, h };
    },
  };
}

/**
 * Loads the real card fonts from the git-ignored fonts/ folder. Rendering waits for this, so the
 * card is never drawn with fallback fonts. Missing files are reported, not fatal.
 */
export async function loadFonts(): Promise<string[]> {
  const missing: string[] = [];
  await Promise.all(
    FONT_FILES.map(async ([family, file, desc]) => {
      try {
        const buf = await (await fetchOk(`${FONT_BASE}/${encodeURIComponent(file)}`)).arrayBuffer();
        const face = new FontFace(family, buf, desc);
        await face.load();
        document.fonts.add(face);
      } catch {
        missing.push(file);
      }
    }),
  );
  return missing;
}
