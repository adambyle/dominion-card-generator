// The Rules view, beside the card: a text about it, and one about the whole set. rules.ts decides what typing does to the text; here it is
// shown in an editable element, whose own changes are all prevented and made in the text instead. Only what an input
// method composes is left to the browser until it is finished.

import { ASSET_BASE } from "../assets/paths";
import { insertSymbol, selectAll, selection, styleState, textOf, toggleStyle, valued, type EditState } from "../editor/edit";
import type { Editor } from "../editor/editor";
import { autoBold, type Node as TextNode } from "../editor/model";
import { erase, isList, newLine, paste, ruleLines, setRules, step, takeAll, tidy, toggleList, type } from "../editor/rules";
import type { Sym } from "../text/markup";
import { readRules, writeRules } from "../library/ruletext";
import { SYMBOLS, symbolTitle } from "../editor/symbols";
import type { RulesTarget } from "./menus";
import { lineElement, type SymbolPicture } from "./ruleline";
import { h, icon } from "./ui";

export type { SymbolPicture };

export interface RulesActions {
  /** A symbol with its number; null until it is loaded. */
  picture(sym: Sym, value: string): SymbolPicture | null;
  pickSymbol(): void;
  /** The rules of the set that is open; null for none, as when a real card is shown. */
  ofSet(): { id: string; rules: string } | null;
  /** False if somebody else is typing there, or it would be too long. */
  setRules(rules: string): boolean;
  changed(): void;
}

const length = (n: globalThis.Node): number => (n.nodeName === "IMG" ? 1 : n.nodeType === Node.TEXT_NODE ? [...n.textContent!].length : [...n.childNodes].reduce((sum, x) => sum + length(x), 0));

/** Where a text comes from and goes. */
interface Source {
  /** Changes when the text does. */
  key(): string;
  read(): TextNode[];
  /** `join`: goes on with the undo step of the same name. False if it can't be changed now. */
  write(nodes: TextNode[], join: string): boolean;
}

/** One of the two texts. */
class RuleText {
  private st: EditState = { nodes: [], caret: { i: 0 }, anchor: null, pending: null };
  private of = "";
  /** The text as it was last taken over or written. */
  private taken = "";
  private keys: string[] = [];
  private composing = false;
  private clip: { text: string; nodes: TextNode[] } | null = null;
  readonly text = h("div", { className: "text", contentEditable: "true", spellcheck: true });

  constructor(private readonly source: Source, private readonly act: RulesActions, private readonly styles: () => void, label: string, hint: string) {
    const { text } = this;
    text.setAttribute("role", "textbox");
    text.setAttribute("aria-multiline", "true");
    text.setAttribute("aria-label", label);
    text.dataset.hint = hint;
    text.addEventListener("beforeinput", (e) => this.onInput(e));
    text.addEventListener("keydown", (e) => this.onKey(e));
    text.addEventListener("compositionstart", () => (this.composing = true));
    text.addEventListener("compositionend", (e) => {
      this.composing = false;
      this.keys = []; // what the browser did goes
      if (e.data) this.edit("type", () => type(this.st, e.data));
      else this.draw();
    });
    text.addEventListener("copy", (e) => this.onCopy(e, false));
    text.addEventListener("cut", (e) => this.onCopy(e, true));
    text.addEventListener("paste", (e) => {
      const s = e.clipboardData?.getData("text/plain") ?? "";
      e.preventDefault();
      this.pasteText(s);
    });
    for (const k of ["dragstart", "drop"] as const) text.addEventListener(k, (e) => {
      if (k === "dragstart" || !e.dataTransfer?.types.includes("Files")) e.preventDefault();
    });
    // the menus and the keyboard give the focus back without a place in the text
    text.addEventListener("focus", () => this.placeCaret());
    text.addEventListener("click", (e) => {
      const at = e.target as HTMLElement;
      if (at.nodeName !== "IMG") return;
      const i = this.indexAt(at.parentNode!, [...at.parentNode!.childNodes].indexOf(at)), n = this.st.nodes[i];
      this.st.anchor = null;
      this.st.caret = valued(n) ? { i, inner: n.v.length } : { i: i + 1 };
      this.draw();
    });
    document.addEventListener("selectionchange", () => this.onSelect());
  }

