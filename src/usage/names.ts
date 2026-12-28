// From what the app calls things inside to the names in the catalog. Only fixed names are matched: anything else, such as an undo
// step with a version's name in it, gives nothing.

import { CATALOG, type Choice, type Command, type More, type Setting, type Value } from "./catalog";

/** The undo steps that are tweaks on the card (the labels given to Editor.change and record). */
const TWEAKS: Record<string, Value<"format">> = {
  Bold: "bold", Italic: "italic", "Make a list": "list", "Center lines": "list", "Large value": "large-symbols", "Normal text": "large-symbols", "Level symbols": "level-symbols", "Symbols as printed": "level-symbols",
  "Change size": "size", "Move text": "move-line", "Move symbol": "move-symbol", "Move text box": "move-text-box", "Resize text box": "resize-text-box", "Move art": "crop-art", "Zoom art": "crop-art",
  "Text size": "text-size", "Bolded line size": "text-size", "Line spacing": "text-size", "Change spacing": "spacing",
};
const RESETS: Record<string, More<"format">> = {
  "Center art": "art", "Automatic art place": "art", "Automatic art zoom": "art", "Automatic text size": "text", "Automatic bolded line size": "text", "Automatic line spacing": "text",
  "Automatic text box": "text-box", "Automatic text box size": "text-box", "Reset spacing": "spacing", "Automatic size": "spacing", "Automatic size and spacing": "spacing", "Automatic corner values": "corners",
  "Automatic color": "color", "Automatic two-color style": "color", "Automatic text area background": "color", "Automatic title color": "color", "Automatic text color": "color", "Automatic symbol place": "symbol",
  "Automatic art on the back": "back", "Automatic text on the back": "back", "Automatic shape": "shape", "Automatic text place": "text-box", "Automatic copies": "other",
};
export function formatOf(step: string): [Value<"format">, More<"format">?] | null {
  if (Object.hasOwn(TWEAKS, step)) return [TWEAKS[step]!];
  if (Object.hasOwn(RESETS, step)) return ["reset", RESETS[step]!];
  // the rest are lines and the icon: "Move title", "Resize set icon", "Automatic cost"
  return /^Move /.test(step) ? ["move-line"] : /^Resize /.test(step) ? ["resize-line"] : /^Automatic /.test(step) ? ["reset", "line"] : null;
}

/** The controls of the panes, by their ids. */
export const SETTING_IDS: Record<string, Setting> = {
  shape: "shape", plate: "frame", corners: "corners", icon: "icon", scroll: "scroll", arrow: "arrow", copies: "copies", body: "body-size", lead: "bonus-size", pitch: "line-spacing",
  k: "line-size", align: "line-align", large: "large", mt: "space-above", mb: "space-below",
  "part.size": "part-size", "part.w": "part-width", "part.dx": "part-place", "part.dy": "part-place", times: "corner-kind", apart: "corner-sides", level: "symbol-heights", piece: "symbol-place",
  "box.w": "box-size", "box.h": "box-size", "box.x": "box-place", "box.y": "box-place", "art.zoom": "art-zoom", "art.x": "art-place", "art.y": "art-place",
  "shadow.text": "shadow-text", "shadow.zoom": "shadow-art", "shadow.x": "shadow-art", "shadow.y": "shadow-art", mode: "color-mode", color1: "color", color2: "color2", box: "two-colors", background: "text-box", titleInk: "title-ink", ink: "text-ink", textShadow: "text-shadow", textAt: "text-place", outline: "outline", "outline.color": "outline",
  "set.icon": "set-icon", "set.level": "set-heights", "set.creditLeft": "set-credit", "set.creditRight": "set-copyright",
  "count.standard": "count-kingdom", "count.victory": "count-victory", "count.landscape": "count-landscape", "count.type": "count-own-type",
  "tune.name": "tune-name", "tune.banner": "tune-color", "tune.swatches": "tune-swatch", "tune.show": "tune-compare", "tune.texture": "tune-texture", "tune.grain": "tune-grain", "tune.spread": "tune-spread",
  "tune.ink": "tune-ink", "tune.textInk": "tune-ink", "tune.edge": "tune-edge", "tune.center": "tune-center", "tune.metal": "tune-metal", "tune.wide": "tune-wide",
};
/** Some ids end or go on with something else: which symbol, or a type's name. */
export const settingOf = (id: string): Setting | null => SETTING_IDS[id.replace(/\.(custom|dominion)$/, "").replace(/^(piece|count\.type)\..*$/, "$1")] ?? null;

const CHOICES: readonly string[] = CATALOG.setting.more;
/** What a setting was set to, if the app itself offers it. */
export function choiceOf(id: string, value: unknown, offered: boolean): Choice {
  if (typeof value !== "string" || !offered) return "changed";
  if (value === "") return "none";
  if (id.endsWith(".custom") || value.startsWith("own:")) return "own";
  return CHOICES.includes(value) ? (value as Choice) : "changed";
}

/** What the buttons beside a remark in a pane do. */
export const REMARKS: Record<string, Command> = { wording: "take-wording", issues: "go-to-issue", links: "open-card", "set.found": "open-card" };
