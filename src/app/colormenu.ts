// The Color section of the properties pane: automatic, one color or two, what is behind the text, and a menu for each color.

import type { Editor } from "../editor/editor";
import { canSplit, COLOR_SLOTS, hasTextBackground, realColors, setActionColor, setColor, setColorMode, setTextBackground, shownColors, type AnyColor, type ColorMode, type ColorSlot, type TextBackground } from "../editor/cardcolors";
import { cardTypes, colorsOf, shapeOf, type BoxStyleChoice, type SetStyle } from "../editor/model";
import { pref } from "../editor/prefs";
import type { TypeColor } from "../library/library";
import type { ColorName } from "../render/colors";
import { CARD_LOOKS, LANDSCAPE_LOOKS, type LandscapeType } from "../render/landscape";
import { isOwnColor, ownColorKey, type OwnColor } from "../render/recolor";
import type { Control, Section } from "./controls";
import { COLOR_NAMES } from "./tuner";
import { openMenu, type MenuItem } from "./ui";

export interface ColorActions {
  /** The set's own colors, which types have which, and what else it says about how cards look. */
  colors: readonly OwnColor[];
  typeColors: readonly TypeColor[];
  style: SetStyle;
  /** Custom types on the cards of the set that have no color. */
  freeTypes(): string[];
  /** Makes a color that starts out like `from`, and puts it on the card; for a type, if given. */
  newColor(slot: ColorSlot, from: AnyColor, type?: string): void;
  /** Asks for a type first. */
  newTypeColor(slot: ColorSlot, from: AnyColor): void;
  tuneColor(key: string): void;
}

const cap = (c: string) => c[0]!.toUpperCase() + c.slice(1);
/** A color's name, whoever made it. */
export const nameOfColor = (key: string, own: readonly OwnColor[]): string =>
  (isOwnColor(key) ? own.find((c) => ownColorKey(c.id) === key)?.name ?? "Custom" : COLOR_NAMES[key as ColorName] ?? cap(key));
const hexOfColor = (key: string, own: readonly OwnColor[]): string | undefined =>
  (isOwnColor(key) ? own.find((c) => ownColorKey(c.id) === key)?.look : CARD_LOOKS[key as ColorName] ?? LANDSCAPE_LOOKS[key as LandscapeType])?.banner;

const SLOT_STEPS: Record<ColorSlot, string> = { color1: "Color", color2: "Bottom color", boxColor: "Background color" };

/** Where a color comes from, and then the colors of that kind. */
function colorMenu(editor: Editor, act: ColorActions, slot: ColorSlot, now: AnyColor, at: HTMLElement): void {
  const { colors, typeColors, style } = act, split = shownColors(editor.doc, style).mode === "split";
  const put = (key: AnyColor) => editor.change(SLOT_STEPS[slot], (d) => setColor(d, slot, key, style));
  const ofType = typeColors.some((t) => t.color === now) && isOwnColor(now);
  const item = (id: "type-color" | "unique-color" | "dominion-color", key: AnyColor, label: string): MenuItem => ({ id, label, swatch: hexOfColor(key, colors), checked: key === now, on: () => put(key) });

  const mine = cardTypes(editor.doc), first = <T,>(list: readonly T[], type: (t: T) => string) => [...list].sort((a, b) => Number(mine.includes(type(b))) - Number(mine.includes(type(a))));
  const types = () => {
    const items: MenuItem[] = [
      ...first(typeColors, (t) => t.type).filter((t) => hexOfColor(t.color, colors)).map((t): MenuItem => ({ id: "type-color", label: t.type, swatch: hexOfColor(t.color, colors), checked: ofType && t.color === now, on: () => put(t.color) })),
      ...first(act.freeTypes(), (t) => t).map((t): MenuItem => ({ id: "type-color", label: `${t} (new color)…`, checked: false, on: () => act.newColor(slot, now, t) })),
    ];
    openMenu(at, "color", [...items, ...(items.length ? ["line" as const] : []), { id: "type-color", label: "Create a type color rule…", on: () => act.newTypeColor(slot, now) }]);
  };
  const unique = () => {
    const list = colors.filter((c) => !typeColors.some((t) => t.color === ownColorKey(c.id)));
    if (!list.length) return act.newColor(slot, now);
    openMenu(at, "color", [...list.map((c) => item("unique-color", ownColorKey(c.id), c.name)), "line", { id: "unique-color", label: "New color…", on: () => act.newColor(slot, now) }]);
  };
  openMenu(at, "color", [
    { id: "type-color", label: "Type color…", checked: ofType, on: types },
    { id: "unique-color", label: "Unique color…", checked: isOwnColor(now) && !ofType, on: unique },
    { id: "dominion-color", label: "Dominion type color…", checked: !isOwnColor(now), on: () => openMenu(at, "color", realColors(editor.doc, slot, split).map((c) => item("dominion-color", c, nameOfColor(c, colors)))) },
  ]);
}

