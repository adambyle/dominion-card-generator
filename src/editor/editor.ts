// The card editor: an overlay on the rendered card. Hovering shows each editable part's outline;
// clicking one puts a caret in it. The text box holds a stack of elements (paragraphs, big values,
// dividers); their outlines can be clicked to select them, then dragged to reorder, resized at the
// top / bottom edge (extra margins), or deleted. While text is being edited a small toolbar beside the
// card offers symbols, bold and italic; everything else is in the properties pane (src/app/).

import { ASSET_BASE } from "../assets/paths";
import { applyChanges, arrangeLike, changesOf, placeAfter } from "./changes";
import type { Place } from "../cloud/ops";
import { addOutside, differs, docOf, newHistory, type History, type Snapshot, type Target } from "./history";
import { colorsLeftAlone } from "./cardcolors";
import { isRuleKey, pref } from "./prefs";
import { lateAddition, nextAddition, wordsIn, type Shortcut } from "./shortcuts";
import { SYMBOLS, symbolTitle } from "./symbols";
import { applyHints, type Hint } from "./wording";
import { FONTS } from "../render/fonts";
import type { ScrollKind } from "../render/card";
import type { PartInfo, Rect, RenderInfo } from "../render/info";
import { artAt, placeArt } from "../render/tweak";
import type { OwnSym, Sym } from "../text/markup";
import { pieceScale } from "../render/cost";
import {
  deleteBack, deleteForward, deleteSelection, insertNodes, insertSymbol, insertText, moveH, normalizeTypes,
  selectAll, selection, selectWord, styleState, textOf, toggleStyle, type EditState, type Pos, type Rules,
} from "./edit";
import {
  type SetStyle, autoCorners, cardTypes, chars, cornerNodes, inferredCorner, cornersMatch, fillCorners, isCorner, isEmpty, isValueField, keepScroll, mirrorCorner, SCROLL_START, scrollOf, settleCorners, newBeside, plain, setArtPlace, setPieceMove, setTextBox, setTweak, hasText, settleKind, shapeOf, tweakOf, type Shape, type EditorDoc, type FieldId, type Node, type SymNode, type TextElement, type ValueFieldId,
ownSymbolsOf,
} from "./model";
import { inkOfPart, snapEdge, snapLines, snapMove, type Guide, type PartId } from "./snap";
import { elementStops, hitStop, lineFieldStops, stopFor, toPage, valueFieldStops, type StopMap } from "./stops";

/** With more symbols than this of its own, only those on the card have a button. */
const MANY_SYMBOLS = 8;

/** One of the set's own symbols, and its picture. */
export interface SymbolChoice {
  key: OwnSym;
  name: string;
  src: string;
}

/** A handle of a part's outline: corners change its size, sides its width. */
type Edge = "nw" | "ne" | "sw" | "se" | "n" | "s" | "w" | "e";

type Hit =
  | { kind: "field"; id: FieldId }
  | { kind: "el"; id: number; border: boolean }
  | { kind: "handle"; id: number; edge: "top" | "bottom" }
  | { kind: "area"; at: "start" | "end" }
  | { kind: "part"; id: PartId }
  | { kind: "partHandle"; id: PartId; edge: Edge }
  /** One symbol of a cost or corner value, while they are moved one by one. */
  | { kind: "piece"; id: ValueFieldId; src: number }
  | { kind: "art" };

type Drag =
  | { kind: "text"; target: Target; anchor: number }
  | { kind: "move"; id: number; x: number; y: number; moved: boolean; edit: Pos | null; drop: number | null }
  | { kind: "resize"; id: number; edge: "top" | "bottom"; y: number; start: number; recorded?: boolean }
  /** `again`: the part was selected before, so a click without a move goes to what is under it. */
  | { kind: "part"; id: PartId; x: number; y: number; dx: number; dy: number; ink: Rect; lines: Guide[]; moved: boolean; again: boolean }
  /** `dx`, `dy`: the symbol's own move at the start. */
  | { kind: "piece"; id: ValueFieldId; src: number; x: number; y: number; dx: number; dy: number; ink: Rect; lines: Guide[]; moved: boolean; again: boolean }
  | { kind: "partSize"; id: PartId; edge: Edge; x: number; y: number; rect: Rect; part: PartInfo | null; lines: Guide[]; moved: boolean }
  | { kind: "pan"; x: number; y: number; rect: Rect; moved: boolean };

const RULES: Record<FieldId, Rules> = {
  title: "plain", types: "types", cost: "cost", cornerLeft: "value", cornerRight: "value", creditLeft: "credit", creditRight: "credit", heirloom: "credit",
};
const FIELDS: FieldId[] = ["title", "cornerLeft", "cornerRight", "types", "cost", "creditLeft", "creditRight", "heirloom"];
const PLACEHOLDER: Partial<Record<FieldId, string>> = {
  title: "Card Name", types: "Types", creditLeft: "Illustration credit", creditRight: "Copyright", heirloom: "Heirloom: …",
};

const PLAIN_TITLE: Partial<Record<Shape, string>> = { "pile-marker": "Title", mat: "Title (optional)" };

/** Screen-px sizes of the editing chrome. */
const BORDER = 7;
const HANDLE = { w: 24, hit: 8 };
const SLOT_PAD = 16;
/** Outline that moves a line of text (thinner than a text-box element's: these are small). */
const FIELD_BORDER = 4;
/** How near (screen px) the corners and sides react, and lines attract. */
const GRIP = 7;
const REACH = 6;
const GUIDE = "#f0329b";
/** A resized edge snaps to its natural position within this many screen px. */
const SNAP = 10;

/** Drop indicator and text selection; matches --select in style.css. */
const ACCENT = "#1f7fe8";
const SELECTION = "rgba(31,127,232,0.3)";
/** Outline fade (ms); matches .box in style.css. */
const FADE = 140;

export interface EditorHost {
  wrap: HTMLElement;
  /** What the set says about how its cards look. */
  style(): SetStyle;
  canvas: HTMLCanvasElement;
  overlay: HTMLCanvasElement;
  /** Layer for the hover / active outlines (DOM, so they can fade). */
  boxes: HTMLElement;
  input: HTMLTextAreaElement;
  caret: HTMLElement;
  toolbar: HTMLElement;
  /** Says how to move and zoom the art while it is selected. */
  artHint: HTMLElement;
  /** The part of the window the card is shown in; the toolbar stays inside it. */
  stage: HTMLElement;
  /** Opens the window with all of the set's own symbols. */
  pickSymbol(): void;
  /** The document changed: re-render. */
  onChange(): void;
  /** Something the panes show may have changed (the document, the selection, the layout). */
  onState(): void;
  /** A change began, with the name of its undo step. `part`: what was changed on the card itself, once each time it is entered. */
  onStep(step: string, part: Target | PartId | "art" | null): void;
  /** Somebody else who is typing in a line or paragraph right now. */
  typist(part: FieldId | number): string | null;
  taken(who: string): void;
  /** Art: open the file picker, or take what was pasted (an image or a link to one). */
  pickArt(): void;
  pasteArt(data: DataTransfer): boolean;
  hasArt(): boolean;
  /** The card has art, but the picture isn't in this browser. */
  artAway(): boolean;
  /** A right-click on the card, or the menu key; what it is about is selected by then. */
  menu(at: { x: number; y: number }): void;
}

/** Somebody else who is on this card. */
export interface Other {
  at: Place;
  initials: string;
  color: string;
}

/** Text that has become a large value, or stopped being one; growing is up to the user's preference. */
const settle = (el: TextElement): void => {
  if (el.kind === "value" || pref("large")) settleKind(el);
};

export interface Steps {
  opened: number;
  changes: { label: string; time: number }[];
  at: number;
}

/** A stop of the Tab key: a part of the card, or the empty text box. */
type Area = Target | { kind: "art" } | { kind: "icon" } | { kind: "text" };

const FIELD_NAMES: Record<FieldId, string> = {
  title: "title", types: "types", cost: "cost", cornerLeft: "left corner value", cornerRight: "right corner value",
  creditLeft: "illustration credit", creditRight: "copyright", heirloom: "banner",
};

export class Editor {
  doc: EditorDoc;
  info: RenderInfo | null = null;
  focus: Target | null = null;
  st: EditState | null = null;
  selected: number | null = null;
  private hover: Hit | null = null;
  private drag: Drag | null = null;
  private maps = new Map<string, StopMap>();
  private history: History = newHistory();
  /** The last key was Tab: focus that arrives now came from the keyboard. */
  private tabbing = false;
  private lastEdit = { key: "", time: 0 };
  private clip: { text: string; nodes: Node[] } | null = null;
  private measure = document.createElement("canvas").getContext("2d")!;
  private toolbarKey = "";
  private lastClick = { time: 0, x: 0, y: 0 };
  /** The art window is the active part. */
  artActive = false;
  /** The part whose frame is selected (not its text). */
  private frame: PartId | null = null;
  /** The symbol of that part that is moved by itself, by its index in the content. */
  private pieceAt: number | null = null;
  private guides: Guide[] = [];
  private hoverQuiet = false;
  private lastPointer = { x: NaN, y: NaN };
  private boxEls = new Map<string, HTMLDivElement>();
  /** The hint for an empty cost, once loaded. */
  private greyCoin: OffscreenCanvas | null = null;

