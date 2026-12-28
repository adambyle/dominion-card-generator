// The Help menu, and the page that explains the editor.

import { count } from "../usage/count";
import { ISSUES, showDisclosure } from "./about";
import { SERVICE_SIZE } from "./print";
import { h, showPage, type MenuItem } from "./ui";

const FORMAT_DOC = "https://github.com/adambyle/dominion-card-generator/blob/master/docs/card-files.md";
const TYPING: [string, string][] = [
  ["---", "a dividing line, on a line of its own"],
  ["- text", "a bulleted list, in Rules"],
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
  ["Alt+← and →, mouse side buttons", "back and forward between cards and views"],
  ["Ctrl+Shift+C, Ctrl+Shift+E", "copy the image, export"],
  ["Ctrl+P", "print"],
  ["Ctrl+S, Ctrl+O", "save the set to a file, open a set or card file"],
  ["Ctrl+0, Ctrl+1, Ctrl+wheel", "fit, 100%, zoom"],
  ["Ctrl+\\", "show or hide the panes (View has them one by one)"],
];
const table = (rows: [string, string][]) => h("dl", { className: "keys" }, ...rows.flatMap(([k, what]) => [h("dt", {}, k), h("dd", {}, what)]));

export function showHelp(): void {
  count("help", "guide");
  showPage("How to use the editor", [
    h("ul", {},
      h("li", {}, "Click a part of the card and type. Right-click it for everything you can do with it."),
      h("li", {}, "For a dividing line, use Insert → Dividing line, or type --- on a line of its own."),
      h("li", {}, "Drag the edge of a part to move it, and its corners to resize it. To move one symbol of a cost, right-click the cost and choose Move symbols one by one."),
      h("li", {}, "For art, drop an image on the card, paste one, or double-click the art. Then drag it to move it and turn the wheel to zoom."),
      h("li", {}, "The pane on the right has the settings of the selected part and of the card: shape, colors, set icon, text size."),
      h("li", {}, "Cards are saved in this browser. To keep a backup or use them elsewhere, save the set to a file (Ctrl+S), or keep it in the cloud."),
      h("li", {}, "The cloud needs an account, which is free and optional: press Log in at the top right. Then choose Keep in the cloud under the name of a set, and it opens on any computer where you log in."),
      h("li", {}, "Deleted cards and sets can be brought back for 30 days: File → Recently deleted."),
      h("li", {}, "Above the card you switch between Card, Rules, All cards, Style and Print. Rules is a text about the card, such as hints on how it is played, that isn’t printed on it. Style has what the cards of a set share: your own colors, colors for types, your own symbols, and the set icon."),
      h("li", {}, "Print has how many of each card there are, and what is on the back. The usual numbers, also for types of your own, are in the pane on the right. A back is the Dominion back, a picture of yours, or a card. The eye shows both sides, and Print… makes the file to print. The back of one card is also in the pane on the right."),
      h("li", {}, "With many sets, put them in folders: click the name of the set, then Manage sets and folders."),
      h("li", {}, "To post the set, press Share: it copies gallery images, with several cards in each, or the cards one by one."),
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
  count("help", "export-guide");
  const p = (...text: Parameters<typeof h>[2][]) => h("p", {}, ...text), b = (t: string) => h("strong", {}, t);
  showPage("Export guide", [
    p("Export (Ctrl+Shift+E) saves the open card or the whole set, in the format you choose. For some of the cards, go to All cards and select them first."),
    h("h3", {}, "Which format?"),
    h("ul", {},
      h("li", {}, b("PNG image. "), "A picture that works everywhere, as the editor shows the card. If you are unsure, take this one."),
      h("li", {}, b("SVG. "), "For drawing programs such as Inkscape or Illustrator. The text is made of outlines and stays sharp at any size; the frame and the art are a picture, as they are in PNG."),
      h("li", {}, b("PDF. "), "The same with a card to a page, at the size of a real card with its black margin."),
      h("li", {}, "None of these three can be opened as a card again. The next two can."),
      h("li", {}, b("Editable files. "), "A text file (.json) for each card, and its pictures as ordinary files. For editing cards outside the app, comparing changes, and version control such as Git. If there is more than one file, you get a ZIP. Sizes and places you changed by hand are kept; saved versions are not in it."),
      h("li", {}, b("Card or set file. "), "Everything in one file, pictures and saved versions too: .dcgcard for cards, .dcgset for a set. For backups, and for sending cards to someone who uses this app. It isn't meant to be edited.")),
    p("For cards to cut out or to have printed, use Print (Ctrl+P) instead."),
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

export function showPrintGuide(): void {
  count("help", "print-guide");
  const p = (...text: Parameters<typeof h>[2][]) => h("p", {}, ...text), b = (t: string) => h("strong", {}, t), li = (...text: Parameters<typeof h>[2][]) => h("li", {}, ...text);
  const a = (href: string, text: string) => h("a", { href, target: "_blank", rel: "noopener" }, text);
  showPage("Printing guide", [
    p("Dominion cards are 59 × 91 mm. Print makes the fronts and backs in that size, each with the black margin of a real card, so they match your cards. How many of each card there are, and what is on the backs, you choose in the Print view."),
    p("A randomizer is one more card of a Kingdom pile, to shuffle and draw the Kingdom from. Its back has a blue border, like the ones in the game, so the two kinds don’t mix. A Traveller line gets one, with its first card. A split pile gets one that says how the pile is set up. To change it or give it art of its own, make it a card: Links… → Randomizer of the split pile."),
    p("Player mats are larger, 125 × 81 mm, and made of cardboard. They come after the cards on pages of their own: see ", b("Player mats"), " below."),
    h("h3", {}, "Print at home"),
    h("ul", {},
      li("Choose ", b("At home"), " and save the PDF."),
      li("Print it at ", b("100%"), " or “Actual size”, not “Fit to page”. Print one sheet first and measure a card: it must be 59 mm wide and 91 mm high."),
      li("For cards with backs, choose to print on both sides and to ", b("flip on the long edge"), ". If your printer can’t do that, choose Backs → After all the fronts: print the fronts, put the paper back in, and print the rest. Try it with one sheet, to see which way the paper goes in."),
      li("Hold the first sheet against the light. If the backs are off by a millimeter or two, that is the printer. Bleed around each card hides a little of it at the edges.")),
    h("h3", {}, "The simplest way: sleeves"),
    p("Print only the fronts (Backs → None) on normal paper, cut them out, and put each in a sleeve in front of a spare card. They feel like real cards, you need no thick paper, and you can swap the slips when you change a card. Sleeves for Dominion are about 59 × 92 mm, often called Standard European. Read what card size they are for: some with 59 × 91 mm on the pack are for smaller cards. Sleeve the other cards of the game too. With backs you can’t see through, nobody can tell the printed cards from the real ones."),
    p("Good spare cards are ", a("https://boardgamegeekstore.com/products/dominion-blank-cards", "blank Dominion cards"), ": a pack has 10, and a randomizer with its blue back."),
    h("h3", {}, "Without sleeves"),
    p("Stick the fronts on blank Dominion cards: print them (Backs → None) on full-sheet labels, clear or white, made for your kind of printer, inkjet or laser. Cut them a little smaller than the card. The cards get slightly thicker, but the backs are real."),
    p("Or print both sides on card stock of about 300 g/m², if your printer takes it. Cut with a sharp knife and a metal ruler or a paper trimmer, and round the corners with a 5 mm corner punch."),
    h("h3", {}, "Player mats"),
    p("Print the mats separately from the cards, so that you can use other paper: if the set has both, choose “Only the mats of the set”. Four fit on a sheet of A4 or Letter."),
    h("ul", {},
      li("Print them on full-sheet labels, or on normal paper that you glue down with spray glue or a glue stick. Wet glue makes paper wavy."),
      li("Stick the whole sheet on ", b("greyboard"), " (also called chipboard or bookbinding board) of 1 to 2 mm, press it under books until it is dry, and only then cut along the marks. So picture and board have the same edge. Bleed helps against white edges."),
      li("Cut with a sharp knife and a metal ruler, in several light cuts. Few printers take board this thick, so don’t try to print on it."),
      li("Mats have no back unless you choose one. Paper glued to one side can bend the board; something on the other side, like plain paper, keeps it flat."),
      li("A mat works on thick photo paper or card stock too, or laminated, as it is never shuffled.")),
    h("h3", {}, "Have them printed"),
    h("ul", {},
      li("Choose ", b("With a printing service"), " and unzip the file: shops take the pictures in it, not the ZIP. There is a folder with the fronts and one with the backs, in the same order and under the same names. If all backs are the same, there is one file, back.jpg."),
      li("Upload the pictures to the shop’s card designer. They are JPEGs, which all the shops below take."),
      li(`Every picture is ${SERVICE_SIZE.mm.join(" × ")} mm (${SERVICE_SIZE.px.join(" × ")} pixels, 600 dpi): the card and ${SERVICE_SIZE.bleed} mm of bleed on each side, which is cut off. Landscapes and pile markers lie on their side.`),
      li("Mats are in a folder of their own, ", b("mats"), ", with the same bleed: 131 × 87 mm. They don’t belong in a deck. Order them as something flat on board or thick card in that size, or cut them from a larger print."),
      li("Order cards of ", b("59 × 91 mm"), ", which some shops call Skat size. Poker and bridge cards have other sizes and won’t match."),
      li("A file for each copy fills a deck by itself where the shop places the pictures in order. Without it, the name of a file says how many copies you need."),
      li("Look at the shop’s preview before you order: the black margin should be the same on all sides. Order a small deck first.")),
    p("These have the size:"),
    h("ul", {},
      li(a("https://www.makeplayingcards.com/design/custom-skat-cards.html", "MakePlayingCards"), ": Custom Skat Size Cards, 18 to 612 cards in a deck."),
      li(a("https://www.printerstudio.com/", "Printer Studio"), ": look for 59 × 91 mm."),
      li(a("https://www.meinspiel.de/gestaltungsleitfaden-spielkarten-format-59x91-mm/", "MeinSpiel"), " (in German): from a single deck.")),
    p("They have nothing to do with this app. Print fan cards for yourself, not to sell. The Dominion back belongs to the game’s publisher, so a shop may turn it down; a back of your own avoids that. Cards from another printer never match real ones exactly in thickness, surface and color, so sleeves help here as well."),
  ], "help");
}

export const helpMenu = (search: () => void, start: () => void): MenuItem[] => [
  { id: "getting-started", label: "Getting started", on: start },
  { id: "how-to", label: "How to use the editor", on: showHelp },
  { id: "export-guide", label: "Export guide", on: showExportGuide },
  { id: "print-guide", label: "Printing guide", on: showPrintGuide },
  { id: "search", label: "Search cards and commands", hint: "Ctrl+K", on: search },
  "line",
  { id: "report-problem", label: "Report a problem", on: () => void window.open(ISSUES, "_blank", "noopener") },
  { id: "disclosure", label: "Disclosure", on: showDisclosure },
];
