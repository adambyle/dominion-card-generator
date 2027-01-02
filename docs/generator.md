# How the generator works

TypeScript and Vite, no UI framework. `npm run dev` serves the repo root on port 5180.

```
EditorDoc  ──toCardDoc()──►  CardDoc  ──►  drawDoc (by shape)  ──►  canvas
 (editor)                   (renderer)                 │
                                                       └──►  RenderInfo  ──►  editor (caret, outlines)
```

The renderer draws straight onto a 1260 × 2016 (or 2016 × 1260; mats 2952 × 1912) canvas, so the screen, the downloaded
PNG and the comparison with scans are the same picture.

## Folders

| Folder | Contents |
|---|---|
| `src/main.ts` | Starts the app and ties it together: render loop, art, saving, actions |
| `src/app/` | Panes, menus, zoom, files ([editor.md](editor.md)) |
| `src/library/` | Sets, cards, versions and art in the browser, and set files ([editor.md](editor.md)) |
| `src/editor/` | The document model and the on-card editor ([editor.md](editor.md)) |
| `src/render/` | Drawing a card |
| `src/text/` | Text markup, layout and painting |
| `src/assets/` | Loading plates, icons, symbols and fonts |
| `src/dev/` | Comparison tools, only in the dev server ([dev-tools.md](dev-tools.md)) |
| `assets/` | Finished images ([asset-pipeline.md](asset-pipeline.md)) |

## Rendering (`src/render/`)

- `card.ts`: portrait cards. Art → frame → overlays and icon → title, corner values, cost, type line,
  text, credits. `DEFAULT_LAYOUT` holds the positions; `CardDoc.layout` changes single parts.
- `bitmap.ts`: composed pixels as a drawable image. Goes through a canvas because Safari ignores the opacity of
  bitmaps made with `premultiplyAlpha: "none"`; don't use that option.
- `scale.ts`: draws pictures much smaller than they are, by halving them first. A picture that casts a shadow is drawn whole, never a part of it: an export from an iPhone had the shadows
  of coins and VP cut off at the picture's rectangle, and those of debt, which is drawn whole, were not.
- `recolor.ts`: a real color's plate in one of the user's own colors.
- `plates.ts`: the blank frame for a color scheme. One color is a finished plate; two colors mix two
  plates ([colors.md](colors.md)). Works on plain pixel arrays; `card.ts` caches the result.
- `landscape.ts`: landscape cards, one finished plate per type, or one recolored (`tint`). Used when the type line has a landscape
  type, or when the editor forces the shape; `CardDoc.landscape` overrides positions.
