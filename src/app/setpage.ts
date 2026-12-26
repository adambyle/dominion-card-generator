// The Style view (colors, colors of types, symbols, set icons) and the Print view
// (how many of each card, and what is on their backs). overview.ts shows them; the pane beside them is setpane.ts.

import { CARD_COLORS } from "../editor/model";
import type { OwnSymbol, SetRecord, TypeColor } from "../library/library";
import { MAX_COPIES, SYMBOL_SIZE } from "../library/clean";
import { isOwnColor, ownColorKey } from "../render/recolor";
import { COLOR_NAMES } from "./tuner";
import { h, icon, iconButton } from "./ui";

/** What the Style view can be opened at. The icon is in the pane beside it. */
export type StylePart = "icon" | "types" | "symbols";

export interface StyleActions {
  /** The address of a picture, "" until it is loaded. */
  picture(id: string): string;
  newColor(): void;
  tuneColor(id: string): void;
  removeColor(id: string): void;
  /** Gives a type a color of its own, to adjust. */
  addType(type: string): void;
  /** A new color for a type that has one. */
  newTypeColor(type: string): void;
  setTypeColors(list: TypeColor[]): void;
  removeType(type: string): void;
  addSymbol(): void;
  setSymbol(s: OwnSymbol): void;
  removeSymbol(id: string): void;
  addIcon(): void;
  renameIcon(id: string, name: string): void;
  removeIcon(id: string): void;
}

export interface StyleState {
  set: SetRecord;
  /** How many cards show a color, have a type, a symbol or an icon. */
  uses: { color(key: string): number; type(type: string): number; symbol(id: string): number; icon(id: string): number };
  /** Types on the cards that the app has no color for, and the set neither. */
  freeTypes: string[];
  /** The color being adjusted. */
  tuning?: string;
}

const usedOn = (n: number) => (n === 0 ? "No cards" : n === 1 ? "1 card" : `${n} cards`);
type Cell = Node | string | null;

/** A table whose rows are all one height. It is built again when what it shows has changed; the keyboard stays where
 *  it was (by `data-key`). */
export class Table {
  private readonly body = h("tbody");
  readonly el: HTMLElement;
  private drawn = "";

  constructor(className: string, heads: string[]) {
    this.el = h("table", { className }, h("thead", {}, h("tr", {}, ...heads.map((t) => h("th", {}, t)))), this.body);
  }

  show(data: unknown, rows: () => Cell[][]): void {
    if (this.drawn === (this.drawn = JSON.stringify(data))) return;
    const focus = document.activeElement, at = this.body.contains(focus) ? (focus as HTMLElement).dataset.key : undefined;
    this.body.replaceChildren(...rows().map((r) => h("tr", {}, ...r.map((c) => h("td", {}, c)))));
    this.el.hidden = !this.body.firstChild;
    if (at) [...this.body.querySelectorAll<HTMLElement>("[data-key]")].find((x) => x.dataset.key === at)?.focus();
  }

  /** The number fields of a column, from top to bottom. */
  fields(): HTMLInputElement[] {
    return [...this.body.querySelectorAll<HTMLInputElement>("input.num")];
  }
}

/** A number that has a usual value: empty, or the button beside it, brings that back. */
function numberField(table: Table, o: { key: string; label: string; value: number; own: boolean; min: number; max: number; reset: string; set(n: number | null): void }): HTMLElement {
  const input = h("input", { type: "text", inputMode: "numeric", className: "num", value: String(o.value), data: { key: o.key } });
  input.setAttribute("aria-label", o.label);
  const put = (n: number) => {
    const v = Math.min(o.max, Math.max(o.min, n));
    if (v !== o.value) o.set(v);
  };
  input.addEventListener("focus", () => input.select());
  input.addEventListener("change", () => {
    const n = parseInt(input.value, 10);
    if (!input.value.trim()) o.set(null);
    else if (Number.isFinite(n)) put(n);
    input.value = String(o.value); // until the new number is shown
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") put(o.value + (e.key === "ArrowUp" ? 1 : -1));
    else if (e.key === "Enter") {
      // on to the next row
      const all = table.fields();
      (all[all.indexOf(input) + (e.shiftKey ? -1 : 1)] ?? input).focus();
    } else return;
    e.preventDefault();
  });
  const reset = iconButton("reset", o.reset, () => o.set(null));
  reset.classList.toggle("hidden", !o.own);
  return h("div", { className: `number${o.own ? " own" : ""}` }, input, reset);
}

function nameField(key: string, label: string, value: string, set: (v: string) => void): HTMLElement {
  const input = h("input", { type: "text", value, maxLength: 120, spellcheck: false, data: { key } });
  input.setAttribute("aria-label", label);
  input.addEventListener("change", () => {
    const v = input.value.trim();
    if (v && v !== value) set(v);
    else input.value = value;
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") input.value = value;
    else if (e.key !== "Enter") return;
    e.preventDefault();
    input.blur();
  });
  return input;
}

