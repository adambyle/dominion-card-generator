# Comparison and developer tools

Only in the dev server (`npm run dev`, port 5180; `.claude/launch.json` calls it "dev"). All but [rewording the app](#rewording-the-app-npm-run-text) need the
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

## Rewording the app: `npm run text`

http://localhost:5182/text.html is for the user, who rewrites the prose there. It goes through every view, menu, window and page of the app, also those that need
an account. A click on a text opens it and its tooltip; Enter, or a click elsewhere, saves them into the source file. Gray blocks are values that the code fills in.
The lists at the bottom have all text, also what no view shows: messages, emails, what agents read, and these pages. The guide, the rules and the rulings
in `server/skill/` are left out, as other people wrote them. Nothing is asked about code there; that is for afterwards:

`npm run text:review` prints each reworded text, and what may have to follow: other places with the old words, values that were left out, tests, and code that compares
with a text or uses it as a key (names of undo steps are keys in `src/usage/names.ts`). Whoever commits the rewording (Claude) goes through that list, also looks at the other
cases of a text (one card or several), runs `npm run typecheck` and `npm test`, and only then commits to the branch. `master` goes live with a push.

The app's code knows nothing of it: the TypeScript is parsed, each string gets a number, and what is on the screen is found among them by its words. The same words in several places
change together, unless a text beside them tells which is meant. The server's code runs in memory with made-up people and emails, and nothing reaches the real one. The port is
its own, so that your own cards, which belong to port 5180, are never touched; "text" clears and refills its library each time. A new window or menu needs a line in `views.ts`.

## Code (`src/dev/`)

| File | Contents |
|---|---|
| `cards.ts` | Card data → `EditorDoc`, scan alignment, saved fits, per-card exceptions |
| `dashboard.ts` | The dashboard |
| `compare.ts` | `?ref=` and `__dcg` |
| `seed.ts` | The example library |
| `score.ts` | Scores |
| `fit.ts`, `titles.ts` | Reading the text layout and landscape titles off a scan |
| `text/` | Rewording the app: `catalog.ts` finds and changes the texts of a file, `files.ts` says which files, `changes.ts` compares with where the branch began (`review.ts` prints it), `plugin.ts` is the server's side, `match.ts` finds what is on the screen, `views.ts` lists the views, `main.ts` is the page (`text.html`) |
| `symbols.ts` | Measuring symbols with the same detector on both pictures |

## Python helper

`python tools/grid.py in out x0 y0 x1 y1 step [scale]` crops an image and draws a coordinate grid on it,
for reading positions by eye.