- `shapes.ts`: the five shapes (`portrait`, `landscape`, `full-art`, `pile-marker`, `mat`), the pixels of each, and how each lies: `Side` (what a set's backs are for) and `Cut` (a `Side`, or a mat).
- `formats.ts`: full art, pile markers and mats ([measurements](card-formatting.md#full-art)). They use the parts of `card.ts` where they are alike. A marker or an untitled mat has no text or cost, so those parts of `RenderInfo` are optional.
  `drawDoc` in `src/editor/draw.ts` picks the renderer for the editor, the shared page and the MCP server's pictures.
- `tweak.ts`: the user's own size, place and width of a part (`Tweak`), its own text box, and where the art
  lies (`ArtPlacement`: zoom, and which point of the picture is in the middle of the window). Both card
  shapes use it. Without them a card is drawn exactly by the templates.
- Symbols of the user's own (`own:<picture id>`, `OwnSym` in `markup.ts`) are drawn like coins, at a coin's height times the size the set gives them (`CardDoc.symbolSizes`),
  with a number in them if they have one, black or white by what is under it. They have a coin's [shadow](card-formatting.md#symbols-in-the-text). Without its picture a symbol is a grey box.
- `cost.ts`: rows of coins, debt, Potions and VP, for costs and corner values. As printed, or level (`CardDoc.level`, which `toCardDoc` sets unless the user or a real printing says otherwise); a piece can
  have a move of its own (`ValuePiece.dx`, `dy`).
- `sets.ts`: what differs per set. Only used to reproduce real cards (`CardDoc.printing`).
- `info.ts`: `RenderInfo` (where each part and each character went, and the size in effect next to the automatic one), and `drawLine` / `lineWidth` for
  Trajan lines. They draw around apostrophes in pieces, because the browser kerns them too tightly.
- `scale.ts`: draws pictures that are shrunk a lot (symbols, icons, large art) by halving them first. Leaving
  that to the browser gave jagged coins once a page had several canvases.
- `resample.ts`: bicubic upsampling of the small tint fields.

## Text (`src/text/`)

- `markup.ts`: markup → blocks. `layout.ts`: blocks → placed text, symbols and lines; pure, and tested
  with a fake measurer. `paint.ts`: onto the canvas.
- Lines break at spaces, but never inside a bold bonus ("+2 Actions", "+1 (+3) Cards"): `words` makes it one word. Plain ones
  ("+1 Card token") can break, and `{br}` always does.
- Fitting: tighten the gaps, then shrink the text, unless the document fixes its size.
- A block can have its own size factor `k` (for a dividing line: its length).
- Everything adjustable is in `TextBoxStyle`. Defaults → set style → `CardDoc.textStyle` (which also wins over
  a set's size steps, see `withCardText`).

### Text markup

The same as in the randomizer's card data:

| Markup | Result |
|---|---|
| `**bold**`, `*italic*` | |
| new line | new paragraph |
| `---` alone on a line | dividing line |
| `{br}` | line break inside a paragraph |
| `> text` | list line, aligned left |
| `{coin:+2}`, `{cost:5}`, `{cost:4*}` | coin, with an optional sign and number; a `*` or `+` at its end is drawn small, as in costs (`placeMarked` in `paint.ts`) |
| `{debt:4}`, `{vp:1}`, `{potion}`, `{sun:+}`, `{book}` | other symbols |
| `{card:Name}` | a card name (plain text) |

A line with only `{cost:N}` or `{vp:N}` becomes a big value. A line that is all bold, or a lone "+coin",
is a vanilla line. In the editor users don't type markup; it is how real cards are loaded.

## What can be drawn

All ten portrait colors and every pair of them; the twelve landscape types; coin, debt, Potion, VP,
Sun and Book; every cost arrangement; Treasure corner values; Heirloom or Study banner; Traveller arrow (when the types
include Traveller, or `CardDoc.arrow`); lists; all set icons.

Also full art in every color, pile markers in any color, and mats.

**Not drawn, on purpose**: double cards.

**Small known differences from print**: Sacrifice's aligned second column (the user said not now), Gold
Mine's larger debt number, and brightness differences between print runs.

## Size of a printed card

A card is 59 × 91 mm. The drawing, 1260 × 2016 pixels, is at 600 dpi: 53.3 × 85.3 mm, without the black margin of 2.8 mm on all sides that a real card has. The editor and exported pictures show the drawing;
printing, the PDF export and the views of both sides show the whole card (`CARD_MM` and `DPMM` in `sheet.ts`, `face` in `src/app/faces.ts`). Measured on a scan of a real card, the content of a printed front is
within 0.4 mm of it at every edge.

A mat is 125 × 81 mm (`MAT_MM`), and its drawing is all of it: there is no margin.

## Building

`npm run build` writes a self-contained site to `dist/` (git-ignored, since it includes the fonts): the
bundle in `app/`, the card images in `assets/` and the six fonts the app loads in `fonts/`. It fails if a
font is missing. It expects to be served from the root of a domain. `npm run preview` serves it on port
5181 ("built" in `.claude/launch.json`). The developer tools are left out.

## Checks

```powershell
npm test
```

```powershell
npm run typecheck
```

After a change to layout or drawing, also re-check the affected cards on the
[dashboard](dev-tools.md).
