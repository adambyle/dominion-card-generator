# Data and image sources

## Card data: the dominion-randomizer project

A sibling folder (`../dominion-randomizer`; set `RANDOMIZER_DIR` if it is elsewhere). **Read only:
never edit it from here.**

- `src/data/cards.json`: 850 cards, plus `boxes` (editions and release dates) and `sets`. A card has
  `name`, `set`, `boxes`, `kind`, `types`, `cost {coin, debt, potion, extra}`, `text`, `text2` (below the
  dividing line), `illustrator`, `wikiTitle` and `image` (scan name when it isn't `<wikiTitle>.jpg`).
  - `kind`: `kingdom`, `landscape`, `nonSupply`, `pileMember` (one card of a split pile), `status`
    (Boons, Hexes, States, Artifacts), `basic` (which includes Ruins).
  - `text` uses the markup described in [generator.md](generator.md#text-markup). It holds the
    *current* wording, which sometimes differs from the scanned printing (Caravan Guard). Those cards
    can never match their scan.
- `tools/carddata.py` copies the second-edition cards (those in `research/printings.json`) to `assets/cards.json`,
  which the app offers as starting points. Run it again when the randomizer's data changes.
- `research/previews.json` holds the previewed cards of a coming set (Arcana), in the same form, taken from the wiki by
  hand. `tools/carddata.py` and the developer tools add those that the randomizer doesn't have yet. Add new
  previews there; once the randomizer has the set, empty the file.
- `research/game.json` is what the app has to know about the game itself: every type with its kind, set and pile size, the sets, which set
  a symbol belongs to, and piles of unusual size. From the wiki, December 2026; [dominion.md](dominion.md) explains it. `src/library/game.test.ts` holds
  the app to it, so a new set or type goes in here first and the test then names what the app lacks.
- `data/raw/wiki-images.json`: file names, URLs and sizes of the wiki's images.

## The Fan Card Creation Guide

`server/skill/guide.txt` is the whole text of the wiki's guide by rinkworks, Aquila and others, as of 24 December 2026, for the user's [agents](agents.md#knowledge). It is used with permission. The wiki's license is Creative Commons
Attribution-NonCommercial-ShareAlike, so its authors and that license are named wherever the text is given, and it stays apart from our own. It was converted to Markdown without links and pictures; no word was changed. To renew it, the user passes the wiki's bot check in a browser.

## The rules pages

`server/skill/rules.txt` has 118 pages of the wiki as of 27 December 2026, on the same terms and under the same license as the guide above: its category of rules with the errata of all years, and the pages of types and mechanics that the rules name. Left out: strategy, trivia, translations, galleries, rules that no longer hold, and lists of cards, which
`find_real_cards` answers. No word of the rest was changed. 

`server/skill/rulings.txt` has the FAQ sections of the pages of single cards, taken the same day on the same terms: the official answers and other clarifications, without those that no longer hold, and only for the cards in `assets/cards.json`. In bulk, the wiki's API gives the source of 50 pages at once (`action=query&prop=revisions`) and renders many sections at once
(`action=parse`); its Cargo tables have card data, but no rulings.

## Scans: the Dominion Strategy Wiki

Full card scans, normally 1260 × 2016, from `wiki.dominionstrategy.com`.

- Images download directly. **Wiki pages sit behind a bot check**: ask the user to pass it in a
  browser; never try to get around it.
- Files are named `Name~English~Year.jpg`, and the path comes from the MD5 of the name
  (`wiki_url()` in [tools/wiki/wiki.py](../tools/wiki/wiki.py)), so a stale URL can be rebuilt.
- `research/wiki_versions.txt` lists every English version of every card, as of 2026-12-21.
  `2S~`, `MF~` and `TGG~` are other makers' scans and `P` marks photos; none of them are used.
- Keep downloads gentle: the scripts use 3–4 connections with short pauses and a generic client name.

### Card backs

`assets/backs` has the usual back upright, the same lying on its side for landscapes, and the back of randomizers, which has a blue border instead of tan. Each is a whole card: 59 × 91 mm at 600 dpi, with the
art, 51 × 83 mm, in the middle and 4 mm of black around it. [tools/backs/build.py](../tools/backs/build.py) makes them from `research/backs` (not in the repo):

- `back_scan.webp`: a scan the user found, 768 × 1146 pixels, which is a card with 3 mm of bleed at 300 dpi.
- `Randomizer.jpg` from the wiki, 296 pixels wide: only for the blue of the border.
- `shadow/*.jpg`: the wiki's backs of the five Shadow cards (630 × 1008, at the scale of the fronts), for [tools/backs/shadow.py](../tools/backs/shadow.py). What all five share is the stone frame and the parchment banner; the
  script takes the art and the words away and makes `assets/backs/shadow.webp` (1260 × 2016). The frame's inner shadow is a blur fitted to the scans.

The size of the art was measured on this scan, on a scan of a real card and on the wiki's 600 dpi `Stash~Back~German~2019.jpg`; they agree to 0.2 mm. The wiki's own picture of the back (`Card_back.png`) is
too pale and too blue: three scans of real cards agree on teal.

### Other languages

The names of types are on each type's page (*Trivia → In other languages*), or in the names of cards called like the type (Curse, Knights,
Castles). Card texts are in each card's language table (`CardLangVersion`), where `'''` marks bold, but not reliably: whether something
prints bold was checked on scans (`Druid~German~2018.jpg`). The words are in `src/editor/languages.ts`, taken in December 2026 from 136 cards.

### Which printings to trust

The user's rules, enforced by [tools/wiki/editions.py](../tools/wiki/editions.py):

1. **Second edition only.** Cards found only in first-edition boxes (Taxman, Oracle...) are left out,
   and so are first-edition printings of cards that stayed.
2. **The base set uses its 2016 images.** The newer (2021) ones on the wiki were made with another card
   generator and are inaccurate.
3. Edition first, size second. The 2024 Cornucopia & Guilds scans are half size: fine for comparing,
   not used to build assets.
4. **Empires** has its own formatting and stays out of averages.

The result is `research/printings.json` (`{file: [version, width]}`, 793 cards), which the dashboard,
the editor's compare view and the asset pipeline all follow.

## What is in `research/`

Data only; the scripts are in `tools/`.

| Path | In git | Contents |
|---|---|---|
| `cards/_fits.json` | yes | Line breaks, sizes and spacing read off 654 scans |
| `cards/_titles.json` | yes | Lettering of 72 landscape titles |
| `cards/<Name>.json`, `cards/_marks.json` | yes | Hand-corrected cards and the user's marks, once there are any |
| `icons/` | yes | The wiki's set icons, the source of `assets/icons` |
| `printings.json`, `wiki_versions.txt` | yes | Chosen printings; all versions on the wiki |
| `previews.json` | yes | Previewed cards of a coming set |
| `ref/` | no | The scans in use (≈ 840, 560 MB) |
| `ref_formats/` | no | The Bane marker and real player mats, from the wiki |
| `ref_old/` | no | Scans that were replaced by a better printing |
| `ref_history/` | no | All full-size printings of the base-set cards |
| `ref_lowres/` | no | Low-resolution scans that were replaced |
| `sym/` | no | The wiki's symbol images |
| `backs/` | no | The wiki's card backs |
| `out/` | no | Everything the tools write: `extract/`, `dash/`, `renders/` |

To fetch the scans on a new machine (they are copyrighted: **never commit them**):

```powershell
python tools/wiki/fetch_all.py
```

```powershell
python tools/wiki/editions.py
```

The second replaces wrong printings and rewrites `printings.json`; `--dry` only reports.
`fetch_history.py [set]` fetches every printing of a set. If a new set comes out, update the
randomizer's data first, then `wiki_versions.txt`. Previewed
cards have no printing year in their file names yet and are not in `printings.json`.

## Fonts

The app reads their outlines for SVG and PDF with [opentype.js](https://github.com/opentypejs/opentype.js) (MIT), loaded on the first such export.

`fonts/` is git-ignored: the user holds the licenses. **Never commit them**; the published build
bundles them instead (the user's decision). The app needs `Trajan Pro Bold.ttf`, `times.ttf`, `timesbd.ttf`, `timesi.ttf`,
`timesbi.ttf` and `MinionStd-Black.otf`, and names any that are missing.

The deploy workflow downloads these files from the live site and checks them against `.github/fonts.sha256`. When a font is
added or changed, update that file and run `npm run deploy` once on a computer that has the font, before pushing.
