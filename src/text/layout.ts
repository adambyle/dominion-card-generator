// Text-box layout: blocks → positioned glyph runs, symbols and rules. Pure (the caller passes a
// text measurer), so it can be unit-tested and the editor can draw guides from the result.
//
// Model (constants measured on 2nd-edition scans, research/NOTES.md §3):
// - Body text Times 85 px, baseline pitch 1.082 em (92 px). Vanilla lines (+1 Card, +$2) Times
//   Bold 90 px, pitch 1.2 em (108 px; 100 px when tight), no paragraph gap between them.
// - Symbols: inline coin 1.12 em, centered 0.235 em above the baseline; a lone "+coin" line's coin
//   1.15 em; inline VP shield 0.87 em; big coin 240 px; big VP = Times Bold number = 252 px
//   (ink = 170 px) + shield 240 px, 40 px apart, the pair centered 20 px left of the card center.
// - Paragraphs get an extra gap (32 px). Dividers sit ≈ 54 px below the ink above and ≈ 50 px
//   above the next cap line (measured 47–60 / 47–55). Big symbols keep ≈ 36 px from neighbouring ink.
//   When the text doesn't fit, the gaps tighten and big symbols shrink gradually (toward `tight`);
//   only then does the text shrink, body text by `scale`, vanilla lines and big symbols by √scale.
// - The block (first ink top → last baseline / ink bottom) is centered on y ≈ 1420 inside
//   y 1100–1735. When it doesn't fit, gaps are compressed first, then everything shrinks.
// - Lines are centered on x = 630, at most 1070 px wide, broken into the fewest lines possible,
//   with the breaks chosen to balance the line widths ({br} forces a break). Real cards are set by
//   hand, sometimes greedy (Bat, Moat) and sometimes balanced (Chapel); this is a compromise.

import type { BigPart, Block, Run, Sym, SymRun } from "./markup";

export interface FontSpec {
  size: number;
  bold: boolean;
  italic: boolean;
}

export interface Measurer {
  /** Advance width of `text` in the body font (Times) with the given style. */
  text(text: string, font: FontSpec): number;
  /** Advance width of a number set inside a symbol (Minion Black). */
  number(text: string, size: number): number;
}

export interface TextBoxStyle {
  centerX: number;
  maxWidth: number;
  top: number; // highest ink top
  bottom: number; // lowest baseline / ink bottom
  centerY: number;
  bodySize: number;
  bodyPitch: number; // em
  vanillaSize: number;
  vanillaPitch: number; // em
  paraGap: number; // px at scale 1
  dividerAbove: number;
  dividerBelow: number;
  dividerWidth: number;
  dividerThickness: number;
  bigGap: number;
  /** Compressed values, used before shrinking the text. */
  tight: { paraGap: number; dividerAbove: number; dividerBelow: number; bigGap: number; vanillaPitch: number; bigScale: number };
  minScale: number;
  /** Weight of the last line's slack when balancing line breaks (0 = greedy-like, 1 = balanced). */
  lastLineWeight: number;
  coin: { inline: number; vanilla: number; big: number }; // diameter in em / px (big)
  bigVp: { shield: number; numberSize: number; gap: number; dx: number };
  vp: { inline: number };
}

export const DEFAULT_TEXT_STYLE: TextBoxStyle = {
  centerX: 630,
  maxWidth: 1070,
  top: 1100,
  bottom: 1735,
  centerY: 1420,
  bodySize: 85,
  bodyPitch: 1.082,
  vanillaSize: 90,
  vanillaPitch: 1.2,
  paraGap: 32,
  dividerAbove: 54,
  dividerBelow: 50,
  dividerWidth: 684,
  dividerThickness: 7,
  bigGap: 36,
  tight: { paraGap: 14, dividerAbove: 32, dividerBelow: 32, bigGap: 22, vanillaPitch: 1.11, bigScale: 0.84 },
  minScale: 0.5,
  lastLineWeight: 0.6,
  coin: { inline: 1.12, vanilla: 1.15, big: 240 },
  bigVp: { shield: 240, numberSize: 252, gap: 40, dx: -20 },
  vp: { inline: 0.87 },
};

