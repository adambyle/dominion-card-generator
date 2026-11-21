// Browser loaders: frame assets as pixel arrays, images as bitmaps, fonts via the FontFace API.
import { FONTS } from "../render/fonts";
import { fieldPaths, type FrameAssets, type FrameSpec, type SmallImage } from "../render/frame";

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

/** Symbol images for costs and the text box. */
export async function loadSymbols() {
  const [coin, vp, debt, potion] = await Promise.all(
    ["coin", "vp", "debt", "potion"].map((n) => loadBitmap(`${ASSET_BASE}/symbols/${n}.png`)),
  );
  return { coin: coin!, vp: vp!, debt: debt!, potion: potion! };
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
  };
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
