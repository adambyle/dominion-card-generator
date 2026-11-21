# Generator rebuild: features and plan

Current status and next steps: see `HANDOFF.md`.

Built on the findings in `NOTES.md`. The old app now lives in `legacy/` (moved from `docs/`) as a reference until the new
one replaces it.

## Goals
1. **Accurate base assets**: clean plates and real per-type colors, extracted from the official
   scans (no hand-erased blotches, no RGB-multiplier guesses).
2. **Correct color logic**: split banners + gradient text box for two-type cards; Night as a box
   treatment; Action dropped next to modifier colors. Automatic, with manual override.
3. **Real typesetting**: the default sizes, bold-line upsizing, paragraph spacing, divider and
   symbol sizes measured from real cards, with shrink-to-fit only when needed.
4. **Fine control**: a "Photoshop for Dominion cards" where every automatic choice can be nudged.
5. **Proof**: render real cards from `cards.json` + art crops and compare them with the scans.

## Architecture (proposed)
- **TypeScript + Vite**, no UI framework (like the randomizer), run locally with `npm run dev`
  (a static build can go on GitHub Pages later, once font licensing is sorted). Canvas 2D rendering.
- **Card document** = plain JSON: format, title, types, cost, text (markup), colors, art + crop,
  set icon, credits, and an `overrides` map for fine control. Shareable as a compressed URL hash;
  saved locally as favorites; importable/exportable.
- **Pipeline**: `document → resolve (color rules, defaults) → layout (boxes, lines, glyph runs) →
  paint (layers)`. Layout is a pure function, so it can be unit-tested and the editor can show
  guides and handles from it.
- **Coordinate system**: 1260 × 2016 proof space (matches the scans pixel-for-pixel, so
  comparisons need no resampling). Export options: scale (1× / 2×), **bleed + rounded corners**
  for print (the old 1403×2151 look), or trimmed.
- **Asset pipeline** (`research/` → `tools/`, Python): writes the plates, masks and color maps into
  `public/assets/` along with a manifest.

## Assets to produce
| Asset | Method |
|---|---|
| Neutral portrait plate (frame, rods, banners, box, bar, flourishes) as layers | Masked median over many single-color cards; split into layers by masks (banners, ribbons, box, rods, metal) |
| Per-color banner/box/ribbon looks (Action, Treasure, Victory, Curse, Reaction, Duration, Reserve, Night box, Ruins, Shelter, Prize?) | Masked median per color, or a fitted recolor map from the neutral plate; keep whichever matches the scans better |
| Banner split mask (wavy line) and text-box gradient alpha | From two-color cards against the single-color plates |
| Traveller arrow, Heirloom scroll | Median / difference against plain cards |
| Symbols: coin, VP shield, potion, debt, sun | Wiki hi-res PNGs where good (coin 747 px, VP 461 px); debt needs a redraw or better source; ideally vector redraws |
| Landscape plates (Event, Landmark, Project, Way, Ally, Trait, Prophecy, Boon/Hex/State, Artifact) | Same methods on landscape scans; one color per card |
| Fonts | Real Trajan Pro Bold, Times New Roman, Minion Std Black from the git-ignored `fonts/` folder (user is licensed; personal local use for now) |

Copyright: these are RGG's card frames, same as the old generator ships. Raw scans stay
git-ignored; only derived blank plates are committed. Worth keeping the old README's disclaimer.

## Text markup
Compatible with the randomizer's markup so real cards can be loaded directly, plus extras:
- `**bold**`, `*italic*`, automatic bold for "+N Card(s)/Action(s)/Buy(s)/Coffers/Villagers/Favors"
  (configurable keyword list, multi-language)
- Symbols: `{coin:2}`, `{coin:+2}`, `{debt:4}`, `{potion}`, `{vp:1}`, `{sun}`, custom icon;
  a line that is only a symbol → big symbol
- `---` divider; blank line → paragraph gap
- Per-block directives for fine control, e.g. `{size:0.9}`, `{gap:+20}` (exact syntax to design)

## Fine-grained controls (editor)
- **Text box**: global size (auto / fixed), per-paragraph size and spacing, line spacing, padding,
  vertical anchor (center / top / custom), shrink-to-fit on/off, centered vs justified.
- **Divider**: position (auto / dragged), width, thickness.
- **Symbols**: big-symbol scale, inline-symbol scale and baseline, number font size inside coins.
- **Title**: size, tracking, horizontal squeeze, offset; Treasure value coins on/off and size.
- **Type line**: size, tracking, offset, separator style ("Action - Victory" vs "Action-Victory").
- **Cost**: coin / debt / potion combos, `*` and `+` marks, size.
- **Colors**: auto from types, or pick color 1 / color 2 / box color / Night; custom color via a
  color picker (fit to the same recolor model); split line and gradient strength.
- **Art**: upload / URL, pan, zoom, rotate, fit vs fill; optional "art under ribbons" toggle.
- **Layers**: toggle Traveller arrow, Heirloom scroll (+ text), set icon, credits.
- **Guides**: overlay text-area bounds, baselines, and (in compare mode) a reference scan with
  opacity / difference blending.

