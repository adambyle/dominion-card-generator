# Dominion Card Generator

Reference pages are in `docs/`; start with [docs/README.md](docs/README.md) (index, status, settled
decisions) and read the page for the area you are working on.

- Keep `docs/` true: when you change how something works, update its page in the same change. Describe
  the current state; no handoff notes or session logs.
- Never commit `fonts/` (licensed) or card scans (`research/ref*`). `prompt.md` is the user's own file
  and stays untracked.
- `../dominion-randomizer` supplies card data. Never edit it from here.
- Write and change texts of the app (labels, tooltips, messages, pages, emails) by `docs/writing.md`.
- Text layout and card templates are final. The editor is a prototype.
- Every feature change: make sure that collaboration (sets that others edit, undo, syncing), the save
  formats (`docs/card-files.md`, cloud records, older files and databases) and the MCP server are still
  correct, with tests for what the change touches.
- Checks: `npm test`, `npm run typecheck`; for drawing changes, the dashboard (`docs/dev-tools.md`).
  Start the dev server from `.claude/launch.json` ("dev", port 5180).