  /** The text has the keyboard. */
  get active(): boolean {
    return document.activeElement === this.text;
  }

  /** Shows the text; `id` tells what it is about. */
  show(id: string): void {
    const other = id !== this.of;
    if (other) {
      const now = this.source.read();
      this.of = id;
      this.taken = this.source.key();
      this.keys = [];
      this.text.scrollTop = 0;
      this.st = { nodes: structuredClone(now), caret: { i: now.length }, anchor: null, pending: null };
    }
    if (this.composing) return;
    this.sync();
    if (!other) this.onSelect(); // Firefox tells of a moved caret later
    this.draw();
  }

  /** Takes over what was undone or changed elsewhere, before anything is done with the text: `show` comes a frame later. */
  private sync(): void {
    const key = this.source.key();
    if (this.composing || key === this.taken) return;
    this.taken = key;
    const now = this.source.read();
    this.st = { nodes: structuredClone(now), caret: { i: Math.min(now.length, this.st.caret.i) }, anchor: null, pending: null };
    tidy(this.st);
    this.draw();
  }

  // --- changes ---------------------------------------------------------------------------------

  private edit(what: "type" | "delete" | "", change: () => void): void {
    this.sync();
    const before = JSON.stringify(this.st.nodes), was = structuredClone(this.st);
    change();
    if (JSON.stringify(this.st.nodes) !== before) {
      if (this.source.write(this.st.nodes, what && `rules:${what}`)) this.taken = this.source.key();
      else this.st = was;
    }
    this.draw();
  }

  get hasSelection(): boolean {
    return !!selection(this.st);
  }

  addSymbol(sym: Sym): void {
    this.edit("", () => insertSymbol(this.st, sym, "para"));
    this.text.focus();
  }

  styled(): { b: boolean; i: boolean; list: boolean } {
    return { b: styleState(this.st, "b"), i: styleState(this.st, "i"), list: isList(this.st) };
  }

  style(key: "b" | "i"): void {
    this.edit("", () => {
      toggleStyle(this.st, key);
      tidy(this.st);
    });
    this.text.focus();
  }

  list(): void {
    this.edit("", () => toggleList(this.st));
    this.text.focus();
  }

  selectText(): void {
    this.sync();
    selectAll(this.st);
    this.text.focus();
    this.draw();
  }

  pasteText(text: string): void {
    if (!text) return;
    this.onSelect();
    const { clip } = this;
    this.edit("", () => (clip?.text === text.replace(/\r\n?/g, "\n") ? paste(this.st, clip.nodes) : type(this.st, text)));
  }

  /** The selected text; the symbols and styles are kept here. */
  private take(cut: boolean): string | null {
    this.onSelect();
    takeAll(this.st);
    const sel = selection(this.st);
    if (!sel) return null;
    const nodes = structuredClone(this.st.nodes.slice(...sel));
    // bullets as other programs read them
    const text = textOf(nodes).replace(/^•/gm, "• ");
    this.clip = { text, nodes };
    if (cut) this.edit("", () => erase(this.st));
    return text;
  }

  private onCopy(e: ClipboardEvent, cut: boolean): void {
    const text = this.take(cut);
    e.preventDefault();
    if (text !== null) e.clipboardData?.setData("text/plain", text);
  }

  async copyText(cut: boolean): Promise<void> {
    const text = this.take(cut);
    if (text !== null) await navigator.clipboard.writeText(text);
  }

  private onInput(e: InputEvent): void {
    if (this.composing || e.inputType === "insertCompositionText") return;
    e.preventDefault();
    this.onSelect();
    const { st } = this, kind = e.inputType, range = e.getTargetRanges()[0];
    const pick = () => {
      if (!range) return;
      st.anchor = this.indexAt(range.startContainer, range.startOffset);
      st.caret = { i: this.indexAt(range.endContainer, range.endOffset) };
    };
    if (kind === "insertParagraph" || kind === "insertLineBreak") this.edit("", () => newLine(st));
    else if (kind === "insertText" || kind === "insertReplacementText") {
      const s = e.data ?? e.dataTransfer?.getData("text/plain") ?? "";
      if (kind === "insertReplacementText") pick(); // the spelling checker's word
      this.edit("type", () => type(st, s));
    } else if (kind.startsWith("delete")) {
      this.edit("delete", () => {
        if (!selection(st) && kind !== "deleteContentBackward") {
          pick(); // a word, a line, or what comes next
          if (!selection(st)) return void (st.anchor = null);
        }
        erase(st);
      });
    }
  }

