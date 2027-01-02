// The Help menu, and the page that explains the editor.

import { count } from "../usage/count";
import { ISSUES, showDisclosure } from "./about";
import { SERVICE_SIZE } from "./print";
import { h, showPage, type MenuItem } from "./ui";

const FORMAT_DOC = "https://github.com/adambyle/dominion-card-generator/blob/master/docs/card-files.md";
const TYPING: [string, string][] = [
  ["---", "dividing line, on its own line"],
  ["- text", "bulleted list, in Rules"],
  ["$4", "coin"],
  ["@4", "debt"],
  ["2 VP", "victory points"],
  ["Enter", "new paragraph"],
  ["Shift+Enter", "new line in the same paragraph"],
  ["4* or 4+", "marked cost ($4* or $4+ in the text)"],
  ["x2", "multiplier in the corner of a Treasure ($x2 in the text)"],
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
  ["Ctrl+G", "switch between card and gallery"],
  ["Alt+← and →, mouse side buttons", "back and forward between cards and views"],
  ["Ctrl+Shift+C, Ctrl+Shift+E", "copy the image, export"],
  ["Ctrl+P", "print"],
  ["Ctrl+S, Ctrl+O", "save the set to a file, open a set or card file"],
  ["Ctrl+0, Ctrl+1, Ctrl+wheel", "fit, 100%, zoom"],
  ["Ctrl+\\", "show or hide the panes (individually in the View menu)"],
];
const table = (rows: [string, string][]) => h("dl", { className: "keys" }, ...rows.flatMap(([k, what]) => [h("dt", {}, k), h("dd", {}, what)]));

