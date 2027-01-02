# Card and set files

| Export | One or several cards | A set |
|---|---|---|
| Editable files | `.json`, or a `.zip` of JSON files and pictures | `.zip` of the same, with a `set.json` |
| Single file | `.dcgcard` | `.dcgset` |

- **Editable files** are for editing outside the app and for Git: one text file per card, pictures as ordinary files.
  Everything about a card is in it, sizes and places set by hand too, but not its saved versions.
- **Single file**: one JSON file with everything as the app stores it, pictures (base64) and saved versions too.
  It isn't meant to be read. A `.dcgcard` holds only the icons, colors and symbols its cards use.
- *Open set or card file* (Ctrl+O), or dropping files on the window, reads them all. Cards go into the open set.
  Several set files, or ZIPs of sets, open one after the other; with sets among them, loose cards are left out.
  Unzipped files must be chosen or dropped together: the JSON with its pictures, a set with its `set.json`.
- What is in the library already (by `id`) can be replaced or kept beside the new one. Replacing a card is one undo
  step; a replaced set can be brought back from the message. Saved versions stay.
- A picture that didn't come along is named in a message. A replaced card keeps the one it had.
- **A set whose pictures aren't all in this browser** (it came [from the cloud without them](server.md#the-cloud-view-and-pictures)) is saved all the same. Its file keeps the references, so that the pictures
  show again wherever they are: in a single file by their sum, in editable files by the name of a file that isn't there. A file that has pictures the library's set lacks can also only add those.

## A card as text

```json
{
  "format": "dominion-card",
  "v": 1,
  "id": "6f0c…",
  "title": "Pixie Market",
  "types": "Action - Learning",
  "cost": "{coin:4}",
  "text": [
    "**+1 Action**",
    "Discard a card. If it’s a Treasure, {book}.",
    "---",
    { "text": "Trash this.", "above": 12 }
  ],
  "scroll": "Study: Bargaining",
  "icon": "arcana",
  "art": { "file": "pixie-market.jpg", "zoom": 1.2 },
  "illustration": "Illustration: Someone"
}
```

## Fields

Only `format` and `v` are required. What is automatic is left out, and unknown fields are ignored.

