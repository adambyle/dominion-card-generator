# The editor

An editor for Dominion cards with the feel of a desktop graphics program. The card is still edited in
place, by clicking a part and typing; panes around it hold the fine tuning, the user's sets, versions
and history. It is built in steps ([what comes next](#what-comes-next)); desktop browsers only.

**The rule for every setting**: automatic until the user overrides it. The right pane shows the value
in effect; an overridden one is highlighted and has a button that makes it automatic again.

## The workspace

- **Left**: the current set (its button opens [another set](#sets-and-folders)), its cards (drag to reorder;
  the small picture shows its colors and lies flat for landscapes, markers and mats), and below them the open card's
  **Versions** and undo **History**.
- **Above the middle**, a strip that is always there (`src/app/views.ts`) chooses what the middle shows: **Card**, the card with its [**Rules**](#rules), or the set as [**Gallery**](#gallery), [**Resources**](#resources), [**Print**](#print) or [**Cloud**](server.md#the-cloud-view-and-pictures).
  At its right are the controls of that view: zoom, or how the cards are shown. The right pane goes with the view too.
- **Middle**: the card, and in Rules its text on the right half. Fitted to the window or zoomed; Ctrl+wheel zooms at the pointer, the middle
  button (or Space while not typing) drags the view.
- **Right**: properties of the selected part, then of the whole card.
- The two panes are shown and hidden one by one (the buttons in the top bar, or the View menu) or together (Ctrl+\\); `src/app/panes.ts`. The browser keeps the choice.
- **Narrow windows**: under 900 px there is room for one pane at a time, and both start hidden, without changing the choice for wide windows. The top bar leaves out what its menus have too: *Copy image* under 1000 px, the name under 900, undo, redo, *Export…* and the save state (but for warnings)
  under 760, where Rules also takes the whole width. Under 600 a pane lies over the card. Menus and views that don't fit can be scrolled sideways.
- Drag the edges of the panes, or the line above Versions, to resize them; double-click for the usual size.
- **Getting started**: a small window left of the card with the basics of typing. Everyone sees it, also those who used
  the editor before it existed, until they close it (`localStorage` `dcg.started`); *Help → Getting started* brings it back. The card moves over, and shrinks if it must, so that it isn't covered (`Viewport.aside`). In Rules, where there is no room for it, it is hidden.
- **Bottom left of the middle**: links to the About page (`about.html`, which has its own styles), the GitHub repository and to the *Disclosure* (`src/app/about.ts`): who owns
  Dominion, the use of AI, and where to report bugs. The views of the set cover them.
- The card stays in the middle of the window whether the panes are shown, hidden or resized, as far as there is
  room.
- **Top**: the File, Edit, View, Insert, Card, Set and Help menus, [Preferences](#preferences), undo, redo, name and save state, quick search, show or hide each pane, Copy image, [Share](#sharing-pictures), and [Export](#files).

### Keeping it simple

- Each thing has one place to be found, and right-click as a shortcut to it. What is done with a card is in the *Card* menu, with the set in the *Set* menu, with files in *File*.
  A button elsewhere needs a reason; so does a ⋯ (only versions and the rows of *Your sets* have one, as no menu above covers them).
- What the user made must be visible where it applies, not named only.
- **Look** (`src/style.css`): square panes, menus and windows; 2 px corners on buttons and fields; thin rules between things, not boxes around them (`--line`).
  Buttons are filled and have no border (`--button`), and are as wide as their label; fields have a border (`--edge`); containers have neither. One shadow, only for what floats (`--float`); controls 28 px high; tabs with a line under the current one. Only the cards themselves are round.

### Back and forward

The side buttons of a mouse, Alt+← and → and the browser's own buttons go back and forward between the cards and views that were open (`src/app/places.ts`). Each is an entry of the browser's history, so
going back doesn't leave the page while there is somewhere to go. A view of the set counts once, whichever card is open. Cards deleted meanwhile are passed over, and while a window is open nothing moves.
Whatever opens a card or view in a new way must end in `places.note()`; `openCard`, `showRules`, `openOverview` and `closeOverview` do.

## Menus

- **File** (`fileMenu`) has everything that makes, opens, saves, shares and exports: new card or set, start from a real card, open files,
  [import from shardofhonor's generator](card-files.md#cards-from-shardofhonors-generator), save the set, [share](#sharing-pictures) it, export, and [Recently deleted](#deleting-and-undoing). Exporting acts on the open card, or in
  Gallery on the selected ones.
- **Card** (`cardItems` in `main.ts`) has everything that can be done with whole cards: the open one, or the ones selected in the Gallery. The same items are in the
  right-click menus of cards everywhere, and beside the card. **Set** (`setItems`) does the same for the set, as do a right-click on its name and ⋯ in *Your sets*. A new operation
  goes into one of the two, never into a single menu.
- **Wording**: an item that asks something first ends in "…"; items say what they act on ("Delete 3 cards", "Export set…").
- **Edit, Insert, Help** in the top bar act on what is being edited or selected; what doesn't apply is grey. In
  Gallery, Edit acts on the selected cards and Insert makes new ones. *Help → How to use the editor* explains typing and lists the keys.
- **Right-click** on the card selects the part under the pointer and shows what can be done with it. The menu key and
  Shift+F10 open the same menu for the current part. It has the formatting of that part too: bold, italic, *Large symbols*
  (a Treasure's or Victory card's value; only for a paragraph of nothing but symbols), list and size for paragraphs; length for dividing lines;
  size for other parts and the text; *Level symbols* for costs. − and + leave the menu open.
- **Bold and italic** act on the selected text, or on all of a paragraph selected by its outline.
- *Insert → Dividing line* splits the paragraph at the caret, or adds a line under the selected element or at the end.
  Typing goes on below it. The strip beside the card has a button for it too.
- The highlighted item of a menu is the one with the keyboard. It follows the pointer; a menu opened with a key starts on
  its first item, one opened with the mouse on none. Any shortcut closes the menu.
- Pasting from a menu needs the browser's permission; without it a message says to use Ctrl+V.

## Preferences

The *Preferences* button opens a window with sections (`src/app/preferences.ts`; what there is and its texts: `src/editor/prefs.ts`):

- **Card symbols**: the characters that become a built-in symbol or the dividing line while typing, as a list the user can change. At first `$`, `@`, `VP`, `---`, and `%` (VP) and `^` (Potion) from the first
  Dominion generator, so that its texts can be pasted. The first one of a symbol is the hint in the menus. Capitals don't matter, and one that starts with a letter isn't found at the end of a word. One that could never be typed
  because a shorter one comes first (`$$`) is refused (`keyProblem`). Costs always know `$` and `@`. The rest of the section: numbers as coins in costs and corners, numbers in all symbols, curly quotes, ©, large symbols.
- **Types and colors**: *Automatic type coloring*. Without it the *Auto* color isn't offered, new cards have Action's color written down, and a card with an automatic color keeps what it shows when its types change (`colorsLeftAlone`).
- **Cost, value, and text** and **Type shortcuts**: the [additions](#editing-on-the-card). Without *Automatic Treasure value*, a value that comes up in the text leaves the corners empty (`noCorners`).
- **Error checks**: a box for each kind of remark in the [Check section](#checks).

Kept for all cards in this browser (`localStorage` `dcg.prefs`, only what differs from the defaults; the older list of what was off is still read). Numbers in all symbols, the cost asterisk and the automatic types are off at first.
**A preference may only act at the moment of a change, or on what is suggested, never on how a card is drawn**: a card must look the same for everyone, so whatever a preference decides is written into the card.

## Quick search

Ctrl+K (or the magnifier) finds cards of every set, commands, sets and real cards by a few letters; accents and
apostrophes don't matter. Enter runs the marked one.

**Start from a real card**: picking one of the 828 real cards (second edition only, and the previews of Arcana) makes a card with its title,
text, cost, types and corner values. Art, illustrator, set icon and the set's printed sizes are left out; the
set's defaults apply instead. A card that is still empty is filled in, otherwise a new one is made. Also in the
File menu.

## Sets and folders

- The button with the set's name lists all sets by name. *Manage sets and folders…* there shows them in a window, *Your sets*, with how many cards they have
  and when they changed, and each one's menu (`src/app/setlist.ts`).
- **Folders**, one level, are optional: *Move set to folder…* makes one or chooses one; in *Your sets* sets can be dragged between them, and folders renamed or
  removed (their sets stay). In the menu they fold; the one with the open set starts open, others as they were left (`localStorage` `dcg.folders`). A folder is a
  name on its sets (`SetRecord.folder`), so one without sets is gone. It isn't exported; replacing a set from a file keeps it.
- *Duplicate set* copies it with its cards, versions and links.
- *Move card to another set…* asks for the set by name, or makes a new one.

## Sorting a set

*Set → Sort cards…* (also with a right-click beside the cards) sorts the set by name, cost, type or date added (`arrange` in `stats.ts`). Unlike
*Show by* in the Gallery, this changes the set's own order, once: cards added later aren't sorted in, and dragging still works. The
message afterwards offers Undo. Landscapes go after the portrait cards, except by date. Linked cards keep together in their own
order, where the first of them belongs.

## The views of the set

Ctrl+G switches between the card and the Gallery; Esc goes back to the card from any of the three. If one card is selected in the Gallery, that is the one that opens.

### Gallery

All cards of the set; Enter or a double-click opens one.

- The card list on the left shows the selection too: a click there selects, a double-click opens. (In Resources and Print a click opens the card.) Versions and History, which are about one card, are hidden.
- **Select** with a click, Ctrl or Shift+click, arrows, Space, Ctrl+A. The selected cards can be exported,
  duplicated, moved to another (or a new) set, or deleted, from the Card menu or with a right-click.
- **Size**: all cards are shown at one scale, so a landscape is as wide as a portrait card is high, and has the same area. The
  pictures of a row stand on one line. Mats are larger, as in the game.
- **Show by**: drag cards to change the set's order. Showing them by name, cost, type or date added is only a view: it doesn't
  change that order, and dragging is off meanwhile. Sorted, landscapes are listed below the portrait cards under a heading of
  their own; *Landscapes apart* turns that off. Mats come after the landscapes, in rows of their own.
- **Images** dropped or pasted here make a new card each.
- The right pane shows the set's check, and how many cards there are of each cost and type.
- *Export* starts with the selected cards, or the whole set if there are none. Several images come in one ZIP file; cards with the same name get a number.
- Ctrl+A selects all cards wherever the keyboard is, except in a text field.
- Ctrl+Z here undoes what the message at the bottom offers to undo, or a step of the color tuner while that is open.

### Resources

What the cards of a set share (`src/app/setpage.ts`). Everything here changes all cards at once, and removing something can be undone from the message.

- **Ways straight to a part of it** (`openStyle` in `main.ts`): *Set icon…*, *Colors of types…* and *Symbols…* in the Set menu, and the same in the quick search. From a card: *Icon of the whole set…* on a
  right-click on the icon, *Colors of types…* on a right-click on the types, *Edit symbols…* in the window of symbols.

- Four tables with rows of one height and columns that line up, each with its button to add something beside its heading.
- **Colors**: the set's [own colors](#own-colors), with how many cards show each. *Edit* opens the color tuner, with a card that has the color at the top of the page.
- **Colors of types** (`SetRecord.typeColors`): a type gets a color, one of the app's or an own one, and cards with it are colored by themselves
  ([colors.md](colors.md#colors-of-types-by-the-set)). Adding a type makes a color named after it and opens the tuner. Types of the set's cards that no real card has
  (`KNOWN_TYPES` in `main.ts`) and that have no color yet are suggested.
- **Symbols** (`SetRecord.symbols`): the user's own, from any picture, for texts, costs and corner values. They are in the strip, the Insert menu and the right-click menus beside the
  built-in ones; *Custom symbols…* → *New symbol…* there adds one and puts it in the text. *Number inside* lets a number be typed into it as into a coin. *Size* compares it with a coin. A picture without clear
  parts loses the white around it, but not inside. A symbol taken off the list stays on the cards that have it.
- **Set icons**: the ones added, to rename or remove. A removed one stays on its cards.
- The right pane has the **set icon**: new cards get it, and cards that had the previous one change with it. **New cards start with** (`SetRecord.defaults`) is whether cost
  symbols stand level or as printed, an illustration credit and a copyright line. They are copied into a card when it is made; cards that exist change only with *Use on all cards*, one undo step on each.

### Print

How many of each card there are, and what is on the back.

- **Copies** are as in a real game (`usualCopies` in `sheet.ts`) until one is set by hand (`EditorDoc.copies`): full art with nothing but a value as the basic cards (`BASE_PILES`: Gold 30, Curse 30, Province 12…, other cards as usual), pile markers and the [Randomizer of a split pile](#randomizers-of-split-piles) 1, mats 6 (one for each player), Kingdom cards 10, Victory 12, landscapes 1. The last three the set can change in the right pane (`SetRecord.counts`);
  there it can also give each of its own types a number (`counts.types`), which goes before the others: the first of a card's types that has one counts;
  each type with piles of its own size has that (`TYPE_PILES`, from [dominion.md](dominion.md#pile-sizes)); later Travellers half a pile; split piles share one, also their Victory cards.
  *Randomizers* are for Kingdom piles: none for cards that say they are not in the Supply. Those that are cards of the set are counted by themselves.
- **Back**, with the same menu here and under *Back and copies* in the pane of a card (`BACK_NAMES` in `main.ts`):
  - *Shadow*: only for portrait cards with that type, which have it by themselves, also in a set with a back of its own: a card played from the deck must be recognized there. The app draws it from the card's art
    (`src/render/shadow.ts`), with the same point of the art in the middle as on the front. The banner's text and the art's zoom and place can be changed under the picture of the back (`EditorDoc.shadowBack`). The text is English, or French for the type
    *Ombre*. The other choices are then kept in words: `"dominion"`, `"set"`.
  - *Dominion*: the usual back (`assets/backs`). In a set with a back of its own this is kept as `back: "dominion"`.
  - *Custom (set-wide)*: the picture for all portrait cards or all landscapes of the set (`SetRecord.backs`). Without one it asks for it. Cards have it by themselves once the set does.
  - *Custom (this card)*: a picture for one card (its id in `EditorDoc.back`). Choosing it again replaces the picture.
  - *None*: only for mats, which have it by themselves (it is not stored). The set's backs are for cards.
  - *Double-sided (self)*: the card again (`back: "self"`).
  - *Double-sided (other card)*: another card of the same shape (`CardRecord.reverse`). The two are linked, and the one on the back has no copies of its own.
- The eye shows the front and back side by side, as whole cards with their margin and round corners; so does the picture of the back in the pane of a card.
- **Beside the open card** its back shows faintly as *REVERSE* when it is a picture of the card's own, another card or a Shadow back, if there is room (`placeGhost`). A click opens that card, or shows both sides.

## Editing on the card

- **Parts**: hovering outlines each editable part; clicking puts a caret in it. Title, type line, cost,
  Treasure corner values, credits, art, and the text box. 
- **Banner**: *Banner* in the right pane chooses the Heirloom's yellow one, the Study's purple one or none. Users only see the word
  "banner", as on the wiki; the code and card files say `scroll` (`EditorDoc.scroll`). By itself a Learning card has the Study banner, other cards none, and text that starts with
  "Study:" or "Heirloom:" its own kind (`scrollOf`). Turning it off keeps its text; changing the kind changes the first word.
  Editing the text never changes the kind: when the new text would, the kind the card had is kept as if chosen by hand (`keepScroll`).
  Clicking an empty Study banner starts it with "Study: ".
- **Traveller arrow**: there by itself when the types include Traveller. *Traveller arrow* in the right pane turns
  it on or off by hand (`EditorDoc.arrow`), on portrait cards.
- **Text box**: a stack of *elements*: paragraphs, large values and dividing lines (type `---`). Click an
  element's outline to select it, then drag to reorder, or drag its top or bottom handle to change the
  spacing.
- **Large values**: an element of nothing but symbols and numbers (`1 VP`, `$2`, `3` and a Potion, a Sun) turns large as it is
  typed, and back to text when words join it (`settleKind`). *Large symbols* in the right-click menu, or *Show as* in the
  right pane, keeps it as text. A `+` in front makes it a bonus line instead. A row too wide for the text box shrinks.
- **Treasure corner values** are the coins and Potions of the first large value in a Treasure's text (`inferredCorner`) until
  they are set by hand: click one and type, or *Corners* in the right pane (automatic, by hand, none). What is typed into one corner goes
  into the other, unless *Both sides* says *Different*. Corners that say the same as the text follow it again.
- **Multipliers** (Fortune's ×2): type `x2` in a corner (`$x2` in the text), or use *Multiplier ×* in the right pane or the right-click menu.
- **Typing**: `$` makes a coin, `@` debt and `VP` (or `vp`) a shield, unless the [preferences](#preferences) say otherwise; quotes curl; `(c)` becomes ©; "+1 Card" and similar
  turn bold (`autoBold`: also `+Actions`, a Favor or `5 Favors`, `Setup:` and `Overpay:`, but not "+1 Card token", as printed); in the type line a space or `-` starts the next type; `*` and `+` mark a cost, in the text right behind the number of a coin or own symbol (`$4*`; → first leaves the coin, for a sign of its own).
- **Numbers in other symbols**: VP, Potion, Sun and Book are printed without one, but can hold one (`v` of the node, as for coins). The preference *Numerals in all symbols* only decides whether the caret goes into an empty one. A number in front of a VP is still
  apart from it.
- **Additions** (`shortcuts.ts`): typing "Overpay" in the text puts a `+` on a cost that is a plain number of coins, "This is not in the Supply" or a text about the card's own cost a `*`; the type Shadow adds a dividing line
  and "You can play this from your deck as if in your hand." to a text without a dividing line; and words such as "+1 Favor" add the type that goes with them (`cardwords.ts`, shared with the checks). Each is an undo step of its own, made only when
  the word is completed, or when a cost or types that were empty are filled in after it, so Ctrl+Z (or deleting it) takes back just the addition. English only. Each has its preference.
- No symbol is made in titles, types and credits, nor VP in costs.
- **Symbols, a dividing line, B and I** are in a strip beside the card while text is edited, so nothing covers the card.
  The set's own symbols come after the built-in ones, there and in the Insert and right-click menus; a set with more than 8 (`MANY_SYMBOLS`) shows only those on the card. After them, *+* in the strip and
  *Custom symbols…* in the menus always open a window with all of them, by picture and name, with a search, *New symbol…* and *Edit symbols…* (`pickSymbol`, `openPalette` with `tiles`).
- **Art**: drop an image anywhere, paste one, double-click the art to choose a file, or load a link.

| Keys | |
|---|---|
| Tab, Shift+Tab | next or previous part of the card, then on to the panes |
| Ctrl+Z, Ctrl+Y | undo, redo |
| Ctrl+K | quick search: cards, commands, real cards |
| Ctrl+G | all cards of the set, and back |
| Alt+← / →, side buttons of the mouse | [back and forward](#back-and-forward) between cards and views |
| Ctrl+Shift+C, Ctrl+Shift+E | copy the image, export |
| Ctrl+P | print |
| Ctrl+S, Ctrl+Shift+S, Ctrl+O | save the set to its file, to a new file, open a set or card file |
| Ctrl+0, Ctrl+1, Ctrl+= / - | fit, 100%, zoom |
| Ctrl+\\ | show or hide the panes |
| Ctrl+B / I, Ctrl+Shift+< / > | bold, italic, smaller or larger text |
| Enter, Shift+Enter | new paragraph, new line |
| Alt+↑ / ↓, Del, Esc | move or delete the selected element, stop editing |
| Arrows, Shift+arrows | move the selected line, icon, text box or art by 1 or 10 px (the card is 1260 × 2016) |
| Enter on a selected line | edit its text |

## Fine tuning

Every line, value row, the set icon and the text box can be moved and resized, on the card or with numbers
in the right pane. The place and size are kept separately for portrait and landscape.

- **Move**: drag the thin edge of a line's outline, or press it to select the line and drag anywhere inside.
  The set icon is dragged directly. The text box is selected just outside its left or right edge, or with
  *Adjust text box*. Clicking a selected line puts the caret in it.
- **Symbols of a cost or corner value**: they stand level, or *As printed* (debt a little higher) with *Heights* in the right pane
  (`EditorDoc.level`, `isLevel`). Copies of real printings (`printing`) follow the print. Each can also be moved by itself: with numbers, or on the card after *Move on the card*
  or a right-click → *Move symbols one by one*. Then every symbol can be dragged or moved with the arrows; Esc goes back to the
  whole row. The move is kept on the symbol (`SymNode.dx`, `dy`), at the size of a portrait cost, for both shapes.
- **Resize**: corners change the size, side handles the width that longer text shrinks to. The text box
  has all eight handles. Double-click a handle to make that size automatic. Handles hide while typing.
- **An own size is exact**: it no longer shrinks for long text, unless the line has an own width too.
- **Snapping**: to the automatic place and size first, then to the middle of the card and the edges and
  middles of other parts, with a guide line. Alt turns it off.
- **Paragraphs, large values and lines** have a size (or length) in % of the automatic one.
- **Art**: click it, then drag to move and turn the wheel to zoom. It always fills its window, so this is
  also how it is cropped. While it is selected, a line above the card says so (`placeArtHint`).
- **Shape**: automatic by the types, or forced. A landscape whose types have no landscape frame gets a
  *Frame* choice. What a shape doesn't show stays in the document, and is there again when the shape is changed back. The controls of the pane follow the shape:
  - *Full art*: the art fills the card. The text lies on it, with *Color* (black or white), *Shadow* (`textShadow`, the opposite color) and *Place* (`textAt`: top, middle or bottom; automatic: top, a Curse's bottom).
    The place holds that edge or the middle while the text grows. The text area can be moved and sized like any other. A line with only a value is large, as on the basic cards.
  - *Pile marker*: a title, which is printed on both sides, and art. *Color* colors the frame; automatic is the Bane's blue.
  - *Player mat*: title and text are optional, and each has its banner only when there is any. Over art, the hint for an empty one shows only under the mouse. *Outline* (`outline`) is a player's color, one of the user's own, or none.
- **Own set icons**: *Custom icon → Add icon…* takes any image, SVG included (its size is written out first, as browsers disagree about drawings with only a `viewBox`). Margins are trimmed (in a picture with clear parts only what shows nothing, so that a soft shadow or glow stays whole), and
  white becomes clear if the picture has no clear parts. The icon joins the set's list, goes along when a
  card is moved to another set, and is kept in the set file. [Resources](#resources) has the list, to rename or remove them.

## Other languages

Cards can be made in any language; the app itself is English. `src/editor/languages.ts` has the words, from the wiki.

- **Types** typed in another language work like the English ones: `Nacht - Dauer` gets orange banners and a black box, `Ereignis` is a
  landscape, `Geld` has corner values. Capitals and accents don't matter. `cardTypes` gives the English names, for everything that
  depends on types; `shownTypes` gives them as typed, for lists and counts.
- **Bonuses** turn bold by themselves: `+1 Karte`, `+ 2 Aktionen`, `+1 Achat`, `+1 カードを引く`. Labels such as `Spielvorbereitung:` and
  `Überzahlen:` stay plain, as on the printed German cards.
- A `+` with a space after it, as German cards print it, stays on the line of its number.
- Not translated: wording suggestions, the types the check asks for, and the text made for linked cards.
- Czech's `Vítězné body` can't be typed, as a space starts the next type; it can be read from a card file.

## Card colors

**Card color** has three modes (`src/editor/cardcolors.ts`, tested; the controls are in `src/app/colormenu.ts`):

- *Auto*: by the types. Nothing else is shown.
- *Single color*: *Color*. Landscapes and pile markers have only this one, player mats none.
- *Split color*: *Top color* and *Bottom color*. Night can't be one of them, as it never shares the banners: *Dark* below does that.

Each color is a button with a menu: *Type color…* (the set's custom types; one without a color gets a new one, and *Create a type color rule…* asks for any type), *Unique color…* (the set's other
colors, or a new one, which stays in the set) and *Dominion type color…*. *Edit …* under them opens the [color tuner](#own-colors), which also has the title and text color.

**Text area background** is there while the mode isn't *Auto*, on portrait and landscape cards: *Auto*, *Dark* (Night's box: `night`, or on landscapes
`boxColor: "night"`) or *Custom* (Night's box in *Background color*, `boxColor`). Automatic text is black or white by that color. *Text area blend* is how two colors
share an automatic box.

The document can say more than these controls: older cards have a second color alone, Night as a color, `night: false` (shown as *Light*, only on them), and
`titleInk`. They are shown as what they come to, and written down that way when something is changed (`settle`), so nothing else changes its look.

**Text color** belongs to a paragraph, large value or dividing line (`TextElement.ink`). A paragraph made from another one has its color. Older cards have
one for the whole text (`textInk`), which goes to every paragraph once one is changed (`setInk`).

## Set icons

*Set icon* is *None*, *Custom icon* or *Dominion icon*, and a second menu below has the icons of that kind (`iconControls` in `controls.ts`). The set's own icon,
in the properties of the set, works the same.

## Own colors

*Type color…* and *Unique color…* make a color for the set. It starts with the banner color the card has, on Action's neutral texture, and
the right pane becomes the **color tuner** while the card shows the result.

- **Values**: the banner color, with swatches; everything else follows it. Under *Fine tuning*: which real color's texture, and how strong; the
  text box's edges, middle and edge width; metal and wood. *Title color* and *Text color* are black or white. While a landscape is open: texture strength, text box, metal and lettering.
  The text box of landscapes is a value of its own (`wide`), so one color can serve both shapes. What is set by hand stays when the banner color changes; ↺ makes it follow again.
- Colors are picked with the browser's picker (which has an eyedropper) or typed as `#rrggbb`.
- **Now / Before** compares with the color as it was when the tuner opened. Ctrl+Z and Ctrl+Y step through the
  changes to the color. *Cancel* puts everything back; a new color is then not made.
- Choosing or editing a part of the card closes the tuner and keeps the color, as opening another card does; the
  pane and undo are the card's again.
- *Edit …* under the colors opens the tuner again. A change shows on every card of the set with that color.
- Deleting a color can be undone from the message. Without it, its cards show their automatic color.
- Colors go along when a card is moved to another set (one that is there already is used as it is there), and
  are kept in the set file.

## Landscape colors

A landscape has its type's color until another is chosen: another landscape type's, one of the portrait
colors, or a custom one. It changes only the color: type and layout stay.

## Linked cards

Cards that belong together (`CardRecord.link`): an Heirloom, a Traveller line, a split pile, a landscape that a card brings. *Linked cards* in the
right pane opens the others and has the menu to link and unlink.

- **Making one**: *Heirloom* puts its name on the banner (or uses the one there) and makes the Treasure - Heirloom card;
  *Study* does the same with the purple banner, adds the type Learning, and makes the Study;
  *Next Traveller* adds the exchange text and the type, and makes a Traveller that costs $1 more, with the `*` and the last line
  "(This is not in the Supply.)"; none of these three on landscapes, nor the next two.
  *Ally* adds the type Liaison and +1 Favor, *Prophecy* the type Omen and its first line, +1 Sun; *Artifact* and *State* add "Take the …" or "Take …".
  What the card has already stays as it is. *Other card of a
  split pile* makes one with the same types; *Other side of this card* makes the one on its [back](#print).
- They stand together in the set, with a bar beside them, and move together, to other sets too. Dragging one next to
  its partners changes the order within the group; nothing lands in between. Deleting one leaves the others.
- Several Liaisons can be linked with one Ally, and several Omens with one Prophecy: they don't count as a split pile (`apart` in `sheet.ts`).

### Randomizers of split piles

*Randomizer of the split pile*, in the menu of *Linked cards*, makes a card with the blue back that stands for the whole pile (`src/library/randomizer.ts`). It is a card of the set like others (`EditorDoc.randomizer`), linked with
its pile, so it is edited, shared and saved like them; copies, statistics, checks and what counts as a split pile leave it out. It starts with:

- **Name**: the special type that all cards of the pile share, in the plural (*Augurs*), if no other card of the set has it; otherwise the names, *Encampment/Plunder*.
- **Types and cost** of the top card, but only Victory and the shared type if every card is a Victory card, as on Castles; a pile that is shuffled, as Knights, has the cost that most of its cards have.
- **Text** after the real ones: how many copies of which cards, in which order; Castles and Knights have wordings of their own.
- **Art** of the top card.

The pane has a section for it. *Write from pile* does the first three again, after the pile has changed; a note names cards that the text leaves out. *Collage* (`src/app/collage.ts`) makes one picture of the art
of all cards, each as it sits on its card: two or three side by side, four in a square, more in rows, with the blue bands of the Allies Randomizers between them, and credits all artists. It doesn't change with the cards'
art afterwards. *Top card's art* goes back. The back can also be the usual one, or a picture.

## Checks

The *Check* section of the right pane:

- **Wording**: suggestions to word the text as current cards do ("graveyard" → "trash", "+2 card" → "+2 Cards",
  a missing period). Nothing changes until *Change* or *Change all* is pressed; × stops a suggestion for that card
  (`EditorDoc.ignore`). A rule may only exist if it finds nothing on any real card; a test checks all of them.
- **The card**: missing parts (a landscape needs a cost only as an Event or Project), text that doesn't fit, art too small to be sharp (under 200 dots per inch at the size of a real card), and questions about
  what the text asks for: a type (`TYPE_WORDS` in `check.ts`: Liaison for +1 Favor, Fate for Boons, Omen for a Sun and so on), a `+` on the cost for
  Overpay, a `*` for "This is not in the Supply" and for texts about the card's own cost or buying it ("You can't buy this if…"); and about the order of types (Action or Treasure first) and of the bonuses at the top (Cards, Actions, Buys, coins); and about a dividing line above what is only a reminder in parentheses, a bonus, or "At the start of your next turn"; and about a `?` in the corners of a Treasure whose coins vary when it is played ("+$1 per…", "If…"); and about options or cases that stand on lines of their own, or are strung together, without being a list (`wantsList`). × stops a question for that card. As with wording, a question may not come up on any real card (tested).
- *Check all cards* (Set menu, or the pane beside the Gallery) lists what it finds in the whole set, and titles used twice. The list
  follows changes until another set is checked.

## Rules

A text about the open card: hints and clarifications that aren't printed on it (what players call its FAQ). One text for each card
(`EditorDoc.rules`), usually a bulleted list. It takes bold, italic, bullets, and the built-in and own symbols. Undo, versions, copies and
files have it like everything else of the card; it never changes the picture.

Below it is a second text, **The whole set** (`SetRecord.rules`): what players have to know that isn't about one card, such as a mechanic of the set's own or its setup.
It is the same whichever card is open, and works the same. The toolbar and menus act on the text that was used last. It isn't there while a real card is shown.

- It is stored as text, a line for each line with the [markup of the card files](card-files.md#text) and symbols by their ids (`src/library/ruletext.ts`), at most 30,000 characters.
- Undo steps of the set's text are its own, for as long as the page is open, and used while it has the keyboard. A change from elsewhere ends them. Card versions don't have it.
- The text is a flat list of the same nodes as the card's text. `\n` ends a line, and a line that starts with `•` is a bullet (`src/editor/rules.ts`).
  Typing uses the functions of the card's text, so `$4`, `$4*`, `2 VP`, curly quotes and the bold of "+1 Card" work the same, with the same preferences.
- `- ` or `* ` at the start of a line makes a bullet; Enter goes on with the list, and ends it on an empty bullet; Backspace at the start removes the bullet.
- A click on a symbol with a number changes the number. Symbols are pictures (`pictureOf` in `src/app/ruleline.ts`, also for shared sets), a little wider where the mark of a cost reaches over the edge (`$10*`).
- The page (`src/app/rulespage.ts`) is a `contenteditable` element, for the browser's caret, selection and spelling check, but every change is prevented there and
  made in the nodes, which are then drawn again. Only what an input method composes is the browser's until it is finished. Firefox reports a moved caret late,
  so the caret is read from the page before anything is done with it.
- The text has a pale background in the dark theme too, because the symbols are made for it. The right pane is hidden to make room.
- While the text has the keyboard, the Edit and Insert menus act on it.

## Printing

*Print…* (Ctrl+P, the File and Card menus, and the Print view) prints the open card, the selected cards or the set, with the copies and backs of the [Print view](#print) or one of each.
A card that is the back of another is printed with that one. The [size of a card](generator.md#size-of-a-printed-card) is the same everywhere: 59 × 91 mm, black margin included (`src/app/faces.ts`).

- **At home** (`layOut` in `print.ts`): a PDF with nine cards to a sheet of A4, or eight lying on their side on Letter (`gridFor` in `sheet.ts`), 5 mm or more from the edge of the paper. Options: cut marks (on the
  fronts), and 1 mm of bleed around each card; with 2 mm, the cut marks on A4 would lie where printers can't print.
  - *Backs*: after each sheet, for two-sided printing; after all the fronts, to put the paper in again; or none.
  - Pages are always upright, for printers that flip on the long edge: a back is mirrored left to right, so it lies behind its own card. A card lying on its side has its top to the right on the front and to the
    left on the back; turned over like a page of a book, both sides are upright.
- **With a printing service** (`pictureFiles`): a ZIP, to unzip before uploading, with JPEGs (MakePlayingCards, Printer Studio and MeinSpiel all take them) of 65 × 97 mm (1536 × 2292 pixels, 600 dpi): the card and 3 mm of bleed. That is twice what MeinSpiel asks for, and fits the 1/8 inch of
  MakePlayingCards to a sixth of a millimeter. Folders `fronts` and `backs` have the same names, numbered in the order of the set, with the number of copies in the name; *A file for each copy* repeats them
  instead. If all backs are the same, there is one `back.jpg`. Landscapes lie on their side, as on a sheet.
- **Mats** are usually put on cardboard, so they never share a sheet with cards: they come after the cards, four to a sheet, and a set with both can print *Only cards* or *Only mats* (`setScopes` in `sides.ts`).
  Without a back, two-sided printing has a blank page behind them. For a service they are in the folder `mats`, 131 × 87 mm with bleed; the bleed is the picture mirrored at its edges, as mats have no black margin.
- **Pictures as backs** cover the whole card, cut to its shape, and are mirrored at the edges for the bleed.
- **Randomizers** (an option, off at first): one more card for each Kingdom pile (`kingdomPiles`), after the others, with the blue-bordered back of real randomizers whatever the backs of the set are. A Traveller line has one, with its first card. A split pile has [its own](#randomizers-of-split-piles),
  or one that is written for it as it is printed (`autoRandomizer`). A Randomizer in the set is printed only with this option, unless nothing else is chosen. Landscapes, Heirlooms, Rewards and other cards outside the Kingdom have none.
- *Help → Printing guide* (`showPrintGuide`) has the ways to print at home, mats on greyboard, sleeves, labels on blank cards, and shops that make this size.
  Sleeves and labels are the advice of the Fan Card Creation Guide ([server/skill/guide.txt](../server/skill/guide.txt)).

## Saving

- Everything is saved to the browser's IndexedDB (database `dcg`) 0.4 s after a change. A card belongs to
  one set. Tabs that show the same library follow each other. A set can also be kept [in the cloud](server.md).
- **Versions** are named copies of a card. Restoring one first keeps the current state as "Before …" if no
  version has it, because undo steps last only until the page is closed.
- **Undo** covers every change to a card, art included; the history shows when each was made. Each card keeps its own steps. **Only what was done in this window is a step**: what comes from other people, tabs or computers
  goes into the open card without one, and undo leaves it alone, also where it is about the same line. Outside the card there is [another way](#deleting-and-undoing). The empty card made when a set's last card goes is taken away again by
  that undo, unless something was put on it.
### Deleting and undoing

- Messages after deleting, duplicating, moving, sorting and opening cards offer *Undo*. Deleting a set asks first.
- **Recently deleted** (File menu) keeps deleted sets and cards for 30 days (`TRASH_DAYS`), with their versions and art, to restore or to delete for good. A set
  that was replaced from a file is there too. Cards go back to their set; when it is gone, to the open one, with the colors and icons they use. What has come back
  from a file meanwhile stays, and the restored one is put beside it.

### Sharing pictures

**Share…**, the blue button of the top bar, also in the File and Set menus and in *Your sets*, opens a window (`share.ts`) that copies pictures of the set, always all of its cards, to paste into a chat or a post:

- **Gallery images** (recommended): the cards side by side on black, 2 rows by 4 columns unless changed (up to 6 by 6; `localStorage` `dcg.gallery`). As many images as the set needs.
  Landscapes come after them, in images of their own with rows and columns exchanged, so all cards have one size; mats come last, apart too, as wide as a landscape. The layout is in `gallery.ts`; a full image has about 4 million pixels, to stay under Discord's 10 MB.
- **Card images**: each card by itself, as *Copy image* makes it.
- A web page can put only one picture on the clipboard: Chrome and Edge refuse several, and pages can't put files there, as Explorer does (`share.ts`). So the button copies one, moves on to the next, and says to paste in between; the arrows go back.
- Where there are accounts, **Link** comes first, for sets in the cloud ([sharing.md](sharing.md)), and gallery images aren't called recommended. *Export…* below leads to the Export window, with the whole set.

### Files

- **Set files** (`.dcgset`, JSON) hold a set with its cards, versions, links, art, own icons, own colors and symbols, colors of types, numbers of cards, backs and defaults. Chrome and Edge write back to
  the same file; other browsers download a new one. Opening a file whose set is already in the library asks
  whether to replace it or keep both. A card that was moved to another set since then stays there too.
- **Export** makes new files for handing out. The Export window (`export.ts`) asks *what*, the open or selected cards or the whole set, and as what:
  PNG, SVG or PDF to look at or print, a *single file* with everything inside (`.dcgcard`, `.dcgset`), or *editable files*, text with separate
  pictures (`.json`, `.zip`). [card-files.md](card-files.md) describes the last two. The format used last is offered first. The top bar's button, the menus and Ctrl+Shift+E all open it.
- **SVG and PDF** (`outlines.ts`) hold the text, dividing lines and numbers as outlines, over a JPEG of everything else; the fonts themselves aren't in the file. The card is drawn as
  always, on a canvas whose text calls are written down instead of painted, so both look alike. Letters the card fonts don't have (Japanese), and text that a symbol lies over,
  stay in the picture. A PDF has a card to a page, 59 × 91 mm with the black margin of a real card.
  *Save set to file* is separate: it keeps one `.dcgset` file up to date.
- Art and own icons are stored once per picture under a hash of its bytes (`EditorDoc.art.id`, `icon: "own:<hash>"`). Pictures that nothing uses
  are removed at startup after a day.
- The single card of the app's first version (`localStorage`) is moved into the library once; the old entry
  is left alone.

## Code

| File | Contents |
|---|---|
| `src/main.ts` | Ties it together: render loop, art, autosave, actions on cards, versions and sets, shortcuts |
| `src/editor/model.ts` | `EditorDoc` (every part is a list of characters and symbols), auto bold, conversion to `CardDoc` |
| `src/editor/languages.ts` | Type names and bonus words in other languages; tested |
| `src/editor/edit.ts` | Editing operations and typing rules per kind of field; pure, tested |
| `src/editor/stops.ts` | Caret positions from `RenderInfo`, including rotated text |
| `src/editor/editor.ts` | Pointer, keyboard, selection, outlines, undo steps, symbol strip |
| `src/editor/history.ts` | The undo steps: each a state of the card, with what came from elsewhere since then put on top; pure, tested |
| `src/editor/changes.ts` | What differs between two states of a card, as small changes to make to another state of it; pure, tested |
| `src/editor/snap.ts` | What a dragged part snaps to; pure, tested |
| `src/editor/wording.ts` | Wording suggestions; pure, tested on all real cards |
| `src/editor/prefs.ts`, `src/app/preferences.ts` | The preferences and the characters for symbols; the Preferences window |
| `src/editor/shortcuts.ts` | What typing "Overpay" or the type Shadow adds; pure, tested |
| `src/editor/cardwords.ts` | Words that go with a type or a mark on the cost, for additions and checks |
| `src/library/` | `library.ts` sets, cards, links, versions, art, folders, what was deleted; `realcards.ts` real cards as documents; `partners.ts` what a linked card starts with; `check.ts` the card check; `sheet.ts` print layout and copies; `stats.ts` costs, counts and sorting; `db.ts` storage; `setfile.ts` single files; `cardfile.ts`, `cardtext.ts` editable files; `oldcards.ts` cards of shardofhonor's generator; `clean.ts` checks documents from outside; tested |
| `src/app/panes.ts` | Which panes are shown |
| `src/app/splitter.ts` | Resizing the panes |
| `src/app/inspector.ts` | What the right pane shows, as data |
| `src/app/controls.ts` | Draws those controls and updates them in place |
| `src/app/overview.ts` | The views of the set: which is on show, and the pictures, selection and dragging of the cards |
| `src/app/places.ts` | [Back and forward](#back-and-forward); tested |
| `src/app/views.ts` | The strip above the middle that switches between the views |
| `src/app/rulespage.ts`, `src/editor/rules.ts` | The Rules view; what typing does to a card's rules |
| `src/app/setlist.ts` | The windows *Your sets* and *Recently deleted* |
| `src/app/account.ts`, `src/cloud/` | The account and [syncing](server.md) |
| `src/usage/` | [Usage statistics](telemetry.md): what is counted (`catalog.ts`), and the only code that sends it (`count.ts`) |
| `src/app/setpage.ts` | The Resources and Print views |
| `src/app/setpane.ts` | The right pane beside the views of the set, as data |
| `src/app/menus.ts`, `help.ts` | The File, Edit, Insert, Help and right-click menus as data, the help page and the export guide |
| `src/app/start.ts` | The Getting started window |
| `src/app/tuner.ts` | The color tuner: the color being changed, its undo steps, its controls as data |
| `src/app/palette.ts` | Quick search: ranking and the dialog |
| `src/app/export.ts` | The Export window |
| `src/app/images.ts`, `sides.ts` | Saving cards as PNG, SVG or PDF; what is printed on which side, and saving the sheets. Used by the editor and the [page of a shared set](sharing.md) |
| `src/app/share.ts`, `gallery.ts` | The Share window; how cards are laid out in a gallery, tested |
| `src/app/outlines.ts` | Text as outlines, and the SVG writer |
| `src/app/oldcards.ts` | Importing from shardofhonor's generator: its dialog, loading linked pictures, the list of what is missing |
| `src/app/print.ts`, `faces.ts`, `pdf.ts` | The Print window, sheets and pictures for services; whole sides of cards; the PDF writer |
| `src/app/zip.ts`, `encoder.ts` | ZIP files, and PNG and JPEG encoding in workers |
| `src/app/icons.ts` | Turns a picture into a set icon or symbol |
| `src/app/` (others) | Left pane, zoom, files on disk, menus, dialogs and messages |

- The editor never lays out text itself: it renders the card, then reads from `RenderInfo` where every
  character went.
- A change from outside the editor goes through `editor.change(label, edit, merge)`, which makes it one undo
  step with that label. Changes with the same `merge` key in quick succession (a drag) are one step.
- What somebody else changed goes through `editor.outside(before, after)`. It is taken over property by property, a line or paragraph as a whole; the caret stays at its letters, and what was changed here meanwhile stays.
- The Gallery draws the cards that are in view, one at a time, apart from the open card (`paint()` in `main.ts`), and
  again only when their document changes, or what the set decides about it (`lookOf`).
- A new property: add an optional field to `EditorDoc`, keep it in `clean.ts` and `cardfile.ts`, use it in `toCardDoc()`, and
  describe its control in `inspector.ts`.

## What comes next

Every planned step is built; new wishes are in the [backlog](backlog.md). Sharing is by file or [by link](sharing.md). [Accounts and the cloud](server.md) are open; collaboration is a [proposal](accounts-and-sharing.md). Decided against: a test hand.

## Known gaps

- Phones: the card shows, with a note that the app is for computers, but touch editing isn't supported.
- Type-line spacing and landscape title lettering have no controls (`EditorDoc.titleStyle` is
  only filled for real cards).
- Long illustrator names are not condensed the way printed ones are.