  private onKey(e: KeyboardEvent): void {
    if (e.isComposing) return;
    this.onSelect();
    const k = e.key.toLowerCase(), ctrl = (e.ctrlKey || e.metaKey) && !e.altKey;
    if (ctrl && !e.shiftKey && (k === "b" || k === "i")) this.style(k);
    else if (ctrl && k === "a") this.selectText();
    else if ((k === "arrowleft" || k === "arrowright") && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
      step(this.st, k === "arrowleft" ? -1 : 1);
      this.draw();
    } else return;
    e.preventDefault();
  }

  // --- what is shown -----------------------------------------------------------------------------

  private draw(): void {
    const { nodes, caret } = this.st, bold = autoBold(nodes), at = caret.inner === undefined ? -1 : caret.i;
    const lines = ruleLines(nodes).map((l) => {
      const parts = l.nodes.map((n, k) => ({ n, b: n.b ?? bold[l.start + k]!, on: l.start + k === at, pic: n.t === "s" ? this.act.picture(n.s, n.v) : null }));
      return { l, parts, key: JSON.stringify([l.bullet, parts.map(({ n, b, on, pic }) => [n, b, on, !!pic])]) };
    });
    lines.forEach(({ l, parts, key }, i) => {
      if (this.keys[i] === key && this.text.children[i]) return;
      const el = lineElement(l.bullet, parts), was = this.text.childNodes[i];
      if (was) was.replaceWith(el);
      else this.text.append(el);
    });
    while (this.text.childNodes.length > lines.length) this.text.lastChild!.remove();
    this.keys = lines.map((x) => x.key);
    this.text.classList.toggle("empty", !nodes.length);
    if (this.active) this.placeCaret();
    this.showStyles();
  }

  private showStyles(): void {
    this.styles();
  }

  // --- places in the text and in the page ----------------------------------------------------------

  private indexAt(at: globalThis.Node, offset: number): number {
    const lines = ruleLines(this.st.nodes), { text } = this;
    if (at === text) return offset < lines.length ? lines[offset]!.start : this.st.nodes.length;
    let el = at;
    while (el.parentNode && el.parentNode !== text) el = el.parentNode;
    const line = lines[[...text.childNodes].indexOf(el as ChildNode)];
    if (!line) return this.st.nodes.length;
    let n = at.nodeType === Node.TEXT_NODE ? [...at.textContent!.slice(0, offset)].length : [...at.childNodes].slice(0, offset).reduce((sum, x) => sum + length(x), 0);
    for (let x = at; x !== el; x = x.parentNode!) for (let p = x.previousSibling; p; p = p.previousSibling) n += length(p);
    return line.start + Math.min(n, line.nodes.length);
  }

  private pointAt(i: number): [globalThis.Node, number] {
    const lines = ruleLines(this.st.nodes), k = Math.max(0, lines.filter((l) => l.start <= i).length - 1), el = this.text.childNodes[k];
    if (!el) return [this.text, 0];
    let left = Math.max(0, i - lines[k]!.start);
    const find = (parent: globalThis.Node): [globalThis.Node, number] | null => {
      for (const [j, x] of [...parent.childNodes].entries()) {
        const n = length(x);
        if (x.nodeName === "IMG") {
          if (left === 0) return [parent, j];
        } else if (x.nodeType === Node.TEXT_NODE) {
          if (left <= n) return [x, [...x.textContent!].slice(0, left).join("").length];
        } else {
          const inside = left <= n && n ? find(x) : null;
          if (inside) return inside;
        }
        if (!(x.nodeType !== Node.TEXT_NODE && x.nodeName !== "IMG" && left <= n && n)) left -= n;
      }
      return null;
    };
    return find(el) ?? [el, el.firstChild?.nodeName === "BR" ? 0 : el.childNodes.length];
  }