  constructor(doc: EditorDoc, private readonly host: EditorHost) {
    this.doc = doc;
    const coin = new Image();
    coin.src = `${ASSET_BASE}/symbols/coin.png`;
    coin.onload = () => {
      this.greyCoin = greyOf(coin);
      this.draw();
    };
    const o = host.overlay;
    o.addEventListener("pointerdown", (e) => this.onPointerDown(e));
    o.addEventListener("pointermove", (e) => this.onPointerMove(e));
    o.addEventListener("pointerup", (e) => this.onPointerUp(e));
    o.addEventListener("wheel", (e) => this.onWheel(e), { passive: false });
    o.addEventListener("pointercancel", () => this.endDrag());
    o.addEventListener("contextmenu", (e) => this.onContext(e));
    // the menu key, or Shift+F10
    host.input.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      host.menu(this.menuPoint());
    });
    o.addEventListener("pointerleave", () => {
      if (!this.drag) this.setHover(null);
    });
    host.input.addEventListener("keydown", (e) => this.onKey(e));
    host.input.addEventListener("input", (e) => {
      if ((e as InputEvent).isComposing) return;
      this.typed();
    });
    host.input.addEventListener("compositionend", () => this.typed());
    host.input.addEventListener("copy", (e) => this.onCopy(e, false));
    host.input.addEventListener("cut", (e) => this.onCopy(e, true));
    host.input.addEventListener("paste", (e) => this.onPaste(e));
    // Tab reaches the card from the panes: start at its first part
    document.addEventListener("keydown", (e) => (this.tabbing = e.key === "Tab"), true);
    host.input.addEventListener("focus", () => {
      if (this.tabbing && !this.focus && this.selected === null && !this.artActive && !this.frame) this.goToArea(this.areas()[0]!);
    });
    // clicks outside the card end editing
    document.addEventListener("pointerdown", (e) => {
      this.tabbing = false;
      const t = e.target as globalThis.Node;
      if (host.overlay.contains(t) || host.toolbar.contains(t)) return;
      if ((t as HTMLElement).closest?.("[data-keep-focus]")) return;
      this.clear();
    });
  }

  /** Where the user is on the card, for the others who edit it. */
  get place(): Omit<Place, "card"> {
    const { focus, st, selected, frame } = this;
    if (focus && st) return { part: focus.id, caret: { ...st.caret }, ...(selection(st) ? { anchor: st.anchor! } : {}) };
    return selected !== null ? { part: selected } : this.artActive ? { part: "art" } : frame ? { part: frame } : {};
  }
  private others: readonly Other[] = [];
  /** Shows where others are on the card. */
  showOthers(others: readonly Other[]): void {
    if (JSON.stringify(others) === JSON.stringify(this.others)) return;
    this.others = others;
    this.draw();
  }

  /** Selects nothing. */
  clear(): void {
    this.setFocus(null);
    this.select(null);
    this.setArtActive(false);
    this.selectPart(null);
  }

  /** The line, value row, icon or text box being edited or selected. */
  get part(): PartId | null {
    return this.frame ?? (this.focus?.kind === "field" ? this.focus.id : null);
  }

  selectPart(id: PartId | null): void {
    if (this.frame === id && this.pieceAt === null) return;
    this.pieceAt = null;
    this.frame = id;
    this.told = false;
    if (id) {
      this.artActive = false;
      this.selected = null;
      this.setFocus(null);
      this.host.input.focus({ preventScroll: true });
    }
    this.draw();
  }

  /** The symbol of a cost or corner value that is selected by itself. */
  get piece(): { id: ValueFieldId; src: number } | null {
    const { frame: id, pieceAt: src } = this;
    return id && src !== null && isValueField(id) && this.doc[id][src]?.t === "s" ? { id, src } : null;
  }

  /** Selects one symbol of a value row; the others can then be clicked too. */
  selectPiece(id: ValueFieldId, src: number): void {
    this.selectPart(id);
    this.pieceAt = src;
    this.draw();
  }

  private pieceBox(id: ValueFieldId, src: number): Rect | null {
    return this.info?.[id]?.pieces.find((p) => p.piece.src === src) ?? null;
  }

  setArtActive(on: boolean): void {
    if (this.artActive === on) return;
    this.artActive = on;
    this.told = false;
    if (on) {
      this.frame = null;
      this.setFocus(null);
      this.select(null);
      this.host.input.focus({ preventScroll: true });
    }
    this.draw();
  }

  // --- document access ------------------------------------------------------------------------

  private el(id: number): TextElement | undefined {
    return this.doc.elements.find((e) => e.id === id);
  }

  private nodesOf(t: Target): Node[] | null {
    if (t.kind === "field") return this.doc[t.id];
    return this.el(t.id)?.nodes ?? null;
  }

  private rulesOf(t: Target): Rules {
    return t.kind === "field" ? RULES[t.id] : "para";
  }

  /** Whether any part of the card is being edited or selected. */
  get active(): boolean {
    return !!this.focus || this.selected !== null || this.artActive || !!this.frame;
  }

  /** The text-box element being edited or selected. */
  get element(): TextElement | undefined {
    if (this.focus?.kind === "el") return this.el(this.focus.id);
    return this.selected !== null ? this.el(this.selected) : undefined;
  }

  /** Opens another document, with the undo steps it had. Returns the steps of the one before. */
  open(doc: EditorDoc, history: History = newHistory()): History {
    const old = this.history;
    this.history = history;
    this.lastEdit = { key: "", time: 0 };
    this.artActive = false;
    this.load(doc);
    return old;
  }

  /** Shows a document, leaving the undo steps alone. */
  load(doc: EditorDoc): void {
    if (doc.cornerLeft.length || doc.cornerRight.length) settleCorners(doc);
    this.doc = doc;
    this.focus = null;
    this.st = null;
    this.selected = null;
    this.frame = null;
    this.pieceAt = null;
    this.changed();
  }

  private changed(): void {
    const was = this.before;
    this.before = null;
    if (was) {
      if (!pref("type-colors")) colorsLeftAlone(was, this.doc, this.host.style());
      // a value that comes up by itself stays out of the corners
      if (!pref("treasure") && autoCorners(this.doc) && inferredCorner(this.doc).length && !inferredCorner(was).length) this.doc.noCorners = true;
    }
    this.host.onChange();
    this.draw();
  }

  /** Returns the keyboard to the card after a control elsewhere was used. */
  refocus(): void {
    if (this.active) this.host.input.focus({ preventScroll: true });
  }

  // --- history --------------------------------------------------------------------------------

  /** Any change to the document from outside the editor, as one undo step. Changes in quick
   *  succession with the same `merge` key (dragging a number) make a single step. */
  change(label: string, edit: (doc: EditorDoc) => void, merge = ""): void {
    this.record(label, merge, false);
    edit(this.doc);
    const { st } = this;
    if (st && st.caret.i > st.nodes.length) st.caret = { i: st.nodes.length };
    if (st?.anchor && st.anchor > st.nodes.length) st.anchor = null;
    this.changed();
  }

  /** Takes wording suggestions; the caret stays where it is in the words. */
  reword(hints: readonly Hint[]): void {
    this.change(hints.length === 1 ? "Wording" : "Wording suggestions", (d) => {
      applyHints(d, hints);
      const { st, element } = this;
      if (!st || !element) return;
      const before = hints.filter((h) => h.el === element.id && h.to <= st.caret.i);
      st.caret = { i: st.caret.i + before.reduce((n, h) => n + h.put.length - (h.to - h.from), 0) };
      st.anchor = null;
    });
  }

  /** Takes over what was changed elsewhere: `after` was `before`. What was done here since stays, and undo leaves the change alone.
   *  Whoever is typing goes on at the same letters. */
  outside(before: EditorDoc, after: EditorDoc): void {
    const changes = changesOf(before, after);
    if (changes.length) {
      const { st } = this, was = st && [...st.nodes];
      applyChanges(this.doc, changes);
      addOutside(this.history, changes);
      if (this.focus && !this.nodesOf(this.focus)) {
        [this.focus, this.st] = [null, null]; // the paragraph is gone
        this.host.input.blur();
      } else if (st && was) {
        const { i, inner } = st.caret, now = placeAfter(was, st.nodes, i);
        st.caret = inner !== undefined && st.nodes[now]?.t === "s" ? { i: now, inner: Math.min(inner, (st.nodes[now] as SymNode).v.length) } : { i: now };
        if (st.anchor !== null) st.anchor = placeAfter(was, st.nodes, st.anchor);
      }
      if (this.selected !== null && !this.el(this.selected)) this.selected = null;
      if (this.drag && "id" in this.drag && typeof this.drag.id === "number" && !this.el(this.drag.id)) this.drag = null;
    }
    // what is the same is to be the same as text too, or it would count as changed here
    if (!changesOf(this.doc, after).length) arrangeLike(this.doc, after);
    if (changes.length) this.changed();
  }

  /** Replaces the whole document as one undo step (restoring a version). */
  replace(label: string, doc: EditorDoc): void {
    this.record(label);
    this.before = null;
    this.load(JSON.parse(JSON.stringify(doc)) as EditorDoc);
  }

  /** The scroll the card had before the latest change. */
  private scrollWas: ScrollKind | null = null;
  /** The words the card had before it that add something by themselves (shortcuts.ts). */
  private wordsWere: Shortcut[] = [];

  /** The card before the change that is being made, if some of what follows a change by itself is turned off. */
  private before: EditorDoc | null = null;

  /** Whether the host knows that the active part was changed. */
  private told = false;

  /** Saves an undo point before a change. `here`: made on the card itself, in its active part, and not from a pane. */
  private record(label: string, merge = "", here = true): void {
    this.scrollWas = scrollOf(this.doc);
    this.wordsWere = wordsIn(this.doc);
    if (!pref("type-colors") || !pref("treasure")) this.before ??= structuredClone(this.doc);
    const now = Date.now();
    const same = !!merge && this.lastEdit.key === merge && now - this.lastEdit.time < 1500;
    this.lastEdit = { key: merge, time: now };
    const { undo } = this.history;
    const part = this.told || !here ? null : this.focus ?? (this.selected !== null ? { kind: "el" as const, id: this.selected } : this.artActive ? "art" as const : this.frame);
    this.told ||= !!part;
    if (!same || part) this.host.onStep(same ? "" : label, part);
    if (same) {
      const last = undo[undo.length - 1];
      if (last) last.time = now;
      return;
    }
    const next = this.snapshot(label, now);
    // the step before changed nothing (a click that added an empty paragraph): forget it
    const before = undo.at(-1);
    if (before && !differs(this.history, before, this.doc)) undo.pop();
    undo.push(next);
    if (undo.length > 200) undo.shift();
    this.history.redo = [];
  }

  /** An undo point for typing or deleting in the active part. */
  private recordText(what: "type" | "delete"): void {
    const t = this.focus;
    const part = t?.kind === "field" ? FIELD_NAMES[t.id] : "text";
    this.record(`${what === "type" ? "Edit" : "Delete from"} ${part}`, `${what}:${t?.kind}:${t?.id}`);
  }

  private snapshot(label: string, time: number): Snapshot {
    return { doc: JSON.stringify(this.doc), seen: this.history.outside.length, focus: this.focus, caret: this.st?.caret ?? { i: 0 }, selected: this.selected, label, time };
  }

  private restore(s: Snapshot): void {
    this.doc = docOf(this.history, s);
    this.selected = s.selected;
    this.focus = null;
    this.st = null;
    if (s.focus && this.nodesOf(s.focus)) this.bind(s.focus, s.caret);
    if (this.focus || s.selected !== null) {
      // only one part is active: not also the art or a part selected since
      this.artActive = false;
      this.frame = null;
      this.pieceAt = null;
    }
    this.lastEdit = { key: "", time: 0 };
    this.changed();
  }

  private step(from: Snapshot[], to: Snapshot[]): void {
    let s = from.pop();
    while (s && !differs(this.history, s, this.doc)) s = from.pop(); // steps that changed nothing, or what somebody else has changed since
    if (!s) return this.draw();
    to.push(this.snapshot(s.label, s.time));
    this.restore(s);
  }

  undo(): void {
    this.step(this.history.undo, this.history.redo);
  }

  redo(): void {
    this.step(this.history.redo, this.history.undo);
  }

  /** The changes made to this card, oldest first; the first `at` of them are in effect. */
  steps(): Steps {
    const { opened, undo, redo } = this.history;
    const step = ({ label, time }: Snapshot) => ({ label, time });
    return { opened, changes: [...undo.map(step), ...redo.map(step).reverse()], at: undo.length };
  }

  /** Goes back or forward until `at` changes are in effect. */
  goTo(at: number): void {
    const { undo, redo } = this.history;
    while (undo.length > at) this.undo();
    while (undo.length < at && redo.length) this.redo();
  }

  // --- focus ----------------------------------------------------------------------------------

  /** Whether the active field was empty when it was entered. */
  private wasEmpty = false;

  /** Both corners get what is typed into the one being edited. */
  private mirror = false;

  private bind(t: Target, caret?: Pos): void {
    if (t.kind === "field" && isCorner(t.id)) {
      fillCorners(this.doc);
      this.mirror = cornersMatch(this.doc);
    }
    if (t.kind === "field" && t.id === "heirloom" && scrollOf(this.doc) === "study" && !this.doc.heirloom.length) {
      this.doc.heirloom.push(...chars(SCROLL_START.study)); // only the name is left to type
      caret = undefined;
    }
    const nodes = this.nodesOf(t)!;
    this.focus = t;
    this.wasEmpty = !nodes.length;
    const c = caret && caret.i <= nodes.length ? caret : { i: nodes.length };
    this.st = { nodes, caret: c, anchor: null, pending: null };
    this.host.input.focus({ preventScroll: true });
  }

  /** The corners were made the same, or different, while one is being edited. */
  rematch(): void {
    this.mirror = cornersMatch(this.doc);
  }

  setFocus(t: Target | null, caret?: Pos): void {
    const prev = this.focus;
    if (prev && t && sameTarget(prev, t)) {
      if (caret) this.st = { ...this.st!, caret, anchor: null, pending: null };
      this.draw();
      return;
    }
    if (!prev && !t) return;
    this.told = false;
    this.focus = null;
    this.st = null;
    if (prev) this.finalize(prev);
    if (t && this.nodesOf(t)) {
      this.selected = null;
      this.artActive = false;
      this.frame = null;
      this.bind(t, caret);
    } else if (!this.selected && !this.artActive && !this.frame) this.host.input.blur();
    this.changed();
  }

  private addAll(next: () => Shortcut | undefined): void {
    for (let s = next(); s; s = next()) {
      this.record(s.label);
      s.add(this.doc);
    }
  }

  /** Cleans up a part that lost focus: empty elements go. */
  private finalize(t: Target): void {
    if (t.kind === "field") {
      if (t.id === "types") normalizeTypes(this.doc.types);
      if (t.id === "heirloom" && plain(this.doc.heirloom).trim() === SCROLL_START.study.trim()) this.doc.heirloom.length = 0; // no name was typed
      if (RULES[t.id] === "value" || RULES[t.id] === "cost") normalizeValue(this.doc[t.id]);
      if (isCorner(t.id)) {
        if (this.mirror) mirrorCorner(this.doc, t.id);
        settleCorners(this.doc);
      }
      if (this.wasEmpty) this.addAll(() => lateAddition(this.doc, t.id));
      return;
    }
    const el = this.el(t.id);
    if (!el) return;
    if (isEmpty(el)) {
      this.doc.elements.splice(this.doc.elements.indexOf(el), 1);
      return;
    }
    settle(el);
  }

  /** The parts of the card in reading order, for the Tab key. */
  private areas(): Area[] {
    const field = (id: FieldId): Target => ({ kind: "field", id });
    const { elements } = this.doc;
    // corner values are for Treasures
    const corners = !!this.info?.cornerLeft && (cornerNodes(this.doc, "cornerLeft").length > 0 || cornerNodes(this.doc, "cornerRight").length > 0 || cardTypes(this.doc).includes("Treasure"));
    return [
      field("title"), ...(corners ? [field("cornerLeft"), field("cornerRight")] : []), { kind: "art" },
      ...(!this.info?.text ? [] : elements.length ? elements.map((e): Area => ({ kind: "el", id: e.id })) : [{ kind: "text" } as const]),
      ...(this.info?.heirloom ? [field("heirloom")] : []), ...(this.info?.cost ? [field("cost"), field("types")] : []), ...(this.info?.icon ? [{ kind: "icon" } as const] : []), ...(this.info?.creditLeft ? [field("creditLeft"), field("creditRight")] : []),
    ];
  }

  private goToArea(a: Area): void {
    if (a.kind === "art") this.setArtActive(true);
    else if (a.kind === "icon") this.selectPart("icon");
    else if (a.kind === "text") this.addText("end");
    else if (a.kind === "el" && this.el(a.id)?.kind === "rule") this.select(a.id);
    else this.setFocus(a);
  }

  /** Tab: the next or previous part. False at either end, where the browser moves on to the panes. */
  private moveArea(dir: -1 | 1): boolean {
    const list = this.areas();
    const f = this.frame;
    const cur: Area = this.focus ?? (f === "icon" ? { kind: "icon" } : f === "text" ? { kind: "text" } : f ? { kind: "field", id: f } : this.selected !== null ? { kind: "el", id: this.selected } : { kind: "art" });
    // the text box itself is followed by its first text
    const next = list[list.findIndex((a) => JSON.stringify(a) === JSON.stringify(cur)) + dir];
    if (next) this.goToArea(next);
    return !!next;
  }

  // --- what the menus do -----------------------------------------------------------------------

  /** Whether the menus can put a symbol where the caret is; without one it starts a new paragraph. */
  takes(sym: Sym): boolean {
    if (!this.focus) return true;
    const rules = this.rulesOf(this.focus);
    return rules === "para" || ((rules === "cost" || rules === "value") && sym !== "vp" && sym !== "sun" && sym !== "book");
  }

  /** The set's own symbols, for the toolbar and the menus. */
  private own: readonly SymbolChoice[] = [];
  get ownSymbols(): readonly SymbolChoice[] {
    return this.own;
  }
  /** Those with a button of their own: all, or with too many of them the ones on this card. */
  get handySymbols(): readonly SymbolChoice[] {
    if (this.own.length <= MANY_SYMBOLS) return this.own;
    const used = ownSymbolsOf(this.doc);
    return this.own.filter((s) => used.includes(s.key)).slice(0, MANY_SYMBOLS);
  }
  set ownSymbols(list: readonly SymbolChoice[]) {
    if (JSON.stringify(list) === JSON.stringify(this.own)) return;
    this.own = list;
    this.toolbarKey = ""; // built again when it shows next
    this.updateToolbar();
  }

  addSymbol(sym: Sym): void {
    if (this.blocked()) return;
    if (!this.takes(sym)) return;
    if (!this.st) this.addText("end");
    this.symbol(sym);
  }

  /** A new paragraph under the element being edited or selected, or at the end. */
  addParagraph(): void {
    const cur = this.element;
    if (!cur) return this.addText("end");
    this.record("New paragraph");
    const fresh = newBeside(cur);
    this.doc.elements.splice(this.doc.elements.indexOf(cur) + 1, 0, fresh);
    this.setFocus({ kind: "el", id: fresh.id }, { i: 0 });
  }

  /** A dividing line at the caret (which splits the paragraph), under the selected element, or at the end.
   *  Typing goes on below it. */
  addRule(): void {
    if (!hasText(this.doc)) return;
    this.record("Add dividing line");
    const els = this.doc.elements, cur = this.element, rule = newBeside(this.element ?? this.doc.elements.at(-1), "rule");
    const { st } = this;
    let at = cur ? els.indexOf(cur) + 1 : els.length;
    if (st && cur?.kind === "para" && cur.nodes.length) {
      const i = st.caret.inner !== undefined ? st.caret.i + 1 : st.caret.i;
      if (i === 0) at--; // before the first letter: above
      else if (i < cur.nodes.length) {
        const tail = newBeside(cur, "para", cur.nodes.splice(i));
        for (const part of [cur.nodes, tail.nodes]) trim(part);
        if (cur.k) tail.k = cur.k;
        if (cur.align) tail.align = cur.align;
        els.splice(at, 0, tail);
      }
    }
    els.splice(at, 0, rule);
    let next = els[at + 1];
    if (!next) els.push((next = newBeside(rule)));
    else if (!st || next.kind === "rule") return this.reselect(rule.id);
    this.setFocus({ kind: "el", id: next.id }, { i: 0 });
    this.changed();
  }

  private reselect(id: number): void {
    this.select(id);
    this.changed();
  }

  /** Deletes the element being edited or selected. */
  deleteCurrent(): void {
    const el = this.element;
    if (!el) return;
    this.setFocus(null);
    this.deleteElement(el.id);
    this.refocus(); // the keys go on with the element selected next
  }

  selectText(): void {
    if (!this.st) return;
    selectAll(this.st);
    this.draw();
  }

  get hasSelection(): boolean {
    return !!this.st && !!selection(this.st);
  }

  /** What bold and italic act on: the text being edited, or all of a selected paragraph. */
  private styleTarget(): EditState | null {
    const el = this.element;
    if (el?.kind !== "para") return null;
    return this.st ?? (el.nodes.length ? { nodes: el.nodes, caret: { i: el.nodes.length }, anchor: 0, pending: null } : null);
  }

  /** Whether text here can be bold or italic, and is. */
  styled(): { b: boolean; i: boolean } | null {
    const st = this.styleTarget();
    return st && { b: styleState(st, "b"), i: styleState(st, "i") };
  }

  /** Copies or cuts the selected text for a menu (the keys go through onCopy). */
  async copyText(cut: boolean): Promise<void> {
    const text = this.take(cut);
    if (text !== null) await navigator.clipboard.writeText(text);
  }

  /** Whether a right-click at a point falls on the selected text. */
  private inSelection(t: Target, pos: Pos | null): boolean {
    const sel = this.st && this.focus && sameTarget(this.focus, t) ? selection(this.st) : null;
    return !!sel && !!pos && pos.i >= sel[0] && pos.i <= sel[1];
  }

  /** Right-click: selects what is there, then opens its menu. */
  private onContext(e: MouseEvent): void {
    e.preventDefault();
    this.endDrag();
    const [x, y] = this.toProof(e);
    let h = this.hit(x, y);
    // a selected text box covers what is in it
    if (h?.kind === "part" && h.id === "text") h = this.hit(x, y, true) ?? h;
    if (!h) this.clear();
    else {
      if (h.kind !== "art") this.setArtActive(false);
      if (h.kind === "art") this.setArtActive(true);
      else if (h.kind === "area") this.selectPart("text");
      else if (h.kind === "piece") this.selectPiece(h.id, h.src);
      else if (h.kind === "part" || h.kind === "partHandle") {
        if (this.focus?.kind !== "field" || this.focus.id !== h.id) this.selectPart(h.id);
      } else if (h.kind === "handle" || (h.kind === "el" && (h.border || h.id === this.selected))) {
        this.selectPart(null);
        this.select(h.id);
      } else {
        const t: Target = h.kind === "el" ? { kind: "el", id: h.id } : { kind: "field", id: h.id };
        const pos = this.stopAt(t, x, y);
        this.selectPart(null);
        if (!this.inSelection(t, pos)) this.setFocus(t, pos ?? undefined);
      }
    }
    this.refocus(); // the click took the keyboard away; the menu gives it back to what had it
    this.host.menu({ x: e.clientX, y: e.clientY });
  }

  /** Where the menu key opens the menu: at the part it is about. */
  private menuPoint(): { x: number; y: number } {
    const b = this.host.overlay.getBoundingClientRect(), s = this.scale();
    const t: Target | null = this.focus ?? (this.selected !== null ? { kind: "el", id: this.selected } : null);
    const r = (t ? this.targetRect(t) : this.frame ? this.partFrame(this.frame)?.rect : this.artActive ? this.info?.art : null) ?? { x0: 0, y0: 0, x1: 0, y1: 0 };
    return { x: b.left + r.x0 * s + 16, y: b.top + ((r.y0 + r.y1) / 2) * s };
  }

  private addText(at: "start" | "end"): void {
    if (!hasText(this.doc)) return;
    this.record("Add text");
    const el = newBeside(this.doc.elements.at(at === "start" ? 0 : -1));
    if (at === "start") this.doc.elements.unshift(el);
    else this.doc.elements.push(el);
    this.setFocus({ kind: "el", id: el.id }, { i: 0 });
  }

  select(id: number | null): void {
    if (this.selected === id) return;
    this.selected = id;
    this.told = false;
    if (id !== null) {
      this.frame = null;
      this.artActive = false;
      this.setFocus(null);
      this.host.input.focus({ preventScroll: true });
    }
    this.draw();
  }

  // --- rendering results ----------------------------------------------------------------------

  setInfo(info: RenderInfo): void {
    this.info = info;
    this.maps.clear();
    this.draw();
  }

  private scale(): number {
    return this.info ? this.host.canvas.clientWidth / this.info.width : 1;
  }

  private map(t: Target): StopMap | null {
    const info = this.info;
    if (!info) return null;
    const k = t.kind === "field" ? t.id : `el${t.id}`;
    let m = this.maps.get(k);
    if (m) return m;
    if (t.kind === "field") {
      const f = info[t.id];
      if (!f) return null;
      m = "pieces" in f ? valueFieldStops(f, isCorner(t.id) ? cornerNodes(this.doc, t.id) : this.doc[t.id]) : lineFieldStops(f);
    } else {
      const bi = this.doc.elements.findIndex((e) => e.id === t.id);
      const layout = info.text?.layout;
      const el = this.doc.elements[bi];
      if (!layout || !el || layout.blocks.length !== this.doc.elements.length) return null;
      m = elementStops(layout, bi, el.nodes, this.measure);
    }
    this.maps.set(k, m);
    return m;
  }

  /** Each element's box: full text-area width, stacked, split halfway between neighbours. */
  private slots(): { id: number; rect: Rect }[] {
    const info = this.info;
    const layout = info?.text?.layout;
    if (!info?.text || !layout || layout.blocks.length !== this.doc.elements.length) return [];
    const b = layout.blocks;
    const { x0, x1 } = info.text.rect;
    return this.doc.elements.map((e, i) => {
      const top = i === 0 ? b[0]!.inkTop - b[0]!.mt - SLOT_PAD : (b[i - 1]!.inkBottom + b[i - 1]!.mb + b[i]!.inkTop - b[i]!.mt) / 2;
      const bot = i === b.length - 1 ? b[i]!.inkBottom + b[i]!.mb + SLOT_PAD : (b[i]!.inkBottom + b[i]!.mb + b[i + 1]!.inkTop - b[i + 1]!.mt) / 2;
      return { id: e.id, rect: { x0, y0: top, x1, y1: bot } };
    });
  }

  private targetRect(t: Target): Rect | null {
    if (!this.info) return null;
    if (t.kind === "field") return this.info[t.id]?.rect ?? null;
    return this.slots().find((s) => s.id === t.id)?.rect ?? null;
  }

  // --- hit testing ----------------------------------------------------------------------------

  private toProof(e: MouseEvent): [number, number] {
    const r = this.host.overlay.getBoundingClientRect();
    const s = this.scale();
    return [(e.clientX - r.left) / s, (e.clientY - r.top) / s];
  }

  /** The outline of a part, and the handles it has. */
  private partFrame(id: PartId): { rect: Rect; edges: Edge[]; part: PartInfo | null } | null {
    const info = this.info;
    if (!info) return null;
    if (id === "text") return info.text ? { rect: info.text.rect, edges: ["nw", "ne", "sw", "se", "n", "s", "w", "e"], part: null } : null;
    const f = info[id];
    if (!f) return null;
    const { part } = f;
    const sides: Edge[] = part.align === "center" ? ["w", "e"] : part.align === "left" ? ["e"] : part.align === "right" ? ["w"] : [];
    return { rect: f.rect, edges: ["nw", "ne", "sw", "se", ...sides], part };
  }

  /** `through`: ignore the selected part, to find what is under it. */
  private hit(x: number, y: number, through = false): Hit | null {
    const info = this.info;
    if (!info) return null;
    const s = this.scale();
    const inside = (r: Rect, pad = 0) => x >= r.x0 - pad && x <= r.x1 + pad && y >= r.y0 - pad && y <= r.y1 + pad;
    const cur = through ? null : this.part;
    const frame = cur && this.partFrame(cur);
    const piece = through ? null : this.piece;
    if (piece) {
      const on = info[piece.id]?.pieces.filter((p) => inside(p) && p.piece.src !== undefined && this.doc[piece.id][p.piece.src]?.t === "s") ?? [];
      const src = (on.find((p) => p.piece.src === piece.src) ?? on[on.length - 1])?.piece.src;
      if (src !== undefined) return { kind: "piece", id: piece.id, src };
    } else if (cur && frame) {
      const g = GRIP / s;
      for (const edge of frame.edges) {
        const [hx, hy] = edgePoint(frame.rect, edge);
        if (Math.abs(x - hx) <= g && Math.abs(y - hy) <= g) return { kind: "partHandle", id: cur, edge };
      }
      if (this.frame ? inside(frame.rect) : inside(frame.rect, FIELD_BORDER / s) && !inside(frame.rect, -FIELD_BORDER / s)) return { kind: "part", id: cur };
    }
    const slots = this.slots();
    if (this.selected !== null) {
      const sl = slots.find((q) => q.id === this.selected);
      if (sl) {
        const cx = (sl.rect.x0 + sl.rect.x1) / 2;
        const hw = HANDLE.w / s / 2 + 4 / s, hh = HANDLE.hit / s;
        if (Math.abs(x - cx) <= hw && Math.abs(y - sl.rect.y0) <= hh) return { kind: "handle", id: sl.id, edge: "top" };
        if (Math.abs(x - cx) <= hw && Math.abs(y - sl.rect.y1) <= hh) return { kind: "handle", id: sl.id, edge: "bottom" };
      }
    }
    for (const sl of slots) {
      if (!inside(sl.rect)) continue;
      const b = BORDER / s;
      const border = x - sl.rect.x0 < b || sl.rect.x1 - x < b || y - sl.rect.y0 < b || sl.rect.y1 - y < b;
      const el = this.el(sl.id);
      return { kind: "el", id: sl.id, border: border || el?.kind === "rule" };
    }
    if (info.text && inside(info.text.rect)) {
      const first = slots[0]?.rect.y0 ?? Infinity;
      return { kind: "area", at: y < first ? "start" : "end" };
    }
    for (const id of FIELDS) {
      const f = info[id];
      if (!f || !inside(f.rect)) continue;
      // only a sliver of a small line moves it: clicking still means typing
      const b = Math.min(FIELD_BORDER / s, 0.12 * (f.rect.y1 - f.rect.y0));
      return !through && !inside(f.rect, -b) ? { kind: "part", id } : { kind: "field", id };
    }
    if (!through && info.icon && inside(info.icon.rect, 4)) return { kind: "part", id: "icon" };
    // just outside the text box: the box itself
    if (!through && info.text && inside(info.text.rect, BORDER / s)) return { kind: "part", id: "text" };
    if (inside(info.art)) return { kind: "art" };
    return null;
  }

  private setHover(h: Hit | null): void {
    if (JSON.stringify(h) === JSON.stringify(this.hover)) return;
    this.hover = h;
    const o = this.host.overlay;
    o.style.cursor = !h ? "default"
      : h.kind === "handle" ? "ns-resize"
      : h.kind === "partHandle" ? `${h.edge}-resize`
      : h.kind === "part" || h.kind === "piece" || (h.kind === "el" && (h.border || h.id === this.selected)) ? "move"
      : h.kind === "art" ? (this.artActive && this.info?.picture ? "grab" : "pointer")
      : "text";
    this.draw();
  }

  // --- pointer --------------------------------------------------------------------------------

  private onPointerDown(e: PointerEvent): void {
    if (e.button !== 0) return;
    e.preventDefault();
    const [x, y] = this.toProof(e);
    const h = this.hit(x, y);
    const now = performance.now();
    const double = now - this.lastClick.time < 400 && Math.hypot(e.clientX - this.lastClick.x, e.clientY - this.lastClick.y) < 6;
    this.lastClick = { time: now, x: e.clientX, y: e.clientY };
    this.host.overlay.setPointerCapture(e.pointerId);
    if (!h) return this.clear();
    this.press(h, x, y, e, double);
    this.refocus(); // a click on what is already being edited too
  }

  private press(h: Hit, x: number, y: number, e: PointerEvent, double: boolean): void {
    const info = this.info!;
    if (h.kind !== "art") this.setArtActive(false);
    if (h.kind !== "part" && h.kind !== "partHandle" && h.kind !== "piece") this.selectPart(null);
    switch (h.kind) {
      case "piece": {
        const again = this.pieceAt === h.src;
        if (!again) this.selectPiece(h.id, h.src);
        const n = this.doc[h.id][h.src] as SymNode, ink = this.pieceBox(h.id, h.src)!;
        const others = info[h.id]!.pieces.filter((p) => p !== ink);
        const mid = others.flatMap((p): Guide[] => [{ axis: "x", at: (p.x0 + p.x1) / 2 }, { axis: "y", at: (p.y0 + p.y1) / 2 }]);
        this.drag = { kind: "piece", id: h.id, src: h.src, x, y, dx: n.dx ?? 0, dy: n.dy ?? 0, ink, lines: [...mid, ...snapLines(info, h.id)], moved: false, again };
        return;
      }
      case "part": {
        const again = this.frame === h.id;
        if (this.part !== h.id || this.pieceAt !== null) this.selectPart(h.id);
        const own = h.id === "text" ? { dx: info.text!.box.x0 - info.text!.autoBox.x0, dy: info.text!.box.y0 - info.text!.autoBox.y0 } : tweakOf(this.doc, h.id);
        const rect = this.partFrame(h.id)!.rect;
        this.drag = {
          kind: "part", id: h.id, x, y, dx: own.dx ?? 0, dy: own.dy ?? 0, ink: inkOfPart(info, h.id) ?? rect,
          lines: snapLines(info, h.id), moved: false, again,
        };
        return;
      }
      case "partHandle": {
        const { rect, part } = this.partFrame(h.id)!;
        if (double) return this.automaticSize(h.id, h.edge);
        this.drag = { kind: "partSize", id: h.id, edge: h.edge, x, y, rect: h.id === "text" ? info.text!.box : rect, part, lines: snapLines(info, h.id), moved: false };
        return;
      }
      case "handle": {
        const el = this.el(h.id)!;
        if (double) {
          this.record("Reset spacing");
          // double-click a handle: that edge goes back to its natural position
          if (h.edge === "top") el.mt = 0;
          else el.mb = 0;
          this.changed();
          return;
        }
        this.drag = { kind: "resize", id: h.id, edge: h.edge, y, start: h.edge === "top" ? el.mt : el.mb };
        return;
      }
      case "el": {
        if (h.border || h.id === this.selected) {
          this.select(h.id);
          const t: Target = { kind: "el", id: h.id };
          const stop = !h.border ? this.stopAt(t, x, y) : null;
          this.drag = { kind: "move", id: h.id, x: e.clientX, y: e.clientY, moved: false, edit: stop, drop: null };
          return;
        }
        this.clickText({ kind: "el", id: h.id }, x, y, e.shiftKey, double);
        return;
      }
      case "field":
        this.clickText({ kind: "field", id: h.id }, x, y, e.shiftKey, double);
        return;
      case "area":
        this.addText(h.at);
        return;
      case "art":
        this.setArtActive(true);
        if (double) this.host.pickArt();
        else if (info.picture) this.drag = { kind: "pan", x, y, rect: info.picture.rect, moved: false };
        return;
    }
  }

  private stopAt(t: Target, x: number, y: number): Pos | null {
    const m = this.map(t);
    return m ? (hitStop(m, x, y)?.pos ?? null) : null;
  }

  private clickText(t: Target, x: number, y: number, shift: boolean, double: boolean): void {
    const pos = this.stopAt(t, x, y) ?? undefined;
    if (shift && this.focus && sameTarget(this.focus, t) && this.st && pos) {
      const anchor = this.st.anchor ?? this.st.caret.i;
      this.st.caret = { i: pos.i };
      this.st.anchor = anchor;
      this.draw();
      return;
    }
    this.setFocus(t, pos);
    if (double && this.st && pos) {
      selectWord(this.st, pos.i);
      this.draw();
      return;
    }
    if (this.st) this.drag = { kind: "text", target: t, anchor: this.st.caret.i };
  }

  private onPointerMove(e: PointerEvent): void {
    // the browser also sends moves when the content under a still pointer changes: only a real
    // move brings the hover outline back after typing
    if (e.clientX !== this.lastPointer.x || e.clientY !== this.lastPointer.y) {
      this.lastPointer = { x: e.clientX, y: e.clientY };
      if (this.hoverQuiet) {
        this.hoverQuiet = false;
        this.draw(); // the hover may be unchanged, but it's visible again
      }
    }
    const [x, y] = this.toProof(e);
    const d = this.drag;
    if (!d) {
      this.setHover(this.hit(x, y));
      return;
    }
    if (d.kind === "text" && this.st && this.focus && sameTarget(this.focus, d.target)) {
      const p = this.stopAt(d.target, x, y);
      if (p && p.i !== d.anchor) {
        this.st.caret = { i: p.i };
        this.st.anchor = d.anchor;
        this.draw();
      } else if (p && this.st.anchor !== null) {
        this.st.caret = p;
        this.st.anchor = null;
        this.draw();
      }
    } else if (d.kind === "move") {
      if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) d.moved = true;
      if (d.moved) {
        d.drop = this.dropIndex(y);
        this.host.overlay.style.cursor = "move";
        this.draw();
      }
    } else if (d.kind === "part" || d.kind === "piece" || d.kind === "partSize" || d.kind === "pan") {
      if (!d.moved && Math.hypot(x - d.x, y - d.y) * this.scale() < 3) return;
      const free = e.altKey; // Alt: no snapping
      if (!d.moved) this.record(d.kind === "part" ? `Move ${partName(d.id)}` : d.kind === "piece" ? "Move symbol" : d.kind === "pan" ? "Move art" : `Resize ${partName(d.id)}`);
      d.moved = true;
      if (d.kind === "part") this.movePart(d, x, y, free);
      else if (d.kind === "piece") this.movePiece(d, x, y, free);
      else if (d.kind === "partSize") this.sizePart(d, x, y, free);
      else this.panTo(d.rect, x - d.x, y - d.y, free);
      this.changed();
    } else if (d.kind === "resize") {
      const el = this.el(d.id);
      if (!el) return;
      const dy = y - d.y;
      let v = Math.round(Math.max(-60, Math.min(600, d.edge === "top" ? d.start - dy : d.start + dy)));
      // snap back to the natural position when dragged near it
      if (Math.abs(v) < SNAP / this.scale()) v = 0;
      if (v === (d.edge === "top" ? el.mt : el.mb)) return;
      if (!d.recorded) this.record("Change spacing");
      d.recorded = true;
      if (d.edge === "top") el.mt = v;
      else el.mb = v;
      this.changed();
    }
  }

  private endDrag(): void {
    this.drag = null;
    if (!this.guides.length) return;
    this.guides = [];
    this.draw();
  }

  private movePart(d: Extract<Drag, { kind: "part" }>, x: number, y: number, free: boolean): void {
    const reach = free ? 0 : REACH / this.scale();
    const m = snapMove(d.ink, x - d.x, y - d.y, { dx: -d.dx, dy: -d.dy }, d.lines, reach);
    this.guides = m.guides;
    const dx = Math.round(d.dx + m.dx), dy = Math.round(d.dy + m.dy);
    if (d.id === "text") {
      const r = d.ink, a = this.info!.text!.autoBox;
      const [mx, my] = [dx - d.dx, dy - d.dy];
      setTextBox(this.doc, { x0: r.x0 + mx, y0: r.y0 + my, x1: r.x1 + mx, y1: r.y1 + my }, a);
    } else setTweak(this.doc, d.id, { dx, dy });
  }

  private movePiece(d: Extract<Drag, { kind: "piece" }>, x: number, y: number, free: boolean): void {
    const k = this.pieceUnit(d.id);
    const m = snapMove(d.ink, x - d.x, y - d.y, { dx: -d.dx * k, dy: -d.dy * k }, d.lines, free ? 0 : REACH / this.scale());
    this.guides = m.guides;
    setPieceMove(this.doc, d.id, d.src, { dx: d.dx + m.dx / k, dy: d.dy + m.dy / k });
  }

  /** Card px per unit of a symbol's own move. */
  private pieceUnit(id: ValueFieldId): number {
    return pieceScale(this.info![id]!.part.size);
  }

  private sizePart(d: Extract<Drag, { kind: "partSize" }>, x: number, y: number, free: boolean): void {
    const reach = free ? 0 : REACH / this.scale();
    this.guides = [];
    const r = { ...d.rect };
    if (d.id === "text") {
      const auto = this.info!.text!.autoBox;
      for (const [on, key, by, axis] of [["w", "x0", x - d.x, "x"], ["e", "x1", x - d.x, "x"], ["n", "y0", y - d.y, "y"], ["s", "y1", y - d.y, "y"]] as const) {
        if (!d.edge.includes(on)) continue;
        const s = snapEdge(r[key] + by, axis, auto[key], d.lines, reach);
        if (s.guide) this.guides.push(s.guide);
        r[key] = Math.round(s.at);
      }
      const W = 200, H = 100;
      if (d.edge.includes("w")) r.x0 = Math.min(r.x0, r.x1 - W);
      if (d.edge.includes("e")) r.x1 = Math.max(r.x1, r.x0 + W);
      if (d.edge.includes("n")) r.y0 = Math.min(r.y0, r.y1 - H);
      if (d.edge.includes("s")) r.y1 = Math.max(r.y1, r.y0 + H);
      setTextBox(this.doc, r, auto);
      return;
    }
    const p = d.part!;
    if (d.edge === "w" || d.edge === "e") {
      const w = Math.max(60, Math.abs(x - p.x) * (p.align === "center" ? 2 : 1));
      setTweak(this.doc, d.id, { w: Math.abs(w - (p.autoRoom ?? 0)) <= reach ? undefined : Math.round(w) });
      return;
    }
    // a corner: as far from the middle as the pointer is, along the diagonal
    const [cx, cy] = edgePoint(d.rect, d.edge);
    const vx = cx - p.x, vy = cy - p.y;
    const k = ((cx + x - d.x - p.x) * vx + (cy + y - d.y - p.y) * vy) / (vx * vx + vy * vy || 1);
    const size = Math.max(12, p.size * k);
    setTweak(this.doc, d.id, { size: Math.abs(size / p.auto - 1) < (free ? 0 : 0.02) ? undefined : +size.toFixed(1) });
  }

  /** Double-click on a handle: that size is automatic again. */
  private automaticSize(id: PartId, edge: Edge): void {
    this.change(`Automatic ${partName(id)} size`, (d) => {
      if (id !== "text") return setTweak(d, id, edge === "w" || edge === "e" ? { w: undefined } : { size: undefined });
      const { box, autoBox } = this.info!.text!;
      const r = { ...box };
      for (const [on, key] of [["w", "x0"], ["e", "x1"], ["n", "y0"], ["s", "y1"]] as const) if (edge.includes(on)) r[key] = autoBox[key];
      setTextBox(d, r, autoBox);
    });
  }

  /** Puts the picture, lying at `from`, elsewhere behind its window. */
  private panTo(from: Rect, dx: number, dy: number, free = true): void {
    const win = this.info?.picture?.window;
    if (!win) return;
    const at = artAt({ x0: from.x0 + dx, y0: from.y0 + dy, x1: from.x1 + dx, y1: from.y1 + dy }, win);
    const near = (v: number, size: number) => !free && Math.abs(v - 0.5) * size <= REACH / this.scale();
    this.guides = [];
    if (near(at.x, from.x1 - from.x0)) at.x = 0.5;
    if (near(at.y, from.y1 - from.y0)) at.y = 0.5;
    setArtPlace(this.doc, at);
  }

  /** The wheel enlarges the selected art around the pointer. */
  private onWheel(e: WheelEvent): void {
    const pic = this.info?.picture;
    if (!this.artActive || !pic || e.ctrlKey || e.metaKey) return;
    const box = this.host.overlay.getBoundingClientRect(), s = this.scale();
    const x = (e.clientX - box.left) / s, y = (e.clientY - box.top) / s;
    const { rect: r, window: w } = pic;
    if (x < w.x0 || x > w.x1 || y < w.y0 || y > w.y1) return;
    e.preventDefault();
    e.stopPropagation();
    const was = this.doc.art?.zoom ?? 1;
    const zoom = Math.min(8, Math.max(1, was * Math.exp(-Math.max(-100, Math.min(100, e.deltaY)) * 0.0012)));
    if (zoom === was) return;
    const u = (x - r.x0) / (r.x1 - r.x0), v = (y - r.y0) / (r.y1 - r.y0);
    const k = zoom / was, pw = (r.x1 - r.x0) * k, ph = (r.y1 - r.y0) * k;
    const x0 = x - u * pw, y0 = y - v * ph;
    this.change("Zoom art", (d) => setArtPlace(d, { zoom: +zoom.toFixed(3), ...artAt({ x0, y0, x1: x0 + pw, y1: y0 + ph }, w) }), "art.zoom");
    // more wheel steps may come before the card is drawn again
    pic.rect = placeArt({ width: r.x1 - r.x0, height: r.y1 - r.y0 }, w, this.doc.art);
  }

  private onPointerUp(e: PointerEvent): void {
    const d = this.drag;
    this.endDrag();
    if (!d) return;
    if ((d.kind === "part" || d.kind === "piece") && !d.moved && d.again) {
      const [px, py] = this.toProof(e);
      const under = this.hit(px, py, true);
      if (under && under.kind !== "art") {
        this.press(under, px, py, e, false);
        this.drag = null;
      }
    }
    if (d.kind === "move") {
      if (d.moved && d.drop !== null) {
        const els = this.doc.elements;
        const from = els.findIndex((x) => x.id === d.id);
        let to = d.drop;
        if (to > from) to--;
        if (to !== from) {
          this.record("Move text");
          const [el] = els.splice(from, 1);
          els.splice(to, 0, el!);
          this.changed();
        }
        this.draw();
      } else if (!d.moved && d.edit) {
        this.setFocus({ kind: "el", id: d.id }, d.edit);
      }
    }
    const [x, y] = this.toProof(e);
    this.hover = null;
    this.setHover(this.hit(x, y));
  }

  /** Index to insert a dragged element at, from the pointer's y. */
  private dropIndex(y: number): number {
    const slots = this.slots();
    for (let i = 0; i < slots.length; i++) {
      const r = slots[i]!.rect;
      if (y < (r.y0 + r.y1) / 2) return i;
    }
    return slots.length;
  }

  // --- keyboard -------------------------------------------------------------------------------

  private onKey(e: KeyboardEvent): void {
    if (e.isComposing) return;
    this.quietHover();
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === "z") {
        e.preventDefault();
        if (e.shiftKey) this.redo();
        else this.undo();
        return;
      }
      if (k === "y") {
        e.preventDefault();
        this.redo();
        return;
      }
    }
    if (e.key === "Tab" && !mod && !e.altKey) {
      if (this.moveArea(e.shiftKey ? -1 : 1)) e.preventDefault();
      return;
    }
    // a selected element (not editing)
    if (!this.st || !this.focus) {
      if (this.artActive && e.key === "Escape") {
        e.preventDefault();
        this.setArtActive(false);
        return;
      }
      const arrow = ARROWS[e.key];
      if (arrow && !e.altKey && !mod && (this.artActive || this.frame)) {
        e.preventDefault();
        this.nudge(arrow[0] * (e.shiftKey ? 10 : 1), arrow[1] * (e.shiftKey ? 10 : 1));
        return;
      }
      if (this.frame) {
        const id = this.frame, { piece } = this;
        if (piece && e.key === "Escape") this.selectPart(id); // the whole row
        else if (piece && (e.key === "Delete" || e.key === "Backspace")) {
          this.pieceAt = null;
          this.change("Delete symbol", (d) => d[piece.id].splice(piece.src, 1));
        } else if (e.key === "Escape") this.selectPart(null);
        else if (e.key === "Enter" && id !== "icon" && id !== "text") this.setFocus({ kind: "field", id });
        else if ((e.key === "Delete" || e.key === "Backspace") && id === "icon") {
          this.frame = null;
          this.change("Remove set icon", (doc) => (doc.icon = ""));
        } else return;
        e.preventDefault();
        return;
      }
      if (this.selected === null) return;
      const id = this.selected;
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        this.deleteElement(id);
      } else if (e.key === "Escape") {
        e.preventDefault();
        this.select(null);
      } else if (e.key === "Enter") {
        e.preventDefault();
        const el = this.el(id);
        if (el && el.kind !== "rule") this.setFocus({ kind: "el", id });
      } else if (mod && !e.altKey && !e.shiftKey && /^[bi]$/i.test(e.key)) {
        e.preventDefault();
        this.style(e.key.toLowerCase() as "b" | "i");
      } else if ((e.key === "ArrowUp" || e.key === "ArrowDown") && e.altKey) {
        e.preventDefault();
        this.moveElement(id, e.key === "ArrowUp" ? -1 : 1);
      } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        const els = this.doc.elements;
        const i = els.findIndex((x) => x.id === id) + (e.key === "ArrowUp" ? -1 : 1);
        if (els[i]) this.select(els[i]!.id);
      }
      return;
    }
    const st = this.st;
    const t = this.focus;
    const rules = this.rulesOf(t);
    const el = t.kind === "el" ? this.el(t.id) : undefined;
    switch (e.key) {
      case "Enter":
        e.preventDefault();
        if (!el) {
          this.setFocus(null);
          return;
        }
        if (this.blocked()) return;
        if (e.shiftKey) {
          this.recordText("type");
          insertText(st, "\n", rules);
          this.afterEdit();
          return;
        }
        this.splitElement(el);
        return;
      case "Escape":
        e.preventDefault();
        this.setFocus(null);
        return;
      case "Backspace":
      case "Delete": {
        e.preventDefault();
        if (this.blocked()) return;
        this.recordText("delete");
        const back = e.key === "Backspace";
        if (mod && !selection(st)) moveH(st, back ? -1 : 1, true, true, rules);
        const ok = back ? deleteBack(st, rules) : deleteForward(st, rules);
        if (!ok && el) this.mergeElement(el, back ? -1 : 1);
        else this.afterEdit();
        return;
      }
      case "ArrowLeft":
      case "ArrowRight": {
        e.preventDefault();
        const dir = e.key === "ArrowLeft" ? -1 : 1;
        if (!moveH(st, dir, e.shiftKey, mod, rules) && el && !e.shiftKey) this.neighbour(el, dir, null);
        this.draw();
        return;
      }
      case "ArrowUp":
      case "ArrowDown": {
        e.preventDefault();
        this.moveV(e.key === "ArrowUp" ? -1 : 1, e.shiftKey);
        return;
      }
      case "Home":
      case "End": {
        e.preventDefault();
        this.lineEdge(e.key === "Home" ? -1 : 1, e.shiftKey);
        return;
      }
    }
    if (mod && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === "a" && !e.shiftKey) {
        e.preventDefault();
        selectAll(st);
        this.draw();
      } else if (e.shiftKey && (e.code === "Period" || e.code === "Comma") && rules === "para") {
        e.preventDefault();
        this.resizeText(e.code === "Period" ? 2 : -2);
      } else if ((k === "b" || k === "i") && rules === "para" && !e.shiftKey) {
        e.preventDefault();
        this.style(k);
      }
    }
  }

  /** Arrow keys: moves the selected part, or the picture in its window. */
  private nudge(dx: number, dy: number): void {
    const id = this.frame;
    if (!id) {
      const pic = this.info?.picture;
      if (!pic) return;
      this.record("Move art", "art.move");
      this.panTo(pic.rect, dx, dy);
      this.changed();
      return;
    }
    const { piece } = this;
    if (piece) {
      const n = this.doc[piece.id][piece.src] as SymNode, k = this.pieceUnit(piece.id);
      this.change("Move symbol", (d) => setPieceMove(d, piece.id, piece.src, { dx: (n.dx ?? 0) + dx / k, dy: (n.dy ?? 0) + dy / k }), `piece:${piece.id}:${piece.src}`);
      return;
    }
    this.change(`Move ${partName(id)}`, (d) => {
      if (id === "text") {
        const { box: b, autoBox } = this.info!.text!;
        setTextBox(d, { x0: b.x0 + dx, y0: b.y0 + dy, x1: b.x1 + dx, y1: b.y1 + dy }, autoBox);
      } else {
        const t = tweakOf(d, id);
        setTweak(d, id, { dx: (t.dx ?? 0) + dx, dy: (t.dy ?? 0) + dy });
      }
    }, `move:${id}`);
  }

  /** While typing, a resting pointer doesn't outline what's under it (until it moves). */
  private quietHover(): void {
    if (this.hoverQuiet || !this.hover) {
      this.hoverQuiet = true;
      return;
    }
    this.hoverQuiet = true;
    this.draw();
  }

  /** Text arrived in the hidden input. */
  private typed(): void {
    this.quietHover();
    const input = this.host.input;
    const text = input.value;
    input.value = "";
    if (!text || !this.st || !this.focus || this.blocked()) return;
    this.recordText("type");
    insertText(this.st, this.focus.kind === "field" ? text.replace(/\n/g, " ") : text, this.rulesOf(this.focus));
    this.afterEdit();
  }

  /** Whether somebody else is typing in the active part: one person at a time does. */
  private blocked(): boolean {
    const who = this.focus && this.host.typist(this.focus.id);
    if (who) this.host.taken(who);
    return !!who;
  }

  /** After any content change: dividers from "---", symbols that become a large value or stop being one. */
  private afterEdit(): void {
    const t = this.focus;
    if (t?.kind === "el") {
      const el = this.el(t.id);
      if (el?.kind === "para" && el.nodes.every((n) => n.t === "c") && isRuleKey(plain(el.nodes))) {
        el.kind = "rule";
        el.nodes = [];
        const next = newBeside(el);
        this.doc.elements.splice(this.doc.elements.indexOf(el) + 1, 0, next);
        this.focus = null;
        this.st = null;
        this.setFocus({ kind: "el", id: next.id }, { i: 0 });
        return;
      }
      if (el) settle(el);
    } else if (t && isCorner(t.id) && this.mirror) mirrorCorner(this.doc, t.id);
    else if (t?.id === "heirloom") keepScroll(this.doc, this.scrollWas);
    const words = this.wordsWere;
    this.addAll(() => nextAddition(this.doc, words));
    this.changed();
  }

  /** Enter in a text-box element: a new element below (the text after the caret moves into it). */
  private splitElement(el: TextElement): void {
    const st = this.st!;
    this.record("New paragraph");
    deleteSelection(st);
    let i = st.caret.inner !== undefined ? st.caret.i + 1 : st.caret.i;
    const els = this.doc.elements;
    const at = els.indexOf(el);
    if (i === 0 && el.nodes.length) {
      // at the start: the new element goes above
      const fresh = newBeside(el);
      els.splice(at, 0, fresh);
      this.setFocus({ kind: "el", id: fresh.id }, { i: 0 });
      return;
    }
    const tail = el.nodes.splice(i);
    const fresh = newBeside(el, "para", tail);
    if (el.k && el.kind === "para") fresh.k = el.k;
    settle(el);
    settle(fresh);
    els.splice(at + 1, 0, fresh);
    this.setFocus({ kind: "el", id: fresh.id }, { i: 0 });
  }

  /** Backspace at the start / Delete at the end: join with the neighbouring element. */
  private mergeElement(el: TextElement, dir: -1 | 1): void {
    const els = this.doc.elements;
    const at = els.indexOf(el);
    const other = els[at + dir];
    if (!other) {
      this.changed();
      return;
    }
    if (other.kind === "rule") {
      els.splice(at + dir, 1);
      this.changed();
      return;
    }
    const [first, second] = dir < 0 ? [other, el] : [el, other];
    const caret = { i: first.nodes.length };
    first.nodes.push(...second.nodes);
    els.splice(els.indexOf(second), 1);
    settle(first);
    this.focus = null;
    this.st = null;
    this.bind({ kind: "el", id: first.id }, caret);
    this.changed();
  }

  /** Moves the caret into the previous / next text element (skipping dividers). */
  private neighbour(el: TextElement, dir: -1 | 1, u: number | null): void {
    const els = this.doc.elements;
    let j = els.indexOf(el) + dir;
    while (els[j] && els[j]!.kind === "rule") j += dir;
    const next = els[j];
    if (!next) return;
    let caret: Pos = { i: dir < 0 ? next.nodes.length : 0 };
    if (u !== null) {
      const m = this.map({ kind: "el", id: next.id });
      if (m) {
        const line = dir < 0 ? m.frames.length - 1 : 0;
        caret = nearestOnLine(m, line, u) ?? caret;
      }
    }
    this.setFocus({ kind: "el", id: next.id }, caret);
  }

  private moveV(dir: -1 | 1, extend: boolean): void {
    const st = this.st!, t = this.focus!;
    const m = this.map(t);
    const cur = m && stopFor(m, st.caret);
    if (!m || !cur) return;
    const line = cur.line + dir;
    if (line < 0 || line >= m.frames.length) {
      if (t.kind === "el" && !extend) this.neighbour(this.el(t.id)!, dir, cur.u);
      return;
    }
    const p = nearestOnLine(m, line, cur.u, extend);
    if (!p) return;
    if (extend) {
      st.anchor = st.anchor ?? st.caret.i;
      st.caret = { i: p.i };
    } else {
      st.caret = p;
      st.anchor = null;
    }
    st.pending = null;
    this.draw();
  }

  private lineEdge(dir: -1 | 1, extend: boolean): void {
    const st = this.st!, t = this.focus!;
    const m = this.map(t);
    const cur = m && stopFor(m, st.caret);
    if (!m || !cur) return;
    const on = m.stops.filter((s) => s.line === cur.line && s.pos.inner === undefined);
    if (!on.length) return;
    const pick = on.reduce((a, b) => ((dir < 0 ? b.pos.i < a.pos.i : b.pos.i > a.pos.i) ? b : a));
    if (extend) st.anchor = st.anchor ?? st.caret.i;
    else st.anchor = null;
    st.caret = { i: pick.pos.i };
    this.draw();
  }

  // --- element commands -----------------------------------------------------------------------

  deleteElement(id: number): void {
    const els = this.doc.elements;
    const i = els.findIndex((x) => x.id === id);
    if (i < 0) return;
    this.record(els[i]!.kind === "rule" ? "Delete line" : "Delete text");
    els.splice(i, 1);
    this.selected = els[Math.min(i, els.length - 1)]?.id ?? null;
    this.changed();
  }

  moveElement(id: number, dir: -1 | 1): void {
    const els = this.doc.elements;
    const i = els.findIndex((x) => x.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= els.length) return;
    this.record("Move text");
    [els[i], els[j]] = [els[j]!, els[i]!];
    this.changed();
  }

  style(key: "b" | "i"): void {
    if (this.blocked()) return;
    const st = this.styleTarget();
    if (!st) return;
    this.record(key === "b" ? "Bold" : "Italic");
    toggleStyle(st, key);
    this.changed();
  }

  private symbol(sym: Sym): void {
    if (!this.st || !this.focus) return;
    this.record("Add symbol");
    insertSymbol(this.st, sym, this.rulesOf(this.focus));
    this.afterEdit();
  }

  /** Makes the text larger or smaller, starting from the automatic size. */
  resizeText(by: number): void {
    const cur = this.doc.text?.body ?? this.textSizes().body;
    const body = Math.min(110, Math.max(36, Math.round(cur + by)));
    this.change("Text size", (d) => (d.text = { ...d.text, body }), "text.body");
  }

  /** The text sizes in effect: the automatic ones, or the card's own. */
  textSizes(): { body: number; lead: number; pitch: number } {
    if (!this.info?.text) return { body: 82.4, lead: 84.5, pitch: 1.1165 };
    const { style, layout } = this.info.text;
    const st = layout?.style ?? style, k = layout?.scale ?? 1;
    return { body: st.bodySize * k, lead: st.vanillaSize * Math.sqrt(k), pitch: st.bodyPitch };
  }

  /** Shows an element of symbols as a large value, or as a line of text. */
  setLarge(id: number, big: boolean): void {
    this.record(big ? "Large value" : "Normal text");
    const el = this.el(id)!;
    el.kind = big ? "value" : "para";
    el.small = big ? undefined : true;
    if (this.st) this.st.anchor = null;
    this.changed();
  }

  // --- clipboard ------------------------------------------------------------------------------

  private onCopy(e: ClipboardEvent, cut: boolean): void {
    const text = this.take(cut);
    if (text === null) return;
    e.preventDefault();
    e.clipboardData?.setData("text/plain", text);
  }

  /** The selected text, for the clipboard; the symbols and styles are kept here. */
  private take(cut: boolean): string | null {
    const st = this.st;
    const sel = st && selection(st);
    if (!st || !sel) return null;
    const nodes = st.nodes.slice(sel[0], sel[1]).map((n) => ({ ...n }));
    const text = textOf(nodes);
    this.clip = { text, nodes };
    if (cut && !this.blocked()) {
      this.record("Cut");
      deleteSelection(st);
      this.afterEdit();
    }
    return text;
  }

  private onPaste(e: ClipboardEvent): void {
    const { st } = this;
    const text = e.clipboardData?.getData("text/plain") ?? "";
    // a picture, or a link while the art is selected
    if (e.clipboardData && (!st || !text) && this.host.pasteArt(e.clipboardData)) return e.preventDefault();
    if (!st) return;
    e.preventDefault();
    this.pasteText(text);
  }

  /** Puts text at the caret. */
  pasteText(text: string): void {
    const st = this.st, t = this.focus;
    if (!st || !t || !text || this.blocked()) return;
    this.record("Paste");
    const rules = this.rulesOf(t);
    if (this.clip && this.clip.text === text && rules === "para") insertNodes(st, this.clip.nodes);
    else insertText(st, rules === "para" ? text : text.replace(/\s*\n\s*/g, " "), rules);
    this.afterEdit();
  }

  // --- drawing --------------------------------------------------------------------------------

  draw(): void {
    const info = this.info;
    const o = this.host.overlay;
    const ctx = o.getContext("2d")!;
    const cssW = this.host.canvas.clientWidth, cssH = this.host.canvas.clientHeight;
    // a zoomed-in card doesn't need more pixels than this
    const dpr = Math.min(devicePixelRatio || 1, 4096 / Math.max(cssW, cssH, 1));
    if (o.width !== Math.round(cssW * dpr) || o.height !== Math.round(cssH * dpr)) {
      o.width = Math.round(cssW * dpr);
      o.height = Math.round(cssH * dpr);
    }
    o.style.width = `${cssW}px`;
    o.style.height = `${cssH}px`;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, o.width, o.height);
    if (!info) return;
    const s = this.scale();
    ctx.setTransform(dpr * s, 0, 0, dpr * s, 0, 0);
    const px = 1 / s; // one screen px in proof units

    this.drawPlaceholders(ctx);
    this.drawOthers(ctx, px);
    if (this.focus) this.drawSelection(ctx);

    // drop indicator while reordering
    const d = this.drag;
    if (d?.kind === "move" && d.moved && d.drop !== null) {
      const slots = this.slots();
      const y = d.drop < slots.length ? slots[d.drop]!.rect.y0 : (slots[slots.length - 1]?.rect.y1 ?? info.text!.rect.y0);
      ctx.fillStyle = ACCENT;
      ctx.fillRect(info.text!.rect.x0, y - px, info.text!.rect.x1 - info.text!.rect.x0, 2 * px);
    }

    ctx.fillStyle = GUIDE;
    for (const g of this.guides) {
      if (g.axis === "x") ctx.fillRect(g.at - px / 2, 0, px, info.height);
      else ctx.fillRect(0, g.at - px / 2, info.width, px);
    }

    this.drawBoxes();
    this.placeCaret();
    this.updateToolbar();
    this.placeArtHint();
    this.host.onState();
  }

  /**
   * Outlines as DOM boxes, one per part, so each fades in and out on its own:
   * hover (thin), active / selected (with handles), and faint outlines of the other text-box
   * elements while one is being edited.
   */
  private drawBoxes(): void {
    const info = this.info!;
    const want = new Map<string, { rect: Rect; cls: string; rank: number; edges?: Edge[] }>();
    const put = (key: string, rect: Rect | null, cls: string, rank: number) => {
      if (!rect) return;
      const cur = want.get(key);
      if (!cur || rank > cur.rank) want.set(key, { rect, cls, rank });
    };
    if (this.focus?.kind === "el" || this.selected !== null) {
      for (const sl of this.slots()) put(`el:${sl.id}`, sl.rect, "faint", 0);
    }
    const h = this.hover;
    if (h && !this.drag && !this.hoverQuiet) {
      if (h.kind === "field") put(`field:${h.id}`, this.targetRect({ kind: "field", id: h.id }), "hover", 1);
      else if (h.kind === "el" || h.kind === "handle") put(`el:${h.id}`, this.targetRect({ kind: "el", id: h.id }), h.kind === "el" && h.border ? "hover strong" : "hover", 1);
      else if (h.kind === "part") put(h.id === "text" ? "area" : `field:${h.id}`, this.partFrame(h.id)?.rect ?? null, "hover strong", 1);
      else if (h.kind === "piece") put(`piece:${h.src}`, this.pieceBox(h.id, h.src), "hover", 1);
      else if (h.kind === "area") put("area", info.text?.rect ?? null, "hover", 1);
      else if (h.kind === "art") put("art", info.art, "hover", 1);
    }
    if (this.focus) {
      const key = this.focus.kind === "field" ? `field:${this.focus.id}` : `el:${this.focus.id}`;
      put(key, this.targetRect(this.focus), "active", 2);
    }
    if (this.artActive) put("art", info.art, "active", 2);
    const part = this.part, frame = part && this.partFrame(part);
    // no handles in the way while typing
    const { piece } = this;
    if (piece && frame) {
      put(`field:${piece.id}`, frame.rect, "faint", 3);
      for (const p of info[piece.id]!.pieces) if (p.piece.src !== undefined) put(`piece:${p.piece.src}`, p, p.piece.src === piece.src ? "active" : "faint", p.piece.src === piece.src ? 3 : 0);
    } else if (part && frame) want.set(part === "text" ? "area" : `field:${part}`, { rect: frame.rect, cls: "active", rank: 3, edges: this.frame || !this.hoverQuiet ? frame.edges : [] });
    if (this.selected !== null) put(`el:${this.selected}`, this.targetRect({ kind: "el", id: this.selected }), "active selected", 3);

    const s = this.scale();
    for (const [key, { rect, cls, edges = [] }] of want) {
      let el = this.boxEls.get(key);
      const fresh = !el;
      if (!el) {
        el = document.createElement("div");
        this.host.boxes.append(el);
        this.boxEls.set(key, el);
      }
      const handles = edges.join(" ");
      if ((el.dataset.edges ?? "") !== handles) {
        el.dataset.edges = handles;
        el.replaceChildren(...edges.map((edge) => {
          const i = document.createElement("i");
          i.className = edge;
          return i;
        }));
      }
      el.className = `box ${cls}${fresh ? "" : " on"}`;
      Object.assign(el.style, {
        left: `${Math.round(rect.x0 * s)}px`,
        top: `${Math.round(rect.y0 * s)}px`,
        width: `${Math.round((rect.x1 - rect.x0) * s)}px`,
        height: `${Math.round((rect.y1 - rect.y0) * s)}px`,
      });
      if (fresh) {
        void el.offsetWidth; // start from transparent so it fades in
        el.classList.add("on");
      }
    }
    for (const [key, el] of this.boxEls) {
      if (want.has(key) || !el.classList.contains("on")) continue;
      el.classList.remove("on");
      setTimeout(() => {
        if (!el.classList.contains("on")) {
          el.remove();
          if (this.boxEls.get(key) === el) this.boxEls.delete(key);
        }
      }, FADE + 40);
    }
  }

  /** Hints in empty parts (overlay only, never in the PNG). */
  private drawPlaceholders(ctx: CanvasRenderingContext2D): void {
    const info = this.info!, mat = shapeOf(this.doc) === "mat";
    for (const id of ["title", "types", "creditLeft", "creditRight", "heirloom"] as const) {
      if (this.doc[id].length) continue;
      const focused = this.focus?.kind === "field" && this.focus.id === id;
      const hovered = this.hover?.kind === "field" && this.hover.id === id;
      // what most cards do without; over art it would only be in the way
      const optional = id === "creditLeft" || id === "creditRight" || (mat && this.host.hasArt());
      if (optional && !focused && !hovered) continue;
      const f = info[id];
      if (!f) continue; // no scroll
      const l = f.lines[0]!;
      const credit = id === "creditLeft" || id === "creditRight";
      const size = l.ascent / 0.8;
      ctx.save();
      ctx.translate(l.x, l.y);
      ctx.rotate(l.angle);
      ctx.font = credit || id === "heirloom" ? `italic 400 ${size}px "${FONTS.times}"` : `700 ${size}px "${FONTS.trajan}"`;
      const light = f.light || f.bare || (credit && info.width < info.height);
      ctx.fillStyle = light ? "rgba(255,255,255,0.4)" : "rgba(0,0,0,0.28)";
      ctx.textBaseline = "alphabetic";
      ctx.textAlign = id === "creditLeft" ? "left" : id === "creditRight" ? "right" : "center";
      ctx.fillText(id === "heirloom" && scrollOf(this.doc) === "study" ? "Study: …" : (id === "title" && PLAIN_TITLE[shapeOf(this.doc)]) || PLACEHOLDER[id]!, f.stops[0]!.x, 0);
      ctx.restore();
    }
    if (info.text && !this.doc.elements.length && (!mat || !this.host.hasArt() || this.hover?.kind === "area" || (this.hover?.kind === "part" && this.hover.id === "text") || this.part === "text")) {
      const r = info.text.rect;
      ctx.save();
      ctx.font = `italic 400 ${info.text.style.bodySize * 0.8}px "${FONTS.times}"`;
      if (info.text.bare) {
        // readable on any art
        ctx.shadowColor = "#000";
        ctx.shadowBlur = 6;
      }
      ctx.fillStyle = info.text.bare ? "rgba(255,255,255,0.55)" : "rgba(0,0,0,0.25)";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(mat ? "Text (optional)" : "Click to add text", (r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2);
      ctx.restore();
    }
    // no art: the words "No art", title-sized
    const away = this.host.artAway();
    if (away || !this.host.hasArt()) {
      const r = info.art;
      ctx.save();
      ctx.font = `700 ${away ? 48 : 99}px "${FONTS.trajan}"`;
      ctx.fillStyle = `rgba(255,255,255,${away ? 0.4 : 0.16})`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(away ? "Art is in another browser" : "No art", (r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2);
      ctx.restore();
    }
    // empty cost: a faint grey coin
    if (info.cost && !this.doc.cost.length && this.greyCoin) {
      const e = info.cost.empty;
      const dh = e.h / 0.8;
      const dw = dh * (this.greyCoin.width / this.greyCoin.height);
      ctx.save();
      ctx.globalAlpha = 0.35;
      ctx.drawImage(this.greyCoin, e.x - dw / 2, e.y - dh / 2, dw, dh);
      ctx.restore();
    }
  }

  private drawSelection(ctx: CanvasRenderingContext2D): void {
    const st = this.st, t = this.focus;
    const sel = st && selection(st);
    if (!sel || !t) return;
    const m = this.map(t);
    if (m) this.fillRange(ctx, m, sel, SELECTION);
  }

  /** Others' carets and what they selected, in their colors; what isn't text gets an outline. Beside each are their initials. */
  private drawOthers(ctx: CanvasRenderingContext2D, px: number): void {
    const info = this.info!;
    const tag = (o: Other, x: number, y: number) => { // its lower left corner
      ctx.font = `600 ${10 * px}px system-ui, sans-serif`;
      const w = ctx.measureText(o.initials).width + 6 * px, h = 14 * px;
      ctx.fillStyle = o.color;
      ctx.fillRect(x, y - h, w, h);
      ctx.fillStyle = "#fff";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(o.initials, x + 3 * px, y - h / 2 + 0.5 * px);
    };
    for (const o of this.others) {
      const { part, caret, anchor } = o.at;
      if (part === undefined) continue;
      const t: Target | null = typeof part === "number" ? { kind: "el", id: part } : part in FIELD_NAMES ? { kind: "field", id: part as FieldId } : null;
      ctx.save();
      if (caret) {
        const m = t && this.map(t), end = t && this.nodesOf(t)?.length;
        // the text may be on its way still
        const at = (i: number) => Math.min(i, end ?? 0), stop = m && stopFor(m, { ...caret, i: at(caret.i) });
        if (m && anchor !== undefined) this.fillRange(ctx, m, [Math.min(at(anchor), at(caret.i)), Math.max(at(anchor), at(caret.i))], `${o.color}4d`);
        if (m && stop) {
          const f = m.frames[stop.line]!, top = f.top + (stop.dv ?? 0);
          ctx.translate(f.ox, f.oy);
          ctx.rotate(f.angle);
          ctx.fillStyle = o.color;
          ctx.fillRect(stop.u - px, top, 2 * px, f.bottom - f.top);
          tag(o, stop.u - px, top);
        }
      } else {
        const r = part === "art" ? info.art : part === "text" ? info.text?.rect : t && this.targetRect(t);
        if (r) {
          ctx.strokeStyle = o.color;
          ctx.lineWidth = 2 * px;
          ctx.strokeRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
          tag(o, r.x0 - px, Math.max(r.y0, 15 * px));
        }
      }
      ctx.restore();
    }
  }

  private fillRange(ctx: CanvasRenderingContext2D, m: StopMap, sel: readonly [number, number], color: string): void {
    ctx.save();
    ctx.fillStyle = color;
    m.frames.forEach((f, li) => {
      const on = m.stops.filter((s) => s.line === li && s.pos.inner === undefined && s.pos.i >= sel[0] && s.pos.i <= sel[1]);
      if (on.length < 2) return;
      const u0 = Math.min(...on.map((s) => s.u)), u1 = Math.max(...on.map((s) => s.u));
      ctx.save();
      ctx.translate(f.ox, f.oy);
      ctx.rotate(f.angle);
      ctx.fillRect(u0, f.top, u1 - u0, f.bottom - f.top);
      ctx.restore();
    });
    ctx.restore();
  }

  private placeCaret(): void {
    const c = this.host.caret;
    const st = this.st, t = this.focus;
    const m = t && this.map(t);
    const stop = st && m && !selection(st) ? stopFor(m, st.caret) : undefined;
    if (!stop || !m) {
      c.style.display = "none";
      return;
    }
    const f = m.frames[stop.line]!;
    const s = this.scale();
    const [x, y] = toPage(f, stop.u, f.top + (stop.dv ?? 0));
    const h = (f.bottom - f.top) * s;
    c.style.display = "block";
    c.style.height = `${h}px`;
    c.style.transform = `translate(${x * s - 1}px, ${y * s}px) rotate(${f.angle}rad)`;
    // restart the blink so the caret is visible right after it moves
    c.classList.remove("blink");
    void c.offsetWidth;
    c.classList.add("blink");
    // keep the IME / input near the caret
    const input = this.host.input;
    input.style.transform = `translate(${x * s}px, ${y * s}px)`;
  }

  // --- context toolbar ------------------------------------------------------------------------

  /** Symbols, bold and italic, in a strip beside the card so that it never covers the text. */
  updateToolbar(): void {
    const bar = this.host.toolbar;
    const t = this.focus;
    let k = "none";
    if (t?.kind === "field") {
      if (RULES[t.id] === "cost" || RULES[t.id] === "value") k = "value";
    } else if (t) {
      const el = this.el(t.id);
      if (el?.kind === "value") k = "big";
      else if (el?.kind === "para") k = `para:${styleState(this.st!, "b")}:${styleState(this.st!, "i")}`;
    }
    const rect = t && this.targetRect(t);
    if (k === "none" || !rect) {
      bar.classList.remove("show");
      return;
    }
    const key = `${k} ${this.handySymbols.map((s) => s.key).join()}`;
    if (key !== this.toolbarKey) {
      this.toolbarKey = key;
      bar.replaceChildren();
      this.buildToolbar(k);
    }
    const s = this.scale();
    const card = this.host.canvas.getBoundingClientRect();
    const stage = this.host.stage.getBoundingClientRect();
    const bw = bar.offsetWidth, bh = bar.offsetHeight;
    const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
    const x = clamp(card.right + 8, stage.left + 8, stage.right - bw - 8);
    const y = clamp(card.top + ((rect.y0 + rect.y1) / 2) * s - bh / 2, stage.top + 8, stage.bottom - bh - 8);
    bar.style.left = `${Math.round(x)}px`;
    bar.style.top = `${Math.round(y)}px`;
    bar.classList.add("show");
  }

  /** Above the card, so that it covers nothing of it; inside the view when the card is larger. */
  private placeArtHint(): void {
    const el = this.host.artHint, on = this.artActive && !!this.info?.picture;
    el.classList.toggle("show", on);
    if (!on) return;
    const card = this.host.canvas.getBoundingClientRect(), stage = this.host.stage.getBoundingClientRect();
    const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
    el.style.left = `${Math.round(clamp((card.left + card.right - el.offsetWidth) / 2, stage.left + 4, stage.right - el.offsetWidth - 4))}px`;
    el.style.top = `${Math.round(Math.max(card.top - el.offsetHeight - 4, stage.top + 4))}px`;
  }

  private buildToolbar(k: string): void {
    const bar = this.host.toolbar;
    const button = (label: HTMLElement, title: string, on: () => void, pressed?: boolean) => {
      const b = document.createElement("button");
      b.type = "button";
      b.title = title;
      b.setAttribute("aria-label", title);
      b.append(label);
      if (pressed !== undefined) b.setAttribute("aria-pressed", String(pressed));
      b.addEventListener("pointerdown", (e) => e.preventDefault());
      b.addEventListener("click", () => {
        on();
        this.refocus();
      });
      bar.append(b);
    };
    // costs and Treasure corner values take no VP, Sun or Book
    for (const s of SYMBOLS.filter(({ sym }) => this.takes(sym))) {
      button(Object.assign(document.createElement("img"), { src: `${ASSET_BASE}/symbols/${s.sym}.png`, alt: "", draggable: false }), symbolTitle(s), () => this.symbol(s.sym));
    }
    for (const { key, name, src } of this.handySymbols) button(Object.assign(document.createElement("img"), { src, alt: "", draggable: false }), name, () => this.symbol(key));
    button(Object.assign(document.createElement("b"), { textContent: "+" }), "Custom symbols…", () => this.host.pickSymbol());
    if (k !== "value") {
      const line = Object.assign(document.createElement("span"), { className: "rule" });
      button(line, "Dividing line (type --- on its own line)", () => this.addRule());
    }
    if (!k.startsWith("para:")) return;
    const [, b, i] = k.split(":");
    bar.append(Object.assign(document.createElement("span"), { className: "sep" }));
    button(Object.assign(document.createElement("b"), { textContent: "B" }), "Bold (Ctrl+B)", () => this.style("b"), b === "true");
    button(Object.assign(document.createElement("i"), { textContent: "I" }), "Italic (Ctrl+I)", () => this.style("i"), i === "true");
  }
}

/** An image without its colors (Safari has no canvas filters). */
function greyOf(img: HTMLImageElement): OffscreenCanvas {
  const c = new OffscreenCanvas(img.naturalWidth, img.naturalHeight), g = c.getContext("2d")!;
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height), p = d.data;
  for (let i = 0; i < p.length; i += 4) p[i] = p[i + 1] = p[i + 2] = 0.2126 * p[i]! + 0.7152 * p[i + 1]! + 0.0722 * p[i + 2]!;
  g.putImageData(d, 0, 0);
  return c;
}