function menuField(key: string, label: string, value: string, options: [value: string, label: string][], set: (v: string) => void): HTMLElement {
  const sel = h("select", { data: { key } }, ...options.map(([v, t]) => new Option(t, v)));
  sel.setAttribute("aria-label", label);
  sel.value = value;
  sel.addEventListener("change", () => {
    const v = sel.value;
    sel.value = value; // until the new one is shown
    set(v);
  });
  return sel;
}

/** An empty picture: without one, browsers draw the frame of a broken one. */
const NOTHING = "data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E";
export const thumb = (src: string) => h("img", { className: "thumb", src: src || NOTHING, alt: "", draggable: false });

export class StylePage {
  readonly el = h("div", { className: "set-page style" });
  private readonly preview = h("canvas", { width: 1, height: 1 });
  private readonly previewGroup = h("div", { className: "group preview" }, this.preview);
  private readonly colors = new Table("list", ["", "Color", "", "", "Used on", ""]);
  private readonly types = new Table("list", ["", "Type", "Color", "Custom color", "Used on", ""]);
  private readonly symbols = new Table("list", ["", "Name", "Number inside", "Size %", "Used on", ""]);
  private readonly icons = new Table("list", ["", "Name", "", "", "Used on", ""]);
  private readonly free = h("div", { className: "free" });
  private drawnFree = "";
  private act!: StyleActions;

  constructor() {
    this.preview.setAttribute("aria-label", "A card with the color");
    const group = (title: string, note: string, add: HTMLElement, ...rest: HTMLElement[]) => h("div", { className: "group" }, h("header", {}, h("h2", {}, title), add), h("p", {}, note), ...rest);
    const button = (label: string, title: string, on: () => void) => h("button", { title, onclick: on }, label);
    const type = h("input", { type: "text", placeholder: "Type", spellcheck: false, maxLength: 60 });
    type.setAttribute("aria-label", "Type");
    const addType = h("form", {
      onsubmit: (e: Event) => {
        e.preventDefault();
        if (type.value.trim()) this.act.addType(type.value.trim());
        type.value = "";
      },
    }, type, h("button", { type: "submit" }, "Add"));
    this.el.append(
      this.previewGroup,
      group("Colors", "Your own colors, for any card of this set.", button("New color…", "Make a color for the cards of this set", () => this.act.newColor()), this.colors.el),
      group("Colors of types", "Cards with one of these types get its color automatically.", addType, this.types.el, this.free),
      group("Symbols", "Your own symbols for texts and costs, inserted like the built-in ones.", button("Add symbol…", "Choose a picture. White paper around it becomes clear", () => this.act.addSymbol()), this.symbols.el),
      group("Set icons", "Icons you added. The pane on the right has the one this set uses.", button("Add icon…", "Choose a picture. A dark drawing works best; white becomes clear", () => this.act.addIcon()), this.icons.el),
    );
  }

  /** Scrolls to a table, with the keyboard where something is added to it. */
  goTo(part: Exclude<StylePart, "icon">): void {
    const group = this[part].el.closest<HTMLElement>(".group")!;
    group.scrollIntoView({ block: "start" });
    group.querySelector<HTMLElement>("header :is(input, button)")!.focus({ preventScroll: true });
  }

  /** Where a card with the color being adjusted is drawn. */
  get canvas(): HTMLCanvasElement {
    return this.preview;
  }

