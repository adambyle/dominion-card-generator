// Measures the symbols of a card's text box on its scan and on our render with the same detector, so
// its bias cancels out: size, height above the baseline, gaps to the words around, and the numeral's
// size and place inside the symbol. Used from the dashboard's console (see measureSymbols).

import type { RenderInfo } from "../render/info";

export interface Found {
  cx: number; cy: number; w: number; h: number;
  /** Numeral ink: center relative to the symbol's, and size (px). */
  num?: { dx: number; dy: number; w: number; h: number };
  /** Baseline of the words beside it (inline), or the center of the "+" (lone lines). */
  base?: number; plus?: number;
  /** Clear space to the ink on the left / right. */
  left?: number; right?: number;
}
export interface Measured { sym: string; value: string; kind: "big" | "lone" | "inline"; signed: boolean; prev: string; next: string; size: number; h: number; rise: number; scan: Found; ours: Found }

type Px = ImageData;
const at = (p: Px, x: number, y: number) => (y * p.width + x) * 4;

const COLOR: Record<string, (r: number, g: number, b: number) => boolean> = {
  coin: (r, g, b) => r > 100 && r - b > 62 && g - b > 28,
  debt: (r, g, b) => r > 90 && r - b > 45 && r - g > 25,
  vp: (r, g, b) => r > 100 && r - g > 45 && r - b > 25 && b - g > -12,
  potion: (r, g, b) => b > 90 && b - r > 50,
  sun: (r, g, b) => r > 170 && b < 110 && r - b > 90,
};

/** Connected runs of a mask; returns bounding boxes with their pixel counts. */
function blobs(m: Uint8Array, w: number, h: number) {
  const seen = new Uint8Array(m.length), out: { x0: number; y0: number; x1: number; y1: number; n: number }[] = [];
  const stack: number[] = [];
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || seen[s]) continue;
    const b = { x0: w, y0: h, x1: 0, y1: 0, n: 0 };
    stack.push(s); seen[s] = 1;
    while (stack.length) {
      const i = stack.pop()!, x = i % w, y = (i - x) / w;
      b.n++; b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y);
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1])
        if (j >= 0 && m[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
    }
    out.push(b);
  }
  return out;
}

