// The Style view (colors, colors of types, symbols, set icons) and the Print view
// (how many of each card, and what is on their backs). overview.ts shows them; the pane beside them is setpane.ts.

import { CARD_COLORS } from "../editor/model";
import type { OwnSymbol, SetRecord, TypeColor } from "../library/library";
import { MAX_COPIES, SYMBOL_SIZE } from "../library/clean";
import { ownColorKey } from "../render/recolor";
import { choice, ControlPane, type Section } from "./controls";
import { COLOR_NAMES } from "./tuner";
import { h, iconButton } from "./ui";

export interface StyleActions {
  /** The address of a picture, "" until it is loaded. */
  picture(id: string): string;
  newColor(): void;
  tuneColor(id: string): void;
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

const onCards = (n: number) => (n === 0 ? "Not on any card" : n === 1 ? "On 1 card" : `On ${n} cards`);

export class StylePage {
  readonly el = h("div", { className: "set-page" });
  private readonly preview = h("canvas", { width: 1, height: 1 });
  private readonly previewGroup = h("div", { className: "group preview" }, this.preview);
  private readonly panes: Record<"colors" | "types" | "symbols" | "icons", ControlPane>;

  constructor() {
    this.preview.setAttribute("aria-label", "A card with the color");
    const group = (title: string, note: string, wide = false): [HTMLElement, ControlPane] => {
      const body = h("div", { className: wide ? "wide" : "" });
      return [h("div", { className: "group" }, h("h2", {}, title), h("p", {}, note), body), new ControlPane(body, () => {})];
    };
    const colors = group("Colors", "Colors you made, for any card of this set. Click one to change it on every card that has it.", true);
    const types = group("Colors of types", "Cards with one of these types get its color by themselves, as Treasures turn yellow. A color you choose on a card still comes first.");
    const symbols = group("Symbols", "Symbols of your own for texts and costs, such as another kind of coin. Insert them like the built-in ones: from the strip beside the card, the Insert menu or a right-click.");
    const icons = group("Custom set icons", "Set icons you added. Choose the icon of this set in the pane on the right.");
    this.panes = { colors: colors[1], types: types[1], symbols: symbols[1], icons: icons[1] };
    this.el.append(this.previewGroup, colors[0], types[0], symbols[0], icons[0]);
  }

  /** Where a card with the color being adjusted is drawn. */
  get canvas(): HTMLCanvasElement {
    return this.preview;
  }