export function showHelp(): void {
  count("help", "guide");
  showPage("How to use the editor", [
    h("ul", {},
      h("li", {}, "Click a part of the card to type. Right-click it for all options."),
      h("li", {}, "For a dividing line, use Insert → Dividing line, or type --- on its own line."),
      h("li", {}, "Drag the edge of a part to move it, or a corner to resize it. To move one symbol of a cost, right-click the cost and choose Move symbols one by one."),
      h("li", {}, "For art, drop or paste an image, or double-click the art. Drag to move it and scroll to zoom."),
      h("li", {}, "The right pane has the settings of the selected part and the card: shape, colors, set icon, and text size."),
      h("li", {}, "Cards are saved in this browser. For backups or use on another computer, save the set to a file (Ctrl+S) or to the cloud."),
      h("li", {}, "Cloud storage requires a free account (Log in, at the top right). Choose Save to cloud below the set name to access the set on any computer where you are logged in."),
      h("li", {}, "Deleted cards and sets can be restored for 30 days (File → Recently deleted)."),
      h("li", {}, "The views above the card are Card, Rules, Gallery, Resources, Print, and Cloud. Rules is for text that isn’t printed on the card, such as FAQs. Resources has the custom colors, type colors, symbols, and icons of the set."),
      h("li", {}, "Print has the copies and back of each card. Default copies, also for custom types, are in the right pane. A back is the Dominion back, a custom picture, or another card. The eye shows both sides, and Print… creates the file to print. The back of a single card is also in the right pane of the Card view."),
      h("li", {}, "To organize sets in folders, click the set name, then Manage sets and folders."),
      h("li", {}, "To post a set, use Share. It copies gallery images with several cards each, or images of single cards."),
      h("li", {}, "Cards and sets can be exported as images (PNG, SVG, or PDF), as editable files, or in a single file. See Help → Export guide.")),
    h("h3", {}, "While typing"), h("p", {}, "Default shortcuts. Shortcuts for symbols can be changed in Preferences."), table(TYPING),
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
  ["{vp:in 3}", "number inside a VP, Potion, Sun, or Book symbol"],
  ["**bold** *italic*", "automatic for bonuses such as +1 Card"],
  ["---", "dividing line"],
  ["> text", "left-aligned list"],
  ["{br}", "new line in the same paragraph"],
];

export function showExportGuide(): void {
  count("help", "export-guide");
  const p = (...text: Parameters<typeof h>[2][]) => h("p", {}, ...text), b = (t: string) => h("strong", {}, t);
  showPage("Export guide", [
    p("Export (Ctrl+Shift+E) saves the selected card or the whole set in a variety of formats. To export several cards, select them in the Gallery first."),
    h("h3", {}, "Formats"),
    h("ul", {},
      h("li", {}, b("PNG image. "), "Shows the card as in the editor and works in all apps. Best for most uses."),
      h("li", {}, b("SVG. "), "For drawing programs such as Inkscape or Illustrator. Text consists of outlines and stays sharp at any size. The frame and art are pixels, as in PNG."),
      h("li", {}, b("PDF. "), "Same as SVG, with one card per page at real card size, including the black margin."),
      h("li", {}, "These three formats can’t be opened as cards again. The next two can."),
      h("li", {}, b("Editable files. "), "One text file (.json) per card, with pictures as separate files. For editing outside the app, comparing changes, and version control such as Git. Several files are saved as a ZIP. Custom sizes and positions are included. Saved versions are not."),
      h("li", {}, b("Card or set file. "), "All data in one file, including pictures and saved versions: .dcgcard for cards, .dcgset for a set. For backups and for sharing with other users of this app. Not intended for editing.")),
    p("For cards to cut out or order from a printing service, use Print (Ctrl+P)."),
    h("h3", {}, "Opening files"),
    p("Drop the file on the window, or press Ctrl+O. Cards are added to the selected set. Sets open as sets. Existing cards can be replaced or kept alongside the new ones."),
    p("For unzipped files, choose the .json files together with their pictures. For a whole set, choose everything in its folder, including set.json, which has the set name, card order, and links between cards."),
    p("Cards made with ", h("a", { href: "https://shardofhonor.github.io/dominion-card-generator/", target: "_blank", rel: "noopener" }, "shardofhonor\u2019s generator"), " can also be opened. Export its Favorites, then use File → Import from shardofhonor’s generator."),
    h("h3", {}, "Editing the files"),
    h("pre", {}, EXAMPLE),
    p("Omitted fields are automatic. To create a new card from a copy of a file, remove its id line."),
    table(MARKUP),
    p(h("a", { href: FORMAT_DOC, target: "_blank", rel: "noopener" }, "Field reference")),
    h("h3", {}, "Export and save"),
    p("Save set to file (Ctrl+S, or the File menu) updates the same .dcgset file, in browsers that support it. Export always creates a new file."),
  ], "help");
}

export function showPrintGuide(): void {
  count("help", "print-guide");
  const p = (...text: Parameters<typeof h>[2][]) => h("p", {}, ...text), b = (t: string) => h("strong", {}, t), li = (...text: Parameters<typeof h>[2][]) => h("li", {}, ...text);
  const a = (href: string, text: string) => h("a", { href, target: "_blank", rel: "noopener" }, text);
  showPage("Printing guide", [
    p("Dominion cards are 59 × 91 mm. Print creates fronts and backs in that size, with the black margin of real cards. Copies and backs are set in the Print view."),
    p("A randomizer is an extra card for each Kingdom pile, used to draw the Kingdom. Its back has a blue border, as in the game. A Traveller line has one, with its first card. A split pile has one that describes the setup of the pile. To edit it or add art, create it as a card: Links… → Randomizer of the split pile."),
    p("Player mats are larger (125 × 81 mm) and made of cardboard. They are on separate pages after the cards. See ", b("Player mats"), " below."),
    h("h3", {}, "Print at home"),
    h("ul", {},
      li("Choose ", b("At home"), " and save the PDF."),
      li("Print it at ", b("100%"), " or “Actual size”, not “Fit to page”. Print one sheet first and measure a card. It must be 59 mm wide and 91 mm high."),
      li("For cards with backs, choose two-sided printing and ", b("flip on the long edge"), ". If your printer doesn’t support this, choose Backs → After all the fronts. Print the fronts, reinsert the paper, and print the rest. Test the paper direction with one sheet."),
      li("Hold the first sheet against the light to check the alignment. Printers can be off by a millimeter or two. Bleed around each card partly hides this at the edges.")),
    h("h3", {}, "Easiest method: sleeves"),
    p("Print only the fronts (Backs → None) on normal paper, cut them out, and put each in a sleeve in front of a spare card. This requires no thick paper, and changed cards are easy to replace. Sleeves for Dominion are about 59 × 92 mm, often called Standard European. Check which card size they are for: some labeled 59 × 91 mm are for smaller cards. Use opaque sleeves for all cards of the game, so that printed cards can’t be told from real ones."),
    p("Suitable spare cards are ", a("https://boardgamegeekstore.com/products/dominion-blank-cards", "blank Dominion cards"), " (10 per pack, plus a randomizer with a blue back)."),
    h("h3", {}, "Without sleeves"),
    p("Print the fronts (Backs → None) on full-sheet labels, clear or white, for your type of printer (inkjet or laser). Stick them on blank Dominion cards, cut slightly smaller than the card. The cards get slightly thicker, but the backs are real."),
    p("Alternatively, print both sides on card stock of about 300 g/m², if your printer supports it. Cut with a sharp knife and a metal ruler or a paper trimmer, and round the corners with a 5 mm corner punch."),
    h("h3", {}, "Player mats"),
    p("Print mats separately from cards to use different paper (“Only mats”, if the set has both). Four fit on a sheet of A4 or Letter."),
    h("ul", {},
      li("Use full-sheet labels, or normal paper with spray glue or a glue stick. Wet glue makes paper wavy."),
      li("Stick the whole sheet on ", b("greyboard"), " (also called chipboard or bookbinding board) of 1 to 2 mm. Press it under books until dry, then cut along the marks. Bleed prevents white edges."),
      li("Cut with a sharp knife and a metal ruler, in several light cuts. Don’t print directly on the board, as few printers support its thickness."),
      li("Mats have no back by default. Paper glued to one side can bend the board. Plain paper on the other side keeps it flat."),
      li("Thick photo paper, card stock, and laminated paper also work, as mats are never shuffled.")),
    h("h3", {}, "Printing services"),
    h("ul", {},
      li("Choose ", b("With a printing service"), " and unzip the file. Upload the pictures, not the ZIP. Fronts and backs are in separate folders, with the same order and names. If all backs are the same, there is one file, back.jpg."),
      li("Upload the pictures to the shop’s card designer. All shops below accept JPEG files."),
      li(`Every picture is ${SERVICE_SIZE.mm.join(" × ")} mm (${SERVICE_SIZE.px.join(" × ")} pixels, 600 dpi), including ${SERVICE_SIZE.bleed} mm of bleed on each side, which is cut off. Landscapes and pile markers are rotated.`),
      li("Mats are in a separate folder, ", b("mats"), ", with the same bleed (131 × 87 mm). They aren’t part of a deck. Order them on board or thick card in that size, or cut them from a larger print."),
      li("Order cards of ", b("59 × 91 mm"), " (also called Skat size). Poker and bridge cards have different sizes."),
      li("“One file per copy” fills a deck automatically where the shop places the pictures in order. Otherwise, the file names include the number of copies."),
      li("Check the shop’s preview before ordering. The black margin should be the same on all sides. Order a small deck first.")),
    p("Shops with this size:"),
    h("ul", {},
      li(a("https://www.makeplayingcards.com/design/custom-skat-cards.html", "MakePlayingCards"), ": Custom Skat Size Cards, 18 to 612 cards in a deck."),
      li(a("https://www.printerstudio.com/", "Printer Studio"), ": look for 59 × 91 mm."),
      li(a("https://www.meinspiel.de/gestaltungsleitfaden-spielkarten-format-59x91-mm/", "MeinSpiel"), " (in German): from a single deck.")),
    p("These shops are not affiliated with this app. Print fan cards for personal use, not for sale. The Dominion back belongs to the game’s publisher, so a shop may reject it. A custom back avoids this. Cards from another printer never exactly match real ones in thickness, surface, and color, so sleeves are recommended."),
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