/** Takes spaces and line breaks off both ends. */
function trim(nodes: Node[]): void {
  const blank = (n: Node | undefined) => n?.t === "c" && /\s/.test(n.c);
  while (blank(nodes[0])) nodes.shift();
  while (blank(nodes[nodes.length - 1])) nodes.pop();
}

/** Where a handle sits on an outline. */
function edgePoint(r: Rect, e: Edge): [number, number] {
  return [e.includes("w") ? r.x0 : e.includes("e") ? r.x1 : (r.x0 + r.x1) / 2, e.includes("n") ? r.y0 : e.includes("s") ? r.y1 : (r.y0 + r.y1) / 2];
}

const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

const partName = (id: PartId) => (id === "text" ? "text box" : id === "icon" ? "set icon" : FIELD_NAMES[id]);

function sameTarget(a: Target, b: Target): boolean {
  return a.kind === b.kind && a.id === b.id;
}

/** The position on `line` closest to local x `u`. */
function nearestOnLine(m: StopMap, line: number, u: number, outerOnly = false): Pos | null {
  let best: { pos: Pos; d: number } | null = null;
  for (const s of m.stops) {
    if (s.line !== line || (outerOnly && s.pos.inner !== undefined)) continue;
    const d = Math.abs(s.u - u);
    if (!best || d < best.d) best = { pos: s.pos, d };
  }
  return best?.pos ?? null;
}

/** Value fields keep only symbols and VP numbers; other digits become coins, stray letters go. */
function normalizeValue(nodes: Node[]): void {
  const out: Node[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]!;
    if (n.t === "s") {
      if (n.s !== "vp" && n.s !== "sun" && n.s !== "book") out.push(n);
      continue;
    }
    if (!/[0-9?]/.test(n.c)) continue;
    let j = i;
    let digits = "";
    while (j < nodes.length && nodes[j]!.t === "c" && /[0-9?]/.test((nodes[j] as { c: string }).c)) digits += (nodes[j++] as { c: string }).c;
    const next = nodes[j];
    if (next && next.t === "s" && next.s === "vp") for (const c of digits) out.push({ t: "c", c });
    else out.push({ t: "s", s: "coin", v: digits });
    i = j - 1;
  }
  nodes.splice(0, nodes.length, ...out);
}