/** Width / height of the symbol images (assets/symbols). */
export const SYMBOL_ASPECT: Record<Sym, number> = {
  coin: 400 / 389,
  vp: 358 / 400,
  debt: 159 / 137,
  potion: 167 / 270,
  sun: 97 / 98,
};

const CAP = 1356 / 2048; // Times New Roman cap height (em)
const BOLD_DIGIT = 1384 / 2048; // Times New Roman Bold digit height (em)

// --- output ---------------------------------------------------------------------------------

export interface GlyphItem {
  kind: "text";
  text: string;
  font: FontSpec;
  x: number; // left
  y: number; // baseline
  /** Editor: content index of the first character, and the index into `lines`. */
  src?: number;
  line?: number;
}

export interface SymbolItem {
  kind: "sym";
  sym: Sym;
  value: string;
  cx: number;
  cy: number;
  h: number; // drawn height (diameter for coins)
  w: number;
  numberSize: number; // Minion Black size for the number inside (0 = none)
  src?: number;
  line?: number;
}

export interface RuleItem {
  kind: "rule";
  x0: number;
  x1: number;
  y: number; // center
  thickness: number;
}

export type Item = GlyphItem | SymbolItem | RuleItem;

export interface LineBox {
  x0: number;
  x1: number;
  baseline: number;
  top: number; // ink top
  bottom: number; // ink bottom (baseline unless a symbol hangs lower)
  block: number;
  /** Editor: content index where this line starts. */
  src?: number;
}

/** Ink extent of one block and its editor margins. */
export interface BlockBox {
  inkTop: number;
  inkBottom: number;
  mt: number;
  mb: number;
}

export interface TextLayout {
  items: Item[];
  lines: LineBox[];
  scale: number;
  /** How far the gaps were tightened (0 = normal spacing, 1 = tightest). */
  squeeze: number;
  fits: boolean;
  top: number;
  bottom: number;
  blocks: BlockBox[];
}

// --- words ---------------------------------------------------------------------------------

/** One unbreakable piece: text or a symbol (with its sign / number) drawn at a relative x. */
type Atom =
  | { kind: "text"; text: string; font: FontSpec; w: number; src?: number }
  | { kind: "sym"; run: SymRun; w: number; parts: SymPart[]; src?: number };

/** A symbol atom is drawn as a few parts laid out left to right. */
type SymPart =
  | { kind: "text"; text: string; font: FontSpec; w: number; src?: number }
  | { kind: "sym"; sym: Sym; value: string; w: number; h: number; dy: number; numberSize: number; src?: number };

interface Word {
  atoms: Atom[];
  w: number;
  space: number; // width of the space after this word
}

function symbolParts(run: SymRun, size: number, vanillaLine: boolean, st: TextBoxStyle, m: Measurer): SymPart[] {
  const bold: FontSpec = { size, bold: true, italic: false };
  const parts: SymPart[] = [];
  const signText = run.sign === "-" ? "−" : run.sign;
  const push = (p: SymPart) => parts.push(p);
  switch (run.sym) {
    case "coin":
    case "debt": {
      if (signText) {
        push({ kind: "text", text: signText, font: bold, w: m.text(signText, bold) + 0.15 * size, src: run.signSrc });
      }
      const lone = vanillaLine && run.sym === "coin";
      // debt hexagon: 1.07 em tall inline (Capital)
      const h = run.sym === "debt" ? 1.07 * size : (lone ? st.coin.vanilla : st.coin.inline) * size;
      const w = h * SYMBOL_ASPECT[run.sym];
      // digit ink ≈ 0.69–0.71 of the symbol's height (measured on costs) → Minion size ≈ 1.06 h
      const numberSize = run.value ? 1.06 * h : 0;
      push({ kind: "sym", sym: run.sym, value: run.value, w, h, dy: (lone ? -0.33 : -0.235) * size, numberSize, src: run.src });
      break;
    }
    case "vp": {
      const num = `${signText}${run.value}`;
      if (num) push({ kind: "text", text: num, font: bold, w: m.text(num, bold) + 0.05 * size, src: run.signSrc ?? run.valueSrc });
      const h = st.vp.inline * size;
      push({ kind: "sym", sym: "vp", value: "", w: h * SYMBOL_ASPECT.vp, h, dy: -0.32 * size, numberSize: 0, src: run.src });
      break;
    }
    case "potion": {
      const h = 1.1 * size;
      push({ kind: "sym", sym: "potion", value: "", w: h * SYMBOL_ASPECT.potion, h, dy: -0.38 * size, numberSize: 0, src: run.src });
      break;
    }
    case "sun": {
      // {sun:+} is printed "+1 ☀" (bold number, then the Sun); {sun} is the Sun alone
      if (signText) {
        const t = `${signText}${run.value || "1"}`;
        push({ kind: "text", text: t, font: bold, w: m.text(t, bold) + 0.2 * size });
      }
      const h = 1.04 * size;
      push({ kind: "sym", sym: "sun", value: "", w: h * SYMBOL_ASPECT.sun, h, dy: -0.31 * size, numberSize: 0, src: run.src });
      break;
    }
  }
  return parts;
}

