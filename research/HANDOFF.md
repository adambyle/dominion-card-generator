# Handoff: progress report and next steps

Last updated 2026-12-21 (session 6; **section 11 supersedes older statements below**). Read this first in a new session, then `NOTES.md` (card formatting
facts, extraction findings) and `PLAN.md` (architecture, features, milestones, decisions).


> **Final (2026-12-21, user's decision):** the text layout engine and the colored card templates are
> done. Remaining text mismatches are mostly vertical position; our centered text is preferred over
> the print, and users can move text themselves. Don't tune these further without being asked.
> Not drawn, by decision: full-art base cards, double cards, pile cards, mats, card backs.

## Where things stand

**Repo**: fork `adambyle/dominion-card-generator`, local branch `rebuild` (not pushed).
`origin` = the fork, `upstream` = shardofhonor. The old app lives in `legacy/` for reference.
`prompt.md` (the user's original brief) is untracked on purpose.

**Done**
1. Research (`research/NOTES.md`): layout geometry in proof space (1260 × 2016), fonts and
   measured font sizes, text-box typesetting, divider, symbols, color rules, old-generator review.
2. Real fonts (user is licensed; local/personal use only): `fonts/` (git-ignored, never commit).
   Trajan Pro Bold, Times New Roman ×4, Minion Std Black, Minion Pro Regular.
3. Portrait frame assets (`assets/portrait/`, ~3.4 MB, committed), built from wiki scans by
   `tools/extract/` and checked by a reference compositor (`compose.py`):
   - `frame_action.png`: clean Action frame texture + art-window alpha
   - `regions.png`: 1 title banner, 2 type banner (incl. flaps), 3 ribbons, 4 text box
   - `split.png`: how much of color 2 shows on banners/ribbons (two-color cards)
   - `colors.json` + `fields/`: banner/ribbon LUTs and light fields per color; text-box model
     (per-color smooth shift fields, edge vs fill two-color styles, Night parchment)
   - Colors: Action, Treasure, Duration, Reaction, Victory, Reserve, Night (+ Night box)
4. User sign-off: colors, box styles, Night, flaps judged "satisfactory for now" (2026-11-20).

**Accuracy** (`python tools/extract/compose.py --check`, mean abs error /255 on frame pixels;
Action ≈ 7 is pure scan noise): Night 4.9, Reserve 5.7, Night-Duration 6.9, Action/Treasure 7.9,
Treasure/Duration 10.9, Treasure 12.3, Duration 13.7, Victory 14.0, Reaction 14.2. Worst:
Treasure/Victory 26 and Coin of the Realm 25 (their printings use stronger tints than the
representative printing; structure is right).

5. **App started (2026-11-20, session 2)**: TypeScript + Vite at the repo root, no framework
   (user-confirmed). `npm install`, then `npm run dev` → http://localhost:5180 (also in
   `.claude/launch.json` as "dev"). Vite serves `assets/`, `fonts/` and `research/ref/` straight
   from the repo root (`publicDir: false`); dev-only endpoints `/dev/cards.json` (the randomizer's
   card data, `RANDOMIZER_DIR` overrides the path) and `/dev/scans.json` feed the compare view.
   - `src/render/frame.ts` + `resample.ts`: port of `compose.py`. **Pixel-identical** (max channel
     difference 1 = rounding) on 13 color schemes: `npm run check-frame -- <dir>` where `<dir>`
     holds `compose.py` outputs named after their types (e.g. `Action,Victory.png`). 60–430 ms per
     scheme on first use; the card caches each scheme's frame as an ImageBitmap.
   - `src/render/colors.ts`: color rules (`resolveColors`, incl. the Caravan Guard box exception),
     unit-tested in `colors.test.ts` (`npm test`).
   - `src/render/card.ts`: `CardDoc` + `DEFAULT_LAYOUT` + `renderCard`: art (cover-fit into the art
     window, zoom/offset) → frame → title / type line (Trajan, shrink to fit) → cost coin + digit
     (Minion Black, ink-centered) → credits (white Times). Every layout constant can be overridden
     per card (`overrides`).
   - `src/main.ts` + `index.html`: minimal editor (title, types, cost, illustrator, year, box style,
     art upload), PNG download, and a **compare view**: pick a scan (or `?ref=Card Name`), the scan's
     own art window is used as art, and the scan is overlaid (blend / difference / wipe).
     In dev, `window.__dcg` exposes `{res, renderCard, readDoc, getScan, getArt}` for in-page
     measurement scripts.
   - `assets/symbols/coin.png`: the wiki Coin.png, cropped, 400 px wide. Slightly more saturated
     than the printed coin; a masked median of the cost coins on the scans would match better.
   - Text constants (measured by ink boxes vs. composed frame; sizes include the browser's kerning,
     which tightens Trajan by ≈2–4% vs. raw advances): title 99 px at baseline 172, centered x 630;
     type 83 px at baseline 1878, centered x 663, max width 840; cost digit 150 px, ink center
     (141, 1858); credits 41.5 px at baseline 1976, left x 75 / right x 1190. Printings vary by a
     few px (title baselines 167–176 across 2nd-edition cards), so these are typical values.
     Difference view on Village shows only antialiasing outlines for title/type/digit; the credit
     text on scans looks slightly heavier than Times New Roman (maybe a different Times cut).

6. **Text-box engine (session 2, continued)**: `src/text/`.
   - `markup.ts`: the randomizer's markup (`**bold**`, `*italic*`, `{coin:+2}`, `{cost:5}`,
     `{vp:1}`, `{debt:4}`, `{potion}`, `{sun}`, `{card:X}`), plus `---` divider lines and `{br}`
     forced breaks; newline = paragraph; lone `{cost:N}` / `{vp:N}` = big symbol; all-bold or lone
     "+coin" lines = vanilla. Straight quotes become curly. `cardMarkup(text, text2)` joins the two
     sections with a divider.
   - `layout.ts`: pure layout (`layoutText(blocks, measurer, style)`) → glyph runs, symbols, rules
     and line boxes. Constants in `DEFAULT_TEXT_STYLE` (all overridable per card through
     `CardDoc.textStyle`), measured values in NOTES.md §3 "Text-box measurements". Fitting:
     tighten gaps + shrink big symbols in 5 steps, then shrink text (vanilla/big by √scale).
     Balanced line breaking with `lastLineWeight` 0.6.
   - `paint.ts`: canvas painting + `canvasMeasurer`. Night cards get white text.
   - Symbols in `assets/symbols/`: coin, vp (358×400), debt (wiki's 120 px, low-res), potion.
     Sun is a placeholder circle.
   - Unit tests in `src/text/text.test.ts` (fake measurer).
   - Editor: text area (filled from the card data when a scan is loaded), "Text guides" toggle
     (text area + line boxes), status line shows the text scale and gap squeeze.
   - **Scores** (58 plain cards, `src/dev/measure.ts`): 37 have the same number of text bands as
     the scan (most mismatches are real lines merging through inline coins in the measurement,
     not wrong line counts); on those, median vertical error 11 px, median horizontal 19 px
     (line-break choices). Peddler 3 px, Chapel 4, Old Map 5, Witch 5. Known outliers: Black
     Market (hand-set: full-size "+$2", body 0.76), Cellar/Den of Sin (spread paragraphs),
     Village (sits 19 px higher than centered), Bridge Troll/Engineer (not investigated).
   - Dev console: `await __dcg.compare(["Moat", "Peddler"])` prints ours vs. real text bands;
     `__dcg.compare(names, docPatch, true)` returns raw results (e.g. `{textStyle: {...}}` to try
     constants). Keep batches ≤ 15 cards per call (≈ 0.8 s per card).

7. **Symbols and costs (session 3)**: `assets/symbols/` now has coin, VP, potion (wiki), plus
   **debt** and **sun extracted from scans** (debt: Engineer/Overlord/Fortune costs with the
   numbers inpainted; sun: the flat printed star from Kitsune/Mountain Shrine/River Shrine; the
   wiki's glossy Sun.png doesn't match print). `{sun:+}` renders "+1 ☀". Debt numbers are white.
   `src/render/cost.ts` draws every cost arrangement (coin, debt, coin + debt, coin + potion,
   potion alone, `*` / `+` marks) relative to a coin anchor; landscapes reuse it. Editor has Debt
   and Potion fields. Measurements in NOTES.md §4 "Cost and symbol measurements".
8. **Landscape cards (session 3)**: all 11 types (Event, Landmark, Project, Way, Ally, Trait,
   Prophecy, State, Artifact, Boon, Hex), one color each.
   - Assets: `assets/landscape/<type>.jpg` (≈ 200 KB each) + `alpha.png` / `alpha_trait.png`,
     built by `python tools/extract/landscape.py plates` (masked medians, ~25 min) then
     `... build` (see NOTES.md §6 "Landscape assets"). Scans: `research/landscape_manifest.txt`.
   - Renderer: `src/render/landscape.ts` (`renderLandscape`, `LANDSCAPE_LAYOUT`,
     `landscapeStyleFor`). The editor switches to landscape automatically when the types contain a
     landscape type; the compare view handles landscape scans (incl. 1008 × 630 ones).
   - Lettering: title Trajan 100 px; type name on the 45° ribbon
     (`RIBBON_WORD` in landscape.ts: size, sideways stretch ≈ 1.25 and position per type, fitted to
     the scans, same on every card of a type; Allies in full capitals); Traits put
     "Trait" in the title plate and the name on both side panels (left reads down, right reads up); titles are
     sized by type or set (`TYPE_TITLE` in landscape.ts, `landscapeTitle` in sets.ts), and names set by
     hand are read off their scans (`src/dev/titles.ts`, `__dash.fitTitles(list)` →
     `research/cards/_titles.json`). Card names print curly apostrophes; credits bold Times 44 px (white
     on Prophecies). Checked against Alms, Aqueduct, Bad Omens: title, ribbon, text box and
     credits line up closely; line breaks differ on some cards (hand-set).
   - Review sheets: in the dev console, `await __dcg.sheet(["Alms", "Cheap"], "name", 0.4)`
     renders each card next to its scan and saves `research/out/renders/name.png` through the dev
     server (`POST /dev/save`); works even when the browser pane is hidden (no rAF needed).
     `__dcg.renderNow()` renders the current form into a fresh canvas.
   - **Wiki renamed scans**: many files are now `Name~English~Year.jpg`. The path is derived from
     the MD5 of the file name, so `research/fetch_refs.py` rebuilds stale URLs automatically. That
     recovered all Renaissance Projects/Artifacts, and should also recover the Dark Ages /
     Renaissance portrait scans (Ruins, Shelters) that were left out before.

9. **Visual editor (session 4)**: the side panel, markup box, zoom menu, render-time readout and the
   compare view are gone; the card fills the window and is edited in place (`src/editor/`).
   - `model.ts`: `EditorDoc`. Every editable part is a list of nodes: characters (optional bold /
     italic overrides) and symbols (coin / debt carry their number inside). Text-box `elements`:
     `para`, `value` (big Treasure / VP values), `rule` (divider), each with `mt` / `mb` margins and
     a `small` flag ("To small text"). `toCardDoc()` converts to the renderers' `CardDoc`
     (`blocks`, `costRow`, `corners`, `creditLeft`, `credit`, color overrides). Auto bold: `+N
     Card(s)/Action(s)/Buy(s)/Coffer(s)/Villager(s)/Favor(s)`, `+$`, `+debt`, `+N VP`, `+N Sun`,
     `Setup:`. A sign before a coin and digits before a VP are folded into the symbol for layout.
   - `edit.ts`: pure editing ops per field rules (`para`, `plain`, `credit`, `types`, `value`,
     `cost`): `$` → coin, `VP` → shield, smart quotes, `(c)` → ©, space / `-` in the type line →
     " - " (deleted as a unit), digits in value fields → coin, `*` / `+` cost marks. Tested in
     `edit.test.ts`.
   - `stops.ts`: caret geometry. Renderers now return `RenderInfo` (`src/render/info.ts`): field
     rects, per-character stops (rotated frames for the landscape ribbon / Trait panels), value-row
     piece boxes, and the text layout. Layout items carry `src` (content index) and `line`; layout
     returns per-block ink boxes (`blocks`) for the element outlines.
   - `editor.ts`: hover outlines, caret (DOM div) + hidden textarea for input, selection (drag,
     shift, double-click, Ctrl+A), Enter / Shift+Enter / Backspace-merge / arrows across elements,
     element select (click its outline) → drag to reorder, top / bottom handles for margins, Del,
     Alt+↑/↓; undo / redo (Ctrl+Z / Ctrl+Y), copy / cut / paste; context toolbar (symbol palette,
     B / I, To small / large text; on the type line: two-color style + color overrides, portrait
     only). Empty elements are removed on blur; symbol-only paragraphs become big values on blur;
     `---` becomes a divider.
   - Renderer changes: cost is a row of pieces (`drawValueRow` in `cost.ts`); a wider cost pushes
     the type line right and narrows it (Fortune: coin + debt no longer overlap the types); the
     type line drops its spaces ("Action-Victory") before shrinking, and 4+ types wrap onto two
     lines at 66 px (Werewolf); Treasure corner values (Capital, Fortune) with the title narrowed to
     790 px; empty paragraphs keep one line; big values can hold several symbols.
   - `main.ts`: render loop, window fit, Art / Download / New card buttons, drop an image to set
     art, the document (and art up to ~4.5 MB) saved in localStorage.
   - Session 4 polish: outlines are DOM boxes (`#boxes`, `.box` in style.css) that fade in / out,
     three layers (2 px black, a 3 px grey (hover) or white (active / selected) line, 2 px black),
     no dashes; a black caret; the
     move cursor on element edges; hover outlines hide while typing until the pointer moves; the
     context toolbar sits
     below the active part (above it near the window bottom) and fades. Clicking the art window
     makes it active: its toolbar takes an image link (must allow CORS), an upload, or Remove.
     Overlay-only hints: "No art" (Trajan), a grey coin in an empty cost. A "+" before any symbol
     is bolded automatically. "1 VP" (with a space) counts like "1VP". Reset card leaves the types
     empty. Top-right buttons: Replace card art / Download card / Reset card.
   - **Dev tools** moved to `src/dev/compare.ts` (dev server only, console): `__dcg.ref("Fortune")`
     loads a real card into the editor and wipe-compares it with its scan (`?ref=Fortune` too),
     `__dcg.mode("blend" | "difference" | "wipe" | "off", amount)`, `__dcg.compare([...])`,
     `__dcg.sheet([...])`, `__dcg.renderNow()`.

10. **Bottom-banner tuner (session 5)**: the user is reworking card coloring piece by piece and tunes
   by eye; Claude builds tools and does no tuning itself. Bottom banner first.
   - **Finding**: Treasure banners reuse the Action frame's parchment texture exactly (corr ≈ 0.9 at
     offset 0), but Duration, Night, Reaction, Victory and Reserve banners carry *their own* texture
     (corr ≈ 0.1–0.6 with Action, consistently ≈ (+8, 0) px off). Within a color, printings share it
     (Duration scans align with each other at corr 0.93–0.98). Recoloring the Action texture through
     a LUT fitted on unaligned medians therefore muted the texture; the hard, dilated region mask
     tinted rod tips, outlines and fold shadows.
   - `tools/extract/banner.py [colors]` (~1 min per color): per color, aligns the single-color scans'
     banners to each other (sub-pixel), masks type-line ink / cost coin / set icon, takes a masked
     median, fills holes (Action frame mapped into the color + the color's own detail borrowed from
     260 px further in), derives a **soft mask** (difference from the Action frame relative to the
     banner interior, limited to the old region ± 8 px, rods excluded, specks removed) and fits
     starting values. Writes `assets/portrait/banner/`: `texture_<c>.png` (luminance, band-sized
     1260 × 340 from y 1630), `mask_<c>.auto.png` (+ `mask_<c>.png` if missing: the one in use, may
     hold hand edits), `fit.json` ("Reset to fit"), `tuning.json` (in use; created from fit.json).
   - `src/render/banner.ts` (`BannerModel`): texture (own or Action) → detail gain → levels (black,
     white, gamma) → tint (multiply / color / overlay) → saturation → shadow guard → soft mask ×
     amount; two-color banners mix the two masked models by `split.png`. `FrameCompositor` uses it
     when both banner colors have settings (the old type region is left untinted, flaps area becomes
     box parchment above y 1800), caches the banner-less base per scheme so retuning is fast.
     `check-frame` loads assets without the banner model (compose.py has no counterpart).
     Type-line tuning (`tuning.typeLine`: size, x, baseline, maxWidth) overrides `DEFAULT_LAYOUT.type`.
   - **`tune.html`** (dev server only): pick a color and a scan of that color; views Ours / Scan /
     Wipe / Diff / Stacked / All scans (banner strips of every scan of the color); zoom ½–8× plus
     wheel, drag to pan, hold Space to flicker to the scan; mask overlay (tint / edge / mask only);
     **Paint mask** (left adds, right or Alt erases, size / hardness / strength, undo, reset to auto);
     sliders with per-slider reset; numbers (mean color, brightness, saturation, texture contrast,
     mean difference over the banner interior minus ink/coin/icon zones); cursor readout (x, y, mask,
     ours vs scan RGB). **Save** (Ctrl+S) writes `tuning.json` and edited masks via
     `POST /dev/banner` (vite.config.ts, whitelisted file names).
   - Status: built and verified (the browser model reproduces the Python fit exactly). The fitted
     Duration start is yellower than Merchant Ship (median of 25 printings is less red than the
     2022 Seaside one); the type line still drops its spaces at the default max width. Both are
     the user's to tune. Next phases (agreed): two-color split on the bottom banner (line control
     points, edge width, brush-edge texture), then title banner and ribbons, then Curse / Ruins /
     Shelter and custom colors through the same model.

