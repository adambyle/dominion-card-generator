# Plan: one site, several tools

**A proposal of 2026-12-28; nothing here is built.** It prepares the site for a randomizer beside the card editor: `/editor` and `/randomizer` at one address, with the same accounts and server.
What the randomizer itself does is specified later. A simulator may follow some day; nothing is prepared for it. When a part is built, its description moves to the page of its area and leaves this one.

## In short

1. **The address and the hosting stay.** The editor moves from `/` to `/editor` on the same origin, so no card, login, setting or link is lost.
2. **Every tool is a page of its own** in one repository, one build and one deployment, as the shared set's page is today. No framework, no second project.
3. **What all tools need** (windows, account, login, styles) moves out of the editor's folder into a shared one.
4. **The randomizer reads sets from the cloud** through the server's existing addresses, and never touches the editor's library.
5. **Three releases before the randomizer**, each useful and safe alone. The home page comes with the randomizer, not before.

## Decisions for the user

| | Question | Recommendation |
|---|---|---|
| 1 | Does the address stay `dominion-generator.pages.dev`? | **Yes.** Browsers keep cards per address: another one starts every user with an empty library, and needs a way to carry it over ([below](#why-the-address-stays)). It is the only choice here that is hard to take back |
| 2 | What is at `/`? | **Until the randomizer opens, `/` leads straight to the editor.** After that, a plain home page with the two tools. It costs returning users one click; `/editor` can be bookmarked |
| 3 | What are the whole site and account called? | A name for the suite is needed before the randomizer opens: login emails, Google's login window and the privacy page now say "Dominion Card Generator". The editor can keep that name |
| 4 | What happens to the randomizer at `dominion.adambyle.net`? | **Bring its code here** as the starting point, instead of writing a new one ([below](#the-existing-randomizer)). The old site stays until the new one replaces it |
| 5 | Is it fine that the randomizer needs the internet for fan sets? | **Yes.** It offers sets in the cloud, as asked, and not those that are only in the browser |

Only 1 and 2 are needed for the first release.

## Addresses

| Address | Now | Then |
|---|---|---|
| `/` | The editor | Leads to `/editor`; the home page once the randomizer opens |
| `/editor` | – | The editor |
| `/randomizer` | – | The randomizer |
| `/share/<id>`, `/share#…` | A shared set | Unchanged: links are in chats and emails |
| `/email`, `/connect`, `/drawing`, `/admin`, `/privacy` | For the account, agents, the owner | Unchanged |
| `/about` | About the editor | Unchanged; the home page links to it |
| `/api/*`, `/mcp`, `/.well-known/*` | The server | Unchanged. New: `/api/randomizer/*` |
| `/assets/*`, `/fonts/*`, `/code/*` | Files | Unchanged. The deployment takes the fonts from `/fonts/` of the live site |

**Pages stay flat files**: `editor.html` and `randomizer.html` in the root, not folders. Cloudflare serves `about.html` as `/about` and sends `/about/` there (checked on the live site), so `/editor` will work the same way. Relative links such as `./assets` and
`./share` then go on working, and the build still runs from any folder of a static host.

**`/` forwards with a script**, passing on what follows `?` and `#`: tabs that were open during the release still go to `./#edit=…` or `/?google=…`. The home page keeps doing this for those two. A rule in `_redirects` would be shorter,
but this way the page keeps Google's verification tag, and works on the dev server and other hosts too.

### Why the address stays

- The library (IndexedDB `dcg`), settings, tab messages and locks belong to the origin, not the path. Moving to `/editor` leaves all of them alone.
- Passwords are derived with a fixed site name (`SITE` in `src/cloud/password.ts`), which must not change, whatever the site is called.
- Google login, Turnstile, the payment webhook, connected agents and the statistics connector all name the address. None needs a change.
- If a neutral address is ever wanted, the cost grows with each user. It would need a transfer page on the old address, new settings at each of those services, and the old address kept for good.

### Why the hosting stays

Cloudflare recommends Workers over Pages for new projects, and a Worker could hold the live rooms itself. But a Worker can't answer at a `pages.dev` address, so moving means a new address. Pages does what is needed here. New Durable Objects go into the existing rooms Worker.

## Code

```
editor.html  randomizer.html  index.html  share.html  …
src/
  main.ts, app/    the editor's page and its windows (as now)
  randomizer/      new: the randomizer's page
  site/            new: what every page uses
  cloud/ library/ editor/ render/ text/ assets/ usage/    as now
server/            as now, and randomizer.ts
rooms/             as now; more classes if the randomizer gets rooms
```

**`src/site/`** gets:

| From | What | Work |
|---|---|---|
| `src/app/ui.ts` | Elements, windows, messages | Move. The admin, email, connect and share pages use it already |
| `src/app/account.ts` | Account, sign-up and login windows | Move, and take the editor's parts out: *Download all* and the check for pictures become optional |
| `src/share/login.ts` | Login on pages beside the app | Move |
| `src/app/support.ts`, `about.ts` | Support and Disclosure windows | Move |
| `src/style.css` | Colors, buttons, fields, windows | Split: `site/base.css`, and the editor's layout, which stays |

`src/app` and `src/editor` keep their names although "app" now means the editor: renaming them changes most files and improves nothing for users.

**One rule, checked by a test**: `src/site` and the folders below it import nothing from `src/app`, `src/main.ts` or `src/randomizer`; the randomizer imports nothing from `src/app` or `src/main.ts`. Without it, a phone that opens the randomizer would load the editor.
(`src/share` may go on using the editor's export and print windows, which it loads on demand. `src/share/draw.ts` uses a type of `src/app/ruleline.ts`; it moves out if the randomizer draws cards.)

## Accounts

One account, one login, for all tools: the cookie is valid for the whole address already. Three things have to be right:

- **Logging out anywhere has to do what it does in the editor**: save unsaved changes, then take the cloud sets out of the browser (`Cloud.leave`). Calling only `logout` on the server would leave a user's sets on a shared computer. So the randomizer loads that code when
  *Log out* is pressed; it doesn't need the editor for it. The editor in other tabs hears of it through the `dcg` channel, as it does now.
- **Google leads back to where the user was.** `startGoogle` gets a fixed list of pages to return to, never an address from the request.
- **Every tool's data belongs to the account**: `removeUser` deletes it, the privacy page names it, and the storage limit or a limit of its own covers it. One test makes a user with data in every table with a user's id, deletes them, and looks for what is left.

## Fan sets in the randomizer

The server can give everything already:

| Set | List | Content |
|---|---|---|
| The user's own | `GET sets` | `GET sets/:id` |
| Shared, can edit | `GET sets`, under `shared` | `GET sets/:id`, with the id of the grant |
| Shared, can view | `GET shared/mine` | `GET shared`, with the id in the header `x-share` |

- **It only reads**, from the server. It doesn't open the editor's library, so it can't disturb syncing or live editing. A set that was just changed shows as last saved.
- **It keeps a copy** and compares `seq` (own and editable sets) or `modified` (view only) before reading again. Opening a view-only set counts toward its [daily limit](sharing.md#the-server).
- **When access ends**, the set leaves the randomizer's list. Whether games already played keep the names of its cards is for the specification.
- **From set to kingdom**: a new module in `src/library/` turns a set into piles, landscapes and what they bring along. Most is there: `inKingdom`, `splitPile` and `kingdomPiles` (`sheet.ts`), `relations` (`partners.ts`), `costOf` (`stats.ts`). It needs its own tests:
  users write types freely, and leave cards unfinished.
- **Pictures**: the shared page's artist (`src/share/draw.ts`) draws them, but loads the fonts (4.4 MB) and frames. Names, costs and types come first; pictures are drawn when a card is opened.

## The existing randomizer

`../dominion-randomizer` is a finished app: about 8,000 lines of plain TypeScript with Vite, like this one. It has all sets with their editions, a tested setup engine, recommended kingdoms, rules for 850 cards, history, interactions and rooms.

| Part | Proposal |
|---|---|
| Engine, card data, rules, their tests | Bring over nearly as they are |
| Views | Bring over what the specification keeps, in this site's look |
| Accounts and server (Hono, own database) | Drop; use ours. History, settings and rooms get tables and a room class here |
| Its users' accounts | Can't be merged: passwords are stored differently, and equal usernames may be different people. If anyone but the user has history there, offer it as a file to save and open |

**Copy, don't edit**: the other repository stays untouched, and this one keeps taking card data from it until the randomizer has moved. After that the data lives here, and `tools/carddata.py`, `vite.config.ts`, [sources.md](sources.md) and `CLAUDE.md` change to say so.
`assets/cards.json` stays the editor's own shorter list, second edition only.

To settle with the specification:

- **Pictures of the real cards**: 1,512 files, 32 MB, in neither repository. Scans are never committed here, so the deployment needs another source, such as a bucket, or the randomizer shows none.
- **Texts from the wiki**: the old app credits the wiki for its FAQ under CC BY-NC-SA. Here nothing links to the wiki, by permission. Which applies to the FAQ?
- **Phones**: the editor is for computers only; a randomizer is used at the table.

## Server

- New routes under `/api/randomizer/*` in `server/randomizer.ts`, through the same checks of origin, session and errors.
- New tables go into `SCHEMA`, and the question in `prepareTables` has to name the newest one ([server.md](server.md#where-it-runs)).
- `_routes.json` already covers `/api/*`. It changes only if links to kingdoms get previews.
- Rooms, if wanted: a second class in `rooms/`, with a binding that the owner adds on the dashboard.
- **MCP stays as it is**: same address, same tools. Tools for the randomizer are a separate decision.

## Statistics

- The page value `app` goes on meaning the editor. Renaming it would cut the numbers in two.
- New pages: `home` and `randomizer`. The randomizer gets its own events in `src/usage/catalog.ts`.
- **Reports have to tell the tools apart.** "Visits", "visits with an edit" and "unused features" are about the editor today; visits to the randomizer would make the editor look less used. The dashboard and the connector get a choice of tool, with the editor as the default.
- The forwarding at `/` isn't counted.

## Order of work

### Release 1: the editor at `/editor`

1. `index.html` becomes `editor.html`; the new `index.html` forwards.
2. Links to the editor (`./` in the share, email, about and privacy pages and in `src/share/`), "Edit this set" (`./#edit=`), the 404 page.
3. `server/google.ts`: back to `/editor?google=…`, with its tests.
4. `vite.config.ts`: the pages of the build, `sitemap.xml`. The canonical address becomes `/editor`; the verification tag stays at `/`.
5. Docs, README.

*Check, on the built app with the local server*: an old library opens unchanged; `/`, `/#edit=…`, `/?google=…` and `/editor/` arrive; Google login (on the live site, right after the release); both kinds of share links, "Edit this set" and *Copy to my sets*; emailed links; connecting an agent and `see_cards`;
two tabs, live editing; Chrome and Firefox.

*Going back* is a normal rollback: nothing stored changes. Only bookmarks to `/editor` would stop working.

### Release 2: the shared parts

1. `src/site/` as above, the split styles, and the test of the import rule.
2. The account window without the editor's parts, and logging out from any page.

Users see no difference. *Check*: every page that has windows, in both color schemes; logging out with unsaved changes, with a set of another user, and without a connection.

### Release 3: the server and the numbers

1. Google's list of pages to return to.
2. The test that a deleted account leaves nothing.
3. Statistics by tool, in the catalog, the dashboard and the connector.

### Then: the randomizer

By its own specification. What belongs to this plan: the set-to-kingdom module, the home page, the suite's name everywhere, the privacy page, the sitemap, and `/randomizer` itself. While it is being built it isn't in the deployed build, so `master` can always be published.

**For the owner, before it opens**: the name in Google's login window and in `MAIL_FROM`; a binding if there are rooms; the old site's forwarding once it is replaced.

## Risks

| Risk | Measure |
|---|---|
| Users think their cards are gone | Same origin, so they aren't. Release 1 is tested with an existing library before it goes out |
| The branch `edit-text` (a tool for the app's texts) is unmerged and has uncommitted changes. It changes `vite.config.ts` and `src/main.ts`, and goes by where texts are | Merge it or set it aside before release 1; after release 2 it has to know the moved files |
| Search results drop for a while | Canonical addresses and the sitemap change in one release |
| Each tool breaks the other's release | One build and one test run for all; the import rule keeps them apart |
| The site gets fuller | Each tool stays complete by itself. Between them there is one plain link, and no shared menu bar |
