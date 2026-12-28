# Rebuilding the assets

The images in `assets/` are finished and committed; the app never needs this. Rebuild only to change
how a plate looks. The templates are final, so do that only when the user asks.

Needs Python with `pip install -r tools/extract/requirements.txt`, and the scans
([sources.md](sources.md)).

## Idea

Every card of a color prints the same blank frame. Line up all scans of a color, even out the
differences between print runs, and take the median of what is not text, symbols or art: the blank card
is left.

## Steps

Run in this order from the repo root. Intermediates go to `research/out/extract/` (git-ignored).

| # | Script (`tools/extract/`) | Does |
|---|---|---|
| 1 | `register.py` | Aligns every scan (they are off by a few px) → `reg.json`, which the dashboard also uses |
| 2 | `stack.py [name ...]` | One blank card per color or landscape type, with holes where every card has ink. The slow step |
| 3 | `fill.py` | Fills the holes of the portrait plates from Action's paint |
| 4 | `matte.py` | How opaque the frame is around the art window |
| 5 | `split.py` | The line between the colors on two-color banners |
| 6 | `publish.py` | Writes `assets/portrait`: plates, opacity, split, box tints, `plates.json`; derives Shelter and Curse |
| 7 | `overlays.py` | Heirloom banner and Traveller arrow. **Always after `publish.py`**, which rewrites `plates.json` |
| 8 | `masks.py` | `masks.png` (portrait, landscape and Trait): the painted parts and metal of the finished plates, for own colors. Run again after 9 if that changed |
| 9 | `landscape_fill.py` | Writes `assets/landscape` (needs 2 and 4) |
| 10 | `icons.py` | Set icons and where each set prints them → `assets/icons` (needs only 1) |
| 11 | `arcana.py` | The Study plate, the Study banner, the Book and Arcana's set icon, from the previewed cards. Again after 6, 9 or 10 |
| 12 | `twirls.py` | `twirls.png`: the ribbons that have the second color where `split.png` can't say, and `split.png`'s own twirls carried on to the ribbons' edges (needs 1 and 6; again after 6, which rewrites `split.png`) |

Three more stand alone, each from its own source, and can run at any time:

| Script | Does |
|---|---|
| `full_art.py` | The blank frames of the basic cards, their opacity and masks → `assets/full` (from `research/ref`) |
| `pile_marker.py` | The frame of pile markers, in grey → `assets/marker` (from the old generator's pictures in this repository's history) |
| `mat_banners.py` | The two banners of mats → `assets/mat` (from the Favors mat in `research/ref_formats`) |

Steps 3 and 6 to 12 take under two minutes together. Run from the same intermediates they reproduce
the committed files exactly, so `git diff` shows precisely what a change did.

- `common.py` holds the paths, color rules and scan selection (`trusted()` follows
  `research/printings.json`).
- `stack.py` uses an earlier run's opacity masks when they exist. From nothing, run 2–4 and then repeat
  them once.
- `seed/` holds two results of the very first extraction that later steps still start from:
  `frame_action.png` (fills holes in Action) and `regions.png` (a map of banner, ribbon and box areas).
  Their scripts are gone; don't delete the images.
- The two-color text box constants (`FILL`, `FILL_PAIRS`, `NIGHT_EDGE`) are measured values at the top of
  `publish.py`.

## Files the app loads

| File | Contents |
|---|---|
| `portrait/plates/<color>.jpg` | Blank card per color |
| `portrait/alpha_a.png`, `alpha_b.png` | Art-window opacity for the two banner shapes |
| `portrait/split.png`, `box.png`, `fields/*_box.png` | Color line, parchment area, box tints |
| `portrait/masks.png`, `landscape/masks*.png` | Which pixels are painted or metal, for own colors and for the edge between text box and lower banner |
| `portrait/twirls.png` | Ribbons painted in the second color: grey ones on Night cards (red, green: one per banner shape), and any color on plates of the second banner shape (blue) |
| `favicon.svg` | The browser tab's icon, drawn by hand |
| `cards.json` | The real cards to start from: names, types, costs and text, from the randomizer's data and `research/previews.json` (`tools/carddata.py`) |
| `portrait/plates.json` | Which opacity each plate uses, box constants, overlay positions |
| `portrait/heirloom.png`, `study.png`, `traveller.png` | Overlays |
| `backs/shadow.webp` | The frame, its shadow and the empty banner of Shadow backs, clear where the art is; made by `tools/backs/shadow.py` ([sources.md](sources.md#card-backs)) |
| `backs/portrait.jpg`, `backs/landscape.jpg` | The Dominion backs, made by `tools/backs/build.py` ([sources.md](sources.md#card-backs)) |
| `landscape/<type>.jpg`, `alpha.png`, `alpha_trait.png`, `alpha_study.png` | Blank landscapes and their opacity; the Trait and the Study have art windows of their own |
| `full/<treasure, victory, curse>.jpg`, `alpha.png`, `masks.png` | Full-art frames; other colors are made from these with the masks |
| `marker/frame.webp` | The frame of pile markers, grey; the app colors it |
| `mat/title.webp`, `text.webp` | The banners of mats, stretched between their ends |
| `icons/<set>.png`, `icons.json` | Set icons, with center and height per card shape |
| `symbols/*.png` | Coin, VP, Potion, Book (from the wiki); debt and Sun (extracted from scans, as the wiki's don't match print) |

## Older tools in git

Commit `ffe417e` is the last with the first extraction (color lookup tables), its pixel check, and
`tune.html`, the bottom-banner tuner with its tuned values in `assets/portrait/banner/`. All were
replaced by the plates above.
