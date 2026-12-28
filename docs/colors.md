# Card colors

Code: [src/render/colors.ts](../src/render/colors.ts) (tested), mixing in
[src/render/plates.ts](../src/render/plates.ts). `tools/extract/common.py` has the same type rules.

## Which types have a color

| Color | Type | Color | Type |
|---|---|---|---|
| white / grey | Action | orange | Duration |
| yellow | Treasure | tan | Reserve |
| green | Victory | brown | Ruins |
| blue | Reaction | red | Shelter |
| purple | Curse | black box | Night |

All other portrait types are text only (Attack, Command, Looter, Knight, Castle, Heirloom, Learning...).

## Choosing the colors

1. Ruins are brown all over, whatever else they are.
2. **Action drops out** beside Duration, Reaction or Reserve: Moat is solid blue.
3. The rest sort as Action > Treasure > Duration > Reserve > Victory > Reaction > Curse > Ruins >
   Shelter, and the first two are used.
4. **Night** never colors the banners unless it is alone (dark grey banners, white lettering). It
   turns the text box black with white text; another color tints the edges of that box. With one other
   color, the ribbons that would have color 2 (the second twirl and the last curl) are grey.
5. Action-Duration-Reaction cards (Caravan Guard, Pirate, Stowaway) have orange / blue banners but a
   box that goes from Action to Reaction.

| Example | Colors |
|---|---|
| Crown (Action - Treasure) | white, yellow |
| Mill (Action - Victory) | white, green |
| Stronghold (Action - Victory - Duration) | orange, green |
| Distant Lands (Action - Reserve - Victory) | tan, green |
| Tunnel (Victory - Reaction) | green, blue |
| Ghost Town (Night - Duration) | orange banners, black box |

The editor can override either color, force a single one, or use a color of the user's own.
**Night by hand** follows rule 4 as well (`colorOverrides` in [src/editor/model.ts](../src/editor/model.ts)): as one of two colors, in either
order, it makes the box black and leaves the banners to the other. The black box is also a setting of its own (`EditorDoc.night`), so it goes with
two other colors (Action - Treasure - Night), and in any color: with `EditorDoc.boxColor` the box is Night's plate without its black (`CardColors.box`), and the ribbons
that would be grey have that color too. On landscapes `boxColor` is the text box's color (`wide`).

Types count in any language ([editor.md](editor.md#other-languages)).

## Colors of types, by the set

A set can give any type a color (`SetRecord.typeColors`): a built-in one or one of its own. `resolveColors(types, own)` takes these before the rules
above. A type without a color counts like the others then, after Action, so with a color for a type Dream, Action - Dream shows that color alone, and Treasure - Dream both.
A color chosen on the card still wins. `colorsShown` in `model.ts` tells which colors a card ends up with.

## Two colors on one card

- **Banners and ribbons**: color 1 above, color 2 below one hand-drawn line that is the same on every
  card (`split.png`). Ribbons change color piece by piece. The tips of the bottom banner that curl
  into the text box keep color 1. Metal, wood and margins come from plate 1.
- **Ribbon shapes**: Duration, Reaction and Night have their ribbons some 24 px higher than the others. Where the
  two plates differ, and on Duration-Reaction and Night cards, the ribbons keep plate 1's shape and light and dark,
  painted in color 2 (`twirls.png`; `ribbons` in [src/render/plates.ts](../src/render/plates.ts)). Only Stronghold
  (Duration-Victory) and Hovel (Reaction-Shelter) are printed with color 2's ribbons at the lower height.
- **Text box**, in one of two styles, chosen per pair (`fillPairs` in `plates.json`):
  - *fill*: a flat tint per color across the whole box, blended from top to bottom along a measured
    curve. All Reaction and Shelter pairs, all Victory pairs but Action-Victory, and
    Treasure-Reserve.
  - *edge*: only the edges are tinted, color 1 above and color 2 below; the center stays neutral.
    Treasure-Duration, Action-Treasure and Action-Victory.
  - Action-Victory changed between printings: filled up to 2022 (Island, Distant Shore, the 2016 Mill and
    Nobles), edges on Demesne (2024) and the 2021 Mill and Nobles. New cards follow the newer look.
  - Real cards whose scan is filled although the default is edges, Crown among them, are listed in `BOX_STYLE` in
    [src/library/realcards.ts](../src/library/realcards.ts). The user can pick the style in the editor.

## Lettering

Black, but white on Night's banners and black box, and on custom colors that are as dark. A custom color can set both by hand (`ink`, `textInk`), and each paragraph its own (`TextElement.ink`).
Older cards may have them for the whole card (`titleInk`, `textInk`).

## Own colors

Code: [src/render/recolor.ts](../src/render/recolor.ts) (tested). A color belongs to a set (`SetRecord.colors`)
and is a few values (`ColorLook`); cards refer to it as `own:<id>` in `color1`, `color2` and `boxColor`. Its frame is a real
color's plate, recolored:

- **Banners and ribbons** keep the plate's light and dark in the new color. The color picked is the one most of
  the banner has (`bannerColor`: the average without rims and stains). With a real color's own values, the
  banners differ from its plate by at most 1 level.
- **Text box**: Action's parchment, multiplied by a tint that runs from the middle to the edges the way the real
  boxes do. Automatic edges are the parchment plus 0.455 × (banner color - 215), fitted to Treasure, Victory,
  Reaction and Duration (off by under 5 levels on average); the automatic middle is untinted.
- **Metal and wood**: the plate's, or its light and dark in a chosen color.
- **Lettering** is white on banners darker than 88 and on a text box whose middle is darker than 100.
- `assets/portrait/masks.png` says which pixel is what: red banners, green metal, the rest text box.
- As one of **two colors** it works like the built-in ones, in the *edge* style unless *Half and half* is chosen;
  the middle of the box is then neutral. Metal comes from color 1. Over **Night** it only tints the edges of the black box, and the grey ribbons stay grey.

**Landscapes** (`recolorLandscape`): Event's plate, the most neutral, recolored; Traits use their own, which has
side panels. Title plate and ribbon get the banner color, the text box the same or its own (`wide`), metal as it is
or colored. `assets/landscape/masks.png` and `masks_trait.png`: red title plate and ribbon or panels, green text box.

## Printings differ

The same color varies between print runs: Empires, Seaside and Nocturne boxes are darker, and Duration
orange comes in several shades. Each plate follows one reference printing, and the rest is not copied.
Blue-tinted Night scans (Vampire, Monastery) are wrong; Night is a neutral black.

## Landscapes

One color per type, never two: Event grey, Landmark green, Project salmon, Way light blue, Ally tan,
Trait lavender, Prophecy teal, State white with an orange bar, Artifact tan-orange, Boon gold (with a
gold frame), Hex purple.

The editor can give a landscape another color. Another type's plate is used as it is, since all but the Trait's have
the same shapes; a Trait, a Trait's color or a portrait color is a recolored plate (`LANDSCAPE_LOOKS`, `CARD_LOOKS`
in [src/render/landscape.ts](../src/render/landscape.ts), measured on the plates).
