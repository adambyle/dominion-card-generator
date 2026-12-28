// Lining parts up while they are dragged: which lines there are to snap to, and what a move becomes.

import { inkOf, type Rect, type RenderInfo } from "../render/info";
import type { FieldPart } from "../render/tweak";

export type PartId = FieldPart | "text";
export type Guide = { axis: "x" | "y"; at: number };

const FIELDS = ["title", "types", "cost", "cornerLeft", "cornerRight", "creditLeft", "creditRight", "heirloom"] as const;

/** What a part shows (rather than the region that reacts to clicks). */
export function inkOfPart(info: RenderInfo, id: PartId): Rect | null {
  if (id === "text") return info.text?.box ?? null;
  if (id === "icon") return info.icon?.rect ?? null;
  const f = info[id];
  if (!f) return null;
  if (!("pieces" in f)) return f.stops.length > 1 ? inkOf(f) : null;
  if (!f.pieces.length) return null;
  const of = (k: keyof Rect, m: (...v: number[]) => number) => m(...f.pieces.map((p) => p[k]));
  return { x0: of("x0", Math.min), y0: of("y0", Math.min), x1: of("x1", Math.max), y1: of("y1", Math.max) };
}

/** Lines to snap to: the middle of the card, and the edges and middles of the other parts. */
export function snapLines(info: RenderInfo, not: PartId): Guide[] {
  const out: Guide[] = [{ axis: "x", at: info.width / 2 }];
  const add = (r: Rect | null) => {
    if (!r) return;
    for (const at of [r.x0, (r.x0 + r.x1) / 2, r.x1]) out.push({ axis: "x", at });
    for (const at of [r.y0, (r.y0 + r.y1) / 2, r.y1]) out.push({ axis: "y", at });
  };
  for (const id of [...FIELDS, "icon", "text"] as const) if (id !== not) add(inkOfPart(info, id));
  return out;
}

/** The nearest shift that puts one of `edges` on a line, within `reach`. */
function nearest(edges: number[], axis: "x" | "y", lines: readonly Guide[], reach: number): { by: number; guide: Guide } | null {
  let best: { by: number; guide: Guide } | null = null;
  for (const guide of lines) {
    if (guide.axis !== axis) continue;
    for (const e of edges) {
      const by = guide.at - e;
      if (Math.abs(by) <= reach && (!best || Math.abs(by) < Math.abs(best.by))) best = { by, guide };
    }
  }
  return best;
}

/**
 * A part at `r` moved by (dx, dy), adjusted to the lines it comes near. `home` is the move that
 * brings it back to its automatic place, which wins over the lines.
 */
export function snapMove(r: Rect, dx: number, dy: number, home: { dx: number; dy: number }, lines: readonly Guide[], reach: number): { dx: number; dy: number; guides: Guide[] } {
  const guides: Guide[] = [];
  const axis = (a: "x" | "y", d: number, h: number, lo: number, hi: number) => {
    if (Math.abs(d - h) <= reach) return h;
    const n = nearest([lo + d, (lo + hi) / 2 + d, hi + d], a, lines, reach);
    if (!n) return d;
    guides.push(n.guide);
    return d + n.by;
  };
  return { dx: axis("x", dx, home.dx, r.x0, r.x1), dy: axis("y", dy, home.dy, r.y0, r.y1), guides };
}

/** One dragged edge: its automatic place first, then the lines. */
export function snapEdge(at: number, axis: "x" | "y", home: number, lines: readonly Guide[], reach: number): { at: number; guide?: Guide } {
  if (Math.abs(at - home) <= reach) return { at: home };
  const n = nearest([at], axis, lines, reach);
  return n ? { at: at + n.by, guide: n.guide } : { at };
}