11. **Assets rebuilt, comparison dashboard, new card features (session 6)**
   - **Reference rules (from the user)**: second edition only. `research/editions.py` drops the cards
     that came only in first-edition boxes (Taxman, Oracle...), picks each card's printing by edition
     first and size second, fetches it and writes `research/printings.json`, which the dashboard, the
     compare view and the extraction (`common.trusted()`) all follow. The base set uses its 2016
     images (genuine); the 2021 ones come from another card generator. The 2024 Cornucopia & Guilds
     scans are half size: compared with, but not used for assets. *Empires* sits between first- and
     second-edition formatting: its own sizes live in `src/render/sets.ts`, and it stays out of the
     second-edition averages. Replaced scans are kept in `research/ref_old/`.
   - Lists never wrap an item: the text shrinks instead (Sacrifice). Its second column (tab stop) is
     not reproduced.
   - **New pipeline** (`tools/extract/`): `register.py` -> `stack.py [plates]` -> `fill.py` ->
     `matte.py` -> `split.py` -> `publish.py` / `landscape_fill.py` -> `overlays.py` (always after
     `publish.py`, which rewrites `plates.json`); `icons.py` on its own. Scans are aligned first, then
     stacked per color, so text, coins and shields drop out. The old steps 1-10 below (LUT model)
     only feed `check-frame` and could be removed.
   - **Dashboard** `dashboard.html` (dev server): every card next to its scan with scores for text,
     title, type line and frame; filters, difference view, correct / wrong marks (`research/cards/`),
     open in the editor (`?ref=Name`, "Save this version"). `src/dev/score.ts` scores,
     `src/dev/fit.ts` reads line breaks, sizes and spacing off a scan ("Match text to scans" ->
     `research/cards/_fits.json`, kept only where the card then matches better). Fitting takes ~3 min and checking ~1.5 min for all 778 cards.
   - **Text constants** are medians over ~400 second-edition cards.
   - **Symbols** are measured by `src/dev/symbols.ts`, which finds each symbol on the scan and on our render
     with the same detector (491 symbols): size, height above the baseline, gaps, and the numeral's ink.
     Coins come in three print sizes by set (93 / 98.5 / 103 px beside 82 px text; `symbols` in `sets.ts`),
     Ways use 87 px. Symbols shrink by the square root of the text size. Numerals are centered by ink, 1.4 %
     of the height above the middle (`NUMERAL` in `paint.ts`; costs and Treasure corners in `cost.ts`).
     Changing symbol sizes shifts lines, so the saved fits of cards with symbols must be re-read afterwards
     (`__dash.fitMany(list)`), or their scores drop.
   - **Two-color text boxes** (`fill` in `plates.json`, constants in `publish.py`): the tint is flat across
     the box (center = edge on every scan), one color per type, blended along one of three curves
     (under Action, above a Shelter, all others). Victory, Reaction and Shelter pairs are filled;
     Treasure-Duration and Action-Treasure are tinted at the edges only, except Crown (filled); Demesne is
     the one edge-tinted Action-Victory (`BOX_STYLE` in `cards.ts`). Overall brightness still varies by
     print run (Empires, Seaside, Nocturne are darker) and is not copied.
   - **Menagerie** prints its set icon in the TOP right of all its landscapes (Events too).
   - **Fits**: text is only matched to scan lines on its own side of the dividers, elements may not
     overlap, and the reader also tries slightly
     different sizes and the previously saved fit, keeping whichever scores best.
   - Not modeled: Sacrifice's aligned second column (user: not now); Gold Mine's larger debt numeral. The center of a single-type type line depends on the set (`sets.ts`).
   - **Features**: Heirloom scroll, Traveller arrow, set icons, left-aligned lists (`> ` in markup,
     "List" button), fixed text size (A- / A+ / Auto size), Treasure corner values.
   - Known gaps: cards whose current wording differs from the scanned printing (Caravan Guard...) can never match; the scans' colors vary by print run (Seaside, Dark Ages);
     wide landscape texts break lines differently when there is no fit (Keep, Way of the Seal).

