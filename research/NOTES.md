# Dominion card formatting: research notes

Working notes for the generator rebuild. Measurements come from ~230 full-resolution wiki scans
(`research/ref/`, git-ignored) and `research/measure.py`. Unless stated otherwise, coordinates are in
**portrait proof space: 1260 × 2016 px** (the size of nearly all 2nd-edition wiki scans; landscape
cards are 2016 × 1260). Divide by 1260 for fractions of card width.

Confidence tags: **[measured]** = from the corpus script, **[observed]** = read off zoomed crops,
**[to measure]** = believed true but not yet measured precisely.

---

## 1. Sources and how to use them

| Source | What it gives | Notes |
|---|---|---|
| `dominion-randomizer/data/raw/wiki-images.json` | URL + size of every card scan, art crop, symbol, set icon | Wiki **image files are not behind the bot check**: plain HTTPS downloads work (`research/fetch_refs.py`). Some URLs are stale (404 for many Dark Ages / Renaissance files). **Decision: leave those cards out.** The rest give a complete picture of the layout; if something specific turns out to need them, ask the user to help refresh the manifest. |
| `dominion-randomizer/src/data/cards.json` | Name, set, types, cost (coin/debt/potion), card text with markup, below-line text (`text2`), illustrator, quantity | Ground truth for reproductions. Markup: `**bold**`, `{coin:+2}`, `{vp:1}`, `{cost:3}` (big symbol), newlines. `research/cards.py` maps a scan filename to its record. |
| Wiki scans | 543 portrait at 1260×2016, 202 landscape at 2016×1260; older ones 630×1008 / 430×688 | Tightly cropped: no bleed, no rounded corners. |
| Wiki symbols | `Coin.png` 747×725, `VP.png` 461×512, `Potion.png` 167×270, `Debt.png` 120×110 (small!), `Debt.jpg` 2253×1821 (photo of token), `CoinNstar/plus` variants | Coin and VP are high-res enough to reuse. Debt needs a better source or a redraw. |
| Wiki art crops (`XArt.jpg`) | Mostly 1240×862 (≈1.44:1) | A slightly different crop from the card's art window (≈1.33:1, see §3), so expect cropping/zoom. |
| Old generator (`legacy/`, formerly `docs/`) | Canvas code + 1403×2151 layer PNGs | See §8. |

### Key discovery: the frame is the same image on every card
Every portrait card uses the same parchment, rod, ribbon and banner texture, aligned to the pixel.
That means:
- **Median-stacking** many cards of one color removes the text and art and leaves a clean blank frame
  (tried with 16 Action cards: clean frame, faint ghost text in the box). A *masked* median, which
  ignores each card's detected ink before taking the median, should give a fully clean plate with
  no erasing blotches.
- Because textures line up, **per-type recolor maps can be fitted** pixel-for-pixel (white Action
  frame → green Victory frame, and so on) rather than guessed as RGB multipliers.
- **Two-color masks** (banner split line, text-box gradient) can be pulled out by checking, for
  each pixel of a two-type card, whether it matches the color-1 plate or the color-2 plate.
- Per-pixel variance across cards marks exactly which areas are fixed frame and which change
  (art, text), which is how the art window and text area below were found.

---

## 2. Portrait card anatomy (1260 × 2016)

Top to bottom:

| Element | Geometry | Source |
|---|---|---|
| Outer black edge | ~20–25 px black around everything; pins at the banner corners at (≈45, 30) and (≈1215, 30) | observed |
| **Title banner** (scroll) | y ≈ 48–215, x ≈ 20–1240 | observed |
| Title text | Trajan Pro Bold, small caps. Cap height ≈ 76 px [measured, median 78]. Visual center y ≈ 132–139 [measured]. Centered on x = 630. Shrinks to fit long names (*Coin of the Realm*). | measured |
| Treasure value in the title banner | Coin (≈130 px) at both ends, centers ≈ (138, 132) and (1122, 132), with the number inside. The title shrinks to fit between them. | observed |
| Side rods + ribbons | Wooden rods at x ≈ 25–60 and 1200–1235, running from title banner to type banner. Curled ribbons hang off the rods at y ≈ 330–830 and overlap the art. The ribbons take the card colors too. | observed |
| **Art window** | x ≈ 60–1196, y ≈ 205–1060 (≈1136 × 855, ≈1.33:1). The art runs under the banner bottom and the ribbons. | measured (variance map) |
| Text-box top bar | Metal bar y ≈ 1040–1075, corner flourishes at x < 150 and x > 1110 reaching down to y ≈ 1180 | observed |
| **Text box** (parchment) | Inside x ≈ 75–1185, y ≈ 1075–1760. Text area actually used: x ≈ 95–1165 (≈1070 wide), y ≈ 1090–1745. | measured |
| **Type banner** (scroll) | y ≈ 1775–1915 | observed |
| Cost coin | Diameter ≈ 141 px, center ≈ (144, 1854) [measured, n=193]. Black number in the Minion-style face. | measured |
| Type text | Trajan small caps, cap height ≈ 64 px, center y ≈ 1847 [measured]. Centered between the coin (x ≤ 215) and the set icon (x ≥ 1105), so roughly at x ≈ 660, not 630. Shrinks (and loses tracking) for long lines (*Stronghold*: "Action - Victory - Duration - Fort"). | measured |
| Set icon | Right end of the type banner, ≈ 80–90 px box centered ≈ (1155, 1850) | observed |
| Credits | White Times, cap height ≈ 30–35 px, baseline ≈ 1975. "Illustration: Name" left-aligned at x ≈ 70; "© YEAR Rio Grande Games" right-aligned at x ≈ 1190. Long illustrator names are set smaller/condensed while "Illustration:" keeps its size. | observed |

Older 1st-edition scans (Mill, Nobles at 430×688) use the same layout with slightly different
banner art and "Action - Victory" with spaced hyphens.

### Card variants that change the layout
- **Base Treasures / Victory / Curse** (Copper, Gold, Estate, Province, Curse): no text box. The art
  fills the whole frame (y ≈ 205–1760) and a **huge symbol** sits on top: a coin ≈ 330 px across for
  Treasures, or a bold number + VP shield ≈ 300 px tall for Victory/Curse. Colony and Platinum
  follow the same pattern. **Out of scope** (user decision 2026-11-20): the app doesn't make base
  cards.
- **Heirloom**: a yellow scroll across the bottom of the text box (≈ y 1700–1765) with an italic
  centered "Heirloom: Name". The text area ends above it.
- **Traveller**: a large pale arrow watermark (pointing up) behind the text box contents.
- **Night**: black/charcoal text box with white text (§5).
- **Split piles / Knights / Castles / Odysseys**: normal layout. Castles put the Treasure value
  coins in the title banner like Treasures.
- Landscape cards: §6.

---

## 3. Text box typesetting

### Fonts
The user has licenses for the real fonts. For now the app is for personal, local use, so it uses
the real fonts from a **git-ignored `fonts/` folder** (never committed; licensing for a public
build is a later question).