/** Splits runs into words (atoms between spaces). */
function words(runs: Run[], size: number, vanilla: boolean, st: TextBoxStyle, m: Measurer): Word[] {
  const out: Word[] = [];
  let cur: Atom[] = [];
  let lastFont: FontSpec = { size, bold: vanilla, italic: false };
  const end = () => {
    if (cur.length) {
      out.push({ atoms: cur, w: cur.reduce((s, a) => s + a.w, 0), space: m.text(" ", lastFont) });
      cur = [];
    }
  };
  for (const r of runs) {
    if (r.kind === "break") continue;
    if (r.kind === "sym") {
      const parts = symbolParts(r, size, vanilla, st, m);
      cur.push({ kind: "sym", run: r, parts, w: parts.reduce((s, p) => s + p.w, 0), src: parts[0]?.src });
      continue;
    }
    const font: FontSpec = { size, bold: r.bold, italic: r.italic };
    const pieces = r.text.split(/( +)/);
    let off = 0;
    for (const p of pieces) {
      if (p === "") continue;
      if (p.startsWith(" ")) {
        lastFont = font;
        end();
      } else {
        cur.push({ kind: "text", text: p, font, w: m.text(p, font), src: r.src === undefined ? undefined : r.src + off });
        lastFont = font;
      }
      off += p.length;
    }
  }
  end();
  return out;
}

/** Balanced line breaking: fewest lines, then the most even widths (last line weighs half). */
function breakLines(ws: Word[], maxWidth: number, lastWeight: number): Word[][] {
  const n = ws.length;
  if (n === 0) return [];
  const lineW = (i: number, j: number) => {
    // words i..j-1
    let w = 0;
    for (let k = i; k < j; k++) w += ws[k]!.w + (k < j - 1 ? ws[k]!.space : 0);
    return w;
  };
  // fewest lines (greedy); a word wider than the line gets a line of its own
  let count = 0;
  for (let i = 0; i < n; ) {
    let j = i + 1;
    while (j < n && lineW(i, j + 1) <= maxWidth) j++;
    count++;
    i = j;
  }
  // DP over exactly `count` lines
  const INF = Number.POSITIVE_INFINITY;
  const cost: number[][] = Array.from({ length: count + 1 }, () => new Array<number>(n + 1).fill(INF));
  const from: number[][] = Array.from({ length: count + 1 }, () => new Array<number>(n + 1).fill(-1));
  cost[0]![0] = 0;
  for (let k = 1; k <= count; k++) {
    for (let j = 1; j <= n; j++) {
      for (let i = j - 1; i >= 0; i--) {
        const w = lineW(i, j);
        if (w > maxWidth && j - i > 1) break;
        const prev = cost[k - 1]![i]!;
        if (prev === INF) continue;
        const slack = Math.max(0, maxWidth - w);
        const c = prev + (k === count ? lastWeight : 1) * slack * slack;
        if (c < cost[k]![j]!) {
          cost[k]![j] = c;
          from[k]![j] = i;
        }
      }
    }
  }
  const lines: Word[][] = [];
  let j = n;
  for (let k = count; k > 0; k--) {
    const i = from[k]![j]!;
    if (i < 0) return [ws]; // shouldn't happen
    lines.unshift(ws.slice(i, j));
    j = i;
  }
  return lines;
}

