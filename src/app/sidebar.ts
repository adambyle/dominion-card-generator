// The left pane: the current set and its cards, and the open card's versions and undo history.

import type { Steps } from "../editor/editor";
import type { EditorDoc, SetStyle } from "../editor/model";
import { MARKER_COLOR, MAT_COLOR } from "../render/formats";
import { cardTypes, colorsOf, markerColor, shapeOf, shownTypes, tintOf } from "../editor/model";
import { isOwnColor } from "../render/recolor";
import { isOwnSym } from "../text/markup";
import { landscapeType } from "../render/landscape";
import { cardName, type CardRecord, type VersionRecord } from "../library/library";
import type { Person } from "../cloud/ops";
import { showBadges } from "./people";
import { splitter } from "./splitter";
import { h, icon, iconButton } from "./ui";

export interface SidebarState {
  setName: string;
  /** What of the set is in the cloud; null where there are no accounts. */
  inCloud: "nothing" | "all" | "cards" | null;
  cards: CardRecord[];
  openId: string;
  /** The open card as it is now (it may not be saved yet). */
  doc: EditorDoc;
  versions: VersionRecord[];
  style: SetStyle;
  /** The selected cards while all cards are shown; null while one is open. */
  picked: readonly string[] | null;
  steps: Steps;
  /** Who else is on a card. */
  peopleOn(card: string): readonly Person[];
}

export interface SidebarActions {
  setMenu(at: HTMLElement): void;
  /** What can be done with the set. */
  setActions(at: { x: number; y: number }): void;
  newCard(): void;
  /** Keeps the set in the cloud. */
  keep(): void;
  showCloud(): void;
  /** For the list as a whole. */
  listMenu(at: { x: number; y: number }): void;
  openCard(id: string): void;
  /** A click on a card while the set is shown. */
  pick(id: string, how: { add: boolean; to: boolean }): void;
  cardMenu(id: string, at: { x: number; y: number }): void;
  moveCard(id: string, index: number): void;
  saveVersion(): void;
  restoreVersion(v: VersionRecord): void;
  versionMenu(v: VersionRecord, at: HTMLElement): void;
  goTo(step: number): void;
}

/** The cost as small chips: [kind, text]. */
function cost(doc: EditorDoc): [string, string][] {
  const out: [string, string][] = [];
  for (const n of doc.cost) {
    if (n.t === "s") out.push([isOwnSym(n.s) ? "own" : n.s, n.v]);
    else if (/[0-9?]/.test(n.c)) out.push(["coin", n.c]);
  }
  return out;
}

function when(t: number): string {
  const d = new Date(t);
  const today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString([], { month: "short", day: "numeric" });
}

export class Sidebar {
  private tab: "versions" | "history" = "versions";
  private keys = { cards: "", lower: "", place: "" };
  private state: SidebarState | null = null;
  private dragged: string | null = null;
  private readonly setButton: HTMLButtonElement;
  private readonly split: HTMLElement;
  private readonly list = h("ol", { className: "cards" });
  private readonly place = h("div", { className: "place", hidden: true });
  private readonly count = h("span", { className: "count" });
  private readonly bottom = h("div", { className: "bottom" });
  private readonly tabs = h("div", { className: "tabs", data: { keepFocus: "" } });
  private readonly lower = h("div", { className: "lower", data: { keepFocus: "" } });

