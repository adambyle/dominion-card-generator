// Node loader for the frame assets (scripts and tests). The browser loader is src/assets/browser.ts.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PNG } from "pngjs";
import { fieldPaths, type FrameAssets, type FrameSpec, type SmallImage } from "../render/frame";
import type { BannerAssets, BannerTuning } from "../render/banner";
import type { ColorName } from "../render/colors";

export interface DecodedPng {
  width: number;
  height: number;
  /** RGBA, 4 bytes per pixel */
  data: Uint8Array;
}

export function readPng(path: string): DecodedPng {
  const png = PNG.sync.read(readFileSync(path));
  return { width: png.width, height: png.height, data: new Uint8Array(png.data) };
}

export function writePng(path: string, width: number, height: number, rgba: ArrayLike<number>): void {
  const png = new PNG({ width, height });
  png.data.set(rgba as ArrayLike<number>);
  writeFileSync(path, PNG.sync.write(png));
}

function channel(png: DecodedPng, c: number): Uint8Array {
  const out = new Uint8Array(png.width * png.height);
  for (let i = 0; i < out.length; i++) out[i] = png.data[i * 4 + c]!;
  return out;
}

function rgb(png: DecodedPng): SmallImage {
  const out = new Uint8Array(png.width * png.height * 3);
  for (let i = 0; i < png.width * png.height; i++) {
    out[i * 3] = png.data[i * 4]!;
    out[i * 3 + 1] = png.data[i * 4 + 1]!;
    out[i * 3 + 2] = png.data[i * 4 + 2]!;
  }
  return { width: png.width, height: png.height, rgb: out };
}

/** Bottom-banner tuning, masks and textures; undefined when absent (or when `skip`). */
export function loadBannerAssets(dir: string): BannerAssets | undefined {
  const t = join(dir, "tuning.json");
  if (!existsSync(t)) return undefined;
  const tuning = JSON.parse(readFileSync(t, "utf8")) as BannerTuning;
  tuning.mask ??= { grow: 0, feather: 0 };
  const masks: BannerAssets["masks"] = {};
  const textures: BannerAssets["textures"] = {};
  for (const c of Object.keys(tuning.colors) as ColorName[]) {
    const m = join(dir, `mask_${c}.png`);
    if (existsSync(m)) masks[c] = channel(readPng(m), 0);
    const x = join(dir, `texture_${c}.png`);
    if (tuning.colors[c]!.texture === "own" && existsSync(x)) textures[c] = channel(readPng(x), 0);
  }
  return { tuning, masks, textures };
}

export function loadFrameAssets(dir: string, opts: { banner?: boolean } = {}): FrameAssets {
  const spec = JSON.parse(readFileSync(join(dir, "colors.json"), "utf8")) as FrameSpec;
  // pngjs expands grayscale to RGBA, so take channel 0 for the label/mask images
  const fields: Record<string, SmallImage> = {};
  for (const p of fieldPaths(spec)) fields[p] = rgb(readPng(join(dir, p)));
  return {
    spec,
    texture: readPng(join(dir, "frame_action.png")).data,
    regions: channel(readPng(join(dir, "regions.png")), 0),
    split: channel(readPng(join(dir, "split.png")), 0),
    fields,
    banner: opts.banner === false ? undefined : loadBannerAssets(join(dir, "banner")),
  };
}
