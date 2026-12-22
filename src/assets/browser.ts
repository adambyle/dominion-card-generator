// Browser loaders: frame assets as pixel arrays, images as bitmaps, fonts via the FontFace API.
import { FONTS } from "../render/fonts";
import type { IconSource } from "../render/card";
import type { LandscapeType } from "../render/landscape";
import { fieldPaths, type FrameAssets, type FrameSpec, type SmallImage } from "../render/frame";
import type { BannerAssets, BannerTuning } from "../render/banner";
import type { ColorName } from "../render/colors";
import type { PlateSource, PlateSpec } from "../render/plates";

/** Served from the repo root by Vite in dev (see vite.config.ts). */
export const ASSET_BASE = "/assets";
export const FONT_BASE = "/fonts";

async function fetchOk(url: string): Promise<Response> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r;
}

export async function loadBitmap(url: string): Promise<ImageBitmap> {
  const blob = await (await fetchOk(url)).blob();
  return createImageBitmap(blob, { colorSpaceConversion: "none", premultiplyAlpha: "none" });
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
 * Landscape plates: each type's JPEG with the shared art-window opacity mask applied (Traits have
 * their own mask), combined once per type and cached.
 */
export function landscapePlates(dir = `${ASSET_BASE}/landscape`): (t: LandscapeType) => Promise<ImageBitmap> {
  const masks = new Map<string, Promise<Uint8ClampedArray>>();
  const plates = new Map<LandscapeType, Promise<ImageBitmap>>();
  const mask = (name: string) => {
    let m = masks.get(name);
    if (!m) masks.set(name, (m = pixels(`${dir}/${name}.png`).then((p) => p.data)));
    return m;
  };
  return (t) => {
    let p = plates.get(t);
    if (!p) {
      p = (async () => {
        const [img, a] = await Promise.all([pixels(`${dir}/${t}.jpg`), mask(t === "trait" ? "alpha_trait" : "alpha")]);
        const d = img.data;
        for (let i = 0; i < d.length; i += 4) d[i + 3] = a[i]!;
        return createImageBitmap(new ImageData(new Uint8ClampedArray(d), img.width, img.height), { premultiplyAlpha: "none" });
      })();
      plates.set(t, p);
    }
    return p;
  };
}

/** Symbol images for costs and the text box. */
export async function loadSymbols() {
  const [coin, vp, debt, potion, sun] = await Promise.all(
    ["coin", "vp", "debt", "potion", "sun"].map((n) => loadBitmap(`${ASSET_BASE}/symbols/${n}.png`)),
  );
  return { coin: coin!, vp: vp!, debt: debt!, potion: potion!, sun: sun! };
}

function once<T>(f: (key: string) => Promise<T>): (key: string) => Promise<T> {
  const seen = new Map<string, Promise<T>>();
  return (k) => {
    let p = seen.get(k);
    if (!p) seen.set(k, (p = f(k)));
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
  return {
    spec,
    split: channel(split!.data, 0),
    box: channel(box!.data, 0),
    fields: Object.fromEntries(files.map((f, i) => [f, rgb(px[i]!)])),
    plate: once(async (c) => (await pixels(`${dir}/plates/${c}.jpg`)).data),
    alpha: once(async (f) => channel((await pixels(`${dir}/${f}`)).data, 0)),
  };
}

export async function loadFrameAssets(dir = `${ASSET_BASE}/portrait`): Promise<FrameAssets> {
  const spec = (await (await fetchOk(`${dir}/colors.json`)).json()) as FrameSpec;
  const paths = fieldPaths(spec);
  const [texture, regions, split, ...fieldPx] = await Promise.all([
    pixels(`${dir}/frame_action.png`),
    pixels(`${dir}/regions.png`),
    pixels(`${dir}/split.png`),
    ...paths.map((p) => pixels(`${dir}/${p}`)),
  ]);
  const fields: Record<string, SmallImage> = {};
  paths.forEach((p, i) => (fields[p] = rgb(fieldPx[i]!)));
  return {
    spec,
    texture: texture!.data,
    regions: channel(regions!.data, 0),
    split: channel(split!.data, 0),
    fields,
    banner: await loadBannerAssets(`${dir}/banner`),
  };
}

/** The text-box overlays (Heirloom scroll, Traveller arrow). */
export async function loadOverlays(dir = `${ASSET_BASE}/portrait`) {
  const spec = (await (await fetchOk(`${dir}/plates.json`)).json()) as { overlays: Record<"heirloom" | "traveller", { file: string; x: number; y: number }> };
  const get = async (o: { file: string; x: number; y: number }) => ({ image: await loadBitmap(`${dir}/${o.file}`), x: o.x, y: o.y });
  const [heirloom, traveller] = await Promise.all([get(spec.overlays.heirloom), get(spec.overlays.traveller)]);
  return { heirloom, traveller };
}

/** Set icons and their measured places (assets/icons); images load on first use. */
export async function loadIcons(dir = `${ASSET_BASE}/icons`): Promise<IconSource> {
  type Place = [cx: number, cy: number, h: number];
  const spec = (await (await fetchOk(`${dir}/icons.json`)).json()) as Record<string, Partial<Record<"portrait" | "landscape" | "way", Place>>>;
  const image = once((s) => loadBitmap(`${dir}/${s}.png`));
  // sets without cards of a shape: where most sets print it
  const usual = { portrait: [1176, 1855, 78], landscape: [1874, 1150, 70], way: [1877, 946, 90] } as const;
  return {
    async at(set, shape) {
      if (!spec[set]) return null;
      const [cx, cy, h] = spec[set]![shape] ?? usual[shape];
      return { image: await image(set), cx, cy, h };
    },
  };
}

/** Bottom-banner tuning, masks and textures (assets/portrait/banner); undefined when absent. */
export async function loadBannerAssets(dir: string, bust = ""): Promise<BannerAssets | undefined> {
  const r = await fetch(`${dir}/tuning.json${bust}`);
  if (!r.ok) return undefined;
  const tuning = (await r.json()) as BannerTuning;
  tuning.mask ??= { grow: 0, feather: 0 };
  const colors = Object.keys(tuning.colors) as ColorName[];
  const masks: BannerAssets["masks"] = {};
  const textures: BannerAssets["textures"] = {};
  await Promise.all(
    colors.flatMap((c) => [
      bannerPlane(`${dir}/mask_${c}.png${bust}`).then((m) => void (m && (masks[c] = m))),
      tuning.colors[c]!.texture === "own"
        ? bannerPlane(`${dir}/texture_${c}.png${bust}`).then((t) => void (t && (textures[c] = t)))
        : Promise.resolve(),
    ]),
  );
  return { tuning, masks, textures };
}

/** A band-sized grayscale PNG as one byte per pixel (null if missing). */
export async function bannerPlane(url: string): Promise<Uint8Array | null> {
  try {
    return channel((await pixels(url)).data, 0);
  } catch {
    return null;
  }
}

const FONT_FILES: [family: string, file: string, desc: FontFaceDescriptors][] = [
  [FONTS.trajan, "Trajan Pro Bold.ttf", { weight: "700" }],
  [FONTS.times, "times.ttf", { weight: "400", style: "normal" }],
  [FONTS.times, "timesbd.ttf", { weight: "700", style: "normal" }],
  [FONTS.times, "timesi.ttf", { weight: "400", style: "italic" }],
  [FONTS.times, "timesbi.ttf", { weight: "700", style: "italic" }],
  [FONTS.minion, "MinionStd-Black.otf", { weight: "900" }],
];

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
