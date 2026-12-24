// The Help menu, and the page that explains the editor.

import { ISSUES, showDisclosure } from "./about";
import { h, showPage, type MenuItem } from "./ui";

const FORMAT_DOC = "https://github.com/adambyle/dominion-card-generator/blob/master/docs/card-files.md";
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
  ["Ctrl+G", "all cards of the set, and back"],
  ["Ctrl+Shift+C, Ctrl+Shift+E", "copy the image, export"],
  ["Ctrl+S, Ctrl+O", "save the set to a file, open a set or card file"],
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
      h("li", {}, "Cards are saved in this browser. To keep a backup or use them elsewhere, save the set to a file (Ctrl+S)."),
      h("li", {}, "Deleted cards and sets can be brought back for 30 days: File → Recently deleted."),
      h("li", {}, "Above the card you switch between Card, All cards, Style and Print. Style has what the cards of a set share: your own colors, colors for types, your own symbols, and the set icon."),
      h("li", {}, "Print has how many of each card there are, and what is on the back: the Dominion back, a picture of yours, or a card. The eye shows both sides. The back of one card is also in the pane on the right."),
      h("li", {}, "With many sets, put them in folders: click the name of the set, then Manage sets and folders."),
      h("li", {}, "Cards and sets can be exported as images (PNG, SVG or PDF), as files to edit, or in a single file. See Help → Export guide.")),
    h("h3", {}, "While typing"), table(TYPING),
    h("h3", {}, "Keyboard"), table(KEYS),
  ], "help");
}

const EXAMPLE = `{
  "format": "dominion-card",
  "v": 1,
  "title": "Pixie Market",
  "types": "Action - Learning",
  "cost": 4,
  "text": [
    "+1 Action",
    "Discard a card. If it's a Treasure, {book}.",
    "---",
    "*Worth* {vp:1}"
  ],
  "art": { "file": "pixie-market.jpg" }
}`;
const MARKUP: [string, string][] = [
  ["{coin:3} {debt:4} {vp}", "symbols; also {potion}, {sun} and {book}"],
  ["**bold** *italic*", "+1 Card and the like are bold without it"],
  ["---", "a dividing line"],
  ["> text", "a list, aligned left"],
  ["{br}", "a new line in the same paragraph"],
];

export function showExportGuide(): void {
  const p = (...text: Parameters<typeof h>[2][]) => h("p", {}, ...text), b = (t: string) => h("strong", {}, t);
  showPage("Export guide", [
    p("Export (Ctrl+Shift+E) saves the open card or the whole set, in the format you choose. For some of the cards, go to All cards and select them first."),
    h("h3", {}, "Which format?"),
    h("ul", {},
      h("li", {}, b("PNG image. "), "A picture that works everywhere, sharp enough to print. If you are unsure, take this one."),
      h("li", {}, b("SVG. "), "For drawing programs such as Inkscape or Illustrator. The text is made of outlines and stays sharp at any size; the frame and the art are a picture, as they are in PNG."),
      h("li", {}, b("PDF. "), "The same with a card to a page, at the size of real cards."),
      h("li", {}, "None of these three can be opened as a card again. The next two can."),
      h("li", {}, b("Editable files. "), "A text file (.json) for each card, and its pictures as ordinary files. For editing cards outside the app, comparing changes, and version control such as Git. If there is more than one file, you get a ZIP. Sizes and places you changed by hand are kept; saved versions are not in it."),
      h("li", {}, b("Card or set file. "), "Everything in one file, pictures and saved versions too: .dcgcard for cards, .dcgset for a set. For backups, and for sending cards to someone who uses this app. It isn't meant to be edited.")),
    h("h3", {}, "Opening files again"),
    p("Drop the file on the window, or press Ctrl+O. Cards are added to the open set, and a set opens as a set. If you have them already, you can replace them or keep both."),
    p("If you unzipped the files, choose the .json files together with their pictures. For a whole set, choose everything in its folder, set.json included: it holds the set's name, the order of the cards and which are linked."),
    p("Cards made with ", h("a", { href: "https://shardofhonor.github.io/dominion-card-generator/", target: "_blank", rel: "noopener" }, "shardofhonor\u2019s generator"), " can be opened too: export its Favorites, then use File \u2192 Import from shardofhonor\u2019s generator."),
    h("h3", {}, "Editing the text"),
    h("pre", {}, EXAMPLE),
    p("Whatever you leave out is automatic. To make a new card from a copy of a file, remove its id line."),
    table(MARKUP),
    p(h("a", { href: FORMAT_DOC, target: "_blank", rel: "noopener" }, "All fields of the format")),
    h("h3", {}, "Export or save?"),
    p("Save set to file (Ctrl+S, or the File menu) keeps one .dcgset file on your computer up to date, in browsers that allow it. Export always makes a new file."),
  ], "help");
}

export const helpMenu = (search: () => void, start: () => void): MenuItem[] => [
  { label: "Getting started", on: start },
  { label: "How to use the editor", on: showHelp },
  { label: "Export guide", on: showExportGuide },
  { label: "Search cards and commands", hint: "Ctrl+K", on: search },
  "line",
  { label: "Report a problem", on: () => void window.open(ISSUES, "_blank", "noopener") },
  { label: "Disclosure", on: showDisclosure },
];