**Not done yet** (asset side): nothing known. The landscape ribbon lettering is drawn by us (the plates' ribbons are
blank).
**Out of scope** (user decision 2026-11-20): base cards, double cards, pile markers, mats.
Landscapes are one color only.

**Not done yet** (app side): condensed long illustrator names, card document save/share,
editor fine controls.

## Rebuilding the assets

Scans: `research/ref/` (git-ignored; `research/fetch_all.py` fetches all ~840, `research/ref_manifest.txt` lists the first 252). On a fresh
machine: `python research/fetch_refs.py research/ref --list research/ref_manifest.txt`.
URLs come from the dominion-randomizer project's `data/raw/wiki-images.json`; card data from its
`src/data/cards.json` (paths in `tools/extract/common.py`, `research/fetch_refs.py`).
Python deps: `pip install -r tools/extract/requirements.txt`.

Run order (intermediates in `research/out/extract/`, git-ignored):

| # | Command | Time | Notes |
|---|---|---|---|
| 1 | `python tools/extract/plates.py` | ~20 min | masked-median plate per color group |
| 2 | `python tools/extract/alpha.py` | seconds | art-window alpha |
| 3 | `python tools/extract/finish.py action` | ~1 min | writes `assets/portrait/frame_action.png` |
| 4 | delete `research/out/extract/colorable.png` and `flaps.png` if masks should be recomputed | | cached |
| 5 | `python tools/extract/synth.py treasure duration reaction victory reserve night` | ~2 min | banner LUTs + fields |
| 6 | `python tools/extract/masks.py` | ~2 min | per-card two-color mix → `split_t.npy` |
| 7 | `python tools/extract/export.py` | ~1 min | regions, split, colors.json (needs box.json from a previous step-8 run) |
| 8 | `python tools/extract/box.py` | ~5 min | text-box model → `box.json` (reads `regions.png`) |
| 9 | `python tools/extract/export.py` | ~1 min | again, to merge the new box.json |
| 10 | `python tools/extract/compose.py --check` | ~3 min | error report per color scheme |
| 11 | `python tools/extract/banner.py` | ~6 min | bottom-banner textures, auto masks, fit.json (keeps hand-edited masks and tuning.json) |