export function locate(p: Px, sym: string, cx: number, cy: number, h: number, white: boolean, slack = 70): Found | null {
  const test = COLOR[sym]!;
  const x0 = Math.max(0, Math.round(cx - h * 0.62 - slack)), y0 = Math.max(0, Math.round(cy - h * 0.62 - slack * 0.6));
  const x1 = Math.min(p.width, Math.round(cx + h * 0.62 + slack)), y1 = Math.min(p.height, Math.round(cy + h * 0.62 + slack * 0.6));
  const w = x1 - x0, hh = y1 - y0, m = new Uint8Array(w * hh), d = p.data;
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
    const i = at(p, x0 + x, y0 + y);
    if (test(d[i]!, d[i + 1]!, d[i + 2]!)) m[y * w + x] = 1;
  }
  let pieces: ReturnType<typeof blobs> | null = null;
  if (sym === "vp" || sym === "potion") { // stripes and highlights split these: join pieces that are close
    const r = Math.max(2, Math.round(h * 0.06)), pass = (src: Uint8Array, dx: number, dy: number) => {
      const out = new Uint8Array(src.length);
      for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) if (src[y * w + x]) for (let k = -r; k <= r; k++) {
        const X = x + dx * k, Y = y + dy * k;
        if (X >= 0 && Y >= 0 && X < w && Y < hh) out[Y * w + X] = 1;
      }
      return out;
    };
    pieces = blobs(pass(pass(m, 1, 0), 0, 1), w, hh).map((b) => ({ ...b, x0: Math.min(w - 1, b.x0 + r), x1: Math.max(0, b.x1 - r), y0: Math.min(hh - 1, b.y0 + r), y1: Math.max(0, b.y1 - r) }));
  }
  const aspect = sym === "vp" ? 0.45 : sym === "potion" ? 0.62 : sym === "debt" ? 1.16 : 1;
  const own = (pieces ?? blobs(m, w, hh)).filter((b) => {
    const bw = b.x1 - b.x0 + 1, bh = b.y1 - b.y0 + 1;
    return bh > h * 0.6 && bh < h * 1.5 && Math.abs(bw / bh / aspect - 1) < (sym === "vp" || sym === "potion" ? 0.35 : 0.22);
  }).sort((a, b) => Math.hypot(a.x0 + a.x1 - 2 * (cx - x0), a.y0 + a.y1 - 2 * (cy - y0)) - Math.hypot(b.x0 + b.x1 - 2 * (cx - x0), b.y0 + b.y1 - 2 * (cy - y0)))[0];
  if (!own) return null;
  const f: Found = { cx: x0 + (own.x0 + own.x1 + 1) / 2, cy: y0 + (own.y0 + own.y1 + 1) / 2, w: own.x1 - own.x0 + 1, h: own.y1 - own.y0 + 1 };

  if (sym === "coin" || sym === "debt") {
    // numeral: the big dark (coin) or white (debt) pieces near the middle
    const r = f.h * 0.4, nx = Math.round(f.cx - r), ny = Math.round(f.cy - r), n = Math.round(2 * r), k = new Uint8Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      if (Math.hypot(x - r, y - r) > r) continue;
      const i = at(p, nx + x, ny + y), lum = 0.3 * d[i]! + 0.59 * d[i + 1]! + 0.11 * d[i + 2]!;
      k[y * n + x] = (sym === "debt" ? Math.min(d[i]!, d[i + 1]!, d[i + 2]!) > 165 : lum < 62) ? 1 : 0;
    }
    const bs = blobs(k, n, n).filter((b) => b.n > 0.012 * f.h * f.h && b.y1 - b.y0 > 0.3 * f.h);
    if (bs.length) {
      const a = Math.min(...bs.map((b) => b.x0)), c = Math.max(...bs.map((b) => b.x1)) + 1, t = Math.min(...bs.map((b) => b.y0)), e = Math.max(...bs.map((b) => b.y1)) + 1;
      f.num = { dx: nx + (a + c) / 2 - f.cx, dy: ny + (t + e) / 2 - f.cy, w: c - a, h: e - t };
    }
  }

  // words around it
  const ink = (x: number, y: number) => {
    const i = at(p, x, y);
    return white ? Math.min(d[i]!, d[i + 1]!, d[i + 2]!) > 165 : Math.max(d[i]!, d[i + 1]!, d[i + 2]!) < 85;
  };
  const sx0 = Math.round(f.cx - (sym === "vp" ? f.w * 0.5 : f.w / 2)), sx1 = Math.round(sym === "vp" ? f.cx + f.w * 1.65 : f.cx + f.w / 2);
  const top = Math.round(f.cy - f.h * 0.35), bot = Math.round(f.cy + f.h * 0.35);
  const column = (x: number) => { let c = 0; for (let y = top; y < bot; y++) if (ink(x, y)) c++; return c; };
  const lim = Math.round(f.h * 1.2);
  const edge = sym === "vp" ? 12 : 6;
  for (let g = edge; g < lim && sx0 - g > 60; g++) if (column(sx0 - g) >= 3) { f.left = g; break; }
  for (let g = edge; g < lim && sx1 + g < p.width - 70; g++) if (column(sx1 + g) >= 3) { f.right = g; break; }
  // baseline: the sharpest drop of ink from one row to the next
  const rows: number[] = [], ya = Math.round(f.cy - f.h * 0.2), yb = Math.round(f.cy + f.h * 0.75);
  for (let y = ya; y < yb; y++) {
    let c = 0;
    for (let x = Math.max(70, sx0 - 420); x < Math.min(p.width - 70, sx1 + 420); x++) if ((x < sx0 - 8 || x > sx1 + 8) && ink(x, y)) c++;
    rows.push(c);
  }
  let best = 12;
  for (let i = 1; i < rows.length - 2; i++) {
    const drop = rows[i - 1]! - rows[i + 1]!;
    if (drop > best) { best = drop; f.base = ya + i + 0.5; }
  }
  // the "+" just before it
  if (f.left !== undefined) {
    const px1 = sx0 - f.left + 1, px0 = px1 - Math.round(f.h * 0.62);
    let a = 1e9, b = -1;
    for (let y = Math.round(f.cy - f.h * 0.6); y < f.cy + f.h * 0.6; y++) for (let x = px0; x < px1; x++) if (ink(x, y)) { a = Math.min(a, y); b = Math.max(b, y); }
    if (b > a) f.plus = (a + b + 1) / 2;
  }
  return f;
}

/** The number in the cost coin / hexagon and in a Treasure's corners. */
export function measureCorners(ours: Px, scan: Px, info: RenderInfo): { value: string; sym: string; scan: Found; ours: Found }[] {
  const boxes = [info.cost, info.cornerLeft, info.cornerRight].flatMap((f) => f?.pieces ?? []);
  return boxes.flatMap((b) => {
    if (b.piece.sym !== "coin" && b.piece.sym !== "debt") return [];
    const at = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, b.y1 - b.y0] as const;
    const o = locate(ours, b.piece.sym, ...at, false, 12), s = locate(scan, b.piece.sym, ...at, false, 30);
    return o && s ? [{ value: b.piece.value, sym: b.piece.sym, scan: s, ours: o }] : [];
  });
}

export function measureSymbols(ours: Px, scan: Px, info: RenderInfo, white: boolean): Measured[] {
  const L = info.text!.layout;
  if (!L) return [];
  const st = L.style ?? info.text!.style;
  return L.items.flatMap((it) => {
    if (it.kind !== "sym") return [];
    const line = L.lines[it.line!]!, texts = L.items.filter((o) => o.kind === "text" && o.line === it.line);
    const lone = texts.every((o) => o.kind === "text" && /^[+−-]?$/.test(o.text.trim()));
    const big = it.h > 150;
    const o = locate(ours, it.sym, it.cx, it.cy, it.h, white, 12), s = locate(scan, it.sym, it.cx, it.cy, it.h, white);
    if (!o || !s) return [];
    const near = (d: number) => { const t = L.items[L.items.indexOf(it) + d]; return t?.kind === "text" && t.line === it.line ? t.text : ""; };
    const prev = near(-1), next = near(1);
    const t = texts.find((x) => x.kind === "text"), size = t?.kind === "text" ? t.font.size : st.bodySize;
    return [{ sym: it.sym, value: it.value, kind: big ? "big" : lone ? "lone" : "inline", signed: /^[+−-]/.test(prev), prev, next, size, h: it.h, rise: line.baseline - it.cy, scan: s, ours: o } as Measured];
  });
}
