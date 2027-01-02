// Editing operations on a list of content nodes: typing, deleting, caret moves, symbols, styles.
// The caret sits between nodes (`i`), or inside a coin / debt symbol at an offset in its number
// (`inner`). Each field type has its own input rules:
//   para    text-box paragraphs: what is typed for symbols (prefs.ts: "$" makes a coin, "VP" a shield), "*" / "+" marks
//           behind a coin's number, smart quotes, bold / italic
//   plain   title: smart quotes
//   credit  credits: smart quotes, "(c)" → ©
//   types   type line: space or "-" inserts " - " between types; types start with a capital
//   value   Treasure corner values: digits make a coin, "$", "@", "?", "x" for Fortune's ×2 (no VP)
//   cost    like value, plus "*" / "+" marks on the coin

import { isOwnSym, numbered, type Sym } from "../text/markup";
import { LONGEST_KEY, pref, typedKey } from "./prefs";
import { autoBold, plain, TYPE_SEP, type CharNode, type Node, type SymNode } from "./model";

export type Rules = "para" | "plain" | "credit" | "types" | "value" | "cost";

export interface Pos {
  i: number;
  inner?: number;
}

export interface Style {
  b?: boolean;
  i?: boolean;
}

export interface EditState {
  nodes: Node[];
  caret: Pos;
  /** Selection anchor (outer index); a selection exists when it differs from the caret. */
  anchor: number | null;
  /** Style for the next typed characters (toggled with no selection). */
  pending: Style | null;
  /** Letters typed into a cost or value that made nothing yet: the start of a symbol's shortcut, perhaps. */
  typed?: string;
}

/** Symbols that can be given a number; one that is there is always drawn, and can be edited. */
const takesNumber = (s: Sym): boolean => numbered.has(s) || pref("numerals");
export const valued = (n: Node | undefined): n is SymNode => !!n && n.t === "s" && (!!n.v || takesNumber(n.s));

export function selection(st: EditState): [number, number] | null {
  if (st.anchor === null || st.caret.inner !== undefined || st.anchor === st.caret.i) return null;
  return [Math.min(st.anchor, st.caret.i), Math.max(st.anchor, st.caret.i)];
}

function setCaret(st: EditState, p: Pos, keepPending = false): void {
  st.caret = p;
  st.anchor = null;
  delete st.typed;
  if (!keepPending) st.pending = null;
}

/** Removes the selection; returns true if there was one. */
export function deleteSelection(st: EditState): boolean {
  const sel = selection(st);
  if (!sel) return false;
  st.nodes.splice(sel[0], sel[1] - sel[0]);
  setCaret(st, { i: sel[0] });
  return true;
}

// --- type line separators -------------------------------------------------------------------

/** Start indices of the " - " separators. */
export function separators(nodes: readonly Node[]): number[] {
  const s = plain(nodes);
  if (s.length !== nodes.length) return [];
  const out: number[] = [];
  for (let i = s.indexOf(TYPE_SEP); i >= 0; i = s.indexOf(TYPE_SEP, i + TYPE_SEP.length)) out.push(i);
  return out;
}

/** The separator containing index i strictly inside it (i = start+1 or start+2), if any. */
function insideSeparator(nodes: readonly Node[], i: number): number | null {
  for (const s of separators(nodes)) if (i > s && i < s + TYPE_SEP.length) return s;
  return null;
}

/** Caret positions a field accepts (the type line skips the inside of separators). */
export function allowedPos(nodes: readonly Node[], rules: Rules, p: Pos): boolean {
  return rules !== "types" || insideSeparator(nodes, p.i) === null;
}

/** Collapses doubled separators and trims them at the ends (when the type line loses focus). */
export function normalizeTypes(nodes: Node[]): void {
  const parts = plain(nodes).split(/\s*-\s*|\s{2,}/).map((t) => t.trim()).filter(Boolean);
  const text = parts.join(TYPE_SEP);
  nodes.splice(0, nodes.length, ...[...text].map((c): CharNode => ({ t: "c", c })));
}

/** These work in costs and values whatever the preferences say. */
const ALWAYS: Record<string, Sym> = { $: "coin", "@": "debt" };

// --- typing -----------------------------------------------------------------------------------