/** Splits a paragraph's runs at {br} markers (forced line breaks); `src` = where each segment starts. */
function splitAtBreaks(runs: Run[]): { runs: Run[]; src?: number }[] {
  const segs: { runs: Run[]; src?: number }[] = [{ runs: [], src: 0 }];
  for (const r of runs) {
    if (r.kind === "break") segs.push({ runs: [], src: r.src === undefined ? undefined : r.src + 1 });
    else segs[segs.length - 1]!.runs.push(r);
  }
  // an empty segment is an empty line (editor: a fresh paragraph, or a break at the end), except
  // for markup's stray leading / trailing {br}
  const hasSrc = runs.some((r) => r.src !== undefined);
  return hasSrc || segs.length === 1 ? segs : segs.filter((s) => s.runs.length > 0);
}

// --- layout --------------------------------------------------------------------------------

interface Spacing {
  paraGap: number;
  dividerAbove: number;
  dividerBelow: number;
  bigGap: number;
  vanillaPitch: number;
  bigScale: number;
}

/** Big value line: each part's size (coin diameter, debt / potion / sun / VP-shield height). */
function bigPartSize(p: BigPart, d: number, st: TextBoxStyle, bigScale: number): { w: number; h: number } {
  switch (p.sym) {
    case "coin":
      return { w: d * SYMBOL_ASPECT.coin, h: d };
    case "vp": {
      const sh = st.bigVp.shield * bigScale;
      return { w: sh * SYMBOL_ASPECT.vp, h: sh };
    }
    case "debt":
      return { w: 0.97 * d * SYMBOL_ASPECT.debt, h: 0.97 * d };
    case "potion":
      return { w: 0.9 * d * SYMBOL_ASPECT.potion, h: 0.9 * d };
    case "sun":
      return { w: 0.9 * d * SYMBOL_ASPECT.sun, h: 0.9 * d };
  }
}

