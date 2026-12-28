# How cards are formatted

Measured on second-edition scans, in **proof pixels**: portrait 1260 × 2016, landscape 2016 × 1260
(the size of the wiki's scans, about 540 px per inch). Text sizes are em sizes.

The numbers in use are the constants in the code, which are medians over hundreds of cards:
`DEFAULT_LAYOUT` ([card.ts](../src/render/card.ts)), `DEFAULT_TEXT_STYLE`
([layout.ts](../src/text/layout.ts)), `LANDSCAPE_LAYOUT` ([landscape.ts](../src/render/landscape.ts)) and
`SET_STYLE` ([sets.ts](../src/render/sets.ts)). If this page and the code disagree, the code is right.

## Typefaces

| Use | Face |
|---|---|
| Titles, type line, landscape ribbons | Trajan Pro Bold; its lowercase is small caps |
| Text, credits, Heirloom and Study banner | Times New Roman, regular / bold / italic |
| Numbers in coins and debt | Minion Std Black. Two digits are 5.5 % smaller and nearly touch: "10" is 115 px wide in a 141 px coin |

Player mats have faces of their own, which the app doesn't have and replaces with those of cards: the text looks like Barbedor (Linotype; Bold on the English Favors and Coffers mats, about Medium on the German Exile mat),
compared by eye with samples; the title is another one, with flat serifs, not identified.

Printed text uses curly quotes and apostrophes; only Devil's Workshop has a straight one in its title.

## Portrait

| Part | Where and how |
|---|---|
| Title banner | y 48–215. Title 99 px centered on x 630, baseline 170.5, shrunk to fit 900 px (790 between corner values) |
| Treasure corner values | 141 px coins centered on (136, 135) and (1115, 135) |
| Fortune's ×2 | the 2 as large as ever (97 px), 13 px right of the coin's middle and 4 px up; a drawn × 43 px wide, 38 px left and 2 px down (`TIMES` in `paint.ts`) |
| Art window | x 60–1197, y 205–1062; runs under the banner and ribbons |
| Text box | parchment x 75–1185, y 1085–1765; text x 95–1165, y 1100–1735 |
| Type banner | y 1775–1915. Type line 82 px, baseline 1878, centered on x ≈ 676 (660 in the base set and Intrigue) |
| Cost coin | 141 px, centered on ≈ (143, 1854). A wider cost pushes the type line right |
| Set icon | center ≈ (1176, 1855), ≈ 78 px high; measured per set in `assets/icons/icons.json` |
| Credits | white Times 41.5 px, baseline 1976: "Illustration: Name" from x 75, "© YEAR Rio Grande Games" to x 1190 |
| Heirloom banner | yellow, at the bottom of the text box from y 1660; text 74 px. The text area then ends at y 1672 |
| Study banner (Learning) | purple, in the same place but wider and from y 1646; white text 82.4 px, baseline 1755. The text area then ends at y 1650 |
| Traveller arrow | pale watermark behind the text, x 449–803, y 1130–1722 |

A type line that is too wide first loses the spaces around its hyphens, then shrinks. Four or more
types take two lines at 66 px.

## Text box

- **Body** 82.4 px, line pitch 1.1165 em (92 px). Every card uses this size until its text stops
  fitting.
- **Vanilla lines** (all bold, or a lone "+$2"): 84.5 px bold, pitch 1.278 em, no paragraph gap
  between them. Vanilla phrases are also bold inside sentences.
- **Paragraph gap** 33 px extra. **Dividing line** 684 × 7 px, black (white on Night), 67 px below the
  text above and 62 px above the text below.
- Lines are **centered**, and the whole text is centered on y ≈ 1425. Lists ("Choose one: ...") align
  left as a block that is itself centered.
- **When it doesn't fit**: gaps tighten and big symbols shrink a little, then the text shrinks. Vanilla
  lines and symbols shrink only by the square root, so they stay larger than the text beside them.
- **Line breaks** are set by hand on real cards, some balanced and some greedy. Ours are balanced
  (landscapes: greedy); real cards' breaks are stored in `research/cards/_fits.json`.

### Symbols in the text

Heights beside 82.4 px text:

| Symbol | Inline | Alone on its line | As a big value |
|---|---|---|---|
| Coin | 103 (some sets 98.5 or 93; Ways 87) | 104 | 246 |
| Debt | 98.5 | 110 | |
| VP shield | 86.5, its number in bold text before it | | 240, number 252 px |
| Book | 83, 100 wide | | 0.8 of a coin |

**Shadow.** Coins, debt and VP cast a soft black shadow to the lower right, in texts and costs alike; the Potion, the Sun and the Book have none. It grows with the symbol, so it is measured in shares of its height
(`SHADOWS` in [paint.ts](../src/text/paint.ts)), fitted to stacks of scans divided by the card behind them:

| Symbol | Right | Down | Blur (standard deviation) | Darkness |
|---|---|---|---|---|
| Coin, and the user's own symbols | 0.016 | 0.041 | 0.018 | 0.55 |
| Debt | 0.02 | 0.043 | 0.021 | 0.6 |
| VP shield | 0.039 | 0.063 | 0.065 | 1 |

Numbers sit a hair (1.4 % of the height) above the symbol's middle. `{sun:+}` prints as "+1 ☀".

## Costs

Coin alone; debt alone; coin with debt 21 px to its right and 6 px higher; coin with Potion 17 px to its right; Potion
alone. `*` and `+` are small marks at the number's upper right. Details are at the top of
[cost.ts](../src/render/cost.ts).

## Landscape

| Part | Where and how |
|---|---|
| Title plate | x 579–1416, y 42–131. Title 100 px, centered on (1005, 86.5), shrunk to fit 790 px |
| Corner ribbon | top right at 45°, center (1830, 168), with the type's name. Size, sideways stretch and position are fixed per type (`RIBBON_WORD`); Ally is in full capitals, Study in small ones only |
| Cost (Events, Projects) | 141 px coin centered on (136, 140) |
| Art window | x 80–1935, y 140–896 |
| Text box | x 80–1929, y 895–1189; text up to 1760 px wide, centered on y 1043 |
| Set icon | bottom right of the text box; **top right** on Ways and on everything from Menagerie |
| Credits | bold Times 44 px on the bottom bar, baseline 1223, x 112 and 1906; white on Prophecies and Studies. Printed at 1218; ours is 5 px lower by the user's choice (2026-12-25) |

- **Title sizes by type**: Way 63, Prophecy 91.5, State 83.9, Boon 84.8. Some sets differ too
  (`landscapeTitle`), and 72 cards with hand-squeezed titles are stored in
  `research/cards/_titles.json`.
- **Traits** have no ribbon: the plate says "Trait" and the name runs down the left panel and up the
  right one, 97 px, with a narrower text box (x 155–1873).
- **Studies** are white on purple: title, ribbon, text, credits and set icon.
- States carry no set icon.

## Full art

As on the basic cards of 2016. Constants are in [formats.ts](../src/render/formats.ts).

| Part | Where and how |
|---|---|
| Art | x 40–1220, y 225–1765, behind the frame's uneven edges |
| Title | 114 px, centered on x 631, baseline 206, up to 1010 px wide; 780 between Treasure values |
| Type | 79 px, baseline 1836; centered on x 630, Treasure on 667 |
| Cost, corner values | 141 px coins, centered on (137, 1814), (137, 173) and (1114, 173) |
| Large value | Coin 482 px, its number 83 % of the usual; VP shield 360 px, number 480 px. At the top, a Curse's at the bottom |
| Text | up to 1010 px wide, y 340–1637 |

## Pile markers

As the Bane marker: 2016 × 1260 px. Art x 380–1625, y 208–1069. The title stands on both sides, 136 px, up to 500 px long, read upward at x 156 and downward at x 1862, both centered on y 631. The frame's blue is `#758aa7`.

## Player mats

Real ones are about 125 × 81 mm, with rounded corners; drawn 2952 × 1912 px.

| Part | Where and how |
|---|---|
| Title | 226 px, centered on x 1476, baseline 317; its banner 1478 px wide |
| Text | 108 px, 420–2546 px across, ending at y 1800. Longer text makes the banner higher, upward to y 560 |
| Outline | 88 px (3.7 mm) on all sides. The six colors of the real ones, with purple and white added, are `PLAYER_COLORS` in `model.ts` |

Some mats have an outline (Coffers, Exile, Tavern), some none (Favors); the Tavern mat has neither title nor text.

## Sets that differ

- **Empires** falls between the first- and second-edition styles: looser lines, and two fixed text
  sizes (82 or 66 px) instead of gradual shrinking. It is kept out of all averages.
- **Coins** come in three sizes depending on the set (93, 98.5, 103 px).
- Menagerie, Renaissance, Nocturne and Allies have small differences of their own. All are in
  `SET_STYLE`, and apply only to real cards (`CardDoc.printing`); choosing a set icon in the
  editor never changes the text.
