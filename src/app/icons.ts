// Turns the user's picture into a set icon: margins trimmed, white paper made clear, a sensible size.

/** Longest side of the stored icon; it is printed about 80 px high. */
const SIDE = 400;

/** Reads any picture the browser can show, SVG drawings included (those have no size of their own). */
async function read(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } catch {
    throw new Error("That isn't an image this browser can open.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * White becomes clear and the ink keeps its color, as if printed on the card. Pictures that already
 * have clear parts are left as they are.
 */
export function clearPaper(px: Uint8ClampedArray): void {
  for (let i = 3; i < px.length; i += 4) if (px[i]! < 250) return;
  for (let i = 0; i < px.length; i += 4) {
    const a = 1 - Math.min(px[i]!, px[i + 1]!, px[i + 2]!) / 255;
    for (let c = 0; c < 3; c++) px[i + c] = a ? (px[i + c]! - 255 * (1 - a)) / a : 0;
    px[i + 3] = a * 255;
  }
}

/** The part of the picture that shows anything. */
export function inkBounds(px: Uint8ClampedArray, w: number, h: number): { x: number; y: number; w: number; h: number } | null {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (px[(y * w + x) * 4 + 3]! < 24) continue;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

export async function makeIcon(file: Blob): Promise<Blob> {
  const img = await read(file);
  const [nw, nh] = [img.naturalWidth || SIDE, img.naturalHeight || SIDE];
  const vector = file.type === "image/svg+xml";
  const k = (vector ? 2 * SIDE : Math.min(Math.max(nw, nh), 2 * SIDE)) / Math.max(nw, nh);
  const [w, h] = [Math.max(1, Math.round(nw * k)), Math.max(1, Math.round(nh * k))];
  const full = new OffscreenCanvas(w, h);
  const ctx = full.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h);
  clearPaper(data.data);
  const b = inkBounds(data.data, w, h);
  if (!b) throw new Error("That picture is empty.");
  ctx.putImageData(data, 0, 0);
  const s = Math.min(1, SIDE / Math.max(b.w, b.h));
  const out = new OffscreenCanvas(Math.max(1, Math.round(b.w * s)), Math.max(1, Math.round(b.h * s)));
  const o = out.getContext("2d")!;
  o.imageSmoothingQuality = "high";
  o.drawImage(full, b.x, b.y, b.w, b.h, 0, 0, out.width, out.height);
  return out.convertToBlob({ type: "image/png" });
}
