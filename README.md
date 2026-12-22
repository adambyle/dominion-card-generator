# Dominion Card Generator

Makes [Dominion](https://wiki.dominionstrategy.com) cards that look like the printed ones. You edit
directly on the card: click a part, type, and download a PNG.

It is a rewrite of [shardofhonor's generator](https://github.com/shardofhonor/dominion-card-generator),
whose code is kept in `legacy/`. The card templates and text layout are done and checked against real
cards; the editor is still a prototype.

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
| `legacy/` | The original generator |

## Disclaimer

The design of the cards is the property of Donald X. Vaccarino, the creator of the game, and Rio Grande
Games.