export function colorSection(editor: Editor, act: ColorActions): Section | null {
  const { doc } = editor, { colors, style } = act, controls: Control[] = [], shape = shapeOf(doc);
  if (shape !== "mat") {
    const now = shownColors(doc, style), byTypes = shape === "pile-marker" || pref("type-colors");
    // without the automatic color, older cards that have it say what it comes to
    const shown = byTypes || now.mode !== "auto" ? now.mode : now.bottom ? "split" : "single", mode = (v: ColorMode) => editor.change(v === "auto" ? "Automatic color" : "Card color", (d) => setColorMode(d, v, style));
    const auto = structuredClone(doc);
    setColorMode(auto, "auto", style);
    const usual = shownColors(auto, style), names = shape === "pile-marker" ? "blue" : [usual.top, ...(usual.bottom ? [usual.bottom] : [])].map((c) => nameOfColor(c, colors)).join(", ");
    const pick = (slot: ColorSlot, label: string, title: string, key: AnyColor): Control => ({
      id: slot, type: "pick", label, title, value: nameOfColor(key, colors), color: hexOfColor(key, colors), open: (at) => colorMenu(editor, act, slot, key, at),
    });
    controls.push({
      id: "mode", type: "select", label: "Card color", title: shape === "pile-marker" ? "Frame color" : `Card background color (defaults to ${byTypes ? "type colors" : "Action"})`, value: shown, own: byTypes ? shown !== "auto" : shown !== "single" || now.top !== "action",
      options: [...(byTypes ? [["auto", `Auto (${names})`] as [string, string]] : []), ["single", "Single color"], ...(canSplit(doc) ? [["split", "Split color"] as [string, string]] : [])],
      set: (v) => mode(v as ColorMode), reset: () => (byTypes ? mode("auto") : editor.change("Automatic color", (d) => setActionColor(d, style))),
    });
    if (shown !== "auto") {
      if (now.bottom) controls.push(pick("color1", "Top color", "Color of the title banner", now.top), pick("color2", "Bottom color", "Color of the type banner", now.bottom));
      else controls.push(pick("color1", "Color", "Color of the whole card", now.top));
      if (hasTextBackground(doc)) {
        const put = (v: TextBackground) => editor.change(v === "auto" ? "Automatic text area background" : "Text area background", (d) => setTextBackground(d, v, style));
        controls.push({
          id: "background", type: "select", label: "Text area background", title: "Background of the text area (defaults to card colors)", value: now.background, own: now.background !== "auto",
          options: [["auto", "Auto"], ["dark", "Dark"], ["custom", "Custom"], ...(now.background === "light" ? [["light", "Light"] as [string, string]] : [])],
          set: (v) => put(v as TextBackground), reset: () => put("auto"),
        });
        if (now.box) controls.push(pick("boxColor", "Background color", "Color of the text area", now.box));
        // on one color, or on a dark box, it would do nothing
        const drawn = shape === "portrait" ? colorsOf(doc, cardTypes(doc), style) : null;
        if (now.background === "auto" && drawn?.box2 && !drawn.night) controls.push({
          id: "box", type: "select", label: "Text area blend", title: "Blend of both colors in the text area", value: doc.boxStyle, own: doc.boxStyle !== "auto",
          options: [["auto", "Auto"], ["half", "Half and half"], ["edges", "Edges"]],
          set: (v) => editor.change("Two-color style", (d) => (d.boxStyle = v as BoxStyleChoice)), reset: () => editor.change("Automatic two-color style", (d) => (d.boxStyle = "auto")),
        });
      }
      const own = COLOR_SLOTS.map((s) => ({ color1: now.top, color2: now.bottom, boxColor: now.box })[s]).filter((k, i, all): k is AnyColor => !!k && isOwnColor(k) && all.indexOf(k) === i);
      if (own.length) controls.push({ id: "color.edit", type: "buttons", buttons: own.map((key) => ({ does: "adjust-color" as const, label: `Edit ${nameOfColor(key, colors)}…`, title: "Edit color and text color (on all cards with this color)", on: () => act.tuneColor(key) })) });
    }
  }
  // colors say it now; older cards may still have it
  if (doc.titleInk) {
    const put = (v: string) => editor.change(v === "auto" ? "Automatic title color" : "Title color", (d) => {
      if (v === "auto") delete d.titleInk;
      else d.titleInk = v as "black" | "white";
    });
    controls.push({ id: "titleInk", type: "select", label: "Title color", title: "Color of the title and types (defaults to card color)", value: doc.titleInk, own: true, options: [["auto", "Auto"], ["black", "Black"], ["white", "White"]], set: put, reset: () => put("auto") });
  }
  return controls.length ? { title: "Color", controls } : null;
}
