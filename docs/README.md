# Project reference

What is true about the game, the sources and the code. These pages describe how things **are**, not
what happened in which session: when something changes, change the page. There are no handoff notes;
history is in git, and decisions and preferences are in Claude's memory.

| Page | Read it for |
|---|---|
| [dominion.md](dominion.md) | The game: card types, sets, symbols, pile sizes, the order and wording of card text |
| [card-formatting.md](card-formatting.md) | How real cards are laid out: measurements of every part, for each shape |
| [colors.md](colors.md) | Which types have colors, how two colors share a card, the user's own colors |
| [sources.md](sources.md) | Card data, wiki scans, which printings to trust, what is in `research/`, fonts |
| [generator.md](generator.md) | The code: document → layout → paint, text markup, set styles, what is not drawn |
| [editor.md](editor.md) | The editor: workspace, saving, code, what comes next |
| [card-files.md](card-files.md) | Exported files: editable JSON (every field, the text syntax) and single files |
| [writing.md](writing.md) | **Before writing any text of the app**: the rules for labels, tooltips, messages and pages |
| [backlog.md](backlog.md) | What the user wants done next |
| [dev-tools.md](dev-tools.md) | Dashboard, scores, reading layouts off scans, console tools, rewording the texts of the app |
| [asset-pipeline.md](asset-pipeline.md) | Rebuilding the plates and icons from scans |
| [server.md](server.md) | Accounts and the cloud: syncing, the server, safety, the admin page, how to open it |
| [sharing.md](sharing.md) | Sharing a set by link or with people: the server, the page for viewers, copying, limits |
| [setup.md](setup.md) | **For the owner**: setting up the database, statistics and accounts, step by step |
| [telemetry.md](telemetry.md) | Usage statistics: what is counted, the cookie, the report, and how Claude reads them |
| [live.md](live.md) | Live editing of sets that several people can edit: the rooms, what counts when two change the same, running it |
| [agents.md](agents.md) | Agents such as Claude that work on the user's sets: connecting them, the MCP server, editing, versions, pictures of cards, the skill |
| [accounts-and-sharing.md](accounts-and-sharing.md) | The Support window (costs of the server, contributions), and the **proposal** for collaboration |
| [suite-plan.md](suite-plan.md) | The **proposal** for several tools on one site: `/editor` and `/randomizer`, what they share, the order of work |

## Status

- **Final** (the user's call, 2026-12-21): the text layout engine and the colored card templates.
  783 second-edition cards were compared with their scans. What still differs is mostly the vertical
  position of the text; ours is centered, which the user prefers to the print.
- **Built, still a prototype**: the editor, with everything that was planned ([what comes next](editor.md#what-comes-next)).
- **Live**: accounts and cloud storage since 2026-12-26 (UTC), Google login and [email for forgotten passwords](server.md#email) since 2026-12-27 ([server.md](server.md)), and usage statistics with their dashboard. The weekly task is left ([order of work](telemetry.md#order-of-work)).
- **Published** at https://dominion-generator.pages.dev. `npm run build` makes a complete app in `dist/`: plain files that run from any folder of a
  static host. The host is Cloudflare Pages; every push to `master` puts it live: `.github/workflows/deploy.yml`
  runs `npm run deploy`, which checks, builds and uploads it (it also works by hand). The workflow needs the repository secrets `CLOUDFLARE_API_TOKEN` (permission: Cloudflare Pages, Edit) and `CLOUDFLARE_ACCOUNT_ID`. The `google-site-verification` tag in `index.html` proves ownership to Google Search Console; keep it.
  `vite.config.ts` also writes `_headers` (what browsers may keep: only the fonts, without asking again) and `404.html`. Keep both that way: right after a deploy a
  new file can be missing for some seconds, and a browser must not keep the answer it got instead.
  For search engines there are also `about.html` (what the app does, in plain text; served as `/about`), `privacy.html` and `robots.txt` and `sitemap.xml`,
  which `vite.config.ts` writes with the site's address. Cards are kept per web address, so moving the site later would leave users'
  cards behind. The fonts are not in the repo;
  the workflow takes them from the live site ([sources.md](sources.md#fonts)).

## Settled decisions

- Five shapes: portrait and landscape cards, full art (like Copper and Estate), pile markers and player mats. No double cards (two on one picture). Card backs are the usual one or pictures the user adds; a double-sided card is two cards, one on the back of the other. Landscapes have one color, which the user can change.
- Second-edition formatting only. The base set follows its 2016 printing.
- Four or more types wrap onto two lines our way, even where the print differs.
- Canvas 2D for the card, HTML on top for editing; TypeScript and Vite, no UI framework.
- The editor keeps every setting automatic until the user overrides it. A card belongs to one set. Desktop
  only, except the page of a [shared set](sharing.md), which has to work well on phones. Cards are shared as files, and sets by link or with named people too. Accounts are optional, and the browser's library stays the working copy.
- No test hand.
- The interface gets simpler with each change, not fuller, and looks square and plain ([keeping it simple](editor.md#keeping-it-simple)).
- Comparing with real cards is a developer tool, never part of the app itself.
