// The card editor: an overlay on the rendered card. Hovering shows each editable part's outline;
// clicking one puts a caret in it. The text box holds a stack of elements (paragraphs, big values,
// dividers); their outlines can be clicked to select them, then dragged to reorder, resized at the
// top / bottom edge (extra margins), or deleted. A context toolbar below the active part offers
// symbols, bold / italic, and the card colors (on the type line).

import { FONTS } from "../render/fonts";
import type { Rect, RenderInfo } from "../render/info";
import { resolveColors } from "../render/colors";
import type { Sym } from "../text/markup";
import {
  deleteBack, deleteForward, deleteSelection, insertNodes, insertSymbol, insertText, moveH, normalizeTypes,
  selectAll, selection, selectWord, styleState, textOf, toggleStyle, type EditState, type Pos, type Rules,
} from "./edit";
import {
  bigParts, CARD_COLORS, SET_ICONS, isEmpty, newElement, plain, typesOf, type BoxStyleChoice, type ColorChoice, type EditorDoc,
  type FieldId, type Node, type TextElement,
} from "./model";
import { elementStops, hitStop, lineFieldStops, stopFor, toPage, valueFieldStops, type StopMap } from "./stops";

export type Target = { kind: "field"; id: FieldId } | { kind: "el"; id: number };

type Hit =
  | { kind: "field"; id: FieldId }
  | { kind: "el"; id: number; border: boolean }
  | { kind: "handle"; id: number; edge: "top" | "bottom" }
  | { kind: "area"; at: "start" | "end" }
  | { kind: "art" };

type Drag =
  | { kind: "text"; target: Target; anchor: number }
  | { kind: "move"; id: number; x: number; y: number; moved: boolean; edit: Pos | null; drop: number | null }
  | { kind: "resize"; id: number; edge: "top" | "bottom"; y: number; start: number };

const RULES: Record<FieldId, Rules> = {
  title: "plain", types: "types", cost: "cost", cornerLeft: "value", cornerRight: "value", creditLeft: "credit", creditRight: "credit", heirloom: "credit",
};
const FIELDS: FieldId[] = ["title", "cornerLeft", "cornerRight", "types", "cost", "creditLeft", "creditRight", "heirloom"];
const PLACEHOLDER: Partial<Record<FieldId, string>> = {
  title: "Card Name", types: "Types", creditLeft: "Illustration credit", creditRight: "Copyright", heirloom: "Heirloom: …",
};

/** Screen-px sizes of the editing chrome. */
const BORDER = 7;
const HANDLE = { w: 44, h: 8, hit: 10 };
const SLOT_PAD = 16;
/** A resized edge snaps to its natural position within this many screen px. */
const SNAP = 10;

/** Bronze, like the cards' metal fittings: drop indicator and text selection. */
const ACCENT = "#b08436";
/** Outline fade (ms); matches .box in style.css. */
const FADE = 140;

export interface EditorHost {
  wrap: HTMLElement;
  canvas: HTMLCanvasElement;
  overlay: HTMLCanvasElement;
  /** Layer for the hover / active outlines (DOM, so they can fade). */
  boxes: HTMLElement;
  input: HTMLTextAreaElement;
  caret: HTMLElement;
  toolbar: HTMLElement;
  /** The document changed: re-render. */
  onChange(): void;
  /** Art: open the file picker, load a link (rejects with a message), remove it. */
  pickArt(): void;
  artFromUrl(url: string): Promise<void>;
  artFromFile(f: File): Promise<void>;
  clearArt(): void;
  hasArt(): boolean;
}

interface Snapshot {
  doc: string;
  focus: Target | null;
  caret: Pos;
  selected: number | null;
}

export class Editor {
  doc: EditorDoc;
  info: RenderInfo | null = null;
  focus: Target | null = null;
  st: EditState | null = null;
  selected: number | null = null;
  private hover: Hit | null = null;
  private drag: Drag | null = null;
  private maps = new Map<string, StopMap>();
  private undoStack: Snapshot[] = [];
  private redoStack: Snapshot[] = [];
  private lastEdit = { kind: "", time: 0 };
  private clip: { text: string; nodes: Node[] } | null = null;
  private measure = document.createElement("canvas").getContext("2d")!;
  private toolbarKey = "";
  private lastClick = { time: 0, x: 0, y: 0 };
  /** The art window is the active part (its toolbar: link / upload / remove). */
  artActive = false;
  private hoverQuiet = false;
  private lastPointer = { x: NaN, y: NaN };
  private boxEls = new Map<string, HTMLDivElement>();
  private coinImg = new Image();

