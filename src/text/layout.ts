// Text-box layout: blocks → positioned glyph runs, symbols and rules. Pure (the caller passes a
// text measurer), so it can be unit-tested and the editor can draw guides from the result.
//
// Model (constants measured on 2nd-edition scans, docs/card-formatting.md):
// - Body text Times 85 px, baseline pitch 1.082 em (92 px). Vanilla lines (+1 Card, +$2) Times
//   Bold 90 px, pitch 1.2 em (108 px; 100 px when tight), no paragraph gap between them.
// - Symbols (src/dev/symbols.ts): coins 103 px tall beside 82 px text, shrinking only by the square
//   root of the text size, centered 0.34 em above the baseline (0.37 em on a lone "+coin" line);
//   VP shield 86.5 px; debt 98.5 px (110 px alone); big coin 246 px; big VP = Times Bold = 252 px
//   (ink = 170 px) + shield 240 px, 26 px apart, the pair centered 20 px left of the card center.
// - Paragraphs get an extra gap (32 px). Dividers sit ≈ 54 px below the ink above and ≈ 50 px
//   above the next cap line (measured 47–60 / 47–55). Big symbols keep ≈ 36 px from neighbouring ink.
//   When the text doesn't fit, the gaps tighten and big symbols shrink gradually (toward `tight`);
//   only then does the text shrink, body text by `scale`, vanilla lines and big symbols by √scale.
// - The block (first ink top → last baseline / ink bottom) is centered on y ≈ 1420 inside
//   y 1100–1735. When it doesn't fit, gaps are compressed first, then everything shrinks.
// - Lines are centered on x = 630, at most 1070 px wide, broken into the fewest lines possible,
//   with the breaks chosen to balance the line widths ({br} forces a break). A bold bonus
//   ("+2 Actions") is never broken. Real cards are set by
//   hand, sometimes greedy (Bat, Moat) and sometimes balanced (Chapel); this is a compromise.
// - A block with align "left" (choice lists: Ironworks, Aristocrat) is flush left inside itself.

import { isOwnSym, type BigPart, type Block, type OwnSym, type Run, type Sym, type SymRun, type TextRun } from "./markup";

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
  /** Width / height of an own symbol, and its height compared to a coin's. */
  symbol?(sym: OwnSym): { aspect: number; size: number };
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
  tight: { paraGap: number; leadGap: number; dividerAbove: number; dividerBelow: number; bigGap: number; vanillaPitch: number; bigScale: number };
  minScale: number;
  /** Weight of the last line's slack when balancing line breaks (0 = greedy-like, 1 = balanced). */
  lastLineWeight: number;
  /** Heights in px: inline and lone-line ones beside SYMBOL_REF px text (see symbolHeight), and the
   *  big one. `rise` = center above the baseline in em of the text; `aspect` = width / height. */
  coin: { inline: number; vanilla: number; big: number; rise: number; loneRise: number; aspect: number; /** The number in the big one, compared to those of other coins. */ bigNumber?: number };
  debt: { inline: number; vanilla: number; rise: number };
  bigVp: { shield: number; numberSize: number; gap: number; dx: number };
  /** Inline VP shield: height, gap after its number, center above the baseline (em). */
  /** `gap`: number to shield, em. */
  vp: { inline: number; gap: number; rise: number };
  /** Space between a sign and its coin or debt, and extra space between a symbol and punctuation (em). */
  signGap: number;
  punctGap: number;
  /** Extra space after a VP shield that has text behind it (em). */
  vpAfter: number;
  /** Extra gap between "+1 Card" lines and the text below them, at scale 1. */
  leadGap: number;
  /** Fixed text sizes tried in order before shrinking by degrees (Empires). */
  steps?: Partial<TextBoxStyle>[];
  /** Use exactly this body size (never shrink). */
  fixed?: boolean;
}

