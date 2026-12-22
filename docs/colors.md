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

All other portrait types are text only (Attack, Command, Looter, Knight, Castle, Heirloom...).

## Choosing the colors

1. Ruins are brown all over, whatever else they are.
2. **Action drops out** beside Duration, Reaction or Reserve: Moat is solid blue.
3. The rest sort as Action > Treasure > Duration > Reserve > Victory > Reaction > Curse > Ruins >
   Shelter, and the first two are used.
4. **Night** never colors the banners unless it is alone (dark grey banners, white lettering). It
   turns the text box black with white text; another color tints the edges of that box.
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

The editor can override either color and force a single one.

## Two colors on one card

- **Banners and ribbons**: color 1 above, color 2 below one hand-drawn line that is the same on every
  card (`split.png`). Ribbons change color piece by piece. The tips of the bottom banner that curl
  into the text box keep color 1. Metal, wood and margins come from plate 1.
- **Text box**, in one of two styles, chosen per pair (`fillPairs` in `plates.json`):
  - *fill*: a flat tint per color across the whole box, blended from top to bottom along a measured
    curve. All Victory, Reaction and Shelter pairs, and Treasure-Reserve.
  - *edge*: only the edges are tinted, color 1 above and color 2 below; the center stays neutral.
    Treasure-Duration and Action-Treasure.
  - Exceptions: Crown is filled, Demesne is edge-tinted (`BOX_STYLE` in
    [src/dev/cards.ts](../src/dev/cards.ts)). The user can pick the style in the editor.

## Printings differ

The same color varies between print runs: Empires, Seaside and Nocturne boxes are darker, and Duration
orange comes in several shades. Each plate follows one reference printing, and the rest is not copied.
Blue-tinted Night scans (Vampire, Monastery) are wrong; Night is a neutral black.

## Landscapes

One color per type, never two: Event grey, Landmark green, Project salmon, Way light blue, Ally tan,
Trait lavender, Prophecy teal, State white with an orange bar, Artifact tan-orange, Boon gold (with a
gold frame), Hex purple.