/** Lays out the blocks with the top of the first block (including its top margin) at y = 0. */
function layoutAt(blocks: Block[], st: TextBoxStyle, m: Measurer, scale: number, sp: Spacing) {
  // vanilla lines and big symbols shrink less than body text (Caravan Guard, Black Market), and
  // big symbols also shrink as the gaps tighten (Coin of the Realm's coin: 201 px instead of 240)
  const vanillaScale = Math.sqrt(scale);
  const bigScale = Math.sqrt(scale) * sp.bigScale;
  const items: Item[] = [];
  const lines: LineBox[] = [];
  const boxes: BlockBox[] = [];
  let prevBottom: number | null = null; // ink bottom of the previous block
  let prevBaseline: number | null = null;
  let prevKind: "text" | "vanilla" | "big" | "divider" | null = null;
  let pendingRuleY: number | null = null;
  let carry = 0; // the previous block's bottom margin

  blocks.forEach((b, bi) => {
    const mt = b.mt ?? 0, mb = b.mb ?? 0;
    const extra = carry + mt; // editor margins between this block and the previous one
    carry = mb;
    if (b.kind === "divider") {
      const y = prevBottom === null ? extra + st.dividerThickness / 2 : prevBottom + sp.dividerAbove * scale + extra;
      const half = st.dividerWidth / 2;
      items.push({ kind: "rule", x0: st.centerX - half, x1: st.centerX + half, y, thickness: st.dividerThickness });
      boxes.push({ inkTop: y - st.dividerThickness / 2, inkBottom: y + st.dividerThickness / 2, mt, mb });
      pendingRuleY = y;
      prevKind = "divider";
      prevBottom = y;
      prevBaseline = null;
      return;
    }
    if (b.kind === "big") {
      let top: number;
      if (prevKind === null) top = extra;
      else if (prevKind === "divider") top = pendingRuleY! + sp.dividerBelow * scale + extra;
      else top = prevBottom! + sp.bigGap * scale + extra;
      const d = st.coin.big * bigScale;
      const gap = 0.15 * d;
      // each part's width (a VP's includes its number) and height
      const sized = b.parts.map((p) => {
        const s = bigPartSize(p, d, st, bigScale);
        if (p.sym !== "vp" || !p.value) return { p, ...s, nw: 0, font: null as FontSpec | null };
        const font: FontSpec = { size: st.bigVp.numberSize * bigScale, bold: true, italic: false };
        const nw = m.text(p.value, font);
        return { p, w: s.w + nw + st.bigVp.gap * bigScale, h: s.h, nw, font };
      });
      const H = Math.max(0, ...sized.map((s) => s.h));
      const total = sized.reduce((t, s) => t + s.w, 0) + gap * Math.max(0, sized.length - 1);
      const lone = b.parts.length === 1 && b.parts[0]!.sym === "vp";
      let x = st.centerX + (lone ? st.bigVp.dx * bigScale : 0) - total / 2;
      const x0 = x;
      const cy = top + H / 2;
      const line = lines.length;
      for (const s of sized) {
        const { p } = s;
        if (s.font) {
          // the number's ink is centered on the shield, a few px low
          const baseline = cy + 4 * bigScale + (BOLD_DIGIT * s.font.size) / 2;
          items.push({ kind: "text", text: p.value, font: s.font, x, y: baseline, src: p.valueSrc, line });
          x += s.nw + st.bigVp.gap * bigScale;
          const sw = s.w - s.nw - st.bigVp.gap * bigScale;
          items.push({ kind: "sym", sym: "vp", value: "", cx: x + sw / 2, cy, h: s.h, w: sw, numberSize: 0, src: p.src, line });
          x += sw + gap;
          continue;
        }
        const valued = p.sym === "coin" || p.sym === "debt";
        items.push({
          kind: "sym", sym: p.sym, value: valued ? p.value : "", cx: x + s.w / 2, cy, h: s.h, w: s.w,
          numberSize: valued ? 1.06 * s.h : 0, src: p.src, line,
        });
        x += s.w + gap;
      }
      lines.push({ x0, x1: x0 + total, baseline: top + H, top, bottom: top + H, block: bi, src: b.parts[0]?.valueSrc ?? b.parts[0]?.src ?? 0 });
      boxes.push({ inkTop: top, inkBottom: top + H, mt, mb });
      prevKind = "big";
      prevBottom = top + H;
      prevBaseline = null;
      return;
    }

    // paragraph
    const size = b.vanilla ? st.vanillaSize * vanillaScale : st.bodySize * scale;
    const pitch = (b.vanilla ? sp.vanillaPitch : st.bodyPitch) * size;
    const brk = splitAtBreaks(b.runs).flatMap((seg) => {
      const ls = breakLines(words(seg.runs, size, b.vanilla, st, m), st.maxWidth, st.lastLineWeight);
      return (ls.length ? ls : [[]]).map((lw, k) => ({ lw, src: k === 0 ? seg.src : lw[0]?.atoms[0]?.src }));
    });
    const firstLine = lines.length;
    brk.forEach(({ lw, src }, li) => {
      // vertical metrics of this line
      let symTop = 0;
      let symBottom = 0;
      for (const w of lw) for (const a of w.atoms) if (a.kind === "sym") for (const p of a.parts) {
        if (p.kind !== "sym") continue;
        symTop = Math.min(symTop, p.dy - p.h / 2);
        symBottom = Math.max(symBottom, p.dy + p.h / 2);
      }
      const ascent = Math.max(CAP * size, -symTop); // baseline → ink top
      let baseline: number;
      if (li > 0) baseline = prevBaseline! + pitch;
      else if (prevKind === null) baseline = extra + ascent;
      else if (prevKind === "divider") baseline = pendingRuleY! + sp.dividerBelow * scale + ascent + extra;
      else if (prevKind === "big") baseline = prevBottom! + sp.bigGap * scale + ascent + extra;
      else if (prevKind === "vanilla" && b.vanilla) baseline = prevBaseline! + pitch + extra;
      else baseline = prevBaseline! + pitch + sp.paraGap * scale + extra;

      // horizontal: centered
      const width = lw.reduce((s, w, k) => s + w.w + (k < lw.length - 1 ? w.space : 0), 0);
      let x = st.centerX - width / 2;
      const x0 = x;
      const line = lines.length;
      lw.forEach((w, k) => {
        for (const a of w.atoms) {
          if (a.kind === "text") {
            items.push({ kind: "text", text: a.text, font: a.font, x, y: baseline, src: a.src, line });
            x += a.w;
          } else {
            for (const p of a.parts) {
              if (p.kind === "text") items.push({ kind: "text", text: p.text, font: p.font, x, y: baseline, src: p.src, line });
              else items.push({ kind: "sym", sym: p.sym, value: p.value, cx: x + p.w / 2, cy: baseline + p.dy, h: p.h, w: p.w, numberSize: p.numberSize, src: p.src, line });
              x += p.w;
            }
          }
        }
        if (k < lw.length - 1) x += w.space;
      });
      const top = baseline - ascent;
      const bottom = Math.max(baseline, baseline + symBottom);
      lines.push({ x0, x1: x0 + width, baseline, top, bottom, block: bi, src });
      prevBaseline = baseline;
      prevBottom = bottom;
    });
    const own = lines.slice(firstLine);
    boxes.push({ inkTop: Math.min(...own.map((l) => l.top)), inkBottom: Math.max(...own.map((l) => l.bottom)), mt, mb });
    prevKind = b.vanilla ? "vanilla" : "text";
  });

  const top = boxes.length ? Math.min(...boxes.map((x) => x.inkTop - x.mt)) : 0;
  const bottom = boxes.length ? Math.max(...boxes.map((x) => x.inkBottom + x.mb)) : 0;
  return { items, lines, boxes, top, bottom };
}