export const DEFAULT_TEXT_STYLE: TextBoxStyle = {
  centerX: 630,
  maxWidth: 1070,
  top: 1100,
  bottom: 1735,
  // sizes and gaps: medians over ~400 second-edition cards (not the base set or Empires)
  centerY: 1425,
  bodySize: 82.4,
  bodyPitch: 1.1165,
  vanillaSize: 84.5,
  vanillaPitch: 1.278,
  paraGap: 33,
  dividerAbove: 67,
  dividerBelow: 62,
  dividerWidth: 684,
  dividerThickness: 7,
  bigGap: 36,
  tight: { paraGap: 14, leadGap: 18, dividerAbove: 32, dividerBelow: 32, bigGap: 22, vanillaPitch: 1.11, bigScale: 0.95 },
  minScale: 0.5,
  lastLineWeight: 0.6,
  coin: { inline: 103, vanilla: 104, big: 246, rise: 0.339, loneRise: 0.37, aspect: 0.99 },
  debt: { inline: 98.5, vanilla: 110, rise: 0.367 },
  bigVp: { shield: 240, numberSize: 252, gap: 26, dx: -20 },
  vp: { inline: 86.5, gap: 0.2, rise: 0.314 },
  signGap: 0.09,
  punctGap: 0.085,
  vpAfter: 0.1,
  leadGap: 50,
};

/** Width / height of the symbol images (assets/symbols). */
export const SYMBOL_ASPECT: Record<Exclude<Sym, OwnSym>, number> = {
  coin: 400 / 389,
  vp: 358 / 400,
  debt: 159 / 137,
  potion: 167 / 270,
  sun: 97 / 98,
  book: 128 / 108,
};

/** Body size the symbol heights are given for, and how a symbol follows the text when it shrinks:
 *  only by the square root (coins beside 66 px text are still 91 px tall, not 81). */
const DEBT_ASPECT = 1.07; // hexagons in the text are printed a little narrow
const SYMBOL_REF = 82.4;
function symbolHeight(px: number, size: number): number {
  return px * Math.sqrt(size / SYMBOL_REF);
}

/** Minion size of the number in a symbol of height 1: its ink is 0.67 of a coin, 0.64 of a hexagon. The last four are printed without one; it is as large as there is room. */
const NUMERAL_SIZE: Record<Exclude<Sym, OwnSym>, number> = { coin: 1.05, debt: 0.975, vp: 0.8, potion: 0.6, sun: 0.62, book: 0.75 };
export function numeralSize(sym: Sym, h: number): number {
  return (isOwnSym(sym) ? OWN_NUMBER * 1.05 : NUMERAL_SIZE[sym]) * h;
}

/** The number in an own symbol, compared to a coin's: there may be less room in it. */
export const OWN_NUMBER = 0.85;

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

/** `ink`: the lettering of its block, where set by hand. */
export type Item = (GlyphItem | SymbolItem | RuleItem) & { ink?: "black" | "white" };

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
  /** The style in effect (one of `steps`, if any). */
  style: TextBoxStyle;
  top: number;
  bottom: number;
  blocks: BlockBox[];
}

// --- words ---------------------------------------------------------------------------------

/** One unbreakable piece: text or a symbol (with its sign / number) drawn at a relative x. */
export type Atom =
  | { kind: "text"; text: string; font: FontSpec; w: number; src?: number }
  | { kind: "sym"; run: SymRun; w: number; parts: SymPart[]; src?: number };

/** A symbol atom is drawn as a few parts laid out left to right. */
export type SymPart =
  | { kind: "text"; text: string; font: FontSpec; w: number; src?: number }
  | { kind: "sym"; sym: Sym; value: string; w: number; h: number; dy: number; numberSize: number; src?: number; after?: number };

export interface Word {
  atoms: Atom[];
  w: number;
  space: number; // width of the space after this word
}