Visual review: `python tools/extract/review.py sheet|ends|banners|masks [card names]` writes
`research/out/review_*.png`.

## Bottom banner: known messiness (to scrutinize later)

*Session 5: the single-color banner body now comes from the tunable model (see 10); the split line
notes below still apply to two-color cards (phase 2 of the tuner).*

The user plans a closer review of the bottom (type) banner. Current state and where each piece
comes from:

- **Split line** (`export.py` → `boundary()` / `split_mask()`): per column, the y where color 2
  starts, traced on `split_t.npy` (median over ~31 two-color cards), median-filtered (41 px) and
  blurred (σ 8). Type banner measured only over x 250–1200 and held flat outside (left end is
  always under the cost coin, never seen on a real card). Result ≈ y 1850–1858. Within ±14 px of
  the line the measured rough edge is kept; outside it is a 10 px ramp. Ends (x < 250, x > 1200)
  reuse mirrored edge texture. The set-icon zone (x 1090–1225) was first filled by copying the
  split from 230 px to the left.
  *Messy*: the rough edge is just the median measurement (blotchy in places); the edge texture
  near the ends is mirrored, so it repeats; the hold-flat rule is a judgment call (real banners
  may curve slightly at the ends — compare Caravan Guard / Tunnel with `review.py ends`).
