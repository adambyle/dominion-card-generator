# Dominion Card Generator

**Use it at [dominion-generator.pages.dev](https://dominion-generator.pages.dev).**

Makes [Dominion](https://wiki.dominionstrategy.com) cards that look like the printed ones. You edit
directly on the card: click a part and type. Cards are kept in sets in your browser, with versions and undo;
sets can be saved as files, and cards copied or exported as PNG, SVG or PDF.

It is a rewrite of [shardofhonor's generator](https://github.com/shardofhonor/dominion-card-generator),
whose code is in git history (up to commit `b39ae96`). The card templates and text layout are checked against real
cards. It runs in desktop browsers, tested in Chrome and Firefox.

AI assistance was used to develop it, both for the code and for assets such as the card backgrounds. The app
itself uses no AI and sends nothing anywhere: cards stay in your browser.

## Run it

```powershell
npm install
```

```powershell
npm run dev
```

Then open http://localhost:5180. The card fonts (Trajan Pro, Times New Roman, Minion) are licensed and
not included: put them in `fonts/`, with the names listed in [docs/sources.md](docs/sources.md#fonts).

Tests: `npm test`. Types: `npm run typecheck`.

## Folders

| Folder | Contents |
|---|---|
| `src/` | The app |
| `assets/` | Card frames, icons and symbols |
| `docs/` | [Reference](docs/README.md): the game, card formatting, sources, code, tools |
| `tools/` | Python scripts that fetch scans and build the assets |
| `research/` | Data read off real cards; scans and tool output stay out of git |

## Disclaimer

The design of the cards is the property of Donald X. Vaccarino, the creator of the game, and Rio Grande
Games.
