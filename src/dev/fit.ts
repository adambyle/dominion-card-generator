// Dev-only: reads a card's text sizes and line breaks off its scan. The wording is known (card
// data), so only the layout is unknown: find the scan's text lines and their widths, then the body
// size and the breaks whose word widths match them best.

import type { EditorDoc } from "../editor/model";
import { toBlock } from "../editor/model";
import { DEFAULT_TEXT_STYLE, words, type Measurer, type TextBoxStyle } from "../text/layout";
import { isVanilla, type Run } from "../text/markup";
import { darkInk } from "./score";

export interface Fit {
  /** Body and "+1 Card" line sizes (px). */
  body?: number;
  vanilla?: number;
  /** Line pitch of the body text (em), when a paragraph has two or more lines. */
  pitch?: number;
  /** Per element: content indices of the spaces where the card starts a new line. */
  breaks: number[][];
  /** Extra space above each element (px). */
  mt?: number[];
  /** Per element: the scan's baselines. */
  base: number[][];
  rules: number[];
  /** Mean width error per line (px). */
  err: number;
}

export interface TextBand { x0: number; x1: number; baseline: number }
type Box = [x0: number, y0: number, x1: number, y1: number];

/** Not text: the metal corners of portrait boxes, landscape set icons. */
export const SKIP_PORTRAIT: Box[] = [[0, 0, 192, 1192], [1068, 0, 1260, 1192]];
export const SKIP_LANDSCAPE: Box[] = [[1790, 1060, 2016, 1260]];
/** Menagerie prints the set icon in the top corner of its landscapes. */
export const SKIP_LANDSCAPE_TOP: Box[] = [[1815, 895, 2016, 1000]];

/** Text lines (by baseline) and divider rows of a scan's text box. */
export function scanLines(img: ImageData, [x0, y0, x1, y1]: Box, skip: readonly Box[] = []): { lines: TextBand[]; rules: number[] } {
  const w = x1 - x0, h = y1 - y0;
  const lum = new Uint8Array(w * h);
  const gold = new Uint8Array(w * h);
  const hist = new Uint32Array(256);
  let warm = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = ((y0 + y) * img.width + x0 + x) * 4;
    const r = img.data[i]!, g = img.data[i + 1]!, b = img.data[i + 2]!;
    hist[(lum[y * w + x] = Math.round(r * 0.3 + g * 0.59 + b * 0.11))]!++;
    if (r - b > 90 && r > 140) { gold[y * w + x] = 1; warm++; }
  }
  let med = 0;
  for (let c = 0; c < (w * h) / 2; ) c += hist[med++]!;
  const useGold = warm < 0.05 * w * h; // not on yellow / orange boxes
  const dark = darkInk(hist, med);
  const ink = new Uint8Array(w * h);
  for (let i = 0; i < ink.length; i++) if (dark ? lum[i]! < med * 0.5 : lum[i]! > med + 90) ink[i] = 1;
  for (const [a, b, c, d] of skip) for (let y = Math.max(0, b - y0); y < Math.min(h, d - y0); y++) for (let x = Math.max(0, a - x0); x < Math.min(w, c - x0); x++) ink[y * w + x] = gold[y * w + x] = 0;

  // dividers: one long unbroken run
  const rules: number[] = [];
  for (let y = 0; y < h; y++) {
    let run = 0, best = 0;
    for (let x = 0; x < w; x++) best = Math.max(best, (run = ink[y * w + x] ? run + 1 : 0));
    if (best < 450) continue;
    if (!rules.length || y0 + y - rules[rules.length - 1]! > 14) rules.push(y0 + y);
    ink.fill(0, Math.max(0, y - 3) * w, Math.min(h, y + 4) * w);
  }

  const P = new Float32Array(h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) P[y]! += ink[y * w + x]!;
  const mean = (a: number, b: number) => {
    let s = 0;
    for (let y = a; y < b; y++) s += P[Math.max(0, Math.min(h - 1, y))]!;
    return s / (b - a);
  };
  // a baseline is where dense rows (x-height) end
  const D = Array.from({ length: h }, (_, y) => mean(y - 9, y) - mean(y + 1, y + 10));
  const lines: TextBand[] = [];
  for (let y = 20; y < h - 2; y++) {
    if (D[y]! < 9) continue;
    let top = true;
    for (let k = Math.max(0, y - 34); k <= Math.min(h - 1, y + 34) && top; k++) if (D[k]! > D[y]! || (D[k] === D[y] && k < y)) top = false;
    if (!top) continue;
    let lo = -1, hi = -1;
    for (let x = 0; x < w; x++) {
      let n = 0;
      for (let k = Math.max(0, y - 27); k < y; k++) n += ink[k * w + x]! || (useGold ? gold[k * w + x]! : 0);
      if (n >= 3) { if (lo < 0) lo = x; hi = x; }
    }
    if (hi - lo > 40) lines.push({ x0: x0 + lo, x1: x0 + hi + 1, baseline: y0 + y });
  }
  return { lines, rules };
}