  constructor(doc: EditorDoc, private readonly host: EditorHost) {
    this.doc = doc;
    this.coinImg.src = "/assets/symbols/coin.png";
    this.coinImg.onload = () => this.draw();
    const o = host.overlay;
    o.addEventListener("pointerdown", (e) => this.onPointerDown(e));
    o.addEventListener("pointermove", (e) => this.onPointerMove(e));
    o.addEventListener("pointerup", (e) => this.onPointerUp(e));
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
    // clicks outside the card end editing
    document.addEventListener("pointerdown", (e) => {
      const t = e.target as globalThis.Node;
      if (host.overlay.contains(t) || host.toolbar.contains(t)) return;
      if ((t as HTMLElement).closest?.("[data-keep-focus]")) return;
      this.setFocus(null);
      this.select(null);
      this.setArtActive(false);
    });
  }

  setArtActive(on: boolean): void {
    if (this.artActive === on) return;
    this.artActive = on;
    if (on) {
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

  /** Replaces the document (new card, undo, dev tools). */
  load(doc: EditorDoc): void {
    this.doc = doc;
    this.focus = null;
    this.st = null;
    this.selected = null;
    this.changed();
  }

  private changed(): void {
    this.host.onChange();
    this.draw();
  }

  // --- history --------------------------------------------------------------------------------

  /** Saves an undo point before a change; consecutive typing merges into one. */
  private record(kind: string): void {
    const now = Date.now();
    const merge = kind === "type" && this.lastEdit.kind === "type" && now - this.lastEdit.time < 1500;
    this.lastEdit = { kind, time: now };
    if (merge) return;
    this.undoStack.push(this.snapshot());
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack = [];
  }

  private snapshot(): Snapshot {
    return { doc: JSON.stringify(this.doc), focus: this.focus, caret: this.st?.caret ?? { i: 0 }, selected: this.selected };
  }

  private restore(s: Snapshot): void {
    this.doc = JSON.parse(s.doc) as EditorDoc;
    this.selected = s.selected;
    this.focus = null;
    this.st = null;
    if (s.focus && this.nodesOf(s.focus)) this.bind(s.focus, s.caret);
    this.lastEdit = { kind: "", time: 0 };
    this.changed();
  }

  undo(): void {
    const s = this.undoStack.pop();
    if (!s) return;
    this.redoStack.push(this.snapshot());
    this.restore(s);
  }

  redo(): void {
    const s = this.redoStack.pop();
    if (!s) return;
    this.undoStack.push(this.snapshot());
    this.restore(s);
  }

  // --- focus ----------------------------------------------------------------------------------

  private bind(t: Target, caret?: Pos): void {
    const nodes = this.nodesOf(t)!;
    this.focus = t;
    const c = caret && caret.i <= nodes.length ? caret : { i: nodes.length };
    this.st = { nodes, caret: c, anchor: null, pending: null };
    this.host.input.focus({ preventScroll: true });
  }

  setFocus(t: Target | null, caret?: Pos): void {
    const prev = this.focus;
    if (prev && t && sameTarget(prev, t)) {
      if (caret) this.st = { ...this.st!, caret, anchor: null, pending: null };
      this.draw();
      return;
    }
    if (!prev && !t) return;
    this.focus = null;
    this.st = null;
    if (prev) this.finalize(prev);
    if (t && this.nodesOf(t)) {
      this.selected = null;
      this.artActive = false;
      this.bind(t, caret);
    } else if (!this.selected && !this.artActive) this.host.input.blur();
    this.changed();
  }

  /** Cleans up a part that lost focus: empty elements go, symbol-only paragraphs grow big. */
  private finalize(t: Target): void {
    if (t.kind === "field") {
      if (t.id === "types") normalizeTypes(this.doc.types);
      if (RULES[t.id] === "value" || RULES[t.id] === "cost") normalizeValue(this.doc[t.id]);
      return;
    }
    const el = this.el(t.id);
    if (!el) return;
    if (isEmpty(el)) {
      this.doc.elements.splice(this.doc.elements.indexOf(el), 1);
      return;
    }
    if (el.kind === "para" && !el.small && bigParts(el.nodes)) el.kind = "value";
  }

  select(id: number | null): void {
    if (this.selected === id) return;
    this.selected = id;
    if (id !== null) {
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
      m = "pieces" in f ? valueFieldStops(f, this.doc[t.id]) : lineFieldStops(f);
    } else {
      const bi = this.doc.elements.findIndex((e) => e.id === t.id);
      const layout = info.text.layout;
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
    const layout = info?.text.layout;
    if (!info || !layout || layout.blocks.length !== this.doc.elements.length) return [];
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

  private toProof(e: PointerEvent): [number, number] {
    const r = this.host.overlay.getBoundingClientRect();
    const s = this.scale();
    return [(e.clientX - r.left) / s, (e.clientY - r.top) / s];
  }

  private hit(x: number, y: number): Hit | null {
    const info = this.info;
    if (!info) return null;
    const s = this.scale();
    const inside = (r: Rect, pad = 0) => x >= r.x0 - pad && x <= r.x1 + pad && y >= r.y0 - pad && y <= r.y1 + pad;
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
    if (inside(info.text.rect)) {
      const first = slots[0]?.rect.y0 ?? Infinity;
      return { kind: "area", at: y < first ? "start" : "end" };
    }
    for (const id of FIELDS) {
      const f = info[id];
      if (f && inside(f.rect)) return { kind: "field", id };
    }
    if (inside(info.art)) return { kind: "art" };
    return null;
  }

  private setHover(h: Hit | null): void {
    if (JSON.stringify(h) === JSON.stringify(this.hover)) return;
    this.hover = h;
    const o = this.host.overlay;
    o.style.cursor = !h ? "default"
      : h.kind === "handle" ? "ns-resize"
      : h.kind === "el" && (h.border || h.id === this.selected) ? "move"
      : h.kind === "art" ? "pointer"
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
    if (!h) {
      this.setFocus(null);
      this.select(null);
      this.setArtActive(false);
      return;
    }
    if (h.kind !== "art") this.setArtActive(false);
    switch (h.kind) {
      case "handle": {
        const el = this.el(h.id)!;
        this.record("resize");
        if (double) {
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
      case "area": {
        this.record("add");
        const el = newElement();
        if (h.at === "start") this.doc.elements.unshift(el);
        else this.doc.elements.push(el);
        this.setFocus({ kind: "el", id: el.id }, { i: 0 });
        return;
      }
      case "art":
        this.setArtActive(true);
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
    } else if (d.kind === "resize") {
      const el = this.el(d.id);
      if (!el) return;
      const dy = y - d.y;
      let v = Math.round(Math.max(-60, Math.min(600, d.edge === "top" ? d.start - dy : d.start + dy)));
      // snap back to the natural position when dragged near it
      if (Math.abs(v) < SNAP / this.scale()) v = 0;
      if (d.edge === "top") el.mt = v;
      else el.mb = v;
      this.changed();
    }
  }

  private onPointerUp(e: PointerEvent): void {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    if (d.kind === "move") {
      if (d.moved && d.drop !== null) {
        const els = this.doc.elements;
        const from = els.findIndex((x) => x.id === d.id);
        let to = d.drop;
        if (to > from) to--;
        if (to !== from) {
          this.record("move");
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
    // a selected element (not editing)
    if (!this.st || !this.focus) {
      if (this.artActive && e.key === "Escape") {
        e.preventDefault();
        this.setArtActive(false);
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
        if (e.shiftKey && el.kind === "para") {
          this.record("type");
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
        this.record("delete");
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
      case "Tab":
        e.preventDefault();
        return;
    }
    if (mod && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === "a") {
        e.preventDefault();
        selectAll(st);
        this.draw();
      } else if ((k === "b" || k === "i") && rules === "para") {
        e.preventDefault();
        this.style(k);
      }
    }
  }

  /** Text arrived in the hidden input. */
  /** While typing, a resting pointer doesn't outline what's under it (until it moves). */
  private quietHover(): void {
    if (this.hoverQuiet || !this.hover) {
      this.hoverQuiet = true;
      return;
    }
    this.hoverQuiet = true;
    this.draw();
  }

  private typed(): void {
    this.quietHover();
    const input = this.host.input;
    const text = input.value;
    input.value = "";
    if (!text || !this.st || !this.focus) return;
    this.record("type");
    insertText(this.st, this.focus.kind === "field" ? text.replace(/\n/g, " ") : text, this.rulesOf(this.focus));
    this.afterEdit();
  }

  /** After any content change: dividers from "---", big values that stopped being values. */
  private afterEdit(): void {
    const t = this.focus;
    if (t?.kind === "el") {
      const el = this.el(t.id);
      if (el && el.kind === "para" && plain(el.nodes) === "---" && el.nodes.length === 3) {
        el.kind = "rule";
        el.nodes = [];
        const next = newElement();
        this.doc.elements.splice(this.doc.elements.indexOf(el) + 1, 0, next);
        this.focus = null;
        this.st = null;
        this.setFocus({ kind: "el", id: next.id }, { i: 0 });
        return;
      }
      if (el && el.kind === "value" && !bigParts(el.nodes)) el.kind = "para";
    }
    this.changed();
  }

  /** Enter in a text-box element: a new element below (the text after the caret moves into it). */
  private splitElement(el: TextElement): void {
    const st = this.st!;
    this.record("split");
    deleteSelection(st);
    let i = st.caret.inner !== undefined ? st.caret.i + 1 : st.caret.i;
    const els = this.doc.elements;
    const at = els.indexOf(el);
    if (el.kind !== "para") i = el.nodes.length;
    if (i === 0 && el.nodes.length) {
      // at the start: the new element goes above
      const fresh = newElement();
      els.splice(at, 0, fresh);
      this.setFocus({ kind: "el", id: fresh.id }, { i: 0 });
      return;
    }
    const tail = el.nodes.splice(i);
    const fresh = newElement("para", tail);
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
    if (first.kind === "value" && !bigParts(first.nodes)) first.kind = "para";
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
    this.record("delete");
    els.splice(i, 1);
    this.selected = els[Math.min(i, els.length - 1)]?.id ?? null;
    this.changed();
  }

  resetMargins(id: number): void {
    const el = this.el(id);
    if (!el || (!el.mt && !el.mb)) return;
    this.record("resize");
    el.mt = 0;
    el.mb = 0;
    this.changed();
  }

  moveElement(id: number, dir: -1 | 1): void {
    const els = this.doc.elements;
    const i = els.findIndex((x) => x.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= els.length) return;
    this.record("move");
    [els[i], els[j]] = [els[j]!, els[i]!];
    this.changed();
  }

  private style(key: "b" | "i"): void {
    if (!this.st) return;
    this.record("style");
    toggleStyle(this.st, key);
    this.changed();
  }

  private symbol(sym: Sym): void {
    if (!this.st || !this.focus) return;
    this.record("symbol");
    insertSymbol(this.st, sym, this.rulesOf(this.focus));
    this.afterEdit();
  }

  /** Choice lists: lines flush left, the block centered (Ironworks). */
  private toggleList(): void {
    const t = this.focus;
    const el = t?.kind === "el" ? this.el(t.id) : undefined;
    if (!el) return;
    this.record("list");
    el.align = el.align ? undefined : "left";
    this.changed();
  }

  /** Fixes the card's text size, starting from the automatic one; 0 = automatic again. */
  private resizeText(by: number): void {
    this.record("text size");
    if (!by) this.doc.text = undefined;
    else {
      const a = this.info?.text;
      const cur = this.doc.text ?? (a ? autoSize(a) : { body: 82.4 });
      const body = Math.min(110, Math.max(36, Math.round(cur.body + by)));
      const k = body / cur.body;
      this.doc.text = { ...cur, body, ...(cur.lead ? { lead: Math.round(cur.lead * k * 10) / 10 } : {}) };
    }
    this.changed();
  }

  /** "To small text" / "To large text". */
  private setSize(big: boolean): void {
    const t = this.focus;
    if (t?.kind !== "el") return;
    const el = this.el(t.id)!;
    this.record("size");
    el.kind = big ? "value" : "para";
    el.small = big ? undefined : true;
    if (this.st) this.st.anchor = null;
    this.changed();
  }

  // --- clipboard ------------------------------------------------------------------------------

  private onCopy(e: ClipboardEvent, cut: boolean): void {
    const st = this.st;
    const sel = st && selection(st);
    if (!st || !sel) return;
    e.preventDefault();
    const nodes = st.nodes.slice(sel[0], sel[1]).map((n) => ({ ...n }));
    const text = textOf(nodes);
    e.clipboardData?.setData("text/plain", text);
    this.clip = { text, nodes };
    if (cut) {
      this.record("cut");
      deleteSelection(st);
      this.afterEdit();
    }
  }

  private onPaste(e: ClipboardEvent): void {
    const st = this.st, t = this.focus;
    if (!st || !t) return;
    e.preventDefault();
    const text = e.clipboardData?.getData("text/plain") ?? "";
    if (!text) return;
    this.record("paste");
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
    const dpr = devicePixelRatio || 1;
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
    if (this.focus) this.drawSelection(ctx);

    // drop indicator while reordering
    const d = this.drag;
    if (d?.kind === "move" && d.moved && d.drop !== null) {
      const slots = this.slots();
      const y = d.drop < slots.length ? slots[d.drop]!.rect.y0 : (slots[slots.length - 1]?.rect.y1 ?? info.text.rect.y0);
      ctx.fillStyle = ACCENT;
      ctx.fillRect(info.text.rect.x0, y - 2 * px, info.text.rect.x1 - info.text.rect.x0, 4 * px);
    }

    this.drawBoxes();
    this.placeCaret();
    this.updateToolbar();
  }

  /**
   * Outlines as DOM boxes, one per part, so each fades in and out on its own:
   * hover (grey), active / selected (white), and faint outlines of the other text-box
   * elements while one is being edited.
   */
  private drawBoxes(): void {
    const info = this.info!;
    const want = new Map<string, { rect: Rect; cls: string; rank: number }>();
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
      else if (h.kind === "area") put("area", info.text.rect, "hover", 1);
      else if (h.kind === "art") put("art", info.art, "hover", 1);
    }
    if (this.focus) {
      const key = this.focus.kind === "field" ? `field:${this.focus.id}` : `el:${this.focus.id}`;
      put(key, this.targetRect(this.focus), "active", 2);
    }
    if (this.artActive) put("art", info.art, "active", 2);
    if (this.selected !== null) put(`el:${this.selected}`, this.targetRect({ kind: "el", id: this.selected }), "active selected", 3);

    const s = this.scale();
    for (const [key, { rect, cls }] of want) {
      let el = this.boxEls.get(key);
      const fresh = !el;
      if (!el) {
        el = document.createElement("div");
        this.host.boxes.append(el);
        this.boxEls.set(key, el);
      }
      el.className = `box ${cls}${fresh ? "" : " on"}`;
      Object.assign(el.style, {
        left: `${rect.x0 * s - 2}px`,
        top: `${rect.y0 * s - 2}px`,
        width: `${(rect.x1 - rect.x0) * s + 4}px`,
        height: `${(rect.y1 - rect.y0) * s + 4}px`,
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
    const info = this.info!;
    for (const id of ["title", "types", "creditLeft", "creditRight", "heirloom"] as const) {
      if (this.doc[id].length) continue;
      const focused = this.focus?.kind === "field" && this.focus.id === id;
      const hovered = this.hover?.kind === "field" && this.hover.id === id;
      if (id !== "title" && id !== "types" && !focused && !hovered) continue;
      const f = info[id];
      if (!f) continue; // landscapes have no Heirloom scroll
      const l = f.lines[0]!;
      const credit = id === "creditLeft" || id === "creditRight";
      const size = l.ascent / 0.8;
      ctx.save();
      ctx.translate(l.x, l.y);
      ctx.rotate(l.angle);
      ctx.font = credit || id === "heirloom" ? `italic 400 ${size}px "${FONTS.times}"` : `700 ${size}px "${FONTS.trajan}"`;
      const light = f.light || (credit && info.width < info.height);
      ctx.fillStyle = light ? "rgba(255,255,255,0.4)" : "rgba(0,0,0,0.28)";
      ctx.textBaseline = "alphabetic";
      ctx.textAlign = id === "creditLeft" ? "left" : id === "creditRight" ? "right" : "center";
      ctx.fillText(PLACEHOLDER[id]!, f.stops[0]!.x, 0);
      ctx.restore();
    }
    if (!this.doc.elements.length) {
      const r = info.text.rect;
      ctx.save();
      ctx.font = `italic 400 ${info.text.style.bodySize * 0.8}px "${FONTS.times}"`;
      ctx.fillStyle = "rgba(0,0,0,0.25)";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("Click to add text", (r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2);
      ctx.restore();
    }
    // no art: the words "No art", title-sized
    if (!this.host.hasArt()) {
      const r = info.art;
      ctx.save();
      ctx.font = `700 99px "${FONTS.trajan}"`;
      ctx.fillStyle = "rgba(255,255,255,0.16)";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("No art", (r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2);
      ctx.restore();
    }
    // empty cost: a faint grey coin
    if (!this.doc.cost.length && this.coinImg.complete && this.coinImg.naturalWidth) {
      const e = info.cost.empty;
      const dh = e.h / 0.8;
      const dw = dh * (this.coinImg.naturalWidth / this.coinImg.naturalHeight);
      ctx.save();
      ctx.filter = "grayscale(1)";
      ctx.globalAlpha = 0.35;
      ctx.drawImage(this.coinImg, e.x - dw / 2, e.y - dh / 2, dw, dh);
      ctx.restore();
    }
  }

  private drawSelection(ctx: CanvasRenderingContext2D): void {
    const st = this.st, t = this.focus;
    const sel = st && selection(st);
    if (!sel || !t) return;
    const m = this.map(t);
    if (!m) return;
    ctx.save();
    ctx.fillStyle = "rgba(176,132,54,0.32)";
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
    const [x, y] = toPage(f, stop.u, f.top);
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

  private updateToolbar(): void {
    const bar = this.host.toolbar;
    const t = this.focus;
    let k = "none";
    let rect: Rect | null = null;
    if (t) {
      rect = this.targetRect(t);
      if (t.kind === "field") {
        // card colors: portrait only (landscapes have one color per type)
        const portrait = !!this.info && this.info.height > this.info.width;
        if (t.id === "types" && !portrait) k = `icon:${this.doc.icon}`;
        else if (t.id === "types") k = `types:${this.doc.icon}:${this.doc.boxStyle}:${this.doc.color1}:${this.doc.color2}:${typesOf(this.doc).slice(0, 2).join(",")}`;
        else if (RULES[t.id] === "cost" || RULES[t.id] === "value") k = "value";
      } else {
        const el = this.el(t.id);
        if (el?.kind === "value") k = "big";
        else if (el?.kind === "para") {
          const st = this.st!;
          k = `para:${styleState(st, "b")}:${styleState(st, "i")}:${!!bigParts(el.nodes)}:${el.align ?? ""}:${!!this.doc.text}`;
        }
      }
    } else if (this.selected !== null) {
      const el = this.el(this.selected);
      k = `selected:${this.selected}:${el && (el.mt || el.mb) ? "margins" : ""}`;
      rect = this.targetRect({ kind: "el", id: this.selected });
    } else if (this.artActive && this.info) {
      k = `art:${this.host.hasArt()}`;
      rect = this.info.art;
    }
    if (k !== this.toolbarKey) {
      this.toolbarKey = k;
      // a hidden toolbar keeps its old content while it fades out
      if (k !== "none") {
        bar.replaceChildren();
        this.buildToolbar(k);
      }
    }
    if (k === "none" || !rect || !bar.childElementCount) {
      bar.classList.remove("show");
      return;
    }
    // below the part, so new lines stay visible; above it when there's no room below
    const s = this.scale();
    const bw = bar.offsetWidth, bh = bar.offsetHeight;
    const wr = this.host.wrap.getBoundingClientRect();
    let x = ((rect.x0 + rect.x1) / 2) * s - bw / 2;
    x = Math.max(8 - wr.left, Math.min(innerWidth - 8 - bw - wr.left, x));
    let y = rect.y1 * s + 10;
    if (wr.top + y + bh > innerHeight - 8) y = rect.y0 * s - bh - 10;
    const shown = bar.classList.contains("show");
    if (!shown) bar.classList.add("instant"); // appear in place, don't slide from the old spot
    bar.style.left = `${Math.round(x)}px`;
    bar.style.top = `${Math.round(y)}px`;
    if (!shown) {
      void bar.offsetWidth;
      bar.classList.remove("instant");
      bar.classList.add("show");
    }
  }

  private buildToolbar(k: string): void {
    const bar = this.host.toolbar;
    const button = (label: string | HTMLElement, title: string, on: () => void, pressed?: boolean) => {
      const b = document.createElement("button");
      b.type = "button";
      b.title = title;
      if (typeof label === "string") b.textContent = label;
      else b.append(label);
      if (pressed) b.classList.add("on");
      b.addEventListener("pointerdown", (e) => e.preventDefault());
      b.addEventListener("click", (e) => {
        e.preventDefault();
        on();
        this.host.input.focus({ preventScroll: true });
      });
      bar.append(b);
      return b;
    };
    const sep = () => bar.append(Object.assign(document.createElement("span"), { className: "sep" }));
    const icon = (sym: Sym) => Object.assign(document.createElement("img"), { src: `/assets/symbols/${sym}.png`, alt: sym, draggable: false });
    const NAMES: Record<Sym, string> = { coin: "Coin ($)", debt: "Debt", potion: "Potion", vp: "Victory points (VP)", sun: "Sun" };
    const palette = (syms: Sym[]) => syms.forEach((s) => button(icon(s), NAMES[s], () => this.symbol(s)).classList.add("sym"));

    if (k === "value" || k === "big") {
      // costs and Treasure corner values take no VP
      palette(k === "value" ? ["coin", "debt", "potion"] : ["coin", "debt", "potion", "vp"]);
      if (k === "big") {
        sep();
        button("To small text", "Show as a normal line of text", () => this.setSize(false));
      }
    } else if (k.startsWith("para:")) {
      const [, b, i, canBig, align] = k.split(":");
      palette(["coin", "debt", "potion", "vp", "sun"]);
      sep();
      button(Object.assign(document.createElement("b"), { textContent: "B" }), "Bold (Ctrl+B)", () => this.style("b"), b === "true");
      button(Object.assign(document.createElement("i"), { textContent: "I" }), "Italic (Ctrl+I)", () => this.style("i"), i === "true");
      sep();
      button("List", "Line up the lines on the left, with the whole block centered (Shift+Enter starts a new line)", () => this.toggleList(), align === "left");
      sep();
      button("A−", "Smaller text on this card", () => this.resizeText(-2));
      button("A+", "Larger text on this card", () => this.resizeText(2));
      if (this.doc.text) button("Auto size", "Size the text to fit again", () => this.resizeText(0));
      if (canBig === "true") {
        sep();
        button("To large text", "Show as a large value", () => this.setSize(true));
      }
    } else if (k.startsWith("icon:")) {
      this.dropdown("Set icon", this.doc.icon, [["", "None"], ...SET_ICONS], (v) => (this.doc.icon = v));
    } else if (k.startsWith("types:")) {
      this.buildColorControls();
    } else if (k.startsWith("selected:")) {
      // act on whatever is selected when clicked (the toolbar may outlive one selection)
      const act = (f: (id: number) => void) => () => {
        if (this.selected !== null) f(this.selected);
      };
      button("↑", "Move up (Alt+↑)", act((id) => this.moveElement(id, -1)));
      button("↓", "Move down (Alt+↓)", act((id) => this.moveElement(id, 1)));
      sep();
      if (k.endsWith(":margins")) {
        button("Reset margins", "Put the top and bottom edges back where they were", act((id) => this.resetMargins(id)));
      }
      button("Delete", "Delete (Del)", act((id) => this.deleteElement(id)));
    } else if (k.startsWith("art:")) {
      this.buildArtControls(k === "art:true", button, sep);
    }
  }

  /** Art window: paste a link, upload a file, or remove the art. */
  private buildArtControls(
    has: boolean,
    button: (label: string, title: string, on: () => void) => HTMLButtonElement,
    sep: () => void,
  ): void {
    const bar = this.host.toolbar;
    const url = Object.assign(document.createElement("input"), {
      type: "url",
      placeholder: "Paste an image link…",
      className: "url",
      spellcheck: false,
    });
    const msg = Object.assign(document.createElement("span"), { className: "msg" });
    const load = async () => {
      const v = url.value.trim();
      if (!v) return;
      msg.textContent = "Loading…";
      try {
        await this.host.artFromUrl(v);
        msg.textContent = "";
        url.value = "";
        this.setArtActive(false);
      } catch (e) {
        msg.textContent = e instanceof Error ? e.message : String(e);
      }
    };
    url.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        void load();
      } else if (e.key === "Escape") {
        e.preventDefault();
        this.setArtActive(false);
      }
    });
    // pasting an image itself (not a link) works too
    url.addEventListener("paste", (e) => {
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith("image/"));
      if (!f) return;
      e.preventDefault();
      void this.host.artFromFile(f).then(() => this.setArtActive(false));
    });
    bar.append(url);
    button("Use link", "Load the image from this link", () => void load());
    sep();
    button("Upload file…", "Choose an image file", () => this.host.pickArt());
    if (has) button("Remove", "Remove the art", () => this.host.clearArt());
    bar.append(msg);
    requestAnimationFrame(() => url.focus({ preventScroll: true }));
  }

  /** A labelled drop-down in the toolbar that edits the document. */
  private dropdown(label: string, value: string, options: [string, string][], set: (v: string) => void): void {
    const wrap = document.createElement("label");
    wrap.textContent = label;
    const sel = document.createElement("select");
    for (const [v, text] of options) sel.append(new Option(text, v, false, v === value));
    sel.addEventListener("change", () => {
      this.record("choice");
      set(sel.value);
      this.changed();
      this.host.input.focus({ preventScroll: true });
    });
    wrap.append(sel);
    this.host.toolbar.append(wrap);
  }

  private buildColorControls(): void {
    const types = typesOf(this.doc).map((t) => t[0]!.toUpperCase() + t.slice(1));
    const auto = resolveColors(types);
    const cap = (c: string) => c[0]!.toUpperCase() + c.slice(1);
    const select = this.dropdown.bind(this);
    select("Two colors", this.doc.boxStyle, [["auto", "Auto"], ["half", "Half and half"], ["edges", "Edges"]], (v) => (this.doc.boxStyle = v as BoxStyleChoice));
    const colors: [string, string][] = CARD_COLORS.map((c) => [c, cap(c)]);
    select(`${types[0] ?? "Color 1"}`, this.doc.color1, [["auto", `Auto (${cap(auto.banner1)})`], ...colors], (v) => (this.doc.color1 = v as ColorChoice));
    select(`${types[1] ?? "Color 2"}`, this.doc.color2, [["auto", `Auto (${auto.banner2 ? cap(auto.banner2) : "none"})`], ["none", "None"], ...colors], (v) => (this.doc.color2 = v as ColorChoice | "none"));
    select("Set icon", this.doc.icon, [["", "None"], ...SET_ICONS], (v) => (this.doc.icon = v));
  }
}

/** The sizes the automatic layout chose. */
function autoSize({ style, layout }: RenderInfo["text"]): { body: number; lead: number; pitch: number } {
  const s = layout?.style ?? style, k = layout?.scale ?? 1;
  return { body: s.bodySize * k, lead: s.vanillaSize * Math.sqrt(k), pitch: s.bodyPitch };
}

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
      if (n.s !== "vp" && n.s !== "sun") out.push(n);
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
