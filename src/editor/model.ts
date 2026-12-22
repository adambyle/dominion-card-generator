// The editor's card document. Every editable part holds a list of content nodes: characters (with
// optional bold / italic overrides) and symbols (coin, debt, potion, VP, Sun). Coins and debt carry
// their number inside them; a VP's number is the digits typed right before it.
//
// The document converts to the renderers' CardDoc: text-box elements become layout blocks, value
// fields become rows of pieces. Content indices travel along (src) so the editor can map the
// rendered glyphs back to caret positions.

import type { CardDoc } from "../render/card";
import type { CardColors, ColorName } from "../render/colors";
import type { ValuePiece } from "../render/cost";
import { LANDSCAPE_LAYOUT, type LandscapeDoc } from "../render/landscape";
import { isVanilla, parseMarkup, type BigPart, type Block, type Run, type Sym } from "../text/markup";

export type CharNode = { t: "c"; c: string; b?: boolean; i?: boolean };
export type SymNode = { t: "s"; s: Sym; v: string; b?: boolean; i?: boolean; auto?: boolean };
export type Node = CharNode | SymNode;

export type ElementKind = "para" | "value" | "rule";

export interface TextElement {
  id: number;
  kind: ElementKind;
  nodes: Node[];
  /** Extra space above / below (proof px). */
  mt: number;
  mb: number;
  /** Set by "To small text": the element stays a paragraph even if it is only symbols. */
  small?: boolean;
  /** "left": the lines share a left edge and the block is centered (choice lists). */
  align?: "left";
}

export type BoxStyleChoice = "auto" | "half" | "edges";
export type ColorChoice = "auto" | ColorName;

export interface EditorDoc {
  v: 1;
  title: Node[];
  types: Node[];
  cost: Node[];
  cornerLeft: Node[];
  cornerRight: Node[];
  creditLeft: Node[];
  creditRight: Node[];
  /** Text on the Heirloom scroll; empty = no scroll. */
  heirloom: Node[];
  /** Set icon key ("" = none). */
  icon: string;
  elements: TextElement[];
  /** Fixed text sizes (px) and body line pitch (em); absent = automatic. */
  text?: { body: number; lead?: number; pitch?: number };
  /** Landscape title lettering (a real card's); absent = the type's usual. */
  titleStyle?: { size: number; stretch: number; x: number; cy: number };
  boxStyle: BoxStyleChoice;
  color1: ColorChoice;
  /** "none" forces a single-color card. */
  color2: ColorChoice | "none";
}

export type FieldId = "title" | "types" | "cost" | "cornerLeft" | "cornerRight" | "creditLeft" | "creditRight" | "heirloom";

/** Colors the frame assets support, for the type-color overrides. */
export const CARD_COLORS: ColorName[] = ["action", "treasure", "victory", "reaction", "duration", "reserve", "night", "ruins", "shelter", "curse"];

/** Set icons (assets/icons). */
export const SET_ICONS: [key: string, name: string][] = [
  ["dominion", "Dominion"], ["intrigue", "Intrigue"], ["seaside", "Seaside"], ["alchemy", "Alchemy"], ["prosperity", "Prosperity"],
  ["cornucopia-guilds", "Cornucopia & Guilds"], ["cornucopia", "Cornucopia"], ["guilds", "Guilds"], ["hinterlands", "Hinterlands"],
  ["dark-ages", "Dark Ages"], ["adventures", "Adventures"], ["empires", "Empires"], ["nocturne", "Nocturne"], ["renaissance", "Renaissance"],
  ["menagerie", "Menagerie"], ["allies", "Allies"], ["plunder", "Plunder"], ["rising-sun", "Rising Sun"], ["promo", "Promo"],
];

export const TYPE_SEP = " - ";

let nextId = 1;
export function newId(): number {
  return nextId++;
}
/** Keeps fresh ids above the ones in a loaded document. */
export function noteIds(doc: EditorDoc): void {
  for (const e of doc.elements) nextId = Math.max(nextId, e.id + 1);
}

export function chars(text: string): CharNode[] {
  return [...text].map((c) => ({ t: "c", c }));
}

export function plain(nodes: readonly Node[]): string {
  return nodes.map((n) => (n.t === "c" ? n.c : "")).join("");
}

export function newElement(kind: ElementKind = "para", nodes: Node[] = []): TextElement {
  return { id: newId(), kind, nodes, mt: 0, mb: 0 };
}