  /** Where the browser's selection has to be: after a symbol whose number is being typed. */
  private get ends(): [number, number] {
    const { caret, anchor } = this.st, i = caret.inner === undefined ? caret.i : caret.i + 1;
    return [anchor ?? i, i];
  }

  private placeCaret(): void {
    const s = document.getSelection(), [a, f] = this.ends;
    if (!s) return;
    const from = this.pointAt(a), to = this.pointAt(f);
    if (s.anchorNode === from[0] && s.anchorOffset === from[1] && s.focusNode === to[0] && s.focusOffset === to[1]) return;
    s.setBaseAndExtent(...from, ...to);
    const el = to[0] instanceof Element ? to[0] : to[0].parentElement;
    if (this.active) (el === this.text ? null : el)?.scrollIntoView({ block: "nearest" });
  }

  /** The user put the caret somewhere, or selected text. */
  private onSelect(): void {
    const s = document.getSelection();
    if (this.composing || !this.active || !s?.anchorNode || !s.focusNode || !this.text.contains(s.anchorNode) || !this.text.contains(s.focusNode)) return;
    this.sync();
    const a = this.indexAt(s.anchorNode, s.anchorOffset), f = this.indexAt(s.focusNode, s.focusOffset), now = this.ends;
    if (a === now[0] && f === now[1]) return;
    const inside = this.st.caret.inner !== undefined;
    Object.assign(this.st, { caret: { i: f }, anchor: a === f ? null : a, pending: null });
    if (inside) this.draw();
    else this.showStyles();
  }
}

const GROUP = 1500, STEPS = 200;

export class RulesPage implements RulesTarget {
  private readonly card: RuleText;
  private readonly set: RuleText;
  private last: RuleText;
  private readonly tools = h("div", { className: "rules-tools" });
  private readonly own = h("span");
  private readonly setTitle = h("h2", {}, "The whole set");
  private readonly buttons: Record<"b" | "i" | "list", HTMLButtonElement>;
  private ownKey = "";
  /** Undo steps of the set's text, for this visit; the card's are the card's. */
  private steps = { of: "", past: [] as string[], future: [] as string[], now: "", join: "", time: 0 };

  constructor(root: HTMLElement, private readonly editor: Editor, private readonly act: RulesActions) {
    const styles = () => this.showStyles();
    this.card = new RuleText({
      key: () => JSON.stringify(editor.doc.rules ?? []), read: () => editor.doc.rules ?? [],
      write: (nodes, join) => {
        editor.change("Edit rules", (d) => setRules(d, nodes), join);
        return true;
      },
    }, act, styles, "Rules about the card", "Rules and hints about this card. They aren’t printed on it. Start a line with - for a bulleted list.");
    this.set = new RuleText({ key: () => act.ofSet()?.rules ?? "", read: () => readRules(act.ofSet()?.rules || undefined), write: (nodes, join) => this.writeSet(writeRules(nodes), join) },
      act, styles, "Rules about the whole set", "What players have to know about the whole set, such as a new mechanic or how to set up the game.");
    this.set.text.classList.add("of-set");
    this.last = this.card;
    for (const t of [this.card, this.set]) t.text.addEventListener("focus", () => {
      this.last = t;
      this.showStyles();
      act.changed();
    });
    this.set.text.addEventListener("blur", () => act.changed()); // undo is the card's again
    this.buttons = {
      b: this.button("Bold (Ctrl+B)", h("b", {}, "B"), () => this.style("b")),
      i: this.button("Italic (Ctrl+I)", h("i", {}, "I"), () => this.style("i")),
      list: this.button("Bulleted list (type - )", icon("list"), () => this.list()),
    };
    this.tools.setAttribute("role", "toolbar");
    this.tools.setAttribute("aria-label", "Formatting");
    this.tools.append(...Object.values(this.buttons), ...SYMBOLS.map((s) => this.symbolButton(s.sym, symbolTitle(s), `${ASSET_BASE}/symbols/${s.sym}.png`)), this.own);
    this.tools.addEventListener("pointerdown", (e) => e.preventDefault()); // the text keeps the keyboard
    root.append(this.tools, h("h2", {}, "This card"), this.card.text, this.setTitle, this.set.text);
  }

