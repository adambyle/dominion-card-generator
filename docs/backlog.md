# Backlog

What the user wants done and hasn't been started, in no order. An item goes when it is built; what it changed belongs on the page for that area.

## Easier access to a set's own things

- Custom symbols are easier to reach, perhaps from the symbols menu in the editor.
- Shortcuts to the set-wide settings for the icon, and for types and their colors.

*Today*: the symbol strip, the Insert menu and the right-click menu have *New symbol…* and, in sets with many symbols, *Custom symbols…* ([editor.md](editor.md)). First find out what is hard to find there.

## Landscape credits and copyright

From a user on Discord:

> it lets you use white text for landscapes, but the illustration credit and set symbol stay black
>
> the illustration credit is just a little too high by default on landscapes. i think moved down 5 should be the default

- **White lettering** reaches the credits and the set icon too. *Today*: both ignore the card's lettering settings (`titleInk`, `textInk`). The credits are white only on Prophecies, Studies and own colors with dark metal (`creditFill` in `src/render/landscape.ts`), the built-in icon only on Studies.
- **Position**: 5 px lower by default, so baseline 1223 instead of 1218 (`LANDSCAPE_LAYOUT.credits`). *To decide*: 1218 was measured on real cards ([card-formatting.md](card-formatting.md)), and whether the copyright line moves along.

## Shading of Night cards with two types

From a user on Reddit:

> The parity with multi-color Night cards can also be improved. I think the color bleed into the card middle section is a little off, as well as the color of the 2nd twirl of the banner at the top.

- **Text box**: how far, and how strongly, the other color runs from the edges into the black middle.
- **Top banner**: the color of its second twirl.

*Today*: Night makes the text box black; the other color has all of the banners and tints the edges of the box ([colors.md](colors.md#choosing-the-colors)). *First*: compare with scans of real cards, such as Ghost Town (Night - Duration), to see what differs. The message names no card. The templates were settled as final, so this opens that again for these cards only.
