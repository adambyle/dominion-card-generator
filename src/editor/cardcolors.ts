// The colors of a card as its Color controls tell them: automatic, one color or two, what is behind the text, and which colors these are.
// The document can say more than the controls offer (a second color alone, Night as a color): that is shown as what it comes to, and
// written down that way once something is changed.

import type { ColorKey, ColorName } from "../render/colors";
import { LANDSCAPE_TYPES, landscapeType, type LandscapeType } from "../render/landscape";
import { isOwnColor } from "../render/recolor";
import { CARD_COLORS, cardTypes, colorsOf, colorTypes, shapeOf, type EditorDoc, type SetStyle } from "./model";

export type ColorMode = "auto" | "single" | "split";
/** `light`: the usual box on a card whose types would make it dark; only older cards have it. */
export type TextBackground = "auto" | "dark" | "light" | "custom";
export type AnyColor = ColorKey | LandscapeType;
/** The colors a card can have by hand. */
export const COLOR_SLOTS = ["color1", "color2", "boxColor"] as const;
export type ColorSlot = (typeof COLOR_SLOTS)[number];

export interface ShownColors {
  mode: ColorMode;
  top: AnyColor;
  bottom: AnyColor | null;
  background: TextBackground;
  /** The color behind the text, if it is a custom one. */
  box?: AnyColor;
}

const isWideColor = (c: string): c is LandscapeType => (LANDSCAPE_TYPES as readonly string[]).includes(c);
/** Cards with a text box of their own color, and with two colors. */
export const hasTextBackground = (doc: EditorDoc): boolean => shapeOf(doc) === "portrait" || shapeOf(doc) === "landscape";
export const canSplit = (doc: EditorDoc): boolean => shapeOf(doc) === "portrait" || shapeOf(doc) === "full-art";

export function shownColors(doc: EditorDoc, style: SetStyle): ShownColors {
  const known = (c: string | undefined): AnyColor | null => (!c || c === "auto" || c === "none" || (isOwnColor(c) && !style.looks[c]) ? null : (c as AnyColor));
  const color1 = known(doc.color1), color2 = known(doc.color2), own = hasTextBackground(doc) ? known(doc.boxColor) : null;
  const custom = own && own !== "night" ? own : undefined;
  if (!canSplit(doc)) {
    const types = colorTypes(doc), given = types.map((t) => style.types?.[t.toLowerCase()]).find((k) => k !== undefined);
    const top = color1 ?? (shapeOf(doc) === "pile-marker" ? "reaction" : given ?? landscapeType(cardTypes(doc)) ?? doc.plate ?? "event");
    return { mode: color1 || own ? "single" : "auto", top, bottom: null, background: custom ? "custom" : own ? "dark" : "auto", ...(custom ? { box: custom } : {}) };
  }
  const now = colorsOf(doc, cardTypes(doc), style), box = shapeOf(doc) === "portrait", first = color1 && !isWideColor(color1) ? color1 : null;
  const auto = !first && !color2 && doc.color2 !== "none" && !(box && (doc.night !== undefined || own));
  const dark = own === "night" || doc.night === true || (doc.night === undefined && now.banner1 !== "night" && (first === "night" || color2 === "night"));
  return {
    mode: auto ? "auto" : now.banner2 ? "split" : "single", top: now.banner1, bottom: now.banner2,
    background: !box ? "auto" : custom ? "custom" : dark ? "dark" : doc.night === false ? "light" : "auto", ...(custom ? { box: custom } : {}),
  };
}

/** Writes down what the card shows, so that one color can change and the others stay. */
function settle(doc: EditorDoc, style: SetStyle): ShownColors {
  const now = shownColors(doc, style);
  doc.color1 = now.top;
  if (canSplit(doc)) doc.color2 = (now.bottom as ColorKey | null) ?? "none";
  if (now.background === "dark" && shapeOf(doc) === "portrait") doc.night = true;
  return now;
}

export function setColorMode(doc: EditorDoc, mode: ColorMode, style: SetStyle): void {
  if (mode === "auto") {
    Object.assign(doc, { color1: "auto", color2: "auto", boxStyle: "auto" });
    delete doc.night;
    delete doc.boxColor;
    return;
  }
  const { top, bottom } = settle(doc, style);
  if (mode === "single") doc.color2 = "none";
  else if (!bottom) {
    // Night can't share the banners: it is the dark box of a card with two colors
    if (top === "night") {
      doc.color1 = "action";
      doc.night = true;
    }
    doc.color2 = (["treasure", "victory"] satisfies ColorName[]).find((c) => c !== doc.color1)!;
  }
}

export function setColor(doc: EditorDoc, slot: ColorSlot, color: AnyColor, style: SetStyle): void {
  settle(doc, style);
  if (slot === "boxColor") delete doc.night;
  Object.assign(doc, { [slot]: color });
}

export function setTextBackground(doc: EditorDoc, to: TextBackground, style: SetStyle): void {
  const { top } = settle(doc, style);
  delete doc.night;
  delete doc.boxColor;
  if (to === "custom") doc.boxColor = top === "night" ? "reaction" : top;
  else if (to === "dark" && shapeOf(doc) === "landscape") doc.boxColor = "night";
  else if (to !== "auto") doc.night = to === "dark";
}

/** The color of new cards when types don't bring their own (a preference). */
export function setActionColor(doc: EditorDoc, style: SetStyle): void {
  setColorMode(doc, "auto", style);
  Object.assign(doc, { color1: "action", color2: "none" });
}

/** Keeps an automatic color as it was before the types changed, for those who don't want it to follow them. */
export function colorsLeftAlone(was: EditorDoc, doc: EditorDoc, style: SetStyle): void {
  if (cardTypes(was).join() === cardTypes(doc).join() || shownColors(was, style).mode !== "auto" || shownColors(doc, style).mode !== "auto") return;
  const old = structuredClone(was);
  settle(old, style);
  putColors(doc, keepColors(old));
  if (shownColors(doc, style).mode === "auto") setActionColor(doc, style); // a landscape's color on an upright card
}

/** The real colors a slot can have. */
export function realColors(doc: EditorDoc, slot: ColorSlot, split: boolean): AnyColor[] {
  const portrait = CARD_COLORS.filter((c) => c !== "night" || (slot !== "boxColor" && !split));
  return canSplit(doc) ? portrait : [...LANDSCAPE_TYPES, ...portrait];
}

/** What is said of a card's colors, to put it back. */
const FIELDS = ["color1", "color2", "boxColor", "night", "boxStyle"] as const;
export const keepColors = (doc: EditorDoc): Pick<EditorDoc, (typeof FIELDS)[number]> => ({ color1: doc.color1, color2: doc.color2, boxColor: doc.boxColor, night: doc.night, boxStyle: doc.boxStyle });
export function putColors(doc: EditorDoc, was: ReturnType<typeof keepColors>): void {
  Object.assign(doc, was);
  for (const k of ["boxColor", "night"] as const) if (doc[k] === undefined) delete doc[k];
}

/** Colors one paragraph, large value or line. Older cards say it for the whole text: that goes to each of them first. */
export function setInk(doc: EditorDoc, id: number, ink: "black" | "white" | undefined): void {
  if (doc.textInk) for (const e of doc.elements) e.ink ??= doc.textInk;
  delete doc.textInk;
  const el = doc.elements.find((e) => e.id === id);
  if (el && ink) el.ink = ink;
  else delete el?.ink;
}