  show({ set, uses, freeTypes, tuning }: StyleState, act: StyleActions): void {
    this.previewGroup.hidden = !tuning;
    const own = set.colors ?? [], custom = own.map((c): [string, string] => [ownColorKey(c.id), c.name]);
    this.panes.colors.show([{
      title: "", controls: [
        { id: "style.colors", type: "chips", items: own.map((c) => ({ label: c.name, color: c.look.banner, note: String(uses.color(ownColorKey(c.id))), title: `Change ${c.name}. ${onCards(uses.color(ownColorKey(c.id)))}`, pressed: tuning === c.id, on: () => act.tuneColor(c.id) })) },
        { id: "style.color.add", type: "buttons", buttons: [{ label: "New color…", title: "Make a color for the cards of this set", on: () => act.newColor() }] },
      ],
    }]);

    const list = set.typeColors ?? [];
    const change = (type: string, color: string) => act.setTypeColors(list.map((t) => (t.type === type ? { type, color: color as TypeColor["color"] } : t)));
    this.panes.types.show([
      ...list.map((t): Section => ({
        title: t.type, controls: [
          ...choice({
            id: `type.${t.type}`, label: "Color", customLabel: "Custom color", value: t.color, none: "action", custom, addLabel: "New color…",
            builtIn: CARD_COLORS.map((c): [string, string] => [c, COLOR_NAMES[c]]), add: () => act.newTypeColor(t.type), set: (v) => change(t.type, v),
          }),
          { id: `type.${t.type}.used`, type: "note", text: onCards(uses.type(t.type)) },
          { id: `type.${t.type}.do`, type: "buttons", buttons: [{ label: "Remove", title: `Cards of the type ${t.type} get their usual color`, danger: true, on: () => act.removeType(t.type) }] },
        ],
      })),
      {
        title: "Add a type", controls: [
          { id: "type.add", type: "entry", placeholder: "Type, such as Spirit", button: "Add", submit: (v) => act.addType(v) },
          ...(freeTypes.length ? [
            { id: "type.free", type: "note" as const, text: "On your cards:" },
            { id: "type.frees", type: "buttons" as const, buttons: freeTypes.map((t) => ({ label: t, title: `Give the type ${t} a color`, on: () => act.addType(t) })) },
          ] : []),
        ],
      },
    ]);

    this.panes.symbols.show([
      ...(set.symbols ?? []).map((s): Section => ({
        title: s.name, controls: [
          { id: `sym.${s.id}.pic`, type: "picture", src: act.picture(s.id), alt: s.name },
          { id: `sym.${s.id}.name`, type: "text", label: "Name", value: s.name, set: (name) => { if (name) act.setSymbol({ ...s, name }); } },
          {
            id: `sym.${s.id}.number`, type: "segments", label: "Number inside", title: "Whether you can type a number in it, as in a coin", value: s.number ? "yes" : "no", options: [["no", "No"], ["yes", "Yes"]],
            set: (v) => {
              const { number: _, ...rest } = s;
              act.setSymbol(v === "yes" ? { ...rest, number: true } : rest);
            },
          },
          {
            id: `sym.${s.id}.size`, type: "number", slider: true, label: "Size %", title: "Its height compared to a coin's. Drag to change", min: SYMBOL_SIZE.min * 100, max: SYMBOL_SIZE.max * 100, step: 1, value: (s.size ?? 1) * 100, own: s.size !== undefined,
            set: (v) => act.setSymbol({ ...s, size: v / 100 }),
            reset: () => {
              const { size: _, ...rest } = s;
              act.setSymbol(rest);
            },
          },
          { id: `sym.${s.id}.used`, type: "note", text: onCards(uses.symbol(s.id)) },
          { id: `sym.${s.id}.do`, type: "buttons", buttons: [{ label: "Remove", title: "Take it off the set's list. Cards that have it keep it", danger: true, on: () => act.removeSymbol(s.id) }] },
        ],
      })),
      { title: "Add a symbol", controls: [
        { id: "sym.note", type: "note", text: "Any picture. White paper around it becomes clear." },
        { id: "sym.add", type: "buttons", buttons: [{ label: "Choose a picture…", title: "Add a symbol to this set", on: () => act.addSymbol() }] },
      ] },
    ]);

    this.panes.icons.show([
      ...(set.icons ?? []).map((i): Section => ({
        title: i.name, controls: [
          { id: `icon.${i.id}.pic`, type: "picture", src: act.picture(i.id), alt: i.name },
          { id: `icon.${i.id}.name`, type: "text", label: "Name", value: i.name, set: (name) => { if (name) act.renameIcon(i.id, name); } },
          { id: `icon.${i.id}.used`, type: "note", text: onCards(uses.icon(i.id)) },
          { id: `icon.${i.id}.do`, type: "buttons", buttons: [{ label: "Remove", title: "Take it off the set's list. Cards that have it keep it", danger: true, on: () => act.removeIcon(i.id) }] },
        ],
      })),
      { title: "Add an icon", controls: [
        { id: "icon.note", type: "note", text: "A dark drawing works best. White becomes clear." },
        { id: "icon.add", type: "buttons", buttons: [{ label: "Choose a picture…", title: "Add a set icon to this set", on: () => act.addIcon() }] },
      ] },
    ]);
  }
}

/** One card of the Print view. */
export interface PileRow {
  id: string;
  name: string;
  types: string;
  copies: number;
  /** Set by hand. */
  own: boolean;
  /** What is on its back, and the picture of it ("" for the usual one, or while it is drawn). */
  back: string;
  picture: string;
  /** The card whose back this is: it has no copies of its own. */
  front?: string;
}

export interface PileActions {
  open(id: string): void;
  /** null: the usual number. */
  setCopies(id: string, n: number | null): void;
  backMenu(id: string, at: HTMLElement): void;
}

/** Its other side, small. */
const side = (r: PileRow) => (r.picture ? h("img", { src: r.picture, alt: "", draggable: false }) : null);

export class PrintPage {
  private readonly body = h("tbody");
  readonly el = h("div", { className: "set-page" }, h("div", { className: "group" },
    h("h2", {}, "Piles and backs"),
    h("p", {}, "How many of each card a game has, and what is on the back. Numbers are as in real games until you change them."),
    h("table", { className: "piles" }, h("thead", {}, h("tr", {}, h("th", {}, "Card"), h("th", {}, "Types"), h("th", { className: "count" }, "Copies"), h("th", {}, "Back"))), this.body)));
  private drawn = "";