interface Tok { w: number; space: number; src: number }
/** `part`: how many dividers come before it. */
interface Seg { el: number; part: number; vanilla: boolean; toks: Tok[] }

/** The text as unbreakable runs of words, in px at a text size (symbols shrink less than words). */
function segments(doc: EditorDoc, m: Measurer, size: number, st: TextBoxStyle): Seg[] {
  const out: Seg[] = [];
  let part = 0;
  doc.elements.forEach((el, i) => {
    const b = toBlock(el);
    if (el.kind === "rule") part++;
    if (b.kind !== "para") return;
    const add = (runs: Run[]) => {
      const ws = words(runs, size, b.vanilla, st, m);
      if (ws.length) out.push({ el: i, part, vanilla: b.vanilla && isVanilla(runs), toks: ws.map((w) => ({ w: w.w, space: w.space, src: w.atoms[0]!.src ?? 0 })) });
    };
    let cur: Run[] = [];
    for (const r of b.runs) {
      if (r.kind === "break") { add(cur); cur = []; } else cur.push(r);
    }
    add(cur);
  });
  return out;
}

const SKIP = 45; // px: a scan "line" that is not text (parts of a big coin)

export function fitText(doc: EditorDoc, scan: ImageData, box: Box, m: Measurer, skip: readonly Box[] = [], st: TextBoxStyle = DEFAULT_TEXT_STYLE): Fit | null {
  let segs = segments(doc, m, 82, st);
  const { lines, rules } = scanLines(scan, box, skip);
  if (!segs.length || !lines.length) return null;
  const L = lines.map((l) => l.x1 - l.x0);
  // text stays on its side of the dividers, when the scan shows as many as the card has
  const byPart = rules.length === doc.elements.filter((e) => e.kind === "rule").length;
  const part = lines.map((l) => rules.filter((y) => y < l.baseline).length);
  type Step = { seg: number; i: number; j: number; line: number };
  let best: { cost: number; size: number; steps: Step[] } | null = null;
  // every 2 px first, then every half px around the best
  // (nothing is printed smaller than Black Market's 53 px; allowing it finds nonsense matches)
  const sizes = Array.from({ length: 24 }, (_, i) => 52 + 2 * i);
  const coarse = sizes.length;
  for (let q = 0; q < sizes.length; q++) {
    const size = sizes[q]!;
    segs = segments(doc, m, size, st);
    // dp over (segments done, words of this segment done) × scan lines used
    const starts = segs.map((_, s) => segs.slice(0, s).reduce((t, x) => t + x.toks.length, 0));
    const N = starts[starts.length - 1]! + segs[segs.length - 1]!.toks.length;
    const cost = Array.from({ length: lines.length + 1 }, () => new Float64Array(N + 1).fill(Infinity));
    const from: (Step | null)[][] = cost.map(() => new Array<Step | null>(N + 1).fill(null));
    cost[0]![0] = 0;
    for (let l = 0; l < lines.length; l++) {
      for (let p = 0; p <= N; p++) {
        const c = cost[l]![p]!;
        if (c === Infinity) continue;
        if (c + SKIP < cost[l + 1]![p]!) { cost[l + 1]![p] = c + SKIP; from[l + 1]![p] = null; }
        if (p === N) continue;
        let s = starts.length - 1;
        while (starts[s]! > p) s--;
        const seg = segs[s]!, i = p - starts[s]!;
        if (byPart && seg.part !== part[l]) continue;
        let w = 0;
        for (let j = i; j < seg.toks.length; j++) {
          w += seg.toks[j]!.w;
          const last = j === seg.toks.length - 1;
          let e: number;
          if (seg.vanilla) {
            // these lines have their own size
            const r = L[l]! / w;
            e = last ? 100 * Math.max(0, 0.62 - r, r - 1.02) + 2 : Infinity;
          } else e = Math.abs(w - 0.03 * size - L[l]!);
          if (e < 60 && c + e < cost[l + 1]![p + j - i + 1]!) {
            cost[l + 1]![p + j - i + 1] = c + e;
            from[l + 1]![p + j - i + 1] = { seg: s, i, j, line: l };
          }
          w += seg.toks[j]!.space;
          if (!seg.vanilla && w > L[l]! + 90) break;
        }
      }
    }
    const total = cost[lines.length]![N]!;
    if (total < (best?.cost ?? Infinity)) {
      const steps: Step[] = [];
      let p = N;
      for (let l = lines.length; l > 0; l--) {
        const f = from[l]![p];
        if (!f) continue;
        steps.unshift(f);
        p -= f.j - f.i + 1;
      }
      best = { cost: total, size, steps };
    }
    if (q === coarse - 1 && best) for (const d of [-1.5, -1, -0.5, 0.5, 1, 1.5]) sizes.push(best.size + d);
  }
  if (!best) return null;
  segs = segments(doc, m, best.size, st);
  const em = best.size;
  const width = (s: Step) => segs[s.seg]!.toks.slice(s.i, s.j + 1).reduce((t, x, n, a) => t + x.w + (n < a.length - 1 ? x.space : 0), 0) / em; // em
  const body = best.steps.filter((s) => !segs[s.seg]!.vanilla), lead = best.steps.filter((s) => segs[s.seg]!.vanilla);
  const lsq = (ss: Step[]) => ss.reduce((t, s) => t + L[s.line]! * (width(s) - 0.03), 0) / ss.reduce((t, s) => t + (width(s) - 0.03) ** 2, 0);
  const fit: Fit = { breaks: doc.elements.map(() => []), base: doc.elements.map(() => []), rules, err: 0 };
  for (const s of best.steps) fit.base[segs[s.seg]!.el]!.push(lines[s.line]!.baseline);
  if (body.length) {
    fit.body = lsq(body);
    fit.err = body.reduce((t, s) => t + Math.abs(width(s) * fit.body! - 0.03 * fit.body! - L[s.line]!), 0) / body.length;
  }
  if (lead.length) fit.vanilla = lsq(lead);
  for (const s of best.steps) if (s.i > 0) fit.breaks[segs[s.seg]!.el]!.push(segs[s.seg]!.toks[s.i]!.src);
  const pitches: number[] = [];
  body.forEach((s, n) => {
    const q = body[n - 1];
    if (q && q.seg === s.seg && q.line === s.line - 1) pitches.push((lines[s.line]!.baseline - lines[q.line]!.baseline) / fit.body!);
  });
  if (pitches.length) fit.pitch = pitches.sort((a, b) => a - b)[pitches.length >> 1];
  // a wrong match shows as large errors or as unused lines without a big value to explain them
  const skipped = lines.length - best.steps.length;
  const big = doc.elements.filter((e) => e.kind === "value").length;
  // (a big shield alone can look like five lines)
  if (fit.err > 14 || skipped > (byPart ? 6 : 3) * big + 1 || (fit.body !== undefined && fit.body < 52)) return null;
  return fit;
}
