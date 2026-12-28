# Comparison and developer tools

Only in the dev server (`npm run dev`, port 5180; `.claude/launch.json` calls it "dev"). They need the
scans in `research/ref`, the randomizer project, and `research/out/extract/reg.json` (scan alignment,
from `tools/extract/register.py`).

The endpoints are in [vite.config.ts](../vite.config.ts): `/dev/cards.json`, `/dev/scans.json`,
`/dev/card?name=` (saved cards in `research/cards`), `/dev/dash?file=` and `/dev/save?name=` (pictures).

## Dashboard: `/dashboard.html`

Every second-edition card beside its scan, worst first, with the scan's own art as the card's art.

- **Check all cards** scores everything (about 1.5 minutes for all 783); **Check shown** only what the
  filters show. Prefer the latter after a small change.
- **Match text to scans** reads line breaks, sizes and landscape titles off the scans shown, and keeps a
  result only where the card then matches better.
- Click a card for wipe, side by side, flicker (hold Space) or difference, to mark it correct or wrong,
  or to open it in the editor.

Scores ([score.ts](../src/dev/score.ts)):

| Score | Meaning | Median of all cards |
|---|---|---|
| text, title, types | Share of the ink with none within 3 px in the other picture, 0–100 | 22, 7, 13 |
| frame | Mean color distance of the frame, 0–255 | 1.8 |

High text scores are **not** defects by themselves: they are mostly text that we center and the print
does not.

### From the console: `__dash`

`items`, `results`, `checkMany(list)`, `check(item)`, `pair(item)` (both canvases), `fitMany(list)`,
`fitTitles(list)`. For example, to re-read and re-check one set:

```js
const list = __dash.items.filter((i) => i.rec.set === "empires");
await __dash.fitMany(list); await __dash.checkMany(list);
```

Changing symbol sizes shifts lines, so re-read the saved fits of cards with symbols afterwards.

## The editor beside a scan: `/?ref=Fortune`

Loads a real card and compares it with its scan (wipe, blend or difference). "Save this version" keeps
your corrected text and layout in `research/cards/<Name>.json`, which the dashboard then uses.

In the console, `__dcg`: `ref(name)`, `mode("wipe" | "blend" | "difference" | "off", amount)`,
`sheet(names, file, scale)` (ours beside the scans, saved to `research/out/renders`), `renderNow()`,
`doc()`.

## Example library

`await __dcg.seed()` in the console of the dev server replaces everything in that browser's library with example folders, sets and cards, and
reloads. It covers what a set or card can store: folders, own icon and colors, colors of types, own symbols, numbers of cards, backs, a double-sided card, defaults, links, versions, landscapes, full art, pile markers, mats, cards with problems, text
that SVG and PDF treat differently, and deleted things. What is added to sets or cards later gets an example there (`seed.ts`). It is not in the published app.

## Code (`src/dev/`)

| File | Contents |
|---|---|
| `cards.ts` | Card data → `EditorDoc`, scan alignment, saved fits, per-card exceptions |
| `dashboard.ts` | The dashboard |
| `compare.ts` | `?ref=` and `__dcg` |
| `seed.ts` | The example library |
| `score.ts` | Scores |
| `fit.ts`, `titles.ts` | Reading the text layout and landscape titles off a scan |
| `symbols.ts` | Measuring symbols with the same detector on both pictures |

## Python helper

`python tools/grid.py in out x0 y0 x1 y1 step [scale]` crops an image and draws a coordinate grid on it,
for reading positions by eye.
