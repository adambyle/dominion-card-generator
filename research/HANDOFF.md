# Handoff: progress report and next steps

Last updated 2026-11-20. Read this first in a new session, then `NOTES.md` (card formatting
facts, extraction findings) and `PLAN.md` (architecture, features, milestones, decisions).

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

**Not done yet** (asset side): Curse, Ruins, Shelter colors; Heirloom scroll; Traveller arrow;
base-card layout (Copper/Estate: no text box, full-height art); symbols (coin, VP, debt, potion,
sun; the wiki's Debt.png is only 120 px); set icons; landscape frames (Event, Landmark, Project,
Way, Ally, Trait, Prophecy, Boon/Hex/State/Artifact). No app code yet.

## Rebuilding the assets

Scans: `research/ref/` (git-ignored, 252 files listed in `research/ref_manifest.txt`). On a fresh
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

Visual review: `python tools/extract/review.py sheet|ends|banners|masks [card names]` writes
`research/out/review_*.png`.

## Bottom banner: known messiness (to scrutinize later)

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
- Rebuild from first principles; old repo is inspiration only. Canvas size = scan size 1260 × 2016.
- Real fonts, local use; public build and font licensing later.
- Rendering: Canvas 2D for the card, HTML/SVG overlay for editing (see PLAN.md). Stack proposed:
  TypeScript + Vite, no framework (not explicitly confirmed yet).
- Cards with stale wiki URLs are left out.
- Night = neutral black; blue-tinted wiki scans of Night cards are incorrect.
- Print runs differ between sets (publisher inconsistency); one representative tint per color.
- Two-color box styles: edge and fill, default per color pair, user-selectable in the editor.

## What comes next (recommended order)

1. **Start the app and the portrait renderer** (biggest value; the portrait assets are good
   enough to build on):
   - Scaffold TypeScript + Vite at the repo root (`src/`, `public/` or serve `assets/` + `fonts/`).
   - Port `compose.py` to the browser: load `frame_action.png`, `regions.png`, `split.png`,
     `colors.json`, fields; tint per color in a pixel loop, cache as ImageBitmaps; draw art under
     the frame. Verify pixel output against `compose.py` for a few schemes.
   - Fonts via the FontFace API from `fonts/`; render title, type line, cost coin, credits with
     the measured sizes from NOTES.md §2–3.
   - Text engine: parse the randomizer's markup (`**bold**`, `{coin:+2}`, `{vp:1}`, `---`
     divider…), line breaking, default sizes (body 85 px, bold vanilla lines 90 px with taller
     pitch), shrink-to-fit, paragraph gaps, divider placement, big-symbol lines, inline symbols.
   - Card document JSON + a minimal editor panel, PNG download.
2. **Reproduction harness**: render cards straight from `cards.json` + wiki art crops and compare
   with scans (side-by-side / blend), starting with ~30 representative cards. Tune typesetting
   constants against it.
3. **Remaining assets**, as the renderer needs them: symbols first (coin/VP/debt/potion/sun —
   consider vector redraws), then Heirloom scroll, Traveller arrow, base-card layout, Curse/Ruins/
   Shelter, then landscape frames.
4. **Editor fine controls** (PLAN.md "Fine-grained controls") and the bottom-banner review above.

Open question to confirm with the user at the start of the next session: TypeScript + Vite with
no framework, app at the repo root?
