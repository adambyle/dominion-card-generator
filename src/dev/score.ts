// How far a render is from its scan. Both are proof-size, lined up canvases.
//   text / title / types   0–100: share of ink with no ink within 3 px in the other picture
//   frame                  mean color distance (0–255) of 32 px cells outside the art, away from ink

export interface Scores {
  text: number;
  title: number;
  types: number;
  frame: number;
}

type Box = [x0: number, y0: number, x1: number, y1: number];
interface Areas { text: Box; title: Box; types: Box; art: Box }
const PORTRAIT: Areas = { text: [110, 1120, 1150, 1690], title: [190, 80, 1070, 190], types: [240, 1800, 1110, 1900], art: [50, 195, 1210, 1072] };
const PORTRAIT_HEIRLOOM: Areas = { ...PORTRAIT, text: [110, 1120, 1150, 1786] };
const LANDSCAPE: Areas = { text: [120, 900, 1780, 1180], title: [610, 50, 1410, 128], types: [1690, 60, 1945, 320], art: [70, 140, 1950, 885] };

/** Is the text darker than its background? (Night scans vary from black to slate blue.) */
export function darkInk(hist: ArrayLike<number>, med: number): boolean {
  let lo = 0, hi = 0;
  for (let v = 0; v < 256; v++) {
    if (v < med * 0.45) lo += hist[v]!;
    else if (v > med + 80) hi += hist[v]!;
  }
  return med > 125 || lo > hi;
}

const TRAIT: Areas = { ...LANDSCAPE, title: [52, 270, 118, 1025], types: LANDSCAPE.title };

type Within = (x: number, y: number) => boolean;
/** The corner ribbon without the art and metalwork beside it (dark art would pass for lettering). */
const onRibbon: Within = (x, y) => Math.abs(x - y - 1662) < 62;

/** Half-resolution ink: pixels far from the area's typical brightness; `within` narrows the area. */
function ink(img: ImageData, [x0, y0, x1, y1]: Box, within?: Within): { m: Uint8Array; w: number; h: number; n: number } {
  const w = (x1 - x0) >> 1, h = (y1 - y0) >> 1;
  const lum = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);
  const hist = new Uint32Array(256);
  let area = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (within && !within(x0 + 2 * x, y0 + 2 * y)) { out[y * w + x] = 1; continue; }
      area++;
      let s = 0;
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
        const i = ((y0 + 2 * y + dy) * img.width + x0 + 2 * x + dx) * 4;
        s += img.data[i]! * 0.3 + img.data[i + 1]! * 0.59 + img.data[i + 2]! * 0.11;
      }
      hist[(lum[y * w + x] = Math.round(s / 4))]!++;
    }
  }
  let med = 0;
  for (let c = 0; c < area / 2; ) c += hist[med++]!;
  const m = new Uint8Array(w * h);
  let n = 0;
  // ink is black on paint, white on Night's black
  const dark = darkInk(hist, med);
  for (let i = 0; i < m.length; i++) if (!out[i] && (dark ? lum[i]! < med * 0.45 : lum[i]! > med + 80)) { m[i] = 1; n++; }
  return { m, w, h, n };
}

function grow(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const a = new Uint8Array(m.length), b = new Uint8Array(m.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (m[y * w + x]) for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) a[y * w + k] = 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (a[y * w + x]) for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) b[k * w + x] = 1;
  return b;
}

function mismatch(a: ImageData, b: ImageData, box: Box, within?: Within): number {
  const A = ink(a, box, within), B = ink(b, box, within);
  if (A.n + B.n < 40) return 0;
  const ga = grow(A.m, A.w, A.h, 1), gb = grow(B.m, B.w, B.h, 1);
  let miss = 0;
  for (let i = 0; i < A.m.length; i++) miss += (A.m[i]! && !gb[i]! ? 1 : 0) + (B.m[i]! && !ga[i]! ? 1 : 0);
  return (100 * miss) / (A.n + B.n);
}

/** The text-box part of `score` alone. */
export function textScore(ours: ImageData, scan: ImageData, heirloom: boolean): number {
  return mismatch(ours, scan, ours.width > ours.height ? LANDSCAPE.text : (heirloom ? PORTRAIT_HEIRLOOM : PORTRAIT).text);
}

/** `trait`: Traits print the type on the title plate and the name on the side panels. */
export function score(ours: ImageData, scan: ImageData, heirloom: boolean, trait = false): Scores {
  const land = ours.width > ours.height;
  const R = trait ? TRAIT : land ? LANDSCAPE : heirloom ? PORTRAIT_HEIRLOOM : PORTRAIT;
  const C = 32;
  let sum = 0, n = 0;
  const inside = (x: number, y: number, b: Box) => x + C > b[0] && x < b[2] && y + C > b[1] && y < b[3];
  for (let y = 64; y + C <= ours.height - (land ? 110 : 160); y += C) {
    for (let x = 64; x + C <= ours.width - 64; x += C) {
      if (inside(x, y, R.art)) continue;
      const mean = [0, 0, 0, 0, 0, 0];
      let dark = false;
      for (let j = 1; j < C; j += 3) for (let i = 1; i < C; i += 3) {
        const k = ((y + j) * ours.width + x + i) * 4;
        for (let c = 0; c < 3; c++) { mean[c]! += ours.data[k + c]!; mean[c + 3]! += scan.data[k + c]!; }
        // ink in only one picture would count as a color difference
        if (Math.abs(ours.data[k + 1]! - scan.data[k + 1]!) > 90) dark = true;
      }
      if (dark) continue;
      const m = 121;
      sum += Math.hypot(mean[0]! - mean[3]!, mean[1]! - mean[4]!, mean[2]! - mean[5]!) / m / Math.sqrt(3);
      n++;
    }
  }
  return {
    text: mismatch(ours, scan, R.text),
    title: mismatch(ours, scan, R.title),
    types: mismatch(ours, scan, R.types, R === LANDSCAPE ? onRibbon : undefined),
    frame: n ? sum / n : 0,
  };
}