  show(rows: readonly PileRow[], act: PileActions): void {
    if (this.drawn === (this.drawn = JSON.stringify(rows))) return;
    const focus = document.activeElement, at = this.body.contains(focus) ? (focus as HTMLElement).dataset.key : undefined;
    this.body.replaceChildren(...rows.map((r, i) => {
      const count = h("td", { className: `count${r.own ? " own" : ""}` });
      if (r.front === undefined) {
        const input = h("input", { type: "text", inputMode: "numeric", className: "num", value: String(r.copies), data: { key: `n${r.id}` } });
        input.setAttribute("aria-label", `Copies of ${r.name}`);
        const commit = () => {
          const n = parseInt(input.value, 10);
          if (!input.value.trim()) act.setCopies(r.id, null);
          else if (Number.isFinite(n) && n !== r.copies) act.setCopies(r.id, Math.min(MAX_COPIES, Math.max(0, n)));
          input.value = String(r.copies); // until the new number is shown
        };
        const step = (d: number) => {
          const n = Math.min(MAX_COPIES, Math.max(0, r.copies + d));
          if (n !== r.copies) act.setCopies(r.id, n);
        };
        input.addEventListener("focus", () => input.select());
        input.addEventListener("change", commit);
        input.addEventListener("keydown", (e) => {
          if (e.key === "ArrowUp" || e.key === "ArrowDown") step(e.key === "ArrowUp" ? 1 : -1);
          else if (e.key === "Enter") {
            // on to the next card, as in a table
            const next = this.body.querySelectorAll<HTMLInputElement>("input"), j = [...next].indexOf(input);
            (next[j + (e.shiftKey ? -1 : 1)] ?? input).focus();
          } else return;
          e.preventDefault();
        });
        const reset = iconButton("reset", "Back to the usual number", () => act.setCopies(r.id, null));
        reset.classList.toggle("hidden", !r.own);
        count.append(h("div", {}, input, reset));
      }
      const back = h("button", { className: "back", title: "Choose what is on the back", data: { key: `b${r.id}` } }, side(r), r.back);
      back.addEventListener("click", () => act.backMenu(r.id, back));
      const name = h("button", { title: "Edit this card", data: { key: `o${r.id}` }, onclick: () => act.open(r.id) }, r.name);
      const row = h("tr", {}, h("td", { className: "name" }, name), h("td", { className: "types" }, r.types), count, r.front === undefined ? h("td", {}, back) : h("td", { className: "types" }, h("span", { className: "back" }, side(r), `The back of ${r.front}`)));
      row.dataset.row = String(i);
      return row;
    }));
    if (at) this.body.querySelector<HTMLElement>(`[data-key="${at}"]`)?.focus();
  }
}
