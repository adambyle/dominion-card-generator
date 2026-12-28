// All cards of a set at once, in place of the open card: small pictures to select, reorder and open.

import type { EditorDoc } from "../editor/model";
import { cutOf } from "../editor/model";
import { cardName, type CardRecord } from "../library/library";
import { sortCards, type Sort } from "../library/stats";
import type { Person } from "../cloud/ops";
import { showBadges } from "./people";
import { h } from "./ui";

/** Longer side of the stored pictures, in px; they are shown smaller. */
export const THUMB = 640;
/** What the page of a set shows: its cards, how they look, how many there are and their backs, or where it is kept. */
export type Tab = "cards" | "style" | "print" | "cloud";
const PREF = { size: "dcg.thumbs", sort: "dcg.sort", apart: "dcg.apart" };
const SORTS: [Sort, string][] = [["set", "Set order"], ["name", "Name"], ["cost", "Cost"], ["type", "Type"], ["added", "Date added"]];

export interface OverviewActions {
  open(id: string): void;
  close(): void;
  menu(ids: string[], at: { x: number; y: number }): void;
  /** Beside the cards. */
  listMenu(at: { x: number; y: number }): void;
  /** Puts cards at an index among the cards that stay. */
  move(ids: string[], index: number): void;
  remove(ids: string[]): void;
  /** Whatever else decides how a card looks (its own colors). */
  look(doc: EditorDoc): unknown;
  /** Who else is on a card. */
  peopleOn(card: string): readonly Person[];
  /** Draws a card into a canvas, its longer side THUMB. */
  draw(doc: EditorDoc, into: HTMLCanvasElement): Promise<void>;
  /** The selection changed. */
  onSelect(): void;
  onTab(): void;
  print(): void;
}

interface Tile {
  id: string;
  el: HTMLElement;
  canvas: HTMLCanvasElement;
  name: HTMLElement;
  people: HTMLElement;
  doc: EditorDoc;
  /** What the tile must show, and what its picture shows. */
  want: string;
  drawn: string;
  near: boolean;
}

export class Overview {
  readonly selected = new Set<string>();
  private tiles = new Map<string, Tile>();
  /** Ids in the order shown. */
  private order: string[] = [];
  private setId = "";
  private anchor = "";
  private sort: Sort = "set";
  private drawing = false;
  private dragged: string[] | null = null;
  private drop: { id: string; after: boolean } | null = null;
  private readonly tools = h("div", { className: "tools", hidden: true });
  private readonly grid = h("div", { className: "tiles" });
  private readonly title = h("p");
  private readonly sorter = h("select", {}, ...SORTS.map(([v, t]) => new Option(t, v)));
  /** Landscapes stand below the portrait cards (when sorted). */
  private readonly apart = h("input", { type: "checkbox", checked: localStorage.getItem(PREF.apart) !== "off" });
  private readonly apartLabel = h("label", { title: "List Events, Landmarks and other landscape cards below the rest, and mats after them" }, this.apart, "Landscapes apart");
  private readonly part = h("p", { className: "part" }, "Landscapes");
  private readonly seen: IntersectionObserver;

  /** The tab on show. */
  tab: Tab = "cards";
  /** What only the Cards tab has. */
  private readonly forCards: HTMLElement[];
  private readonly print: HTMLElement;

