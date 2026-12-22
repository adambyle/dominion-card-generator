# Project reference

What is true about the game, the sources and the code. These pages describe how things **are**, not
what happened in which session: when something changes, change the page. There are no handoff notes;
history is in git, and decisions and preferences are in Claude's memory.

| Page | Read it for |
|---|---|
| [dominion.md](dominion.md) | The game: card types, sets, symbols, vocabulary |
| [card-formatting.md](card-formatting.md) | How real cards are laid out: measurements of every part, portrait and landscape |
| [colors.md](colors.md) | Which types have colors, how two colors share a card |
| [sources.md](sources.md) | Card data, wiki scans, which printings to trust, what is in `research/`, fonts |
| [generator.md](generator.md) | The code: document → layout → paint, text markup, set styles, what is not drawn |
| [editor.md](editor.md) | The on-card editor (**a prototype**) and its gaps |
| [dev-tools.md](dev-tools.md) | Dashboard, scores, reading layouts off scans, console tools |
| [asset-pipeline.md](asset-pipeline.md) | Rebuilding the plates and icons from scans |

## Status

- **Final** (the user's call, 2026-12-21): the text layout engine and the colored card templates.
  783 second-edition cards were compared with their scans. What still differs is mostly the vertical
  position of the text; ours is centered, which the user prefers to the print.
- **Prototype**: the editor. The next work is there.
- **Not published yet.** `npm run build` makes a complete app in `dist/`. The fonts are not in the repo,
  so a build for publishing must be made on a computer that has them.

## Settled decisions

- Portrait and landscape cards only. No base cards (Copper, Estate...), double cards, pile markers,
  mats or card backs. Landscapes have one color.
- Second-edition formatting only. The base set follows its 2016 printing.
- Four or more types wrap onto two lines our way, even where the print differs.
- Canvas 2D for the card, HTML on top for editing; TypeScript and Vite, no UI framework.
- Comparing with real cards is a developer tool, never part of the app itself.