function smartQuote(c: string, prev: Node | undefined): string {
  if (!pref("quotes")) return c;
  const opening = !prev || (prev.t === "c" && /[\s([{—–“‘-]/.test(prev.c));
  if (c === "'") return opening ? "‘" : "’";
  if (c === '"') return opening ? "“" : "”";
  return c;
}

/** Characters a coin / debt number accepts. */
function innerAllowed(c: string, rules: Rules, s: SymNode, at: number): boolean {
  if (/^[0-9?]$/.test(c)) return true;
  if (rules === "para" && /^[XxYy]$/.test(c)) return true;
  if ((c !== "*" && c !== "+") || (s.s !== "coin" && !isOwnSym(s.s)) || /[*+]$/.test(s.v)) return false;
  // the mark of a cost; in the text only right behind a number, as "$ + 1" and the like are words
  return rules === "cost" || (rules === "para" && !!s.v && at === s.v.length);
}

function styleFor(st: EditState): Style {
  const prev = st.nodes[st.caret.i - 1];
  const base: Style = prev && prev.t === "c" && prev.c !== "\n" ? { b: prev.b, i: prev.i } : {};
  return { ...base, ...st.pending };
}

function insertNode(st: EditState, n: Node): void {
  st.nodes.splice(st.caret.i, 0, n);
  setCaret(st, { i: st.caret.i + 1 }, true);
}

export function insertText(st: EditState, text: string, rules: Rules): void {
  deleteSelection(st);
  for (const c of text.replace(/\r\n?/g, "\n")) insertChar(st, c, rules);
}

function insertChar(st: EditState, c: string, rules: Rules): void {
  const n = st.nodes;
  if (st.caret.inner !== undefined) {
    const s = n[st.caret.i] as SymNode;
    const k = st.caret.inner;
    // Fortune's ×2: the × goes in front, wherever it is typed
    if (s.s === "coin" && (c === "×" ? rules !== "cost" : rules === "value" && /^[xX]$/.test(c))) {
      if (!s.v.startsWith("×")) {
        s.v = `×${s.v}`;
        st.caret = { i: st.caret.i, inner: k + 1 };
      }
      return;
    }
    if (innerAllowed(c, rules, s, k)) {
      s.v = s.v.slice(0, k) + c + s.v.slice(k);
      // in the text "$x" is an unknown number, but "$x2" multiplies
      if (rules === "para" && s.s === "coin" && /^[xX]\d/.test(s.v)) s.v = `×${s.v.slice(1)}`;
      st.caret = { i: st.caret.i, inner: k + 1 };
      return;
    }
    setCaret(st, { i: st.caret.i + 1 }, true);
  }
  const i = st.caret.i;
  const prev = n[i - 1];
  if (c === "\n") {
    if (rules === "para") insertNode(st, { t: "c", c: "\n" });
    return;
  }
  switch (rules) {
    case "value":
    case "cost": {
      const typed = (st.typed ?? "") + c, sym = typedKey(typed)?.to ?? ALWAYS[c];
      if (sym && sym !== "rule") insertSymbol(st, sym, rules);
      else if (/^[0-9?]$/.test(c)) {
        if (!pref("coin-cost")) return;
        // a plain number is a coin
        n.splice(i, 0, { t: "s", s: "coin", v: c, auto: true });
        setCaret(st, { i, inner: 1 });
      } else if (rules === "value" && /^[xX×]$/.test(c)) {
        if (valued(prev) && prev.s === "coin" && !prev.v.startsWith("×")) prev.v = `×${prev.v}`;
        else if (!prev) {
          n.splice(i, 0, { t: "s", s: "coin", v: "×", auto: true });
          setCaret(st, { i, inner: 1 });
        }
      } else if (rules === "cost" && (c === "*" || c === "+")) {
        if (valued(prev) && prev.s === "coin" && !/[*+]$/.test(prev.v)) prev.v += c;
      } else st.typed = typed;
      return;
    }
    case "types": {
      const s = plain(n);
      if (c === " " || c === "-") {
        if (i === 0) return;
        if (s.slice(i - TYPE_SEP.length, i) === TYPE_SEP) return; // already after a separator
        if (s.slice(i, i + TYPE_SEP.length) === TYPE_SEP) {
          setCaret(st, { i: i + TYPE_SEP.length });
          return;
        }
        n.splice(i, 0, ...[...TYPE_SEP].map((x): CharNode => ({ t: "c", c: x })));
        setCaret(st, { i: i + TYPE_SEP.length });
        return;
      }
      const atStart = i === 0 || s.slice(i - TYPE_SEP.length, i) === TYPE_SEP;
      insertNode(st, { t: "c", c: atStart ? c.toUpperCase() : c });
      return;
    }
    case "plain":
    case "credit": {
      insertNode(st, { t: "c", c: smartQuote(c, prev) });
      if (rules === "credit" && pref("copyright") && c === ")" && /\([cC]\)$/.test(plain(n.slice(Math.max(0, i - 2), i + 1)))) {
        n.splice(i - 2, 3, { t: "c", c: "©" });
        setCaret(st, { i: i - 1 });
      }
      return;
    }
    case "para": {
      let from = i;
      while (from > 0 && i - from < LONGEST_KEY && n[from - 1]!.t === "c") from--;
      const key = typedKey(plain(n.slice(from, i)) + c);
      if (key && key.to !== "rule") {
        const before = [...key.text].length - 1;
        n.splice(i - before, before);
        setCaret(st, { i: i - before }, true);
        insertSymbol(st, key.to, rules);
        return;
      }
      // no double spaces
      if (c === " " && ((prev && prev.t === "c" && prev.c === " ") || (n[i]?.t === "c" && (n[i] as CharNode).c === " "))) {
        if (n[i]?.t === "c" && (n[i] as CharNode).c === " ") setCaret(st, { i: i + 1 });
        return;
      }
      const style = styleFor(st);
      insertNode(st, { t: "c", c: smartQuote(c, prev), ...(style.b !== undefined ? { b: style.b } : {}), ...(style.i ? { i: true } : {}) });
      return;
    }
  }
}

export function insertSymbol(st: EditState, sym: Sym, rules: Rules): void {
  if ((rules === "value" || rules === "cost") && (sym === "vp" || sym === "sun" || sym === "book")) return; // costs and corners: no VP
  deleteSelection(st);
  const n = st.nodes;
  if (st.caret.inner !== undefined) {
    const s = n[st.caret.i] as SymNode;
    if (takesNumber(sym)) {
      // switch the symbol under the caret, keeping its number
      s.s = sym;
      s.auto = false;
      return;
    }
    setCaret(st, { i: st.caret.i + 1 });
  }
  const i = st.caret.i;
  const style = rules === "para" ? styleFor(st) : {};
  n.splice(i, 0, { t: "s", s: sym, v: "", ...(style.i ? { i: true } : {}) });
  setCaret(st, takesNumber(sym) ? { i, inner: 0 } : { i: i + 1 });
}

/** Pasted / internal content (paragraphs only). */
export function insertNodes(st: EditState, nodes: Node[]): void {
  deleteSelection(st);
  if (st.caret.inner !== undefined) setCaret(st, { i: st.caret.i + 1 });
  st.nodes.splice(st.caret.i, 0, ...nodes.map((x) => ({ ...x })));
  setCaret(st, { i: st.caret.i + nodes.length });
}

// --- deleting ---------------------------------------------------------------------------------

/** Backspace. Returns false at the very start (the caller may merge with the previous element). */
export function deleteBack(st: EditState, rules: Rules): boolean {
  if (deleteSelection(st)) return true;
  const n = st.nodes;
  let { i } = st.caret;
  const inner = st.caret.inner;
  if (inner !== undefined) {
    const s = n[i] as SymNode;
    if (inner > 0) {
      s.v = s.v.slice(0, inner - 1) + s.v.slice(inner);
      setCaret(st, { i, inner: inner - 1 });
      return true;
    }
    if (s.v === "") {
      n.splice(i, 1);
      setCaret(st, { i });
      return true;
    }
    setCaret(st, { i });
  }
  i = st.caret.i;
  if (i === 0) return false;
  const p = n[i - 1]!;
  if (valued(p) && p.v) {
    p.v = p.v.slice(0, -1);
    setCaret(st, { i: i - 1, inner: p.v.length });
    return true;
  }
  if (rules === "types" && plain(n).slice(i - TYPE_SEP.length, i) === TYPE_SEP) {
    n.splice(i - TYPE_SEP.length, TYPE_SEP.length);
    setCaret(st, { i: i - TYPE_SEP.length });
    return true;
  }
  n.splice(i - 1, 1);
  setCaret(st, { i: i - 1 });
  return true;
}

/** Delete. Returns false at the very end. */
export function deleteForward(st: EditState, rules: Rules): boolean {
  if (deleteSelection(st)) return true;
  const n = st.nodes;
  const { i, inner } = st.caret;
  if (inner !== undefined) {
    const s = n[i] as SymNode;
    if (inner < s.v.length) {
      s.v = s.v.slice(0, inner) + s.v.slice(inner + 1);
      return true;
    }
    if (s.v === "") {
      n.splice(i, 1);
      setCaret(st, { i });
      return true;
    }
    setCaret(st, { i: i + 1 });
    return deleteForward(st, rules);
  }
  if (i >= n.length) return false;
  const q = n[i]!;
  if (valued(q) && q.v) {
    q.v = q.v.slice(1);
    setCaret(st, { i, inner: 0 });
    return true;
  }
  if (rules === "types" && plain(n).slice(i, i + TYPE_SEP.length) === TYPE_SEP) {
    n.splice(i, TYPE_SEP.length);
    return true;
  }
  n.splice(i, 1);
  return true;
}

// --- caret moves -----------------------------------------------------------------------------

const isWordChar = (n: Node | undefined) => !!n && (n.t === "s" || /[\p{L}\p{N}’']/u.test(n.c));

/** One step left / right. Returns false when already at that end. */
export function moveH(st: EditState, dir: -1 | 1, extend: boolean, word: boolean, rules: Rules): boolean {
  const n = st.nodes;
  const sel = selection(st);
  if (!extend && sel) {
    setCaret(st, { i: dir < 0 ? sel[0] : sel[1] });
    return true;
  }
  let { i, inner } = st.caret;
  if (extend || word) {
    if (inner !== undefined) {
      i = dir > 0 ? i + 1 : i;
      inner = undefined;
    } else {
      if ((dir < 0 && i === 0) || (dir > 0 && i === n.length)) return false;
      if (word) {
        // skip spaces, then the word
        if (dir > 0) {
          while (i < n.length && !isWordChar(n[i])) i++;
          while (i < n.length && isWordChar(n[i])) i++;
        } else {
          while (i > 0 && !isWordChar(n[i - 1])) i--;
          while (i > 0 && isWordChar(n[i - 1])) i--;
        }
      } else i += dir;
    }
    while (!allowedPos(n, rules, { i })) i += dir;
    const anchor = extend ? (st.anchor ?? st.caret.i) : null;
    st.caret = { i };
    st.anchor = anchor;
    st.pending = null;
    return true;
  }
  let p: Pos;
  if (dir > 0) {
    if (inner !== undefined) p = inner < (n[i] as SymNode).v.length ? { i, inner: inner + 1 } : { i: i + 1 };
    else if (i >= n.length) return false;
    else p = valued(n[i]) ? { i, inner: 0 } : { i: i + 1 };
  } else {
    if (inner !== undefined) p = inner > 0 ? { i, inner: inner - 1 } : { i };
    else if (i <= 0) return false;
    else p = valued(n[i - 1]) ? { i: i - 1, inner: (n[i - 1] as SymNode).v.length } : { i: i - 1 };
  }
  while (!allowedPos(n, rules, p)) p = { i: p.i + dir };
  setCaret(st, p);
  return true;
}

export function selectAll(st: EditState): void {
  st.anchor = 0;
  st.caret = { i: st.nodes.length };
  st.pending = null;
}

/** Selects the word around index i. */
export function selectWord(st: EditState, i: number): void {
  const n = st.nodes;
  let a = Math.min(i, n.length), b = a;
  if (!isWordChar(n[a]) && isWordChar(n[a - 1])) a--;
  if (isWordChar(n[a])) {
    while (a > 0 && isWordChar(n[a - 1])) a--;
    b = a;
    while (b < n.length && isWordChar(n[b])) b++;
  }
  st.anchor = a;
  st.caret = { i: b };
  st.pending = null;
}

// --- styles ----------------------------------------------------------------------------------

/** Whether the selection (or the caret's typing style) is bold / italic. */
export function styleState(st: EditState, key: "b" | "i"): boolean {
  const n = st.nodes;
  const auto = key === "b" ? autoBold(n) : null;
  const eff = (k: number) => (key === "b" ? (n[k]!.b ?? auto![k]!) : !!n[k]!.i);
  const sel = selection(st);
  if (sel) {
    for (let k = sel[0]; k < sel[1]; k++) if (n[k]!.t === "s" || (n[k] as CharNode).c.trim()) if (!eff(k)) return false;
    return true;
  }
  if (st.pending?.[key] !== undefined) return st.pending[key]!;
  const k = st.caret.i - 1;
  return k >= 0 && n[k]!.t === "c" ? eff(k) : false;
}

/** Bold / italic on the selection, or for the next typed characters. */
export function toggleStyle(st: EditState, key: "b" | "i"): void {
  const on = !styleState(st, key);
  const sel = selection(st);
  if (sel) {
    for (let k = sel[0]; k < sel[1]; k++) {
      const x = st.nodes[k]!;
      if (key === "b") x.b = on;
      else x.i = on || undefined;
    }
    return;
  }
  st.pending = { ...st.pending, [key]: on };
}

/** Plain text of a range (clipboard). Symbols become their shortcuts where they have one. */
export function textOf(nodes: readonly Node[]): string {
  return nodes.map((n) => (n.t === "c" ? n.c : n.s === "coin" ? `$${n.v}` : n.s === "vp" ? `VP${n.v}` : n.s === "debt" ? `@${n.v}` : n.s === "potion" ? `^${n.v}` : isOwnSym(n.s) ? n.v : "")).join("");
}