- **Flaps and banner top edge** (`recolor.py` → `flaps()`): the banner tips that wrap the rods and
  rise into the box corners (y ≈ 1670–1790), plus the banner's real top edge across the middle
  (y ≈ 1777–1785). Detected as orange pixels on the Night-Duration median plate
  (R > 120, R − B > 45), closed/dilated 5 px, small blobs removed. Cached in `flaps.png`.
  *Messy*: threshold-based, so edges are ragged and slightly fat (5 px dilation); the right flap
  had a visible notch on Ghost Town; only 7 Night-Duration cards back the median.
- **Region boundaries are hard**: `regions.png` has no anti-aliasing, so where the box (tinted by
  the box model) meets the banner (tinted by banner LUTs) there can be a 1 px color step.
- **Stray labels**: `review.py masks` shows slivers labeled "ribbons" beside the rods at the box's
  bottom corners (x < 60, y ≈ 1600–1700), and specks labeled banner in the black credits margin
  below the banner (leftovers of credit text in the colorable mask). Dark there, so mostly
  harmless, but untidy.
- **Banner colors** include the flaps now (type LUT refit); single-color banners carry
  print-run differences (Duration banners vary too).

Improvement ideas for that review:
1. Replace the traced line + measured edge with a clean parametric line (a few control points)
   and one brush-edge texture strip, extracted once from the best two-color scan and tiled along
   the line, so the edge looks painted rather than averaged.