  constructor(root: HTMLElement, private readonly act: SidebarActions) {
    this.setButton = h("button", { className: "set", title: "Choose set", onclick: () => act.setMenu(this.setButton) });
    this.bottom.append(this.tabs, this.lower);
    const split = this.split = h("div", { data: { keepFocus: "" } });
    const header = h("header", {}, h("h2", {}, "Cards"), this.count, iconButton("plus", "New card", () => act.newCard()));
    const set = h("div", { className: "set-row" }, this.setButton);
    set.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      act.setActions({ x: e.clientX, y: e.clientY });
    });
    root.append(
      set, this.place, header,
      this.list, split, this.bottom,
    );
    splitter(split, { name: "--lower", pane: split.nextElementSibling as HTMLElement, label: "Resize versions and history", axis: "y", dir: -1, min: 120, max: () => innerHeight * 0.7 });
    for (const el of [header, this.list]) {
      el.addEventListener("contextmenu", (e) => {
        if (e.defaultPrevented) return; // a card has its own menu
        e.preventDefault();
        act.listMenu({ x: e.clientX, y: e.clientY });
      });
    }
    this.list.addEventListener("dragover", (e) => {
      if (!this.dragged) return;
      e.preventDefault();
      this.mark(this.dropAt(e.clientY));
    });
    this.list.addEventListener("dragleave", () => this.mark(-1));
    this.list.addEventListener("drop", (e) => {
      if (!this.dragged || !this.state) return;
      e.preventDefault();
      const from = this.state.cards.findIndex((c) => c.id === this.dragged);
      const to = this.dropAt(e.clientY);
      act.moveCard(this.dragged, to > from ? to - 1 : to);
      this.mark(-1);
    });
  }

  private dropAt(y: number): number {
    const rows = [...this.list.children];
    const i = rows.findIndex((r) => {
      const b = r.getBoundingClientRect();
      return y < b.top + b.height / 2;
    });
    return i < 0 ? rows.length : i;
  }

  private mark(at: number): void {
    const rows = [...this.list.children];
    rows.forEach((r, i) => {
      r.classList.toggle("drop-before", i === at);
      r.classList.toggle("drop-after", at === rows.length && i === rows.length - 1);
    });
  }

  show(state: SidebarState): void {
    this.state = state;
    const rows = state.cards.map((c, i) => {
      const doc = c.id === state.openId ? state.doc : c.doc;
      const types = cardTypes(doc);
      const land = shapeOf(doc) === "landscape" ? landscapeType(types) ?? doc.plate ?? "event" : null;
      const tint = land && tintOf(doc, state.style);
      // a marker has the color of its frame, a mat that of its outline or paper
      const other = shapeOf(doc) === "pile-marker" ? markerColor(doc, state.style.looks) ?? MARKER_COLOR : shapeOf(doc) === "mat" ? doc.outline ?? MAT_COLOR : null;
      const colors = colorsOf(doc, types, state.style);
      const mate = (n: CardRecord | undefined) => !!c.link && n?.link === c.link;
      const [up, down] = [mate(state.cards[i - 1]), mate(state.cards[i + 1])];
      return { wide: !!land || !!other, link: up ? (down ? "mid" : "last") : down ? "first" : "", id: c.id, name: cardName(doc), cost: cost(doc), colors: other ? [other] : land ? [!tint ? land : typeof tint === "string" ? tint : tint.banner] : [colors.banner1, colors.banner2 ?? colors.banner1].map((c) => (isOwnColor(c) ? state.style.looks[c]!.banner : c)), types: shownTypes(doc).join(" - ") };
    });
    if (this.keys.place !== String(state.inCloud)) {
      this.keys.place = String(state.inCloud);
      this.place.hidden = state.inCloud === null;
      this.place.replaceChildren(state.inCloud !== "nothing" ? h("button", { className: "there", title: "What of the set is in the cloud, and what it takes up", onclick: () => this.act.showCloud() }, icon("cloud"), state.inCloud === "all" ? "In the cloud" : "In the cloud, without pictures")
        : h("button", { title: "This set is only in this browser. In the cloud you can work on it from any computer.", onclick: () => this.act.keep() }, icon("cloud"), "Keep in the cloud"));
    }
    const ck = JSON.stringify([state.setName, state.openId, rows]);
    if (ck !== this.keys.cards) {
      const opened = JSON.parse(this.keys.cards || "[]")[1] !== state.openId;
      this.keys.cards = ck;
      this.setButton.replaceChildren(h("span", {}, state.setName), icon("down"));
      this.count.textContent = String(rows.length);
      this.list.replaceChildren(...rows.map((r) => this.row(r)));
      if (opened) this.list.children[rows.findIndex((r) => r.id === state.openId)]?.scrollIntoView({ block: "nearest" });
    }
    // versions and history are the open card's
    this.bottom.hidden = this.split.hidden = !!state.picked;
    state.cards.forEach((c, i) => {
      const li = this.list.children[i] as HTMLElement, on = state.picked ? state.picked.includes(c.id) : c.id === state.openId;
      li.classList.toggle("open", on);
      showBadges(li.querySelector<HTMLElement>(".people")!, state.peopleOn(c.id), (p) => `${p.name} is on this card`);
      if (on) li.firstElementChild!.setAttribute("aria-current", "true");
      else li.firstElementChild!.removeAttribute("aria-current");
    });
    const lk = JSON.stringify([this.tab, this.tab === "versions" ? state.versions.map((v) => [v.id, v.name]) : state.steps]);
    if (lk !== this.keys.lower) {
      this.keys.lower = lk;
      this.drawLower(state);
    }
  }

  private row(r: { wide: boolean; link: string; id: string; name: string; cost: [string, string][]; colors: string[]; types: string }): HTMLElement {
    const swatch = h("span", { className: r.wide ? "swatch wide" : "swatch" }, ...r.colors.map((c) => {
      const i = h("i", { data: { color: c } });
      if (c.startsWith("#")) i.style.background = c;
      return i;
    }));
    const chips = h("span", { className: "cost" }, ...r.cost.map(([kind, v]) => h("b", { data: { kind } }, v)));
    const main = h("button", { className: "open-card", title: r.types }, swatch, h("span", { className: "name" }, r.name), h("span", { className: "people" }), chips);
    main.addEventListener("click", (e) => {
      if (this.state?.picked) this.act.pick(r.id, { add: e.ctrlKey || e.metaKey, to: e.shiftKey });
      else this.act.openCard(r.id);
    });
    main.addEventListener("dblclick", () => this.act.openCard(r.id));
    const li = h("li", { draggable: true, ...(r.link ? { data: { link: r.link } } : {}) }, main);
    li.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      this.act.cardMenu(r.id, { x: e.clientX, y: e.clientY });
    });
    li.addEventListener("dragstart", (e) => {
      this.dragged = r.id;
      e.dataTransfer?.setData("text/plain", r.name);
    });
    li.addEventListener("dragend", () => {
      this.dragged = null;
      this.mark(-1);
    });
    return li;
  }

  private drawLower(state: SidebarState): void {
    this.tabs.replaceChildren(...(["versions", "history"] as const).map((t) => {
      const b = h("button", { onclick: () => { this.tab = t; this.show(this.state!); } }, t === "versions" ? "Versions" : "History");
      b.setAttribute("aria-pressed", String(t === this.tab));
      return b;
    }));
    if (this.tab === "versions") {
      this.lower.replaceChildren(
        h("button", { className: "wide", title: "Record a version of the current card that can be restored", onclick: () => this.act.saveVersion() }, "Save a version…"),
        state.versions.length
          ? h("ol", {}, ...state.versions.map((v) => h("li", {},
            h("button", { title: "Restore this version (click)", onclick: () => this.act.restoreVersion(v) }, h("span", { className: "name" }, v.name), h("time", {}, when(v.time))),
            iconButton("more", `More for ${v.name}`, (b) => this.act.versionMenu(v, b)))))
          : h("p", { className: "note" }, "Name a version to come back to it later."),
      );
      return;
    }
    const { opened, changes, at } = state.steps;
    const item = ({ label, time }: Steps["changes"][number], i: number) => {
      const b = h("button", { className: i > at ? "undone" : "", title: new Date(time).toLocaleString(), onclick: () => this.act.goTo(i) },
        h("span", { className: "name" }, label), h("time", {}, when(time)));
      if (i === at) b.setAttribute("aria-current", "true");
      return h("li", {}, b);
    };
    this.lower.replaceChildren(h("ol", {}, item({ label: "Card opened", time: opened }, 0), ...changes.map((c, i) => item(c, i + 1))));
    this.lower.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" });
  }
}
