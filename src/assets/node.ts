// Node loader for the frame assets (scripts and tests). The browser loader is src/assets/browser.ts.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PNG } from "pngjs";
import { fieldPaths, type FrameAssets, type FrameSpec, type SmallImage } from "../render/frame";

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

export function loadFrameAssets(dir: string): FrameAssets {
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
  };
}