| Use | Font | File in `fonts/` |
|---|---|---|
| Title, type line | Trajan Pro Bold. Lowercase letters are small caps (small-cap height 643 vs cap 756 per 1000 em), so titles are typed in mixed case ("Village") | `Trajan Pro Bold.ttf` (also `TrajanPro-Bold.woff`) |
| Body text, credits | Times New Roman regular / bold / italic / bold italic | `times.ttf`, `timesbd.ttf`, `timesi.ttf`, `timesbi.ttf` (copied from Windows) |
| Numbers in coins/debt, big numbers | Minion Std Black | `MinionStd-Black.otf` |
| (old generator's fallback) | Minion Pro Regular | `MinionPro-Regular.woff` |

Trajan and Minion were downloaded from the URLs the old site's CSS loads them from
(`shemitz.net/static/dominion3/…`, `fonts.cdnfonts.com`); the `dominion.games` Trajan URL is dead.

### Sizes and spacing [measured, then checked by rendering the real fonts]
Font sizes below are em sizes in proof pixels, found by rendering the measured lines in the real
fonts and matching ink width and height against the scans.
- **Title**: Trajan Pro Bold ≈ **97 px** (*Village*, *Library*). Rendered width runs 2–3% wider
  than the scan, so the real titles are very slightly tightened or condensed [to check].
- **Type line**: Trajan Pro Bold ≈ **80 px** ("Action").
- **Default body size**: Times New Roman ≈ **85 px**, line pitch 91–92 px (leading ≈ 1.08 em),
  ≈ 11 pt on a 59 mm card. Nearly every card with normal text uses exactly this size; text **only
  shrinks when it doesn't fit**. Smallest seen: pitch 70 (*Black Market*), 75 (*Soldier*),
  78 (*Peddler*).
- **Bold vanilla lines** ("+1 Card", "+2 Actions", "+1 Buy" on their own line): Times Bold
  ≈ **90 px** (≈ 1.05× body) but with a **taller line pitch, ≈ 100–108 px**. Most of the extra
  height is line spacing, not font size.
- Bold keywords are also bold **inside sentences** ("Otherwise, **+3 Cards**.", "for **+2 Actions.**").
- **Paragraph spacing**: separate paragraphs get an extra gap of about 0.3–0.5 line (*Vampire*,
  *Old Map*, *Bat*).
- Each line is **centered**. Some cards look justified (*Soldier*'s Fugitive line) [to check].
- **Italic** is used for "(This is not in the Supply.)", "Heirloom: …", and a few reminders.
- Text is **vertically centered** in the space it has; with few lines the block sits in the middle
  of the box, not at the top.

### Dividing line [measured, n=70]
- **684 px wide** (54% of card width) in the vast majority; 652 on the old 1st-edition Mill;
  755–772 on a few cards. Centered at x = 630. Thickness ≈ 7 px, solid black (white on Night).
- Vertical position varies (y 1220–1580, median 1430). It splits the box between the two sections,
  with roughly equal padding above and below. It is **not** always the box midpoint: a short top
  section sits higher.
- Gap from the divider to the next text line ≈ 0.5 line.

### Symbols in text
- **Inline coin**: about the height of a capital plus a little (≈ 75–85 px across at default
  size), number in Minion Black. Preceded by "+" for gains: "+ (1)" with a small space.
- A **"+(2)" line on its own** (Black Market, Soldier) sets the coin larger (≈ 1.2×).
- **Inline VP shield**: slightly taller than the caps. A bold number comes before it
  ("Worth **1** VP per…", "**2** VP").
- **Big symbol lines** (Treasure value, VP value at the top of the box: Masterpiece, Tunnel,
  Stronghold, Pasture): the coin is ≈ 230 px across; for VP, a bold number ≈ 200 px tall plus a
  shield ≈ 230 px tall. Big-symbol band height median 219 px [measured].
- Debt (hexagon) and Potion (flask) appear inline and in costs; Sun (Rising Sun) inline.

### Text-box measurements from the renderer comparison (2026-11-20) [measured]
Found by comparing rendered text bands with scans (`src/dev/measure.ts`; ink = difference from a
render without text, so frame texture doesn't count). Implemented in `src/text/layout.ts`.
- Body 85 px / pitch 92 confirmed (Chapel's lines match the scan to 2–5 px in width).
- **Vanilla lines**: 90 px bold, pitch **108** (Village, Old Map), **100** when space is tight
  (Peddler, Mill). No paragraph gap between consecutive vanilla lines.
- **Paragraph gap** ≈ 33 px extra (Old Map, Vampire); some cards spread more (Militia 55, Cellar
  much more): hand-set.
- **Divider**: rule center 47–60 px below the ink above (median ≈ 54), 47–55 px above the next cap
  line (≈ 50); down to ≈ 30 on full cards (Coin of the Realm, Caravan Guard).
- **Inline coin** ≈ 1.12 em (95 px at body size), centered 0.235 em above the baseline, so it
  hangs ≈ 27 px below the baseline. A lone "+$N" line's coin ≈ 1.15 em (103 px at 90 px),
  centered 0.33 em above the baseline; the "+" sits ≈ 16 px left of it.
- **Inline VP shield** ≈ 0.87 em tall, bottom ≈ 10 px below the baseline (Gardens).
- **Big coin** ≈ 240 px (24 Treasure cards; Coin of the Realm 201, Humble Castle 220: shrunk to
  make room, before the text shrinks).
- **Big VP**: Times Bold number with ink ≈ 170 px tall (≈ 252 px font), shield ≈ 240 px tall,
  ≈ 40 px apart, the pair centered ≈ 20 px left of the card's center (Tunnel, Stronghold).
- **Shrinking**: real cards tighten the gaps and shrink big symbols first; when text must shrink,
  vanilla lines shrink less than body text (Caravan Guard: body 0.90, vanilla ≈ 0.94; Black
  Market keeps its "+$2" line full size while the body goes to 0.76).
- **Vertical position**: block (first ink top → last baseline) centered at y ≈ 1420 on average
  (individual cards 1393–1432); usable range ink top ≥ 1100, last baseline ≤ 1735.
- **Line breaks** are hand-set: some balanced (Chapel), some greedy (Bat, Moat, Caravan Guard).
  Weighted balancing (last line's slack ×0.6) matched 58 scans better than greedy (mean
  horizontal error 39 vs 60 px). Real lines can run nearly edge to edge (≈ 1070 px).
- Printed text uses curly apostrophes and quotes (player’s); the card data has straight ones.

---

## 4. Costs, values and other badges
- **Cost**: coin bottom-left (§2). Variants: `*` superscript at upper right of the coin (Bag of
  Gold "0*"), `+` superscript (Peddler "8+"), Potion flask overlapping to the right of the coin,
  Debt hexagon instead of or next to the coin (*Engineer* shows a debt hexagon only; *Fortune*
  shows coin 8 + debt 8 side by side).
- **Treasure value** in the title banner corners (§2), plus the big coin in the box.
- **VP** big symbol in the box for Victory cards; Estates/Provinces as base cards.
- **Set icon** at the right end of the type banner (black, or colored for some sets/editions).

### Cost and symbol measurements (2026-11-20) [measured]
- **Cost layouts** (portrait, coin center (144, 1854), 141 px): debt alone = hexagon 153 × 133
  centered ≈ (140, 1841) (Engineer, Overlord); coin + debt = hexagon 21 px right of the coin
  (Fortune); coin + potion = potion 75 × 122 px, 17 px right of the coin, ≈ 4 px lower
  (Alchemist); $0 + potion = potion alone at the coin's place (Vineyard). `*` / `+` marks: small
  Minion glyph at the digit's upper right, digit shifted left (Peddler "8*", Bag of Gold "0*").
- **Debt**: copper hexagon with a **white** Minion number (costs and text). Inline ≈ 1.07 em tall
  (Capital). Asset extracted from Engineer/Overlord/Fortune costs (`assets/symbols/debt.png`).
- **Sun** (Rising Sun): `{sun:+}` is printed **"+1 ☀"**: bold "+1" at vanilla size, ≈ 19 px gap,
  then a flat matte yellow 7-pointed star 92 × 94 px (≈ 1.04 em), centered 0.31 em above the
  baseline (Kitsune, Mountain Shrine, River Shrine). The wiki's Sun.png is a glossy 157 px
  rendering that doesn't match print; the asset is extracted from the three scans.
- **Potion**: the wiki Potion.png (167 × 270) matches print.

---

## 5. Colors

### Color roles
A card has up to **two displayed colors**, applied to:
1. **Banners** (title and type scrolls) and the **side ribbons**: one color → solid; two colors →
   **color 1 on top, color 2 below**, split along a **shallow "dip"** [measured on *Caravan Guard*
   and *Tunnel*, the same shape on both]:
   - Across the middle the boundary is almost flat, a little **below** the banner's center: title
     banner (y 48–215) split at y ≈ 147–157, type banner (y 1775–1915) at y ≈ 1850–1863. So
     color 1 covers about the top 60%.
   - At both ends it **curls up** toward the top of the scroll (title: y ≈ 127 at x = 60,
     ≈ 142 at x = 120, ≈ 144 at x = 1140). The left end rises a little more than the right.
   - The edge itself is rough and brushed, as if painted (a mottled 10–20 px transition), not a
     clean line.
   - It is the same mask on every card, so extract it once and reuse it (not a vertical half,
     and not the old generator's whole-card overlay).
2. **Text box**: one color → a light tint of it (Action → light grey parchment, Treasure → khaki,
   Victory → green, Reaction → blue, Duration → orange, Reserve → tan). Two colors → **color 1 at
   the top fading into color 2 in the lower ≈ 40–50%** (*Mill*, *Tunnel*, *Humble Castle*, *Caravan
   Guard*). This is the "subtle vignette along the bottom". The old generator's half/half overlay
   is wrong.
3. **Night** never colors the banners. It turns the **text box black** (white text) and leaves the
   banners to the other colors.

### Which types have colors [measured over all type combos in the sample]
- Colored: Action (white/grey), Treasure (gold/yellow), Victory (green), Curse (purple),
  Reaction (blue), Duration (orange), Reserve (tan/brown), Night (black box), Ruins (brown),
  Shelter (reddish), plus landscape types.
- **Uncolored** (text only): Attack, Command, Traveller, Doom, Fate, Liaison, Prize, Reward, Loot,
  Looter, Knight, Castle, Gathering, Augur, Clash, Fort, Odyssey, Townsfolk, Wizard, Omen, Shadow,
  Spirit, Zombie, Heirloom.
- Prize/Reward cards (*Bag of Gold*) show a cream/ivory banner [observed] [to check: possibly
  1st-edition art].

### Choosing the two colors
1. Drop uncolored types. Set Night aside (it only affects the box).
2. **Action is dropped when a modifier color is present** (Duration, Reaction, Reserve):
   Action-Reaction (*Moat*) is solid blue, Action-Duration solid orange, Action-Reserve solid tan.
   Action stays when paired with Treasure or Victory (*Crown* white/yellow, *Mill* white/green).
3. Order what is left by priority **Action > Treasure > Duration > Reserve > Victory > Reaction**
   and take the first two. This fits every example:
   *Astrolabe* Treasure/Duration, *Fool's Gold* Treasure/Reaction, *Coin of the Realm*
   Treasure/Reserve, *Humble Castle* Treasure/Victory, *Stronghold* (Action-Victory-Duration)
   Duration/Victory, *Distant Lands* (Action-Reserve-Victory) Reserve/Victory, *Tunnel*
   Victory/Reaction, *Caravan Guard* (Action-Duration-Reaction) Duration/Reaction.
4. Night alone: banners are dark grey and the box near-black (*Bat*). Some wiki scans show these
   tinted slate blue (*Vampire*); those scans are incorrect (confirmed by the user), see §10;
   Night with another color: that color's banners (*Ghost Town* orange; *Werewolf* white).

The generator should apply these rules automatically from the type line but **always allow a
manual override** (any color in either slot, custom colors, swap).

---

## 6. Landscape cards (2016 × 1260)
Events, Landmarks, Projects, Ways, Allies, Traits, Prophecies, States, Artifacts, Boons and Hexes all
share one landscape layout (Boons and Hexes too: they are landscape cards). Measured on scans
(Alms, Aqueduct, Way of the Frog, Cheap, Growth, …) and the per-type plates [measured]:
- **Metal filigree frame**, the same image on every type (pixel-registered like the portrait
  frame), except **Boons**, whose frame is gold.
- **Title plate** x 579–1416, y 42–131, colored by type. Title: Trajan small caps, centered
  x ≈ 1008, ≈ 100 px (cap height ≈ 78), shrunk to fit ≈ 790 px (Band of Nomads, Lost in the
  Woods), the letters always centered on y ≈ 86.5 (14 cards). **Ways use a fixed smaller title,
  ≈ 63 px** (cap ≈ 47, all 6 Ways measured, even Way of the Ox).
- **Corner ribbon** x 1646–1949, y 57–360, colored by type, with the type name in Trajan small caps
  at 45°, reading down to the right. Size, sideways stretch and position differ per type (fitted
  values: `RIBBON_WORD` in src/render/landscape.ts), relative to the ribbon's center (1830, 168). Traits have no ribbon.
- **Cost coin** (Events, Projects) top left, the same 141 px coin as portrait costs, centered
  ≈ (136, 140).
- **Art window** x ≈ 85–1928, y ≈ 150–888 (frame opacity mask from 95 cost-free scans).
- **Text box** x 80–1929, y 895–1189, colored by type; same text rules as portrait (body 85 px,
  divider, symbols). Set icon in the box's top-right or bottom-right corner.
- **Bottom bar** (y ≈ 1185–1235) colored by type (grey, orange on States, gold on Boons, dark on
  Prophecies); **credits in bold Times** ≈ 44 px, baseline ≈ 1218, left x ≈ 112, right ≈ 1906,
  black (white on the dark Prophecy bar).
- **Traits**: title plate says "Trait"; the trait's name runs vertically on two side panels
  (x 33–135 and 1892–1993, y 214–1075; left reads upward, right downward), Trajan ≈ 97 px
  ("Cheap" 336 px long), centered on y ≈ 645; narrower text box
  x 155–1873, y 909–1189.
- Colors by type: Event grey, Landmark green, Project salmon, Way light blue, Ally tan parchment,
  Trait lavender, Prophecy teal, State white (orange bar), Artifact tan-orange, Boon yellow/gold,
  Hex purple.
- **The box and title-plate parchment is a cloudy texture that differs on every card** (not one
  shared image), so a median of many cards is blotchy. Plates use one representative card's
  texture with the text inpainted (see "Landscape assets" below).
- **Line breaks on landscapes** mostly fill the first line (Alms, Lost in the Woods, Deluded), so
  landscapes break greedily (`lastLineWeight` 0); some cards break at sentences or clauses and
  use slightly smaller text (Band of Nomads, Bad Omens, Aqueduct): hand-set, use `{br}`.
- **One color per landscape** (user decision 2026-11-20): real landscapes are never two-colored, so
  the app only offers a single color for them (no split banners or two-color boxes).

### Landscape assets (tools/extract/landscape.py)
`plates` (masked median per type, `ls_plate_<type>.png`), then `build`: frame / ribbon / bar from
the median, box + title + Trait-panel texture from the card with the least ink (two-pass ink
detection, both set-icon corners always inpainted), credits erased row by row (the bar is
horizontally uniform), cost-coin corner taken from the coin-free Landmark plate. Outputs
`assets/landscape/<type>.jpg` (art window black) + `alpha.png` / `alpha_trait.png`.
Wiki note: many scans were renamed to `Name~English~Year.jpg`; the image path is
`/images/<md5[0]>/<md5[0:2]>/<file>` with md5 of the file name, so stale URLs can be rebuilt
(`research/fetch_refs.py` now does this automatically). Some Renaissance scans are ≈ 1974 × 1214
and are skipped (not pixel-registered).

---

## 7. Formats: in and out of scope
**In scope**: portrait cards (Kingdom, non-Supply, Heirlooms, Travellers, Night, …) and landscape
cards (Events, Landmarks, Projects, Ways, Allies, Traits, Prophecies, States, Artifacts), each
landscape in one color. Boons and Hexes still need checking against scans.

**Out of scope** (user decision 2026-11-20): base cards (Copper/Estate layout), double cards,
pile markers and player mats. The old generator had them; the new one won't.

---

## 8. The old generator (shardofhonor/dominion-card-generator, forked to adambyle/)

**Structure**: one 1,700-line `legacy/main.js` (global state, DOM ids, closures) + `index.html` + a
service worker. Six hard-coded "templateSize" layouts (card, landscape, double, base, pile marker,
mat), each a block of magic numbers. State is saved in the URL query string; favorites in
localStorage.

**Rendering**: 1403×2151 portrait canvas (includes bleed + rounded corners). Layers, in order:
art → `CardColorOne` (grayscale parchment) tinted → optional `CardColorTwo` (half-card overlay) →
`CardGray` (black edge, divider bar, flourishes) → `CardBrown` (rods) → `DescriptionFocus`
(lightening patch) → text. Tinting is per-channel multiply + offset
(`[r,g,b, fadeR,fadeG,fadeB, accent…]`), with 20 preset factor lists.

**Text engine**: a home-made line breaker with shrink-to-fit (64pt → 16pt in 2pt steps), regex
"boldable keywords" (+N Card/Action/Buy/Coffer/Villager, Favor), icon tokens (`$ @ ^ % # * §`)
followed by numbers, `-` alone on a line = divider, `[i]` italic, a hard-coded list of italic
phrases, single-icon lines drawn huge.

**Problems** (what the rebuild fixes):
1. **Assets**: the white plate came from erasing text out of a scan, which left blotches and
   uneven patches; jagged alpha edges; the grey/brown layers don't line up perfectly with the
   parchment; the "DescriptionFocus" patch is a visible rectangle.
2. **Two-color cards**: drawn as a half-card overlay (top/bottom halves of the whole card) instead
   of split banners + gradient box (§5). Action isn't dropped for Duration/Reaction/Reserve.
3. **Recoloring**: RGB multipliers can't reproduce the real palettes (the real green/blue/orange
   are hand-painted tints of the same texture); Night is a blunt darken.
4. **Typesetting**: one font size for the whole description; bold lines not upsized properly; no
   paragraph spacing; divider always at the bar, fixed width relative to center; big symbols placed
   with magic offsets (`localY += 115 - scale*48`); icon numbers positioned by a tangle of scale
   cases; the type line is squeezed via hand-tuned left/right numbers; no control over vertical
   placement.
5. **No fine control**: per-block size, spacing, symbol scale, divider position/width, title
   size, art crop handles: none of these exist; everything is automatic or a magic constant.
6. **Engineering**: fonts from third-party URLs, a paid CORS proxy for remote art, global
   mutable state, no tests, no way to compare with real cards.

**Worth keeping**: URL-shareable state (but as compressed JSON), favorites/export/import, local
image upload, art pan/zoom, custom icons and colors, multiple languages' keyword lists, the set of
supported formats.

---

## 9. Measurement tooling (in `research/`)
- `fetch_refs.py <outdir> <File names…>`: download full-res wiki files using the randomizer manifest.
- `cards.py`: scan filename → card record.
- `grid.py`: crop + labeled coordinate grid, for reading positions by eye.
- `measure.py [--summary]`: per card: title/type text boxes, cost coin box, text-box background
  luminance (Night detection), and text bands classed as text / rule / big symbol.
  Known weaknesses: inline coins can merge two lines into one "big" band; some 1st-edition scans
  are low-res; landscape cards are skipped.
- Output of the last full run: `research/out/measure.jsonl` (201 portrait cards).

Next tools to build: masked-median plate extraction, recolor-map fitting, two-color mask
extraction, an OCR-free "layout signature" (per-line size/position) for comparing a render with a
scan, and a diff viewer.

---

## 10. Frame assets: how they were extracted (tools/extract/)
Run in order; intermediates go to `research/out/extract/` (git-ignored), finished assets to
`assets/portrait/` (committed, ~7 MB).

| Step | Script | What it does |
|---|---|---|
| 1 | `plates.py` | Masked median per color group (72 Action cards, 23 Treasure, ...). Three passes: mask what deviates from the current estimate, dilate, re-median. Scans are pixel-registered (frame regions agree within ±1 px), so no alignment step is needed. |
| 2 | `alpha.py` | Frame opacity over the art window by "matting with many backgrounds": pixels whose value stays constant across 72 different artworks are frame. Robust statistics (median absolute deviation), then speck/hole cleanup. Result: solid ribbons and banner edges, a clear art window, soft edges only at boundaries. |
| 3 | `finish.py` | Turns the Action median into `frame_action.png`: inpaints the baseline specks left by titles/types, patches the cost coin and set icon with nearby banner texture, blacks out the credits, attaches the alpha. |
| 4 | `recolor.py` | Per region (title banner, type banner, ribbons, text box) fits a LUT: Action luminance → target RGB. The "colorable" mask (what takes the card color) is found by comparing the colored plates with the Action plate; metal, wood and margins are shared. |
| 5 | `synth.py` | Banners and ribbons: colored = LUT(Action texture) + a smooth per-color light field. Clean, hole-free, with the exact shared texture. |
| 5b | `box.py` | Text box: neutral Action parchment + a smooth measured color-shift field per color (from one representative printing, text masked, holes filled by heavy normalized smoothing), plus the Night parchment LUT and the two-color style parameters. |
| 6 | `masks.py` | Solves, per two-color card, how much of color 2 shows at each pixel (projection between the two synthesized plates), ignores ink, takes the median over ~30 cards. |
| 7 | `export.py` | Writes `frame_action.png`, `regions.png` (label map), `split.png` (color-2 amount on banners/ribbons), `fields/*.png`, `colors.json` (LUTs + box gradient). |
| – | `compose.py` | Reference compositor using only the assets (the model the JS renderer will port). `--check` compares a composed frame with every scan. |

### Findings from extraction
- **Text-box vignette**: a single-color box is not evenly tinted. The color is strongest along the
  edges and fades toward a paler center (how pale varies by color: Victory's center is nearly
  neutral, Reaction's stays bluish). This is the real version of the old generator's
  "DescriptionFocus" patch. The box keeps the neutral parchment's texture; only a smooth color
  shift is added (an earlier LUT-based attempt made the texture too prominent and blotchy).
- **Two two-color box styles** (Dominion uses both; the user can pick, default per pair):
  - *edge*: the tint stays on the edges; color 1 on the upper part, color 2 on the lower part,
    switching halfway down the sides (y ≈ 1340–1490); the center stays neutral.
    Mill, Island, Crown (Action on top, so the top edges stay grey), Astrolabe, Distant Lands,
    Coin of the Realm.
  - *fill*: a two-tone box, upper part filled with color 1, lower part filled with color 2,
    switching at y ≈ 1350–1470. Tunnel, Caravan Guard, Fool's Gold, Humble Castle, Stronghold.
    Default whenever color 2 is Reaction, and for Treasure/Victory and Duration/Victory.
- **Box colors can differ from banner colors**: the Duration-Reaction cards (*Caravan Guard*,
  *Pirate*, *Stowaway*) have orange/blue banners but an Action-grey → Reaction-blue box
  (`box_colors()` in `common.py`).
- **Ribbons have their own split**: on two-color cards the upper ribbon pieces take color 2 and the
  lower ones color 1 (measured, stored in `split.png`).
- **Banner split shape**: rebuilt from a smoothed boundary line measured per column (title
  banner: y ≈ 151 in the middle, dipping to ≈ 125 near the ends; type banner: flat at
  ≈ 1850–1858), held flat beyond x 60–1200 so color 2 never creeps up the scroll ends. Color 1
  runs all the way to the edges in the upper half (user-confirmed on Mill). The measured rough,
  brushed edge is kept within 14 px of the line. Under the cost coin (never visible) the type
  banner's line is held flat from x = 250.
- **Bottom-banner flaps**: the tips of the type banner wrap around the wooden rods and peek up
  into the bottom corners of the text box (y ≈ 1670–1790). They are part of the banner and take
  color 1 (white on Mill, orange on Ghost Town). The banner's real top edge (y ≈ 1777–1785 across
  the middle) and the flaps are found on the Night-Duration plate, where the box is black and the
  banner orange (`flaps()` in `recolor.py`).
- **Night**: the intended look is neutral: grey banners, near-black box (*Bat*, *Changeling*,
  *Exorcist*). Some wiki scans are tinted slate blue (*Devil's Workshop*, *Monastery*, *Night
  Watchman*, *Vampire*); the user confirmed those scans are incorrect and the black ones are
  representative, so blue scans are excluded from extraction and from `compose.py --check`
  (detected by `blue_night()` in `plates.py`). Night next to
  another color: near-black box with that color faintly on the edges (*Ghost Town*).
- **Printings differ** (a publishing inconsistency): the same color was printed with visibly
  different tints in different sets (Duration boxes come in at least three). Each set's printing
  is internally consistent. Per color we use the middle printing by edge brightness, pooled with
  every card of matching tint; averaging printings per channel gives a muddy color no card has.
  Action cards reproduce to scan-noise level (mean error 7.2/255); single-color boxes to 6–14.
- Not yet extracted: Curse, Ruins, Shelter (no usable scans with a text box / URLs stale),
  Heirloom scroll, Traveller arrow, base-card (no text box) layout, landscape frames, symbols.