  show({ set, uses, freeTypes, tuning }: StyleState, act: StyleActions): void {
    this.act = act;
    this.previewGroup.hidden = !tuning;
    const own = set.colors ?? [], swatch = (color: string, key = "") => {
      const i = h("i", { data: { color: key } });
      if (color) i.style.background = color;
      return h("span", { className: "swatch" }, i);
    };
    const remove = (key: string, title: string, on: () => void) => {
      const b = iconButton("close", title, on);
      b.dataset.key = key;
      return b;
    };

    const colorUses = own.map((c) => uses.color(ownColorKey(c.id)));
    this.colors.show([own, colorUses, tuning], () => own.map((c, i) => {
      const adjust = h("button", { title: `Change ${c.name} on every card that has it`, data: { key: `c${c.id}` }, onclick: () => this.act.tuneColor(c.id) }, "Adjust");
      adjust.setAttribute("aria-pressed", String(tuning === c.id));
      return [swatch(c.look.banner), h("strong", {}, c.name), null, adjust, usedOn(colorUses[i]!), remove(`cx${c.id}`, `Delete ${c.name}`, () => this.act.removeColor(c.id))];
    }));

    const list = set.typeColors ?? [], typeUses = list.map((t) => uses.type(t.type)), CUSTOM = "custom", ADD = "+";
    this.types.show([list, typeUses, own], () => list.map((t, i) => {
      const mine = own.find((c) => ownColorKey(c.id) === t.color), gone = !mine && isOwnColor(t.color); // its color was deleted
      const change = (color: string) => this.act.setTypeColors(list.map((x) => (x === t ? { type: t.type, color: color as TypeColor["color"] } : x)));
      return [
        swatch(mine?.look.banner ?? "", t.color), h("strong", {}, t.type),
        menuField(`t${t.type}`, `Color of ${t.type}`, mine ? CUSTOM : gone ? "" : t.color, [...(mine ? [[CUSTOM, "Custom"] as [string, string]] : gone ? [["", "None"] as [string, string]] : []), ...CARD_COLORS.map((c): [string, string] => [c, COLOR_NAMES[c]])], (v) => v && v !== CUSTOM && change(v)),
        menuField(`tc${t.type}`, `Custom color of ${t.type}`, mine ? t.color : "", [["", "None"], ...own.map((c): [string, string] => [ownColorKey(c.id), c.name]), [ADD, "New color…"]],
          (v) => (v === ADD ? this.act.newTypeColor(t.type) : v ? change(v) : mine && change("action"))),
        usedOn(typeUses[i]!), remove(`tx${t.type}`, `Give ${t.type} cards their usual color again`, () => this.act.removeType(t.type)),
      ];
    }));
    this.free.hidden = !freeTypes.length;
    if (this.drawnFree !== (this.drawnFree = JSON.stringify(freeTypes)))
      this.free.replaceChildren("Also on your cards:", ...freeTypes.map((t) => h("button", { title: `Give the type ${t} a color`, onclick: () => this.act.addType(t) }, t)));

    const symbols = set.symbols ?? [], symbolUses = symbols.map((s) => uses.symbol(s.id));
    this.symbols.show([symbols, symbolUses, symbols.map((s) => act.picture(s.id))], () => symbols.map((s, i) => {
      const { number: _n, ...noNumber } = s, { size: _s, ...noSize } = s;
      const number = h("input", { type: "checkbox", checked: !!s.number, title: "You can type a number in it, as in a coin", data: { key: `sn${s.id}` } });
      number.setAttribute("aria-label", `Number inside ${s.name}`);
      number.addEventListener("change", () => this.act.setSymbol(number.checked ? { ...s, number: true } : noNumber));
      return [
        thumb(act.picture(s.id)), nameField(`s${s.id}`, "Name of the symbol", s.name, (name) => this.act.setSymbol({ ...s, name })), number,
        numberField(this.symbols, {
          key: `sz${s.id}`, label: `Size of ${s.name}, compared to a coin`, value: Math.round((s.size ?? 1) * 100), own: s.size !== undefined, min: SYMBOL_SIZE.min * 100, max: SYMBOL_SIZE.max * 100, reset: "As high as a coin",
          set: (n) => this.act.setSymbol(n === null ? noSize : { ...s, size: n / 100 }),
        }),
        usedOn(symbolUses[i]!), remove(`sx${s.id}`, `Take ${s.name} off the list. Cards that have it keep it`, () => this.act.removeSymbol(s.id)),
      ];
    }));

    const icons = set.icons ?? [], iconUses = icons.map((i) => uses.icon(i.id));
    this.icons.show([icons, iconUses, icons.map((i) => act.picture(i.id))], () => icons.map((x, i) => [
      thumb(act.picture(x.id)), nameField(`i${x.id}`, "Name of the icon", x.name, (name) => this.act.renameIcon(x.id, name)), null, null,
      usedOn(iconUses[i]!), remove(`ix${x.id}`, `Take ${x.name} off the list. Cards that have it keep it`, () => this.act.removeIcon(x.id)),
    ]));
  }
}

/** One card of the Print view. */
export interface PileRow {
  id: string;
  name: string;
  types: string;
  /** null for the back of another card: it has no copies of its own. */
  copies: number | null;
  /** Set by hand. */
  own: boolean;
  /** What is on its back, as the menu calls it. */
  back: string;
  /** The other card of a double-sided one. */
  note: string;
}

export interface PileActions {
  open(id: string): void;
  /** null: the usual number. */
  setCopies(id: string, n: number | null): void;
  backMenu(id: string, at: HTMLElement): void;
  /** Shows the front and back. */
  preview(id: string): void;
}

export class PrintPage {
  private readonly table = new Table("list piles", ["Card", "Types", "Copies", "Back", ""]);
  readonly el = h("div", { className: "set-page" }, h("div", { className: "group" },
    h("header", {}, h("h2", {}, "Piles and backs")),
    h("p", {}, "How many of each card a game has, and what is on the back. Numbers are as in real games until you change them."),
    this.table.el));

  show(rows: readonly PileRow[], act: PileActions): void {
    this.table.show(rows, () => rows.map((r) => {
      const back = h("button", { className: "opens", title: "Choose what is on the back", data: { key: `b${r.id}` } }, h("span", {}, r.back), icon("down"));
      back.addEventListener("click", () => act.backMenu(r.id, back));
      const eye = iconButton("eye", `Show the front and back of ${r.name}`, () => act.preview(r.id));
      eye.dataset.key = `e${r.id}`;
      return [
        h("button", { className: "link", title: "Edit this card", data: { key: `o${r.id}` }, onclick: () => act.open(r.id) }, r.name), [r.types, r.note].filter(Boolean).join(" · "),
        r.copies === null ? null : numberField(this.table, {
          key: `n${r.id}`, label: `Copies of ${r.name}`, value: r.copies, own: r.own, min: 0, max: MAX_COPIES, reset: "Back to the usual number", set: (n) => act.setCopies(r.id, n),
        }),
        back, eye,
      ];
    }));
  }
}