function symbolParts(run: SymRun, size: number, vanillaLine: boolean, st: TextBoxStyle, m: Measurer): SymPart[] {
  const bold: FontSpec = { size, bold: true, italic: false };
  const parts: SymPart[] = [];
  const signText = run.sign === "-" ? "−" : run.sign;
  const push = (p: SymPart) => parts.push(p);
  const own = isOwnSym(run.sym) ? run.sym : null, { inside = "" } = run;
  if (own) {
    // stands where a coin would, as high as one unless the set says otherwise
    if (signText) push({ kind: "text", text: signText, font: bold, w: m.text(signText, bold) + st.signGap * size, src: run.signSrc });
    const { aspect, size: k } = m.symbol?.(own) ?? { aspect: 1, size: 1 };
    const h = symbolHeight(vanillaLine ? st.coin.vanilla : st.coin.inline, size) * k;
    push({ kind: "sym", sym: own, value: run.value, w: h * aspect, h, dy: -st.coin.rise * size, numberSize: run.value ? numeralSize(own, h) : 0, src: run.src });
    return parts;
  }
  switch (run.sym) {
    case "coin":
    case "debt": {
      if (signText) {
        push({ kind: "text", text: signText, font: bold, w: m.text(signText, bold) + st.signGap * size, src: run.signSrc });
      }
      const spec = st[run.sym];
      const h = symbolHeight(vanillaLine ? spec.vanilla : spec.inline, size);
      const w = h * (run.sym === "coin" ? st.coin.aspect : DEBT_ASPECT);
      const rise = run.sym === "coin" && vanillaLine ? st.coin.loneRise : spec.rise;
      push({ kind: "sym", sym: run.sym, value: run.value, w, h, dy: -rise * size, numberSize: run.value ? numeralSize(run.sym, h) : 0, src: run.src });
      break;
    }
    case "vp": {
      const num = `${signText}${run.value}`;
      if (num) push({ kind: "text", text: num, font: bold, w: m.text(num, bold) + st.vp.gap * size, src: run.signSrc ?? run.valueSrc });
      const h = symbolHeight(st.vp.inline, size);
      push({ kind: "sym", sym: "vp", value: inside, w: h * SYMBOL_ASPECT.vp, h, dy: -st.vp.rise * size, numberSize: inside ? numeralSize("vp", h) : 0, src: run.src });
      break;
    }
    case "potion": {
      const h = 0.95 * size;
      push({ kind: "sym", sym: "potion", value: inside, w: h * SYMBOL_ASPECT.potion, h, dy: -0.32 * size, numberSize: inside ? numeralSize("potion", h) : 0, src: run.src });
      break;
    }
    case "sun": {
      // {sun:+} is printed "+1 ☀" (bold number, then the Sun); {sun} is the Sun alone
      if (signText) {
        const t = `${signText}${run.value || "1"}`;
        push({ kind: "text", text: t, font: bold, w: m.text(t, bold) + 0.07 * size });
      }
      const h = 1.14 * size;
      push({ kind: "sym", sym: "sun", value: inside, w: h * SYMBOL_ASPECT.sun, h, dy: -0.31 * size, numberSize: inside ? numeralSize("sun", h) : 0, src: run.src });
      break;
    }
    case "book": {
      // Archivist, Footman: 100 x 83 px, its foot a little below the line (Potter's stands lower)
      const h = 1.01 * size;
      push({ kind: "sym", sym: "book", value: inside, w: h * SYMBOL_ASPECT.book, h, dy: -0.42 * size, numberSize: inside ? numeralSize("book", h) : 0, src: run.src });
      break;
    }
  }
  return parts;
}

/** Bold bonuses stay on one line: "+2 Actions", "+1 (+3) Cards", "+ 1 Karte"; Korean puts the number last. */
const BONUSES = [/[+＋] *[\dX]+ +(?:\(\+\d+\) +)?\p{L}/gu, /\+ *\p{Script=Hangul}+ +(?:토큰 +)?\d/gu];
/** The same with a symbol for the noun: "+1 " in front of a Sun. */
const BONUS_BEFORE_SYMBOL = /[+＋] *[\dX]* +$/gu;

/** Where the spaces inside a run's bonuses start; lines don't break there. */
function keptSpaces(r: TextRun, next: Run | undefined): Set<number> {
  const out = new Set<number>();
  if (!r.bold) return out;
  for (const re of next?.kind === "sym" && next.bold ? [...BONUSES, BONUS_BEFORE_SYMBOL] : BONUSES) {
    for (const m of r.text.matchAll(re)) for (const s of m[0].matchAll(/ +/g)) out.add(m.index + s.index);
  }
  return out;
}

