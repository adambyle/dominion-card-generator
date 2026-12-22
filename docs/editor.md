# The editor (prototype)

**Nothing here is final.** The user will pick the editor up again; treat this page as a description of
what exists, not a specification. What is settled is the direction: the card fills the window and is
edited in place, with as little around it as possible. No side panel, no menus, no zoom.

## What it does now

- **Parts**: hovering outlines each editable part; clicking puts a caret in it. Title, type line, cost,
  Treasure corner values, credits, Heirloom scroll, art, and the text box.
- **Text box**: a stack of *elements*: paragraphs, big values and dividing lines (type `---`). Click an
  element's outline to select it, then drag to reorder, drag its top or bottom edge to change the
  spacing, or delete it.
- **Typing**: `$` makes a coin and `VP` a shield; quotes curl; `(c)` becomes ©; "+1 Card" and similar
  turn bold; in the type line a space or `-` starts the next type; `*` and `+` mark a cost.
- **Toolbar** under the active part:
  - text: symbols, B, I, List, A− / A+ / Auto size, To large / small text
  - type line: set icon, and on portrait cards the two colors and the box style
  - selected element: move, reset margins, delete
  - art: link, upload, remove
- **Keys**: Ctrl+Z / Ctrl+Y, Ctrl+B / Ctrl+I, Ctrl+A, copy / cut / paste, Enter (new paragraph),
  Shift+Enter (new line), Alt+↑ / ↓ (move the selected element), Del, Esc.
- **Corner buttons**: replace art (or drop an image anywhere), download as PNG, reset.
- The card is kept in the browser's `localStorage` (art up to about 4.5 MB).

## Code (`src/editor/`)

| File | Contents |
|---|---|
| `model.ts` | `EditorDoc` (every part is a list of characters and symbols), auto bold, conversion to `CardDoc` |
| `edit.ts` | Editing operations and typing rules per kind of field; pure, tested |
| `stops.ts` | Caret positions from `RenderInfo`, including rotated text |
| `editor.ts` | Pointer, keyboard, selection, outlines, toolbar |

The editor never lays out text itself: it renders the card, then reads from `RenderInfo` where every
character went.

## Known gaps

- Art can't be moved or zoomed. The portrait renderer supports it (`CardDoc.art`); the landscape one does
  not yet, and the editor has no control for it.
- No way to save several cards, export or share one, or undo a reset.
- No control for the title's size, the type line's spacing, or a landscape title's lettering
  (`EditorDoc.titleStyle` is only filled for real cards).
- No warning when text no longer fits even at the smallest size.
- Colors are the ten built-in ones; there are no custom colors, set icons or symbols.
- Editing the landscape ribbon and landscape titles has not been checked since their lettering was
  reworked.
- Long illustrator names are not condensed the way printed ones are.