  private button(title: string, face: globalThis.Node, on: () => void): HTMLButtonElement {
    const b = h("button", { title, onclick: on }, face);
    b.setAttribute("aria-label", title);
    return b;
  }
  private symbolButton(sym: Sym, title: string, src: string): HTMLButtonElement {
    return this.button(title, h("img", { src, alt: "", draggable: false }), () => this.addSymbol(sym));
  }

  /** One of the texts has the keyboard. */
  get active(): boolean {
    return this.card.active || this.set.active;
  }
  private get now(): RuleText {
    return this.set.active ? this.set : this.card.active ? this.card : this.last;
  }

  /** Shows the texts; `id` tells one card from another. */
  show(id: string): void {
    const { handySymbols } = this.editor, key = JSON.stringify(handySymbols), set = this.act.ofSet();
    if (key !== this.ownKey) {
      this.ownKey = key;
      this.own.replaceChildren(...handySymbols.map((s) => this.symbolButton(s.key, s.name, s.src)),
        this.button("Custom symbols…", icon("plus"), () => this.act.pickSymbol()));
    }
    this.card.show(id);
    this.setTitle.hidden = this.set.text.hidden = !set;
    if (!set && this.last === this.set) this.last = this.card;
    if (set) this.set.show(set.id);
  }

  // --- the set's text ---------------------------------------------------------------------------

  /** Its undo steps. What somebody else changed ends them: going back would take that away. */
  private history() {
    const set = this.act.ofSet(), s = this.steps;
    if (s.of !== (set?.id ?? "") || s.now !== (set?.rules ?? "")) this.steps = { of: set?.id ?? "", past: [], future: [], now: set?.rules ?? "", join: "", time: 0 };
    return this.steps;
  }
  private writeSet(rules: string, join: string): boolean {
    const s = this.history(), was = s.now, time = Date.now();
    if (!this.act.setRules(rules)) return false;
    if (!join || join !== s.join || time - s.time > GROUP) s.past = [...s.past, was].slice(-STEPS);
    Object.assign(s, { future: [], now: this.act.ofSet()?.rules ?? "", join, time });
    return true;
  }
  private back(by: "past" | "future"): void {
    const s = this.history(), to = s[by].at(-1), other = by === "past" ? "future" : "past", was = s.now;
    if (to === undefined || !this.act.setRules(to)) return;
    s[by].pop();
    s[other].push(was);
    Object.assign(s, { now: this.act.ofSet()?.rules ?? "", join: "" });
    this.set.show(s.of);
  }
  /** Undo and redo of the set's text, while it has the keyboard. */
  get undoing(): { undo(): void; redo(): void; canUndo: boolean; canRedo: boolean } | null {
    if (!this.set.active) return null;
    const s = this.history();
    return { undo: () => this.back("past"), redo: () => this.back("future"), canUndo: s.past.length > 0, canRedo: s.future.length > 0 };
  }

  // --- for the menus: whichever text was used last ------------------------------------------------

  takes = (): boolean => true;
  get ownSymbols() {
    return this.editor.ownSymbols;
  }
  get handySymbols() {
    return this.editor.handySymbols;
  }
  get hasSelection(): boolean {
    return this.now.hasSelection;
  }
  styled(): { b: boolean; i: boolean; list: boolean } {
    return this.now.styled();
  }
  addSymbol = (sym: Sym): void => this.now.addSymbol(sym);
  style = (key: "b" | "i"): void => this.now.style(key);
  list = (): void => this.now.list();
  selectText = (): void => this.now.selectText();
  pasteText = (text: string): void => this.now.pasteText(text);
  copyText = (cut: boolean): Promise<void> => this.now.copyText(cut);

  private showStyles(): void {
    if (!this.buttons) return;
    const now = this.styled();
    for (const k of ["b", "i", "list"] as const) this.buttons[k].setAttribute("aria-pressed", String(now[k]));
  }
}