2. Derive the flap/banner outline from the Action frame's own edges (the banner has a dark
   outline and shadow) instead of a color threshold, and anti-alias region boundaries.
3. Check whether the real split line curves at the very ends (compare more two-color scans;
   2nd-edition Seaside/Hinterlands cards are the cleanest), and whether the flaps ever take color 2.
4. More two-color cards would help: many Dark Ages / Renaissance URLs are stale (user said they
   are not needed; the user can help refresh the wiki manifest if they become necessary).

Reference crops for that work: `review.py ends` (bottom-banner ends, real vs composed) and
`review.py banners` (both banners). Cards that show the split best: Caravan Guard, Tunnel,
Astrolabe, Fool's Gold, Mill (Mill's scan is low-res, 430 × 688).

## Decisions so far (user-confirmed)
- Scope: portrait + landscape cards only (no base cards, double cards, pile markers, mats);
  landscapes in one color only (2026-11-20).
- Input: edit on the card itself (session 4 spec, 2026-11-21): no side panel or menus, clickable
  regions with hover outlines, a stacked element model in the text box, a context toolbar.
  The legacy repo is no longer a reference for features.
- Compare-with-scan is a hidden dev tool only (not user-facing).
- The user does manual comparisons against real cards and reports back.
- Rebuild from first principles; old repo is inspiration only. Canvas size = scan size 1260 × 2016.
- Real fonts, local use; public build and font licensing later.
- Rendering: Canvas 2D for the card, HTML/SVG overlay for editing (see PLAN.md). Stack:
  TypeScript + Vite, no framework, app at the repo root (confirmed 2026-11-20).