  /** `bar`: the strip above, where the controls go. `pages`: the other tabs. */
  constructor(private readonly root: HTMLElement, bar: HTMLElement, private readonly pages: Record<Exclude<Tab, "cards">, HTMLElement>, private readonly act: OverviewActions) {
    this.seen = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const t = this.tiles.get((e.target as HTMLElement).dataset.id!);
        if (t) t.near = e.isIntersecting;
      }
      void this.drawNext();
    }, { root, rootMargin: "600px" });
    const saved = localStorage.getItem(PREF.sort) as Sort | null;
    if (SORTS.some(([v]) => v === saved)) this.sort = saved!;
    this.sorter.value = this.sort;
    this.sorter.addEventListener("change", () => {
      this.sort = this.sorter.value as Sort;
      localStorage.setItem(PREF.sort, this.sort);
      this.show(this.setId, this.cards);
    });
    this.apart.addEventListener("change", () => {
      localStorage.setItem(PREF.apart, this.apart.checked ? "on" : "off");
      this.show(this.setId, this.cards);
    });
    this.part.setAttribute("role", "presentation");
    const size = h("input", { type: "range", min: "140", max: "520", step: "10", value: localStorage.getItem(PREF.size) ?? "280", title: "Size of the cards (Ctrl+wheel)" });
    size.setAttribute("aria-label", "Size of the cards");
    const resize = () => {
      this.grid.style.setProperty("--tile", `${size.value}px`);
      localStorage.setItem(PREF.size, size.value);
    };
    size.addEventListener("input", resize);
    resize();
    const by = h("label", { title: "How the cards are shown here. The order of the set stays; to change it, drag cards, or use Sort cards in the Set menu" }, "Show by", this.sorter);
    const apart = h("span", {}, this.apartLabel);
    this.forCards = [by, apart, size, this.grid];
    this.print = h("button", { className: "primary", title: "Save sheets to cut out, or pictures for a printing service (Ctrl+P)", onclick: () => act.print() }, "Print…");
    this.tools.append(this.title, by, apart, size, this.print);
    bar.append(this.tools);
    root.append(this.grid, pages.style, pages.print, pages.cloud);
    this.grid.setAttribute("role", "listbox");
    this.grid.setAttribute("aria-multiselectable", "true");
    this.grid.setAttribute("aria-label", "Cards of the set");
    root.addEventListener("contextmenu", (e) => {
      if (e.defaultPrevented || this.tab !== "cards") return;
      e.preventDefault();
      act.listMenu({ x: e.clientX, y: e.clientY });
    });
    root.addEventListener("wheel", (e) => {
      if ((!e.ctrlKey && !e.metaKey) || this.tab !== "cards") return;
      e.preventDefault();
      size.valueAsNumber *= Math.exp(-Math.max(-100, Math.min(100, e.deltaY)) * 0.0015);
      resize();
    }, { passive: false });
    root.addEventListener("keydown", (e) => this.onKey(e));
    // the button that had the keyboard may be gone
    document.addEventListener("keydown", (e) => {
      if (this.isOpen && (e.target === document.body || bar.contains(e.target as globalThis.Node))) this.onKey(e);
    });
    this.grid.addEventListener("click", (e) => {
      if (e.target === this.grid && !e.ctrlKey && !e.shiftKey) this.select([]);
    });
    this.grid.addEventListener("dragover", (e) => this.onDragOver(e));
    this.grid.addEventListener("drop", (e) => {
      if (!this.dragged) return;
      e.preventDefault();
      if (this.drop) {
        const rest = this.order.filter((id) => !this.dragged!.includes(id));
        act.move(this.dragged, rest.indexOf(this.drop.id) + Number(this.drop.after));
      }
      this.mark(null);
    });
  }

  private cards: readonly CardRecord[] = [];

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  /** Opens with one card selected, scrolled into view. */
  open(id: string, tab: Tab = "cards"): void {
    this.root.hidden = this.tools.hidden = false;
    this.put(tab);
    this.anchor = id;
    this.selected.clear();
    this.selected.add(id);
  }

  /** Changes the tab. */
  go(tab: Tab): void {
    if (tab === this.tab) return;
    this.put(tab);
    this.act.onTab();
    void this.drawNext();
  }

  private put(tab: Tab): void {
    this.tab = tab;
    for (const el of this.forCards) el.hidden = tab !== "cards";
    this.pages.style.hidden = tab !== "style";
    this.pages.cloud.hidden = tab !== "cloud";
    this.pages.print.hidden = this.print.hidden = tab !== "print";
    this.root.scrollTop = 0;
    this.marks();
  }

  /** Draws all cards again: pictures arrived. */
  redraw(): void {
    for (const t of this.tiles.values()) t.drawn = "";
    void this.drawNext();
  }

  /** What the header says on the other tabs. */
  note = "";

  close(): void {
    this.root.hidden = this.tools.hidden = true;
  }

  /** Puts the keyboard on the selected card. */
  focus(): void {
    if (this.tab !== "cards") return this.root.focus({ preventScroll: true });
    const t = this.tiles.get(this.anchor) ?? this.tiles.get(this.order[0] ?? "");
    t?.el.focus({ preventScroll: true });
    t?.el.scrollIntoView({ block: "nearest" });
  }

  /** The selected cards in set order; none while another tab is on show. */
  get ids(): string[] {
    if (this.tab !== "cards") return [];
    return this.cards.filter((c) => this.selected.has(c.id)).map((c) => c.id);
  }

  show(setId: string, cards: readonly CardRecord[]): void {
    const other = setId !== this.setId;
    this.setId = setId;
    this.cards = cards;
    const apart = this.sort !== "set" && this.apart.checked;
    this.apartLabel.hidden = this.sort === "set"; // dragging needs the order as it is
    const list = sortCards(cards, this.sort, apart);
    // the heading goes before the first landscape, unless there is nothing else
    const lands = apart ? list.findIndex((c) => cutOf(c.doc) !== "portrait") : -1;
    if (lands <= 0) this.part.remove();
    else this.part.textContent = list.some((c) => cutOf(c.doc) === "mat") ? "Landscapes and mats" : "Landscapes";
    const ids = new Set(list.map((c) => c.id));
    for (const id of this.selected) if (!ids.has(id)) this.selected.delete(id);
    for (const [id, t] of this.tiles) {
      if (ids.has(id)) continue;
      this.seen.unobserve(t.el);
      if (t.el.contains(document.activeElement)) this.root.focus();
      t.el.remove();
      this.tiles.delete(id);
    }
    list.forEach((c, i) => {
      const t = this.tiles.get(c.id) ?? this.tile(c.id, c.doc);
      t.doc = c.doc;
      t.want = JSON.stringify([c.doc, this.act.look(c.doc)]);
      const name = cardName(c.doc);
      if (t.name.textContent !== name) t.name.textContent = name;
      const here = this.act.peopleOn(c.id);
      showBadges(t.people, here, (p) => `${p.name} is on this card`);
      t.el.setAttribute("aria-label", here.length ? `${name}, with ${here.map((p) => p.name).join(", ")}` : name);
      const at = lands > 0 && i >= lands ? i + 1 : i;
      if (i === lands && i > 0 && this.grid.children[i] !== this.part) this.grid.insertBefore(this.part, this.grid.children[i] ?? null);
      if (this.grid.children[at] !== t.el) this.grid.insertBefore(t.el, this.grid.children[at] ?? null);
      t.el.draggable = this.sort === "set";
      t.el.classList.toggle("link-next", this.sort === "set" && !!c.link && list[i + 1]?.link === c.link);
      t.el.classList.toggle("land", cutOf(c.doc) === "landscape");
      t.el.classList.toggle("mat", cutOf(c.doc) === "mat");
    });
    this.order = list.map((c) => c.id);
    if (other) this.root.scrollTop = 0;
    this.marks();
    void this.drawNext();
  }

  private marks(): void {
    const tab = this.tiles.has(this.anchor) ? this.anchor : this.order[0];
    for (const [id, t] of this.tiles) {
      t.el.setAttribute("aria-selected", String(this.selected.has(id)));
      t.el.tabIndex = id === tab ? 0 : -1;
    }
    const n = this.cards.length, s = this.selected.size;
    this.title.textContent = this.tab !== "cards" ? this.note : `${n} ${n === 1 ? "card" : "cards"}${s ? `, ${s} selected` : ""}`;
  }

  private tile(id: string, doc: EditorDoc): Tile {
    const canvas = h("canvas", { width: 1, height: 1 });
    const name = h("span", { className: "name" });
    const people = h("span", { className: "people" });
    const el = h("div", { className: "tile", data: { id } }, canvas, name, people);
    el.setAttribute("role", "option");
    const t: Tile = { id, el, canvas, name, people, doc, want: "", drawn: "", near: false };
    el.addEventListener("click", (e) => {
      if (e.shiftKey) this.extend(id, e.ctrlKey || e.metaKey);
      else if (e.ctrlKey || e.metaKey) this.toggle(id);
      else this.select([id], id);
    });
    el.addEventListener("dblclick", (e) => {
      if (!e.ctrlKey && !e.shiftKey && !e.metaKey) this.act.open(id);
    });
    el.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      if (!this.selected.has(id)) this.select([id], id);
      this.act.menu(this.ids, { x: e.clientX, y: e.clientY });
    });
    el.addEventListener("dragstart", (e) => {
      if (!this.selected.has(id)) this.select([id], id);
      this.dragged = this.ids;
      e.dataTransfer?.setData("text/plain", this.ids.map((i) => this.tiles.get(i)!.name.textContent).join(", "));
    });
    el.addEventListener("dragend", () => {
      this.dragged = null;
      this.mark(null);
    });
    this.tiles.set(id, t);
    this.seen.observe(el);
    return t;
  }

  // --- selecting -----------------------------------------------------------------------------------

  select(ids: readonly string[], anchor = this.anchor): void {
    this.go("cards");
    this.selected.clear();
    for (const id of ids) this.selected.add(id);
    this.anchor = anchor;
    this.changed();
  }

  selectAll(): void {
    this.select(this.order);
    this.focus();
  }

  /** As a click on its tile, from elsewhere; shows it. */
  pick(id: string, how: { add: boolean; to: boolean }): void {
    this.go("cards");
    if (how.to) this.extend(id, how.add);
    else if (how.add) this.toggle(id);
    else this.select([id], id);
    this.tiles.get(id)?.el.scrollIntoView({ block: "nearest" });
  }

  private toggle(id: string): void {
    if (!this.selected.delete(id)) this.selected.add(id);
    this.anchor = id;
    this.changed();
  }

  /** Selects from the last clicked card to this one. */
  private extend(id: string, add: boolean): void {
    const [a, b] = [Math.max(0, this.order.indexOf(this.anchor)), this.order.indexOf(id)];
    if (!add) this.selected.clear();
    for (const x of this.order.slice(Math.min(a, b), Math.max(a, b) + 1)) this.selected.add(x);
    this.changed();
  }

  private changed(): void {
    this.marks();
    this.act.onSelect();
  }

  private onKey(e: KeyboardEvent): void {
    if (e.defaultPrevented) return; // a field put its value back
    if (e.key === "Escape") {
      e.preventDefault();
      return this.act.close();
    }
    const at = (e.target as HTMLElement).closest<HTMLElement>(".tile")?.dataset.id;
    if (!at) return;
    const mod = e.ctrlKey || e.metaKey;
    const i = this.order.indexOf(at);
    const to = e.key === "ArrowLeft" ? i - 1 : e.key === "ArrowRight" ? i + 1 : e.key === "Home" ? 0 : e.key === "End" ? this.order.length - 1
      : e.key === "ArrowUp" ? this.beside(at, -1) : e.key === "ArrowDown" ? this.beside(at, 1) : null;
    if (to !== null) {
      const id = this.order[to];
      if (id) {
        if (e.shiftKey) this.extend(id, false);
        else if (!mod) this.select([id], id);
        const el = this.tiles.get(id)!.el;
        el.focus({ preventScroll: true });
        el.scrollIntoView({ block: "nearest" });
      }
    } else if (e.key === "Enter") this.act.open(at);
    else if (e.key === " ") this.toggle(at);
    else if (mod && e.key.toLowerCase() === "a") this.select(this.order);
    else if (e.key === "Delete" && this.selected.size) this.act.remove(this.ids);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  /** The card above or below: the nearest one in the next row. */
  private beside(id: string, dir: 1 | -1): number {
    const from = this.tiles.get(id)!.el.getBoundingClientRect();
    const x = from.left + from.width / 2;
    let best = -1, bestRow = Infinity, bestX = Infinity;
    this.order.forEach((o, i) => {
      const r = this.tiles.get(o)!.el.getBoundingClientRect();
      const row = (r.bottom - from.bottom) * dir; // the bottoms of a row line up
      if (row < 5 || row > bestRow + 5) return;
      const off = Math.abs(r.left + r.width / 2 - x);
      if (row < bestRow - 5 || off < bestX) [best, bestRow, bestX] = [i, row, off];
    });
    return best;
  }

  // --- dragging ------------------------------------------------------------------------------------

  private onDragOver(e: DragEvent): void {
    if (!this.dragged) return;
    e.preventDefault();
    let best: { id: string; after: boolean } | null = null, dist = Infinity;
    for (const id of this.order) {
      if (this.dragged.includes(id)) continue;
      const r = this.tiles.get(id)!.el.getBoundingClientRect();
      const dx = Math.max(r.left - e.clientX, 0, e.clientX - r.right), dy = Math.max(r.top - e.clientY, 0, e.clientY - r.bottom);
      const d = dx + 4 * dy; // the row under the pointer first
      if (d < dist) [best, dist] = [{ id, after: e.clientX > r.left + r.width / 2 }, d];
    }
    this.mark(best);
  }

  private mark(at: { id: string; after: boolean } | null): void {
    this.drop = at;
    for (const [id, t] of this.tiles) {
      t.el.classList.toggle("drop-before", at?.id === id && !at.after);
      t.el.classList.toggle("drop-after", at?.id === id && at.after);
    }
  }

  // --- pictures ------------------------------------------------------------------------------------

  /** Draws the cards in view that changed, one at a time so the app stays responsive. */
  private async drawNext(): Promise<void> {
    if (this.drawing) return;
    this.drawing = true;
    try {
      for (;;) {
        if (!this.isOpen) return;
        const t = this.order.map((id) => this.tiles.get(id)!).find((x) => x.near && x.drawn !== x.want);
        if (!t) return;
        t.drawn = t.want; // also when it fails: trying again would fail again
        try {
          await this.act.draw(t.doc, t.canvas);
          t.el.classList.add("ready");
        } catch (e) {
          console.error(e);
        }
        await new Promise((ok) => setTimeout(ok));
      }
    } finally {
      this.drawing = false;
    }
  }
}