/** Splits runs into words (atoms between spaces; a bold bonus such as "+2 Actions" is one word). */
export function words(runs: Run[], size: number, vanilla: boolean, st: TextBoxStyle, m: Measurer): Word[] {
  const out: Word[] = [];
  let cur: Atom[] = [];
  let lastFont: FontSpec = { size, bold: vanilla, italic: false };
  const end = () => {
    if (cur.length) {
      out.push({ atoms: cur, w: cur.reduce((s, a) => s + a.w, 0), space: m.text(" ", lastFont) });
      cur = [];
    }
  };
  // clear space after a symbol that ends the atoms so far
  const padSymbol = (atoms: Atom[], punct: boolean) => {
    const a = atoms[atoms.length - 1];
    const p = a?.kind === "sym" ? a.parts[a.parts.length - 1] : undefined;
    if (a?.kind !== "sym" || p?.kind !== "sym") return;
    const pad = (p.sym === "vp" ? st.vpAfter : punct ? st.punctGap : 0) * size;
    p.after = pad;
    a.w += pad;
  };
  for (const [n, r] of runs.entries()) {
    if (r.kind === "break") continue;
    if (r.kind === "sym") {
      const parts = symbolParts(r, size, vanilla, st, m);
      cur.push({ kind: "sym", run: r, parts, w: parts.reduce((s, p) => s + p.w, 0), src: parts[0]?.src });
      continue;
    }
    const font: FontSpec = { size, bold: r.bold, italic: r.italic };
    const pieces = r.text.split(/( +)/);
    const kept = keptSpaces(r, runs[n + 1]);
    let off = 0;
    for (const [k, p] of pieces.entries()) {
      if (p === "") continue;
      // "+ 1 Karte", as German cards print it: the plus stays with its number
      const plus = pieces[k - 1] === "+" && cur.length === 1 && /^\d/.test(pieces[k + 1] ?? "");
      if (p.startsWith(" ") && !plus && !kept.has(off)) {
        lastFont = font;
        padSymbol(cur, false);
        end();
      } else {
        padSymbol(cur, /^[.,;:)]/.test(p));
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
  leadGap: number;
  dividerAbove: number;
  dividerBelow: number;
  bigGap: number;
  vanillaPitch: number;
  bigScale: number;
}

/** Big value line: each part's size (coin diameter, debt / potion / sun / VP-shield height). */
function bigPartSize(p: BigPart, d: number, st: TextBoxStyle, bigScale: number, m: Measurer): { w: number; h: number } {
  if (p.sym !== "num" && isOwnSym(p.sym)) {
    const { aspect, size } = m.symbol?.(p.sym) ?? { aspect: 1, size: 1 };
    return { w: d * size * aspect, h: d * size };
  }
  switch (p.sym) {
    case "coin":
      return { w: d * st.coin.aspect, h: d };
    case "vp": {
      const sh = st.bigVp.shield * bigScale;
      return { w: sh * SYMBOL_ASPECT.vp, h: sh };
    }
    case "debt":
      return { w: 0.97 * d * DEBT_ASPECT, h: 0.97 * d };
    case "potion":
      return { w: 0.9 * d * SYMBOL_ASPECT.potion, h: 0.9 * d };
    case "sun":
      return { w: 0.9 * d * SYMBOL_ASPECT.sun, h: 0.9 * d };
    case "book":
      return { w: 0.8 * d * SYMBOL_ASPECT.book, h: 0.8 * d };
    default: // "num": its width is the text's
      return { w: 0, h: BOLD_DIGIT * st.bigVp.numberSize * bigScale };
  }
}

/** Lays out the blocks with the top of the first block (including its top margin) at y = 0. */
function layoutAt(blocks: Block[], st: TextBoxStyle, m: Measurer, scale: number, sp: Spacing) {
  // vanilla lines and big symbols shrink less than body text (Caravan Guard, Black Market), and
  // big symbols also shrink as the gaps tighten (Coin of the Realm's coin: 201 px instead of 240)
  const vanillaScale = Math.sqrt(scale);
  const ownScale = Math.sqrt(scale) * sp.bigScale;
  const items: Item[] = [];
  const lines: LineBox[] = [];
  const boxes: BlockBox[] = [];
  let wrapped = false; // a list item takes more than one line
  let prevBottom: number | null = null; // ink bottom of the previous block
  let prevBaseline: number | null = null;
  let prevKind: "text" | "vanilla" | "big" | "divider" | null = null;
  let pendingRuleY: number | null = null;
  let carry = 0; // the previous block's bottom margin

  const starts: number[] = [];
  blocks.forEach((b, bi) => {
    starts.push(items.length);
    const mt = b.mt ?? 0, mb = b.mb ?? 0, k = b.k ?? 1;
    const extra = carry + mt; // editor margins between this block and the previous one
    carry = mb;
    if (b.kind === "divider") {
      const y = prevBottom === null ? extra + st.dividerThickness / 2 : prevBottom + sp.dividerAbove * scale + extra;
      const half = (st.dividerWidth * k) / 2;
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
      const measure = (bigScale: number) => {
        const d = st.coin.big * bigScale;
        // each part's width (a VP's includes its number), height, and the space after it
        const sized = b.parts.map((p, i) => {
          const s = bigPartSize(p, d, st, bigScale, m);
          const next = b.parts[i + 1];
          const gap = !next ? 0 : p.sym === "num" && next.sym !== "num" ? st.bigVp.gap * bigScale : 0.15 * d;
          if ((p.sym !== "vp" && p.sym !== "num") || !p.value) return { p, ...s, gap, nw: 0, font: null as FontSpec | null };
          const font: FontSpec = { size: st.bigVp.numberSize * bigScale, bold: true, italic: false };
          const nw = m.text(p.value, font);
          return { p, w: p.sym === "num" ? nw : s.w + nw + st.bigVp.gap * bigScale, h: s.h, gap, nw, font };
        });
        return { sized, total: sized.reduce((t, s) => t + s.w + s.gap, 0) };
      };
      // a long row shrinks to the width of the text; an own size counts from there
      const bigScale = ownScale * k * Math.min(1, st.maxWidth / Math.max(1, measure(ownScale).total));
      const { sized, total } = measure(bigScale);
      const H = Math.max(0, ...sized.map((s) => s.h));
      const lone = b.parts.length === 1 && b.parts[0]!.sym === "vp" && !!b.parts[0]!.value;
      let x = st.centerX + (lone ? st.bigVp.dx * bigScale : 0) - total / 2;
      const x0 = x;
      const cy = top + H / 2;
      const line = lines.length;
      for (const s of sized) {
        const { p } = s;
        if (s.font) {
          // the number's ink is centered on the shield, a few px low
          const baseline = cy + 4 * bigScale + (BOLD_DIGIT * s.font.size) / 2;
          items.push({ kind: "text", text: p.value, font: s.font, x, y: baseline, src: p.sym === "num" ? p.src : p.valueSrc, line });
          if (p.sym === "num") {
            x += s.w + s.gap;
            continue;
          }
          x += s.nw + st.bigVp.gap * bigScale;
          const sw = s.w - s.nw - st.bigVp.gap * bigScale;
          items.push({ kind: "sym", sym: "vp", value: p.inside ?? "", cx: x + sw / 2, cy, h: s.h, w: sw, numberSize: p.inside ? numeralSize("vp", s.h) : 0, src: p.src, line });
          x += sw + s.gap;
          continue;
        }
        if (p.sym === "num") continue;
        const number = p.sym === "coin" || p.sym === "debt" || isOwnSym(p.sym) ? p.value : p.inside ?? "";
        items.push({
          kind: "sym", sym: p.sym, value: number, cx: x + s.w / 2, cy, h: s.h, w: s.w,
          numberSize: number ? numeralSize(p.sym, s.h) * (p.sym === "coin" ? st.coin.bigNumber ?? 1 : 1) : 0, src: p.src, line,
        });
        x += s.w + s.gap;
      }
      lines.push({ x0, x1: x0 + total, baseline: top + H, top, bottom: top + H, block: bi, src: b.parts[0]?.valueSrc ?? b.parts[0]?.src ?? 0 });
      boxes.push({ inkTop: top, inkBottom: top + H, mt, mb });
      prevKind = "big";
      prevBottom = top + H;
      prevBaseline = null;
      return;
    }

    // paragraph
    const size = (b.vanilla ? st.vanillaSize * vanillaScale : st.bodySize * scale) * k;
    const pitch = (b.vanilla ? sp.vanillaPitch : st.bodyPitch) * size;
    const brk = splitAtBreaks(b.runs).flatMap((seg) => {
      const ls = breakLines(words(seg.runs, size, b.vanilla, st, m), st.maxWidth, st.lastLineWeight);
      if (b.align === "left" && ls.length > 1) wrapped = true;
      return (ls.length ? ls : [[]]).map((lw, k) => ({ lw, src: k === 0 ? seg.src : lw[0]?.atoms[0]?.src }));
    });
    const firstLine = lines.length;
    const widthOf = (lw: Word[]) => lw.reduce((s, w, k) => s + w.w + (k < lw.length - 1 ? w.space : 0), 0);
    // a list: every line starts at the same x, with the widest line centered
    const listX = b.align === "left" ? st.centerX - Math.max(0, ...brk.map((l) => widthOf(l.lw))) / 2 : null;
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
      else baseline = prevBaseline! + pitch + (prevKind === "vanilla" ? sp.leadGap : sp.paraGap) * scale + extra;

      // horizontal: centered
      const width = widthOf(lw);
      let x = listX ?? st.centerX - width / 2;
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
              x += p.w + (p.kind === "sym" ? p.after ?? 0 : 0);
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

  blocks.forEach(({ ink }, i) => {
    if (ink) for (const it of items.slice(starts[i], starts[i + 1])) it.ink = ink;
  });
  const top = boxes.length ? Math.min(...boxes.map((x) => x.inkTop - x.mt)) : 0;
  const bottom = boxes.length ? Math.max(...boxes.map((x) => x.inkBottom + x.mb)) : 0;
  return { items, lines, boxes, top, bottom, wrapped };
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
  const base = { ...DEFAULT_TEXT_STYLE, ...style };
  const avail = base.bottom - base.top;
  const spacings = (s: TextBoxStyle) => {
    const normal: Spacing = {
      paraGap: s.paraGap, leadGap: s.leadGap, dividerAbove: s.dividerAbove, dividerBelow: s.dividerBelow, bigGap: s.bigGap,
      vanillaPitch: s.vanillaPitch, bigScale: 1,
    };
    return (t: number): Spacing => {
      const out = { ...normal };
      // tightening never loosens (a step's own pitch may already be tighter)
      for (const k of Object.keys(normal) as (keyof Spacing)[]) out[k] = normal[k] + Math.min(0, s.tight[k] - normal[k]) * t;
      return out;
    };
  };
  // squeeze the gaps step by step first (real cards tighten spacing before shrinking text),
  // then shrink everything with the tightest gaps
  const styles = base.fixed || !base.steps?.length ? [base] : base.steps.map((x) => ({ ...base, ...x }));
  let st = styles[0]!;
  let r = layoutAt(blocks, st, m, 1, spacings(st)(0));
  let used: [number, number] = [1, 0];
  let fits = false;
  let lists = !base.fixed; // smaller text rather than a list item on two lines (Sacrifice)
  const attempt = (s: TextBoxStyle, scale: number, t: number) => {
    st = s;
    r = layoutAt(blocks, s, m, scale, spacings(s)(t));
    used = [scale, t];
    return (fits = r.bottom - r.top <= avail && !(lists && r.wrapped));
  };
  const last = styles[styles.length - 1]!;
  const search = (minScale: number) => {
    for (const s of styles) for (let t = 0; t <= 1 + 1e-9; t += 0.2) {
      if (attempt(s, 1, Math.min(1, t))) return;
      if (r.bottom - r.top <= avail) break; // only a list is too wide: tighter gaps don't help
    }
    if (base.fixed) return;
    for (let s = 0.99; s >= minScale - 1e-9; s -= 0.01) {
      // tighten the gaps only as far as the height needs
      for (let t = 0; t <= 1 + 1e-9; t += 0.2) {
        if (attempt(last, s, lists && t < 1 ? t : 1)) return;
        if (r.bottom - r.top <= avail) break;
      }
    }
  };
  search(0.7);
  if (!fits && lists) {
    lists = false;
    search(last.minScale);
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
    style: st,
    top: y0,
    bottom: y0 + h,
    blocks: r.boxes,
  };
}