## Reproduction harness ("final proof")
- Script/page that takes a card name, builds a document from `cards.json` + the art crop, renders
  it, and shows it next to / blended with the scan.
- A score per card (pixel difference over frame regions, layout signature: line count, line
  heights and widths, divider y, symbol boxes) so improvements can be tracked across the corpus.
- Start with ~30 representative cards (every color combo, divider, big symbols, Heirloom,
  Traveller, Night, long text), then run the whole set.

## Milestones
1. Asset extraction: neutral plate, per-color plates, split mask, gradient; check by
   recomposing real blank cards and diffing against scans. **Portrait frame done (2026-11-20)**:
   see NOTES.md section 10. Still to do: Curse/Ruins/Shelter colors, Heirloom scroll, Traveller
   arrow, symbols, landscape frames.
2. Renderer core: portrait layout, fonts, symbols, color rules, markup parser; unit tests.
   **Started (2026-11-20)**: frame compositor (pixel-identical to compose.py), color rules,
   fonts, title/type/cost/credits, compare view. Text-box engine next.
3. Reproduction harness on the 30-card set; tune constants.
4. Editor UI with fine controls, sharing, favorites, export.
5. Landscape formats (one color each), Traits, Prophecies; check Boons/Hexes.
   Not planned: base cards, double cards, pile markers, mats (user decision 2026-11-20).
6. (Later) public build on the fork's GitHub Pages, once font licensing is settled.

## Decisions
- **Scope** (2026-11-20): portrait and landscape cards only. No base cards, double cards, pile
  markers or mats. Landscapes come in one color only, like the real ones.
- **Input** (2026-11-20): text-based input (markup, like the old generator) for now; the end goal
  is a fluid visual, Photoshop-like interface for entering card text (the user will give details
  when we get there). Near-term bar: "the old generator, but better", including the Rising Sun
  Sun token the old one lacks.
- **Feedback loop**: the user does manual comparisons against real cards and reports what they see.
- Layout intuitions in `NOTES.md` confirmed by the user (2026-11-20).
- Fonts: the real fonts, kept locally in git-ignored `fonts/`. Public licensing is deferred: the
  app runs locally for personal use for now, so no public deploy until that's settled.
- Cards with stale wiki URLs: left out (not needed for the layout picture).

- Canvas size: the scan size, **1260 × 2016** (landscape 2016 × 1260). Print bleed / rounded
  corners stay an export option.
- Old app moved to `legacy/` (2026-11-20). Note: the fork's GitHub Pages served `docs/`, so that
  copy of the old site stops working; fine for now.

- Stack: TypeScript + Vite, no UI framework, app at the repo root (user-confirmed 2026-11-20).

## Rendering technology (from first principles)
The user asked to rethink whether Canvas is right. What the app needs:
1. Pixel-exact output at 1260 × 2016 that can be **downloaded as a PNG** in one click.
2. Exact control of text: our own line breaking, per-line sizes, inline symbols, shrink-to-fit,
   divider placement. Generic browser text layout is in the way here, not a help.
3. Layered raster plates with masks and tints (split banners, gradient box, Night).
4. A **direct-manipulation editor**: drag the divider, resize the art, nudge a text block, see
   guides, compare against a scan.

| Option | Output / download | Text control | Raster layers | Editing UX |
|---|---|---|---|---|
| **Canvas 2D** | `toBlob()`: trivial, exact | Full (we place every glyph run; `measureText` with the real fonts via `FontFace`) | Native (`drawImage`, composite modes, offscreen canvases) | Needs a separate overlay for handles |
| SVG | Must rasterize: serialize to an image, then draw to a canvas; fonts have to be embedded as data URLs or the export silently falls back | No automatic wrapping, so we would write the same layout engine anyway | `<image>` + masks/filters work but tinting is clumsy and slow | Elements are hit-testable |
| HTML/CSS | Needs a DOM-to-image library (foreignObject); fragile with fonts and blend modes, results differ by browser | CSS wraps text but can't do Dominion rules (bold-line sizing, big-symbol lines, fit-to-box) without fighting it | CSS masks/blend modes; hard to make pixel-exact | Very easy |
| WebGL | Exact | Text is painful | Fast shaders for tinting | Overlay needed |

**Recommendation: render with Canvas 2D, edit with an HTML/SVG overlay.**
- The renderer is a pure function `layout(card) -> drawing`, painted onto a canvas. The same
  code makes the preview, the download, and the reproduction-harness renders (in Node via
  `@napi-rs/canvas` or in a headless browser), so what you see is exactly what you download.
- Interaction lives in a transparent overlay on top of the canvas. It draws guides and handles
  from the layout result (text-area bounds, divider, art crop box, line baselines) and turns drags
  into `overrides` on the card document. Selecting an element on the card opens its controls in
  the side panel.
- Re-render on every change; at 1260 × 2016 this is a few milliseconds once the plates are
  cached as `ImageBitmap`s, so dragging feels live (the old app waited up to 1.5 s per redraw).
- Fonts load through the `FontFace` API from the local `fonts/` folder, and rendering waits until
  they're ready (the old app drew with fallback fonts until a later redraw).
