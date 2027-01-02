// Turns the user's picture into a set icon or a symbol: margins trimmed, white paper made clear, a sensible size.

/** Longest side of the stored icon; it is printed about 80 px high. */
const SIDE = 400;
/** What counts as ink (opacity, of 255): paper that became clear leaves faint specks; in a picture with clear parts of its own, what is faint is the edge of a soft shadow. */
const PAPER = 24, SOFT = 2;

/** An SVG drawing with its size written out. Many only have a `viewBox`, and browsers disagree on how large those
 *  are: Firefox draws them half as wide as they should be. */
async function withSize(file: Blob): Promise<Blob> {
  const doc = new DOMParser().parseFromString(await file.text(), "image/svg+xml"), root = doc.documentElement;
  const [, , w = 0, h = 0] = (root.getAttribute("viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
  if (root.localName !== "svg" || !(w > 0 && h > 0)) return file;
  const k = (2 * SIDE) / Math.max(w, h);
  root.setAttribute("width", String(w * k));
  root.setAttribute("height", String(h * k));
  return new Blob([new XMLSerializer().serializeToString(doc)], { type: file.type });
}

const isSvg = (file: Blob) => file.type === "image/svg+xml";

/** Reads any picture the browser can show, SVG drawings included. */
async function read(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(isSvg(file) ? await withSize(file) : file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } catch {
    throw new Error("This browser can't open that file as an image.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Whether a picture has clear parts of its own, so that it isn't on paper. */
export function hasClear(px: Uint8ClampedArray): boolean {
  for (let i = 3; i < px.length; i += 4) if (px[i]! < 250) return true;
  return false;
}

/**
 * White becomes clear and the ink keeps its color, as if printed on the card. Pictures that already
 * have clear parts are left as they are.
 */
export function clearPaper(px: Uint8ClampedArray): void {
  if (hasClear(px)) return;
  for (let i = 0; i < px.length; i += 4) {
    const a = 1 - Math.min(px[i]!, px[i + 1]!, px[i + 2]!) / 255;
    for (let c = 0; c < 3; c++) px[i + c] = a ? (px[i + c]! - 255 * (1 - a)) / a : 0;
    px[i + 3] = a * 255;
  }
}

/** White paper around a drawing becomes clear, white inside it stays: for symbols in several colors, such as a coin
 *  with a light rim. Pictures that already have clear parts are left as they are. */
export function clearAround(px: Uint8ClampedArray, w: number, h: number): void {
  if (hasClear(px)) return;
  const white = (i: number) => Math.min(px[i * 4]!, px[i * 4 + 1]!, px[i * 4 + 2]!);
  const out = new Uint8Array(w * h), todo: number[] = [];
  const reach = (i: number) => {
    if (out[i] || white(i) < 245) return;
    out[i] = 1;
    todo.push(i);
  };
  for (let x = 0; x < w; x++) reach(x), reach((h - 1) * w + x);
  for (let y = 0; y < h; y++) reach(y * w), reach(y * w + w - 1);
  const around = (i: number): number[] => [...(i % w ? [i - 1] : []), ...(i % w < w - 1 ? [i + 1] : []), ...(i >= w ? [i - w] : []), ...(i < w * (h - 1) ? [i + w] : [])];
  while (todo.length) for (const n of around(todo.pop()!)) reach(n);
  // the smoothed edge is part paper: as much of it goes as is white
  const edge = [...out.keys()].filter((i) => !out[i] && around(i).some((n) => out[n]));
  for (const i of edge) {
    const a = 1 - white(i) / 255;
    if (a > 0.9) continue;
    for (let c = 0; c < 3; c++) px[i * 4 + c] = a ? (px[i * 4 + c]! - 255 * (1 - a)) / a : 0;
    px[i * 4 + 3] = a * 255;
  }
  for (let i = 0; i < out.length; i++) if (out[i]) px[i * 4 + 3] = 0;
}

/** The part of the picture that shows anything: pixels at least as opaque as `least`. */
export function inkBounds(px: Uint8ClampedArray, w: number, h: number, least = PAPER): { x: number; y: number; w: number; h: number } | null {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (px[(y * w + x) * 4 + 3]! < least) continue;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** A drawing as a picture, for art and backs: on white, as large as a card needs. */
export async function makeFlat(file: Blob): Promise<Blob> {
  const img = await read(file), k = 2000 / Math.max(img.naturalWidth || SIDE, img.naturalHeight || SIDE);
  const c = new OffscreenCanvas(Math.max(1, Math.round((img.naturalWidth || SIDE) * k)), Math.max(1, Math.round((img.naturalHeight || SIDE) * k))), ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return c.convertToBlob({ type: "image/jpeg", quality: 0.92 });
}

/** `symbol`: for the text, in its own colors, instead of a set icon. */
export async function makeIcon(file: Blob, symbol = false): Promise<Blob> {
  const img = await read(file);
  const [nw, nh] = [img.naturalWidth || SIDE, img.naturalHeight || SIDE];
  const k = (isSvg(file) ? 2 * SIDE : Math.min(Math.max(nw, nh), 2 * SIDE)) / Math.max(nw, nh);
  const [w, h] = [Math.max(1, Math.round(nw * k)), Math.max(1, Math.round(nh * k))];
  const full = new OffscreenCanvas(w, h);
  const ctx = full.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h);
  const least = hasClear(data.data) ? SOFT : PAPER;
  if (symbol) clearAround(data.data, w, h);
  else clearPaper(data.data);
  const b = inkBounds(data.data, w, h, least);
  if (!b) throw new Error("That picture is empty.");
  ctx.putImageData(data, 0, 0);
  const s = Math.min(1, SIDE / Math.max(b.w, b.h));
  const out = new OffscreenCanvas(Math.max(1, Math.round(b.w * s)), Math.max(1, Math.round(b.h * s)));
  const o = out.getContext("2d")!;
  o.imageSmoothingQuality = "high";
  o.drawImage(full, b.x, b.y, b.w, b.h, 0, 0, out.width, out.height);
  return out.convertToBlob({ type: "image/png" });
}