export function newDoc(): EditorDoc {
  return {
    v: 1,
    title: [],
    types: [],
    cost: [],
    cornerLeft: [],
    cornerRight: [],
    creditLeft: [],
    creditRight: [],
    heirloom: [],
    icon: "",
    elements: [],
    boxStyle: "auto",
    color1: "auto",
    color2: "auto",
  };
}

export function typesOf(doc: EditorDoc): string[] {
  return plain(doc.types).split(TYPE_SEP).map((t) => t.trim()).filter(Boolean);
}

/** True when an element has nothing visible (it is removed when it loses focus). */
export function isEmpty(el: TextElement): boolean {
  return el.kind !== "rule" && el.nodes.every((n) => n.t === "c" && /\s/.test(n.c));
}

// --- auto bold -----------------------------------------------------------------------------

/** Placeholder characters for symbols, so keyword patterns can be regular expressions. */
const PH: Record<Sym, string> = { coin: "\uE000", debt: "\uE001", potion: "\uE002", vp: "\uE003", sun: "\uE004" };

function flat(nodes: readonly Node[]): string {
  return nodes.map((n) => (n.t === "c" ? n.c : PH[n.s])).join("");
}

const KEYWORDS = [
  // +1 Card, +2 Actions, +1 Buy, +1 Coffers, +1 Villager, +1 Favor (any number)
  /\+\d+ (?:Cards?|Actions?|Buys?|Coffers?|Villagers?|Favors?)(?![\p{L}])/gu,
  // a plus before any symbol: +$2, +debt, + Sun, +potion
  /\+ ?[\uE000-\uE004]/gu,
  // +1 VP, +1 Sun
  /\+\d+ ?[\uE003\uE004]/gu,
  /(?<![\p{L}])Setup:/gu,
];

/** Which nodes are bold by default (Dominion's +X keywords and "Setup:"). */
export function autoBold(nodes: readonly Node[]): boolean[] {
  const s = flat(nodes);
  const out = new Array<boolean>(nodes.length).fill(false);
  for (const re of KEYWORDS) {
    re.lastIndex = 0;
    for (let m = re.exec(s); m; m = re.exec(s)) for (let k = m.index; k < m.index + m[0].length; k++) out[k] = true;
  }
  return out;
}

export function boldAt(nodes: readonly Node[], auto: readonly boolean[], i: number): boolean {
  return nodes[i]!.b ?? auto[i]!;
}

// --- conversion to layout runs -------------------------------------------------------------