- Cards with stale wiki URLs are left out.
- Night = neutral black; blue-tinted wiki scans of Night cards are incorrect.
- Print runs differ between sets (publisher inconsistency); one representative tint per color.
- Two-color box styles: edge and fill, default per color pair, user-selectable in the editor.

## What comes next (recommended order)

1. **User review**: the user does manual comparisons against real cards and reports findings
   (portrait and landscape). Fix what they find first.
2. **Old generator parity** ("the old generator, but better"): set icons (upload / pick),
   Heirloom line, Traveller arrow, Treasure value coins in the title banner, custom card colors
   for portrait cards, save/share/favorites (compressed JSON in the URL), art pan/zoom, multiple
   keyword languages. Compare feature by feature with `legacy/`. Its editor has: title, type
   line, cost ("price"), description (one text field with icon tokens), bold-keyword list,
   custom icon upload, Traveller and Trait toggles, art URL/upload with x/y/zoom, set icon
   ("expansion") URL/upload, credit + creator lines, Heirloom ("preview") line, color 1 / color 2
   with a swap button and split style (same / smaller top / half / smaller bottom / blend / Night /
   half Action), PNG download, reset, share link, favorites (search, manage), custom fonts.
3. **Ruins / Shelter / Curse colors**: fetch the renamed Dark Ages scans and extract like the
   other portrait colors.
4. **Visual editor follow-ups**: user review of the editing feel; art pan / zoom on the card;
   set icon; Heirloom line and Traveller arrow; a manual compact / spacing toggle for the type
   line; an overflow warning when the text box doesn't fit; keyboard access to the art window.
5. Bottom-banner review (see above).
