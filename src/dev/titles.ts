// Reads a landscape title's lettering off its scan: size, sideways stretch and position. Titles
// normally follow their type's rule; long names were squeezed by hand, each a little differently.

import { FONTS } from "../render/fonts";
import { drawLine, lineWidth } from "../render/info";

export interface TitleStyle { size: number; stretch: number; x: number; cy: number }

const X = 600, Y = 44, W = 408, H = 43; // the plate between its rivets, at half size

/** `blank`: our card without a title; `start`: what our rule gives. `err`: 0 = same ink, 1 = none in common. */
export function fitTitle(text: string, scan: HTMLCanvasElement, blank: HTMLCanvasElement, start: TitleStyle): { fit: TitleStyle; err: number; startErr: number } {
  const lum = (c: HTMLCanvasElement) => {
    const s = document.createElement("canvas");
    [s.width, s.height] = [W, H];
    const sg = s.getContext("2d", { willReadFrequently: true })!;
    sg.drawImage(c, X, Y, 2 * W, 2 * H, 0, 0, W, H);
    const d = sg.getImageData(0, 0, W, H).data;
    return Float32Array.from({ length: W * H }, (_, i) => d[i * 4]! * 0.3 + d[i * 4 + 1]! * 0.59 + d[i * 4 + 2]! * 0.11);
  };
  const paint = lum(blank), print = lum(scan);
  const typical = [...paint].sort((a, b) => a - b)[(W * H) >> 1]!;
  const ink = print.map((v, i) => (paint[i]! < typical * 0.6 ? -1 : Math.max(0, Math.min(1, 1.15 - (1.15 * v) / paint[i]!)))); // -1: metal
  let total = 0;
  for (const v of ink) if (v > 0) total += v * v;

  const c = document.createElement("canvas");
  [c.width, c.height] = [W, H];
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.textAlign = "left";
  const err = (t: TitleStyle) => {
    g.resetTransform();
    g.filter = "none";
    g.fillStyle = "#fff";
    g.fillRect(0, 0, W, H);
    g.fillStyle = "#000";
    g.filter = "blur(0.5px)";
    g.font = `700 ${t.size}px "${FONTS.trajan}"`;
    g.setTransform(t.stretch / 2, 0, 0, 0.5, (t.x - X) / 2, (t.cy + 0.39 * t.size - Y) / 2);
    drawLine(g, text, 0, 0, "center");
    const d = g.getImageData(0, 0, W, H).data;
    let e = 0;
    for (let i = 0; i < ink.length; i++) if (ink[i]! >= 0) e += (1 - d[i * 4]! / 255 - ink[i]!) ** 2;
    return Math.sqrt(e / total);
  };

  // where the printed word starts and ends gives the width
  const cols = Array.from({ length: W }, (_, x) => { let n = 0; for (let y = 4; y < H - 4; y++) if (ink[y * W + x]! > 0.6) n++; return n; });
  const x0 = cols.findIndex((n) => n > 1), x1 = W - 1 - [...cols].reverse().findIndex((n) => n > 1);
  g.resetTransform();
  g.font = `700 100px "${FONTS.trajan}"`;
  const side = g.measureText(text); // bearings; the word itself is measured the way it is drawn
  const inkWidth = lineWidth(g, text) - (side.width - side.actualBoundingBoxLeft - side.actualBoundingBoxRight);
  const wide = (2 * (x1 - x0 + 1)) / inkWidth; // size × stretch / 100
  const x = X + x0 + x1 + 1;

  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  let best = { fit: start, err: err(start) };
  const startErr = best.err;
  // (the ends of a long name run in among the rivets, where they can't be seen: try wider too)
  const starts = [1, 1.03, 1.06].flatMap((w) => [1, 0.93, 0.86, 0.79].map((stretch) => ({ size: (100 * wide * w) / stretch, stretch, x, cy: start.cy }))).filter((t) => t.size < 108);
  for (const [t0, e0] of starts.map((t) => [t, err(t)] as const).sort((a, b) => a[1] - b[1]).slice(0, 3)) {
    let t: TitleStyle = t0, e = e0, s = 1;
    for (let k = 0; k < 110; k++) {
      // size and stretch trade off against each other at the same width
      const r = 1 + rnd() * s * 0.03, z = 1 + rnd() * s * 0.01;
      const q = { size: t.size * r, stretch: (t.stretch / r) * z, x: t.x + rnd() * s * 3, cy: t.cy + rnd() * s * 3 };
      const f = err(q);
      if (f < e) { e = f; t = q; } else s = Math.max(0.06, s * 0.97);
    }
    if (e < best.err) best = { fit: t, err: e };
  }
  const r = (v: number, d: number) => Math.round(v * d) / d;
  return { fit: { size: r(best.fit.size, 10), stretch: r(best.fit.stretch, 1000), x: r(best.fit.x, 10), cy: r(best.fit.cy, 10) }, err: best.err, startErr };
}
