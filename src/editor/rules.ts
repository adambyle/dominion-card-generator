// The text about a card in the Rules view: what is typed there, on top of edit.ts, which the text on the card uses too.
//
// The text is one list of nodes. A line ends with "\n"; a line of a bulleted list starts with BULLET, which is
// drawn as the bullet, so the caret is never in front of it.

import { deleteBack, insertNodes, insertText, moveH, selection, type EditState } from "./edit";
import { chars, plain, type EditorDoc, type Node } from "./model";

const BULLET = "•";

const isChar = (n: Node | undefined, c: string) => n?.t === "c" && n.c === c;

export interface RuleLine {
  bullet: boolean;
  /** Without the bullet. */
  nodes: Node[];
  /** Index of the first of `nodes` in the whole text. */
  start: number;
}

export function ruleLines(nodes: readonly Node[]): RuleLine[] {
  const out: RuleLine[] = [];
  for (let from = 0, i = 0; i <= nodes.length; i++) {
    if (i < nodes.length && !isChar(nodes[i], "\n")) continue;
    const bullet = from < i && isChar(nodes[from], BULLET), start = from + Number(bullet);
    out.push({ bullet, nodes: nodes.slice(start, i), start });
    from = i + 1;
  }
  return out;
}

export function joinLines(lines: readonly Pick<RuleLine, "bullet" | "nodes">[]): Node[] {
  return lines.flatMap(({ bullet, nodes }, i) => [...(i ? chars("\n") : []), ...(bullet ? chars(BULLET) : []), ...nodes]);
}

/** Puts the text on a card; without any, the card has none. */
export function setRules(doc: EditorDoc, nodes: readonly Node[]): void {
  if (nodes.length) doc.rules = structuredClone(nodes) as Node[];
  else delete doc.rules;
}

/** Replaces nodes; what is after them, the caret and the selection move along. */
function splice(st: EditState, at: number, remove: number, put: Node[] = []): void {
  st.nodes.splice(at, remove, ...put);
  const move = (p: number) => (p >= at + remove ? p + put.length - remove : Math.min(p, at));
  st.caret = { ...st.caret, i: move(st.caret.i) };
  if (st.anchor !== null) st.anchor = move(st.anchor);
}

const lineStarts = (n: readonly Node[], i: number) => i === 0 || isChar(n[i - 1], "\n");
const onBullet = (n: readonly Node[], i: number) => lineStarts(n, i) && isChar(n[i], BULLET);

/** Bullets only stand at the start of a line, nothing but text has a style, and the caret is after the bullet. */
export function tidy(st: EditState): void {
  const n = st.nodes;
  for (let i = n.length - 1; i >= 0; i--) if (isChar(n[i], BULLET) && !lineStarts(n, i)) splice(st, i, 1);
  for (const x of n) if (isChar(x, BULLET) || isChar(x, "\n")) delete x.b, delete x.i;
  if (st.caret.inner === undefined && onBullet(n, st.caret.i)) st.caret = { i: st.caret.i + 1 };
  if (st.anchor !== null && onBullet(n, st.anchor)) st.anchor++;
}

const outer = (st: EditState) => st.caret.i;
/** The index of the line that a place in the text is in. */
const lineOf = (lines: readonly RuleLine[], i: number) => lines.filter((l) => l.start - Number(l.bullet) <= i).length - 1;
const lineAt = (st: EditState, i = outer(st)): RuleLine => {
  const lines = ruleLines(st.nodes);
  return lines[lineOf(lines, i)]!;
};

export function type(st: EditState, text: string): void {
  const line = lineAt(st), before = plain(st.nodes.slice(line.start, outer(st)));
  // "- " and "* " start a list; the bullet brings its own space
  if (text === " " && !selection(st) && st.caret.inner === undefined && outer(st) === line.start + before.length) {
    if (line.bullet && !before) return;
    if (!line.bullet && /^[-*]$/.test(before)) return splice(st, line.start, 1, chars(BULLET));
  }
  insertText(st, text.replace(/\r\n?/g, "\n").replace(/^[^\S\n]*[-*•·‣◦][^\S\n]+/gm, BULLET), "para");
  tidy(st);
}

export function paste(st: EditState, nodes: Node[]): void {
  insertNodes(st, nodes);
  tidy(st);
}

/** Enter: another line like this one; on an empty bullet, the list ends. */
export function newLine(st: EditState): void {
  if (!selection(st)) {
    const line = lineAt(st);
    if (line.bullet && !line.nodes.length) return splice(st, line.start - 1, 1);
  }
  const { bullet } = lineAt(st, selection(st)?.[0]);
  insertNodes(st, chars(bullet ? `\n${BULLET}` : "\n"));
  tidy(st);
}

/** When everything is selected, the first bullet is too, which the caret can't reach. */
export function takeAll(st: EditState): void {
  const sel = selection(st);
  if (sel && sel[0] <= ruleLines(st.nodes)[0]!.start && sel[1] === st.nodes.length) [st.anchor, st.caret] = [0, { i: sel[1] }];
}

export function erase(st: EditState): void {
  takeAll(st);
  deleteBack(st, "para");
  tidy(st);
}

/** One step with an arrow key. */
export function step(st: EditState, dir: -1 | 1): void {
  moveH(st, dir, false, false, "para");
  if (st.caret.inner !== undefined || !onBullet(st.nodes, st.caret.i)) return;
  st.caret = { i: dir > 0 || st.caret.i === 0 ? st.caret.i + 1 : st.caret.i - 1 };
}

const chosen = (st: EditState): RuleLine[] => {
  const [from, to] = selection(st) ?? [outer(st), outer(st)], lines = ruleLines(st.nodes);
  return lines.slice(lineOf(lines, from), lineOf(lines, to) + 1);
};

export const isList = (st: EditState): boolean => chosen(st).every((l) => l.bullet);

/** Makes the selected lines a list, or plain lines again. */
export function toggleList(st: EditState): void {
  const on = !isList(st);
  for (const l of chosen(st).reverse()) if (l.bullet !== on) splice(st, on ? l.start : l.start - 1, on ? 0 : 1, on ? chars(BULLET) : []);
  tidy(st);
}
