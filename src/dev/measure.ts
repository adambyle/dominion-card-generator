// Dev-only measurement helpers for comparing renders with scans (the start of the reproduction
// harness). Text is found by differencing against a render of the same card without that text,
// so frame texture never counts as ink.
import { renderCard, type CardDoc, type Resources } from "../render/card";
import { CARD_H, CARD_W } from "../render/frame";

/** [top, bottom, left, right] of one horizontal band of ink. */
export type Band = [number, number, number, number];

function ctx2d(): CanvasRenderingContext2D {
  const c = document.createElement("canvas");
  c.width = CARD_W;
  c.height = CARD_H;
  return c.getContext("2d", { willReadFrequently: true })!;
}

/** Rows with ≥ 3 ink pixels, grouped into bands (gaps ≤ 2 rows are bridged, bands < 5 rows dropped). */
function inkBands(img: Uint8ClampedArray, base: Uint8ClampedArray, area: [number, number, number, number]): Band[] {
  const [x0, y0, x1, y1] = area;
  const out: Band[] = [];
  let cur: Band | null = null;
  let gap = 0;
  for (let y = y0; y < y1; y++) {
    let n = 0, lo = Infinity, hi = -1;
    for (let x = x0; x < x1; x++) {
      const i = (y * CARD_W + x) * 4;
      const d = Math.max(Math.abs(img[i]! - base[i]!), Math.abs(img[i + 1]! - base[i + 1]!), Math.abs(img[i + 2]! - base[i + 2]!));
      if (d > 90) { n++; lo = Math.min(lo, x); hi = Math.max(hi, x); }
    }
    if (n >= 3) {
      if (cur && gap <= 2) { cur[1] = y; cur[2] = Math.min(cur[2], lo); cur[3] = Math.max(cur[3], hi); }
      else { cur = [y, y, lo, hi]; out.push(cur); }
      gap = 0;
    } else gap++;
  }
  // drop scan noise: specks in the box corners, and the box's top/bottom edge, which differ
  // between printings (full-width bands near the top or bottom)
  return out.filter((b) => {
    const w = b[3] - b[2];
    if (b[1] - b[0] < 4 || w < 30) return false;
    if (w > 1050 && (b[0] < 1175 || b[1] > 1735)) return false;
    return true;
  });
}

export interface TextComparison {
  ours: Band[];
  real: Band[];
  scale: number;
  squeeze: number;
  /** Mean |Δ| of band tops and bottoms when both have the same number of bands, else null. */
  meanDy: number | null;
}

/** Text-box ink bands of our render vs. the scan. */
export async function compareText(doc: CardDoc, res: Resources, scan: CanvasImageSource): Promise<TextComparison> {
  const a = ctx2d(), b = ctx2d(), s = ctx2d();
  const lay = await renderCard(a, doc, res);
  await renderCard(b, { ...doc, text: "" }, res);
  s.drawImage(scan, 0, 0, CARD_W, CARD_H);
  const area: [number, number, number, number] = [95, 1095, 1165, 1762];
  const get = (c: CanvasRenderingContext2D) => c.getImageData(0, 0, CARD_W, CARD_H).data;
  const base = get(b);
  const ours = inkBands(get(a), base, area);
  const real = inkBands(get(s), base, area);
  let meanDy: number | null = null;
  if (ours.length === real.length && ours.length) {
    meanDy = ours.reduce((t, o, i) => t + Math.abs(o[0] - real[i]![0]) + Math.abs(o[1] - real[i]![1]), 0) / (2 * ours.length);
  }
  return { ours, real, scale: lay.text.layout?.scale ?? 1, squeeze: lay.text.layout?.squeeze ?? 0, meanDy };
}

export function formatComparison(name: string, c: TextComparison): string {
  const f = (bs: Band[]) => bs.map((b) => `${b[0]}-${b[1]}[${b[2]}-${b[3]}]`).join(" ");
  const head = `${name}: scale ${c.scale.toFixed(2)} squeeze ${c.squeeze.toFixed(1)} meanDy ${c.meanDy?.toFixed(1) ?? "n/a"}`;
  return `${head}\n  ours ${f(c.ours)}\n  real ${f(c.real)}`;
}