| Field | |
|---|---|
| `id` | Tells the app that it has the card already. Leave it out for a new card; of two files with one id, the second is a new card |
| `title`, `types`, `illustration`, `copyright` | Text; types are separated by " - " |
| `cost` | Symbols, or a number for coins |
| `corners` | The Treasure values by hand: one text for both, or `{ left, right }`; `false` = none |
| `levelSymbols` | `false`: several symbols of a cost stand as printed, a debt a little higher than the coin. Without it, or `true`, they stand level |
| `text` | A list of paragraphs, large values and dividing lines (`---`). One with settings is `{ text, above, below, size, small, ink }`; `ink` is its color, `black` or `white`; `small` keeps lone symbols from being large |
| `rules` | Rules about the card, not printed on it: a list of lines, or one text with line breaks. A line that starts with `- ` is a bullet (`\- ` isn't). Markup as in `text` |
| `scroll` | Text of the Heirloom or Study banner; `{ text, show }` when chosen by hand: `heirloom`, `study`, `none` |
| `travellerArrow` | The arrow, by hand |
| `icon` | A built-in icon's key (`SET_ICONS`), or `{ file, name }` |
| `art` | `file`; `zoom`, and `x`, `y`: the point of the picture in the middle of the window, 0 to 1 |
| `shape`, `plate` | `portrait`, `landscape`, `full-art`, `pile-marker` or `mat`; the frame of a landscape without a type of its own |
| `color1`, `color2`, `boxStyle` | Colors by hand; an own color is written out with its name and values (`ColorLook`) |
| `boxColor` | Color of the text box by hand, solid like Night's: `night`, or as in `color1` |
| `blackBox` | `true` or `false`: Night's black text box, by hand |
| `titleInk`, `textInk` | `black` or `white` lettering, by hand: title and types, rules text (on landscapes also the credits and a built-in set icon). The app now has them in colors and paragraphs (`ink`) and only keeps these |
| `textShadow`, `textPlace` | Full art: `true` for a shadow behind the text in the opposite color; where the text stands: `top`, `middle` or `bottom` |
| `outline` | Mats: the color of the outline, `#rrggbb` |
| `randomizer` | `true` on the [Randomizer of a split pile](editor.md#randomizers-of-split-piles); its pile is what it is linked with |
| `textSize`, `layout` | Sizes and places by hand, as in `EditorDoc` |
| `symbols` | The user's own symbols, by the name the texts have for them: `{ "pearl": { file, name, holdsNumber, size } }` |
| `typeColors` | Colors the set gives the card's types: a built-in color's name, or an own one written out. Not in a set's cards, as `set.json` has them |
| `copies` | How many there are, by hand |
| `back` | What is on the back, if not the set's: `"dominion"` (the usual back), `"self"` (this card again), `"set"` (the set's, on a Shadow card), `{ file }`, or `{ card }` with the `id` of another card (in a set, `doubleSided` says so) |
| `shadowBack` | The back of a Shadow card, where changed: `{ text, zoom, x, y }`, the banner and how the art sits there |
| `printing`, `titleStyle`, `ignoreHints` | Rarely there: a real card's sizes, suggestions that were turned off |

## Text

The [markup of the card data](generator.md#text-markup), with these additions:

| | |
|---|---|
| `+1 Card` | Bold by itself, as in the editor, with or without `**`; `{plain}+1 Card{/plain}` isn't |
| `{coin:5}`, `+{coin:2}`, `3{vp}` | Written this way; `{cost:5}`, `{coin:+2}` and `{vp:3}` are read too |
| `{coin:4*}`, `{coin:4+}` | A marked cost, as in `cost` |
| `{vp:in 3}` | A number inside a symbol that is printed without one; also `{potion:in 2}`, `{sun:in 1}`, `{book:in 1}` |
| `> text` | A list, aligned left. Its lines are separated by `{br}` |
| `\*` `\{` `\'` | The character itself. In JSON the backslash is written twice. Straight quotes otherwise become curly |
| `{coin:5 dx=4 dy=-2}` | A symbol moved by hand |
| `{symbol:pearl 3}`, `{symbol:leaf}` | A symbol of the user's own, with or without a number. Its name is a key of `symbols` |

## A set as text

```json
{
  "format": "dominion-set",
  "v": 1,
  "id": "0b7d…",
  "name": "Fairies",
  "cards": ["pixie-market.json", "study-of-moths.json", "moon.json"],
  "linked": [["pixie-market.json", "study-of-moths.json"]],
  "newCards": { "icon": { "file": "wings.icon.png", "name": "Wings" }, "copyright": "© 2026" },
  "icons": [{ "file": "wings.icon.png", "name": "Wings" }],
  "colors": [{ "name": "Moss", "texture": "action", "banner": "#6b9a6b" }]
}
```

`cards` is the order; files in the folder that it doesn't name come last. `linked` lists cards that belong
together. `newCards` is what new cards start with: `icon`, `illustration`, `copyright`, `levelSymbols`. Each card file
holds its own icon, colors and symbols, so it also works alone; a card's color is matched with the set's by name and values.

Also there when the set has them: `rules` (the rules of the whole set, a list of lines like a card's; `{symbol:name}` is a symbol of `symbols`, by its name in small letters, with `-2` behind the second of a name), `typeColors` (type → color), `symbols` (a list of `{ file, name, holdsNumber, size }`), `counts` (`standard`, `victory`, `landscape`:
the usual numbers of cards; `types`: the number for a type of the set's own, `{ "Dream": 6 }`), `backs` (`portrait`, `landscape`, each `{ file }`) and `doubleSided` (pairs of files: a card, and the one on its back).

## Cards from shardofhonor's generator

*File → Import from shardofhonor's generator…* tells how to get the file; opening or dropping it works like any card file. It is the
export of that page's Favorites (`dominion-card-generator-favorites.json`): a JSON list of page addresses (`?title=…&description=…`),
one per card, with every field in them. `src/library/oldcards.ts` reads it, by what the page's `main.js` does with the fields.
The cards go into the open set, and always as new ones, since they have no id.

- **Text**: `$ @ ^ % # ° &` at the start of a word are symbols (`#`, the German VP token, becomes a VP); `-` alone is a dividing line; `[i]` makes the
  paragraph italic. Every line is a paragraph; empty lines are dropped, since paragraphs have their own spacing here. What was bold there
  stays bold, the card's own bold keywords too.
- **Colors**: `color0` is the lower color and `color1` (0 = the same) the upper one, the reverse of ours. Colors that the types give anyway stay
  automatic. Custom colors (`c0.0`…) are factors on a neutral card; they become own colors of the set, by their banner color. The accent
  colors and the position of the split are dropped.
- **Corners**: `preview`. A Treasure without it has empty corners, as it had there.
- **Pictures** are links. Each is loaded straight from its site, which must allow it (CORS); no proxy is used. Art keeps its position and zoom.
  A page lists the pictures that couldn't be loaded, with their links, and the ones that were files on the user's computer
  (`[local image]`), which are not in the file.
- **Not drawn here**: custom symbols (`§` stays in the text), and an Heirloom's banner on a landscape (its text becomes a paragraph). Double cards
  are left out, and listed. Base cards become full art; pile markers and mats keep their shape.

## Code

`src/library/cardtext.ts` turns text into content and back. `cardfile.ts` does the editable files, finds the pictures, and
puts cards into the library; `setfile.ts` does the single files. Both kinds of set become a `ReadSet` for `importSet`,
both kinds of card a `ReadCard` for `takeIn`. The tests take every real card and every setting through a file and
back, and require the same card. **Files that exist must stay readable**: add optional fields, and raise `v` only for a change
that older apps would get wrong. A new `EditorDoc` field also belongs here.
