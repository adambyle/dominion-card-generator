// The Help menu, and the page that explains the editor.

import { ISSUES, showDisclosure } from "./about";
import { h, showPage, type MenuItem } from "./ui";

const TYPING: [string, string][] = [
  ["---", "a dividing line, on a line of its own"],
  ["$4", "a coin"],
  ["@4", "debt"],
  ["2 VP", "victory points"],
  ["Enter", "a new paragraph"],
  ["Shift+Enter", "a new line in the same paragraph"],
  ["4* or 4+", "a marked cost"],
  ["x2", "a multiplier, in the corner of a Treasure ($x2 in the text)"],
];
const KEYS: [string, string][] = [
  ["Tab, Shift+Tab", "next or previous part of the card"],
  ["Ctrl+Z, Ctrl+Y", "undo, redo"],
  ["Ctrl+B, Ctrl+I", "bold, italic"],
  ["Ctrl+Shift+< and >", "smaller or larger text"],
  ["Alt+↑ and ↓", "move the selected paragraph or line"],
  ["Arrows, Shift+arrows", "move the selected part by 1 or 10 px"],
  ["Esc", "stop editing"],
  ["Ctrl+K", "search cards and commands"],
  ["Ctrl+G", "all cards of the set"],
  ["Ctrl+Shift+C, Ctrl+Shift+E", "copy or export the image"],
  ["Ctrl+S, Ctrl+O", "save the set to a file, open a set file"],
  ["Ctrl+0, Ctrl+1, Ctrl+wheel", "fit, 100%, zoom"],
  ["Ctrl+\\", "show or hide the panes"],
];
const table = (rows: [string, string][]) => h("dl", { className: "keys" }, ...rows.flatMap(([k, what]) => [h("dt", {}, k), h("dd", {}, what)]));

export function showHelp(): void {
  showPage("How to use the editor", [
    h("ul", {},
      h("li", {}, "Click a part of the card and type. Right-click it for everything you can do with it."),
      h("li", {}, "For a dividing line, use Insert → Dividing line, or type --- on a line of its own."),
      h("li", {}, "Drag the edge of a part to move it, and its corners to resize it. To move one symbol of a cost, right-click the cost and choose Move symbols one by one."),
      h("li", {}, "For art, drop an image on the card, paste one, or double-click the art. Then drag it to move it and turn the wheel to zoom."),
      h("li", {}, "The pane on the right has the settings of the selected part and of the card: shape, colors, set icon, text size."),
      h("li", {}, "Cards are saved in this browser. To keep a backup or use them elsewhere, save the set to a file from the menu at the top left.")),
    h("h3", {}, "While typing"), table(TYPING),
    h("h3", {}, "Keyboard"), table(KEYS),
  ], "help");
}

export const helpMenu = (search: () => void): MenuItem[] => [
  { label: "How to use the editor", on: showHelp },
  { label: "Search cards and commands", hint: "Ctrl+K", on: search },
  "line",
  { label: "Report a problem", on: () => void window.open(ISSUES, "_blank", "noopener") },
  { label: "Disclosure", on: showDisclosure },
];
