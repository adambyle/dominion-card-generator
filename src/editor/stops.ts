// Caret geometry: where each content position of an editable part was drawn. Built from the
// render's RenderInfo after every render. Each part has one or more line frames (a baseline
// origin, an angle, and the caret's extent above / below) and a list of stops along them.

import type { LineField, ValueField } from "../render/info";
import { timesFont } from "../render/fonts";
import type { TextLayout } from "../text/layout";
import { NUMERAL, placeNumber } from "../text/paint";
import type { Pos } from "./edit";
import type { Node } from "./model";

export interface Frame {
  ox: number;
  oy: number;
  angle: number;
  /** Caret extent in local y (top < 0 < bottom). */
  top: number;
  bottom: number;
}

export interface Stop {
  pos: Pos;
  line: number;
  u: number; // local x
  /** Lower than its line by this: a symbol the user moved. */
  dv?: number;
}

export interface StopMap {
  frames: Frame[];
  stops: Stop[];
}

const key = (p: Pos) => `${p.i}:${p.inner ?? ""}`;

export function toPage(f: Frame, u: number, v: number): [number, number] {
  const c = Math.cos(f.angle), s = Math.sin(f.angle);
  return [f.ox + u * c - v * s, f.oy + u * s + v * c];
}

export function toLocal(f: Frame, x: number, y: number): [number, number] {
  const c = Math.cos(f.angle), s = Math.sin(f.angle);
  const dx = x - f.ox, dy = y - f.oy;
  return [dx * c + dy * s, -dx * s + dy * c];
}

export function stopFor(map: StopMap, p: Pos): Stop | undefined {
  const k = key(p);
  return map.stops.find((s) => key(s.pos) === k) ?? map.stops.find((s) => s.pos.i === p.i && s.pos.inner === undefined);
}

/** The stop nearest to a page point: the closest line first, then the closest stop on it. */
export function hitStop(map: StopMap, x: number, y: number): Stop | undefined {
  let best: { line: number; d: number } | null = null;
  map.frames.forEach((f, li) => {
    const [, v] = toLocal(f, x, y);
    const d = v < f.top ? f.top - v : v > f.bottom ? v - f.bottom : 0;
    if (!best || d < best.d) best = { line: li, d };
  });
  if (!best) return undefined;
  const line = (best as { line: number }).line;
  const [u] = toLocal(map.frames[line]!, x, y);
  let out: Stop | undefined;
  for (const s of map.stops) if (s.line === line && (!out || Math.abs(s.u - u) < Math.abs(out.u - u))) out = s;
  return out;
}

/** Fills positions 0..n that have no stop (spaces at the end, doubled spaces). */
function fill(map: StopMap, n: number, space: number): void {
  const have = new Set(map.stops.map((s) => key(s.pos)));
  for (let i = 0; i <= n; i++) {
    if (have.has(`${i}:`)) continue;
    const prev = map.stops.filter((s) => s.pos.inner === undefined && s.pos.i < i).sort((a, b) => b.pos.i - a.pos.i)[0];
    if (prev) map.stops.push({ pos: { i }, line: prev.line, u: prev.u + space * (i - prev.pos.i) });
    else if (map.frames.length) map.stops.push({ pos: { i }, line: 0, u: map.stops[0]?.u ?? 0 });
    have.add(`${i}:`);
  }
}

export function lineFieldStops(field: LineField): StopMap {
  return {
    frames: field.lines.map((l) => ({ ox: l.x, oy: l.y, angle: l.angle, top: -l.ascent, bottom: l.descent })),
    stops: field.stops.map((s, i) => ({ pos: { i }, line: s.line, u: s.x })),
  };
}

export function valueFieldStops(field: ValueField, nodes: readonly Node[]): StopMap {
  const h = field.empty.h;
  const frame: Frame = { ox: 0, oy: field.empty.y, angle: 0, top: -h / 2, bottom: h / 2 };
  const map: StopMap = { frames: [frame], stops: [] };
  const seen = new Set<string>();
  let dv = 0;
  const add = (pos: Pos, u: number) => {
    if (seen.has(key(pos))) return;
    seen.add(key(pos));
    map.stops.push({ pos, line: 0, u, ...(dv ? { dv } : {}) });
  };
  for (const b of field.pieces) {
    const p = b.piece;
    dv = b.dy;
    if (p.src === undefined) continue;
    if (p.sym === "vp" && p.valueSrc !== undefined && b.number) {
      for (let k = 0; k < b.number.advances.length; k++) add({ i: p.valueSrc + k }, b.number.x0 + b.number.advances[k]!);
    } else add({ i: p.src }, b.x0);
    const n = nodes[p.src];
    if (n && n.t === "s" && (n.s === "coin" || n.s === "debt")) {
      if (b.number) for (let k = 0; k < b.number.advances.length; k++) add({ i: p.src, inner: k }, b.number.x0 + b.number.advances[k]!);
      else add({ i: p.src, inner: 0 }, (b.x0 + b.x1) / 2);
    }
    add({ i: p.src + 1 }, b.x1);
  }
  if (!map.stops.length) add({ i: 0 }, field.empty.x);
  fill(map, nodes.length, 0);
  return map;
}

/** Stops of one text-box element (block `bi` of the layout). */
export function elementStops(layout: TextLayout, bi: number, nodes: readonly Node[], ctx: CanvasRenderingContext2D): StopMap {
  const map: StopMap = { frames: [], stops: [] };
  const lineIndex = new Map<number, number>();
  layout.lines.forEach((l, li) => {
    if (l.block !== bi) return;
    lineIndex.set(li, map.frames.length);
    const descent = Math.max(l.bottom - l.baseline, 0.22 * (l.baseline - l.top));
    map.frames.push({ ox: 0, oy: l.baseline, angle: 0, top: l.top - l.baseline, bottom: descent });
  });
  const seen = new Set<string>();
  const add = (pos: Pos, line: number, u: number) => {
    if (seen.has(key(pos))) return;
    seen.add(key(pos));
    map.stops.push({ pos, line, u });
  };
  let space = 20;
  for (const it of layout.items) {
    if (it.kind === "rule" || it.line === undefined || it.src === undefined) continue;
    const line = lineIndex.get(it.line);
    if (line === undefined) continue;
    if (it.kind === "text") {
      ctx.font = timesFont(it.font);
      space = ctx.measureText(" ").width;
      for (let k = 0; k <= it.text.length; k++) add({ i: it.src + k }, line, it.x + (k ? ctx.measureText(it.text.slice(0, k)).width : 0));
    } else {
      add({ i: it.src }, line, it.cx - it.w / 2);
      const n = nodes[it.src];
      if (n && n.t === "s" && (n.s === "coin" || n.s === "debt")) {
        if (n.v && it.numberSize > 0) {
          const { x0, advances } = placeNumber(ctx, n.v, it.numberSize, it.cx + it.w * NUMERAL[n.s].dx, it.cy);
          advances.forEach((a, k) => add({ i: it.src!, inner: k }, line, x0 + a));
        } else add({ i: it.src, inner: 0 }, line, it.cx);
      }
      add({ i: it.src + 1 }, line, it.cx + it.w / 2);
    }
  }
  // empty lines (a fresh paragraph, a break at the end)
  layout.lines.forEach((l, li) => {
    const line = lineIndex.get(li);
    if (line === undefined || l.src === undefined) return;
    if (!map.stops.some((s) => s.line === line)) add({ i: l.src }, line, (l.x0 + l.x1) / 2);
  });
  fill(map, nodes.length, space);
  return map;
}