function shift(items: Item[], lines: LineBox[], boxes: BlockBox[], dy: number): void {
  for (const it of items) {
    if (it.kind === "text") it.y += dy;
    else if (it.kind === "sym") it.cy += dy;
    else it.y += dy;
  }
  for (const l of lines) {
    l.baseline += dy;
    l.top += dy;
    l.bottom += dy;
  }
  for (const b of boxes) {
    b.inkTop += dy;
    b.inkBottom += dy;
  }
}

export function layoutText(blocks: Block[], m: Measurer, style: Partial<TextBoxStyle> = {}): TextLayout {
  const st = { ...DEFAULT_TEXT_STYLE, ...style };
  const avail = st.bottom - st.top;
  const normal: Spacing = {
    paraGap: st.paraGap, dividerAbove: st.dividerAbove, dividerBelow: st.dividerBelow, bigGap: st.bigGap,
    vanillaPitch: st.vanillaPitch, bigScale: 1,
  };
  const lerp = (t: number): Spacing => {
    const out = { ...normal };
    for (const k of Object.keys(normal) as (keyof Spacing)[]) out[k] = normal[k] + (st.tight[k] - normal[k]) * t;
    return out;
  };
  // squeeze the gaps step by step first (real cards tighten spacing before shrinking text),
  // then shrink everything with the tightest gaps
  const attempts: [scale: number, squeeze: number][] = [];
  for (let t = 0; t <= 1 + 1e-9; t += 0.2) attempts.push([1, Math.min(1, t)]);
  for (let s = 0.99; s >= st.minScale - 1e-9; s -= 0.01) attempts.push([s, 1]);

  let r = layoutAt(blocks, st, m, 1, normal);
  let used: [number, number] = [1, 0];
  let fits = false;
  for (const [s, t] of attempts) {
    r = layoutAt(blocks, st, m, s, lerp(t));
    used = [s, t];
    if (r.bottom - r.top <= avail) {
      fits = true;
      break;
    }
  }
  // center vertically, then keep inside the area
  const h = r.bottom - r.top;
  let y0 = st.centerY - h / 2;
  y0 = Math.min(y0, st.bottom - h);
  y0 = Math.max(y0, st.top);
  shift(r.items, r.lines, r.boxes, y0 - r.top);
  return {
    items: r.items,
    lines: r.lines,
    scale: used[0],
    squeeze: used[1],
    fits,
    top: y0,
    bottom: y0 + h,
    blocks: r.boxes,
  };
}