const isDigit = (c: string) => /^[0-9?]$/.test(c);
const isSign = (c: string) => c === "+" || c === "-" || c === "−";
/** A folded sign or number must start a word. */
const wordStart = (nodes: readonly Node[], i: number) => {
  const p = nodes[i - 1];
  return !p || (p.t === "c" && /[\s(“"]/.test(p.c));
};

/** Signs before coins / debt and numbers before VP shields are drawn as part of the symbol. */
function folds(nodes: readonly Node[]): Map<number, { signSrc?: number; valueSrc?: number; value: string; sign: string }> {
  const out = new Map<number, { signSrc?: number; valueSrc?: number; value: string; sign: string }>();
  nodes.forEach((n, i) => {
    if (n.t !== "s") return;
    if (n.s === "coin" || n.s === "debt") {
      const p = nodes[i - 1];
      if (p && p.t === "c" && isSign(p.c) && wordStart(nodes, i - 1)) out.set(i, { signSrc: i - 1, value: n.v, sign: p.c === "+" ? "+" : "-" });
    } else if (n.s === "vp") {
      // "1VP" or "1 VP": the number (and a single space) belong to the shield
      const gap = nodes[i - 1]?.t === "c" && (nodes[i - 1] as CharNode).c === " " ? 1 : 0;
      let j = i - gap;
      while (j > 0 && nodes[j - 1]!.t === "c" && isDigit((nodes[j - 1] as CharNode).c)) j--;
      if (j === i - gap) return;
      let signSrc: number | undefined;
      const p = nodes[j - 1];
      if (p && p.t === "c" && isSign(p.c) && wordStart(nodes, j - 1)) signSrc = j - 1;
      else if (!wordStart(nodes, j)) return;
      out.set(i, { signSrc, valueSrc: j, value: plain(nodes.slice(j, i - gap)), sign: signSrc === undefined ? "" : (nodes[signSrc] as CharNode).c === "+" ? "+" : "-" });
    }
  });
  return out;
}

export function toRuns(nodes: readonly Node[]): Run[] {
  const auto = autoBold(nodes);
  const fold = folds(nodes);
  const consumed = new Set<number>();
  for (const [i, f] of fold) {
    if (f.signSrc !== undefined) consumed.add(f.signSrc);
    if (f.valueSrc !== undefined) for (let k = f.valueSrc; k < i; k++) consumed.add(k);
  }
  const runs: Run[] = [];
  nodes.forEach((n, i) => {
    if (consumed.has(i)) return;
    const bold = boldAt(nodes, auto, i);
    const italic = !!n.i;
    if (n.t === "s") {
      const f = fold.get(i);
      runs.push({
        kind: "sym", sym: n.s, sign: f?.sign ?? "", value: n.s === "vp" ? (f?.value ?? "") : n.v, bold, italic,
        src: i, signSrc: f?.signSrc, valueSrc: f?.valueSrc,
      });
      return;
    }
    if (n.c === "\n") {
      runs.push({ kind: "break", src: i });
      return;
    }
    const prev = runs[runs.length - 1];
    if (prev && prev.kind === "text" && prev.bold === bold && prev.italic === italic && prev.src! + prev.text.length === i) prev.text += n.c;
    else runs.push({ kind: "text", text: n.c, bold, italic, src: i });
  });
  return runs;
}

/** Big value pieces when the content is only values: $2, 2 VP, debt, potion (spaces allowed). */
export function bigParts(nodes: readonly Node[]): BigPart[] | null {
  const fold = folds(nodes);
  const parts: BigPart[] = [];
  const used = new Set<number>();
  for (const [i, f] of fold) {
    // "+$2" is a vanilla line, not a big value; "-2 VP" is one (Miserable)
    if (f.signSrc !== undefined) {
      if (f.sign !== "-" || nodes[i]!.t !== "s" || (nodes[i] as { s: Sym }).s !== "vp") return null;
      used.add(f.signSrc);
    }
    if (f.valueSrc !== undefined) for (let k = f.valueSrc; k < i; k++) used.add(k);
  }
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]!;
    if (used.has(i)) continue;
    if (n.t === "c") {
      if (n.c === " ") continue;
      return null;
    }
    if (n.s === "sun") return null;
    if ((n.s === "coin" || n.s === "debt") && !n.v) return null;
    if (n.s === "vp") {
      const f = fold.get(i);
      if (!f) return null;
      parts.push({ sym: "vp", value: (f.sign === "-" ? "-" : "") + f.value, src: i, valueSrc: f.signSrc ?? f.valueSrc });
      continue;
    }
    parts.push({ sym: n.s, value: n.v, src: i });
  }
  return parts.length ? parts : null;
}

export function toBlock(el: TextElement): Block {
  const m = { mt: el.mt, mb: el.mb };
  if (el.kind === "rule") return { kind: "divider", ...m };
  if (el.kind === "value") {
    const parts = bigParts(el.nodes);
    if (parts) return { kind: "big", parts, ...m };
  }
  const runs = toRuns(el.nodes);
  if (el.align === "left") return { kind: "para", runs, vanilla: false, align: "left", ...m };
  return { kind: "para", runs, vanilla: runs.some((r) => r.kind !== "break") && isVanilla(runs), ...m };
}

/** A value field (cost, corners) as a row of pieces. Stray digits count as a coin. */
export function valuePieces(nodes: readonly Node[]): ValuePiece[] {
  const fold = folds(nodes);
  const out: ValuePiece[] = [];
  let digits = "";
  let digitsSrc = 0;
  const flush = () => {
    if (digits) out.push({ sym: "coin", value: digits, src: digitsSrc });
    digits = "";
  };
  const used = new Set<number>();
  for (const [i, f] of fold) if (f.valueSrc !== undefined) for (let k = f.valueSrc; k < i; k++) used.add(k);
  nodes.forEach((n, i) => {
    if (used.has(i)) return;
    if (n.t === "c") {
      if (isDigit(n.c)) {
        if (!digits) digitsSrc = i;
        digits += n.c;
      }
      return;
    }
    flush();
    if (n.s === "sun") return;
    if (n.s === "vp") {
      const f = fold.get(i);
      out.push({ sym: "vp", value: f?.value ?? "", src: i, valueSrc: f?.valueSrc });
    } else out.push({ sym: n.s, value: n.s === "potion" ? "" : n.v, src: i });
  });
  flush();
  return out;
}

export function colorOverrides(doc: EditorDoc, types: string[]): Partial<CardColors> | undefined {
  const o: Partial<CardColors> = {};
  if (doc.color1 !== "auto") {
    o.banner1 = doc.color1;
    o.box1 = doc.color1;
  }
  if (doc.color2 === "none") {
    o.banner2 = null;
    o.box2 = null;
  } else if (doc.color2 !== "auto") {
    o.banner2 = doc.color2;
    o.box2 = doc.color2;
  }
  if (doc.color1 === "night" || doc.color2 === "night") o.night = true;
  else if (doc.color1 !== "auto" || doc.color2 !== "auto") o.night = types.includes("Night");
  return Object.keys(o).length ? o : undefined;
}

/** The renderers' input (portrait and landscape share it). */
export function toCardDoc(doc: EditorDoc): CardDoc & LandscapeDoc {
  const types = typesOf(doc).map((t) => t[0]!.toUpperCase() + t.slice(1));
  return {
    title: plain(doc.title),
    types,
    typeLine: plain(doc.types),
    cost: {},
    // costs and Treasure corners never show VP (older saved cards may still hold one)
    costRow: valuePieces(doc.cost).filter((p) => p.sym !== "vp"),
    corners: {
      left: valuePieces(doc.cornerLeft).filter((p) => p.sym !== "vp"),
      right: valuePieces(doc.cornerRight).filter((p) => p.sym !== "vp"),
    },
    blocks: doc.elements.map(toBlock),
    creditLeft: plain(doc.creditLeft),
    credit: plain(doc.creditRight),
    heirloom: plain(doc.heirloom).trim() ? plain(doc.heirloom) : undefined,
    icon: doc.icon || undefined,
    textStyle: doc.text && {
      fixed: true, bodySize: doc.text.body,
      vanillaSize: doc.text.lead ?? doc.text.body * 1.025,
      ...(doc.text.pitch ? { bodyPitch: doc.text.pitch } : {}),
    },
    landscape: doc.titleStyle && { title: { ...LANDSCAPE_LAYOUT.title, maxWidth: 870, ...doc.titleStyle } },
    colors: colorOverrides(doc, types),
    boxStyle: doc.boxStyle === "half" ? "fill" : doc.boxStyle === "edges" ? "edge" : undefined,
  };
}

// --- markup → elements (dev tools: load a real card into the editor) ----------------------

export function elementsFromMarkup(text: string): TextElement[] {
  const out: TextElement[] = [];
  for (const b of parseMarkup(text)) {
    if (b.kind === "divider") out.push(newElement("rule"));
    else if (b.kind === "big") {
      const nodes: Node[] = [];
      b.parts.forEach((p, k) => {
        if (k) nodes.push({ t: "c", c: " " });
        if (p.sym === "vp") nodes.push(...chars(p.value), { t: "s", s: "vp", v: "" });
        else nodes.push({ t: "s", s: p.sym, v: p.value });
      });
      out.push(newElement("value", nodes));
    } else {
      const nodes: Node[] = [];
      for (const r of b.runs) {
        if (r.kind === "break") nodes.push({ t: "c", c: "\n" });
        else if (r.kind === "text") for (const c of r.text) nodes.push({ t: "c", c, b: r.bold, i: r.italic || undefined });
        else {
          const sign = r.sign === "-" ? "−" : r.sign;
          if (r.sym === "vp") nodes.push(...chars(sign + r.value), { t: "s", s: "vp", v: "" });
          else if (r.sym === "sun" && sign) nodes.push(...chars(`${sign}${r.value || "1"} `), { t: "s", s: "sun", v: "" });
          else nodes.push(...chars(sign), { t: "s", s: r.sym, v: r.sym === "coin" || r.sym === "debt" ? r.value : "" });
        }
      }
      // keep only the bold flags that differ from the automatic ones
      const auto = autoBold(nodes);
      nodes.forEach((n, i) => {
        if (n.t === "c") n.b = n.b === auto[i] ? undefined : n.b;
      });
      const el = newElement("para", nodes);
      if (b.align) el.align = b.align;
      out.push(el);
    }
  }
  return out;
}

/** Value-field nodes from a cost record (dev tools). */
export function costNodes(cost: { coin: number | null; debt: number; potion: boolean } | null): Node[] {
  if (!cost) return [];
  const out: Node[] = [];
  if (cost.coin !== null && !(cost.coin === 0 && (cost.debt || cost.potion))) out.push({ t: "s", s: "coin", v: String(cost.coin) });
  if (cost.debt) out.push({ t: "s", s: "debt", v: String(cost.debt) });
  if (cost.potion) out.push({ t: "s", s: "potion", v: "" });
  return out;
}
