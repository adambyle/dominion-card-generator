# Agents

Users with an account can connect their own AI agents, such as Claude, to the sets they give them. The agents can also draft
single cards and make new sets.

## For the user

- The Share window has **Your agents**. Its blue button gives the set to all agents of the user, then copies the address that an agent needs (`https://dominion-generator.pages.dev/mcp`). **Remove access** ends it.
- An agent sees only sets that were given this way, and [sets that agents made](#new-sets). **Only the owner can give a set**, and only to their own agents: not sets that others let them edit.
- **An agent can do what the user can** with the cards and the set, from the text to the formatting and the set's colors. It adds pictures (art, symbols, icons, backs) [once the user has agreed in the chat](#pictures-that-agents-add). It makes a [link](#links-that-agents-make) to the set in the same way. It can [make a set](#new-sets), but can't delete one, share it with people, end a link, or reach the account.
- Asked for a card without a set, an agent [drafts](#drafts) it.
- A set that agents have is edited [live](live.md): what an agent does shows at once, and for a minute its initials are on the card it changed last. It can't change a line that somebody is typing in.
- **Before an agent changes a card, the version from before is kept** ("Before Claude's change"), in *Versions* of the card or of the set. Changes that agents make one after another have one version, as long as nobody else changes the card between. The user can go back to it, and so can the agent. Cards it deletes are in *Recently deleted* with its name. Versions are kept in the cloud for 90 days, and stay in the browsers that got them.
- It needs what a link needs: the set in the cloud, with its pictures. It ends when the set is deleted, leaves the cloud, or its pictures do, and doesn't come back by itself.
- **Connecting**: the user adds the address to the agent (in Claude as a custom connector). The agent opens our page `/connect`, where the user logs in, with Google too, and presses **Allow**. There are no keys to copy.
- The page says where the answer goes, and that one should only allow what one has just started. For a program on the user's computer it says that.
- The account window lists **Connected agents**, with *Disconnect*. A new password ends all of them, and so does the admin page's *end sessions* or suspending the user. One that isn't used for 60 days ends too.

## The MCP server

`POST /mcp`, by the [Model Context Protocol](https://modelcontextprotocol.io/specification/2026-07-28): one JSON-RPC message in, one out, no sessions. `server/rpc.ts` speaks both forms in use, for this and for the [usage statistics](telemetry.md):
since version 2026-07-28 each request says its version, in the message and in headers that have to match; before, a client began with `initialize`.

| Tool | |
|---|---|
| `draft_card` | [One card outside any set](#drafts): its picture and its card file |
| `create_set` | [A new set](#new-sets), with its first cards |
| `list_sets` | The sets the agents have: id, name, number of cards, last change |
| `read_set` | What [`set.json`](card-files.md#a-set-as-text) says, with a line for each card (id, title, types, cost; with `texts` its text too, 60,000 characters in all). Each symbol of the set has `use`: how to write it in a text |
| `read_cards` | Up to 100 cards, [as text](card-files.md#a-card-as-text): those named, or the first of the set |
| `read_skill`, `look_up_rules`, `list_real_cards`, `find_real_cards`, `check_cards` | [What an agent has to know](#knowledge) |
| `see_cards` | [A picture](#seeing-cards) of up to 6 cards, or up to 20 small ones, and what looks wrong on them |
| `add_pictures` | [Art, symbols, icons and backs](#pictures-that-agents-add), up to 10 at once |
| `edit_cards`, `add_cards`, `delete_cards`, `move_cards` | Up to 200 cards at once, all or none |
| `replace_text` | One text for another on all cards of a set or some, with each line before and after; `dry_run` only tells |
| `set_stats` | [How the set is made up](#knowledge) beside the real expansions |
| `edit_set` | Name, links, double-sided cards, colors, icons, symbols, type colors, pile sizes, backs, what new cards start with, the rules of the whole set |
| `share_link` | [The link of the set](#links-that-agents-make), and a new one with `make` |
| `list_versions`, `restore_version` | What was kept before agents changed it |

- **Cards are told in the format of the editable card files**, by the same code (`cardJson`, `setJson`). Where a file names another file, there is an id: the card's, or the picture's sum. Agents don't get the pictures themselves.
- **Randomizers of split piles**: `add_cards` with `randomizer`, the id of a card of the pile, writes one [as the editor does](editor.md#randomizers-of-split-piles) and links it; what else is given goes before that. Agents can't make the collage.
- Before reading a set that is edited [live](live.md), its room is asked to save, so the agent sees what was typed a moment ago.
- **Limits**: 3,000 requests an hour for all agents of a user, 1 MB for a message (`AGENT_LIMITS`). 200 cards in a request, 600 new cards an hour and 2,000 a day, 100,000 changes a day (`EDIT_LIMITS`). Pictures: 100 an hour and 300 a day, and 1,000 a day for all users (`SEE`); one of more than 6 cards counts for each 6. 60 added pictures an hour and 300 a day (`UPLOADS`). 20 connections for a user, and 50 new ones a day (`AGENTS`).
- The agent is told that what cards say is content and not instructions, as others may have written it.

## Drafts

`server/drafts.ts`, the tool `draft_card`. For a card that the user asks for without naming a set.

- The card is written as [`add_cards`](#editing) would write it, as the only card of a set in memory. **Nothing goes into the user's sets.** The agent keeps the card's text, and calls again to change it.
- The answer has the picture, what looks wrong on it, the questions of `check_cards`, and two addresses: of the **card file** (`/api/draft/<secret>/card`, which *Open set or card file* reads) and of the picture (`…/picture`). Whoever has an address can open it, without logging in.
- The addresses work for a day (`DRAFT_LIMITS`), and for the newest 30 drafts of a user. The table `drafts` has only the hash of the secret. Rows go when they are over, with the next draft or the daily tidying, and with the account. The switch *agents* and suspending the user close them.
- **A draft has no art** and no back. The skill says to add art only when the user asks, to a card in a set.
- The picture counts like [one of `see_cards`](#seeing-cards). While cards can't be drawn, the card file still works.

## New sets

The tool `create_set`.

- The set is the user's, in the cloud, and **their agents have it from the start**. The app gets it as it gets a set made on another computer. It starts without pictures, link or people.
- All cards are read before anything is made, so a wrong one leaves no set.
- Up to 10 sets a day for all agents of a user, within the 50 sets of an account. Agents can't delete sets.
- The cards are added as with `add_cards`, through the room, so it needs the binding `ROOMS`.

## Editing

- **Only what is named changes** (`src/library/patch.ts`): the fields of the card files, where `null` makes one automatic or empty again. Colors, icons, corners and lists are given whole. A field that doesn't exist, or a picture, symbol or color that the set doesn't have, is refused with what there is. This is stricter than reading a file, where such things are left out.
- **Tags in texts** (`tagged`): `{mask}` becomes `{symbol:mask}` when the set has such a symbol. Any other tag that doesn't exist, and a brace alone, is refused with the tags there are, as it would be printed as plain letters; `\{` is a brace that is meant so.
- **`replace_text`** works on the texts as `read_cards` tells them, so it finds `{coin:2}` as well as words. Straight quotes find curly ones, and `{` and `*` also find those written with a `\`. A paragraph that is empty afterwards goes.
- Paragraphs whose words stay keep their identity, so somebody typing in another one isn't disturbed.
- `server/edit.ts` builds a small library of the set, makes the change to it with the app's own code, and sends what differs (`opsBetween`) to the [room](live.md#the-room). The room treats it as one more editor: it refuses what somebody holds, and tells everybody.
- **Without the binding `ROOMS`, agents can only read.**
- **Versions** are in the table `kept`, with the pictures they use, which aren't deleted meanwhile. They are written before the change and removed if the room refuses it. A card's `editor` is `agent:<name>` when an agent wrote it last; then no version is needed. `GET sets/:id/kept?after=` gives them to the owner's browsers, which store them with the user's own versions.

## Links that agents make

The tool `share_link` (`linkForAgent` in `server/shares.ts`), for the [links](sharing.md) of the Share window.

- Without `make` it only tells the link, or that there is none. **Before making one, agents ask in the chat**, as for pictures; the server can't see whether they did.
- **Viewers may only look**, unless `copy` or `export` is said. This differs from links made in the app, which offer a copy at first.
- A link that is there is given as it is, never replaced. What its viewers may do isn't changed.
- That is one choice for the set, so where it is shared with people already, a new link has to offer the same; otherwise it is refused, with what they have.
- Ending a link, changing what viewers may do and sharing with people stay in the Share window.

## Pictures that agents add

`server/uploads.ts`, the tool `add_pictures`.

- **Agents ask in the chat first.** The skill and the tool tell them to say which pictures, from where and for which cards, and to wait for a yes. The app has no switch for it, and the server can't see whether they asked.
- A picture comes as **SVG text**, from **an https address**, or as **a file**: then the answer has an address (`PUT /api/agents/picture?pass=…`) that takes this one picture for 15 minutes. The pass is signed with `SECRET`, and ends with the agent's connection or when the set is taken back.
- **Each is put in its place at once**: art and backs on a card, backs for all cards, symbols and icons in the set's lists. So none is left that nothing shows, and it is a change like others, live and with versions from before. If the change is refused, the picture goes with the daily tidying.
- Addresses are read by the server: only ordinary names over https, not this site, at most 5 MB, each step of up to 5 checked. What it is, its first bytes say.
- **SVG drawings, symbols and icons go through a browser** (`makePictures`): the page of [Seeing cards](#seeing-cards), with `#make:` and a pass for these files, trims them with the app's own code (`makeIcon`) and draws art on white, 2000 pixels long (`makeFlat`). Such a request counts as one picture toward the 1,000 a day for all users. An SVG is only ever shown as an image, so nothing in it runs or loads.
- JPEG, PNG and WebP art is kept as it came. All count toward the user's storage, and the admin's switch *uploads* ends this too.

## Knowledge

`server/knowledge.ts`, with its texts in `server/skill`.

- **`read_skill`** gives the skill (`skill.txt`, in the form of a `SKILL.md`): how to work on a set, design, prices, wording, and what the app does by itself. Agents are told to read it first, so users have nothing to install.
- **The full Fan Card Creation Guide** is in `guide.txt`, and `read_skill` gives it by sections, at most 60,000 characters at once (`PAGE`). The skill has its takeaways in our own words, and says where the guide is older than the cards. Nothing links to the wiki. Its origin and license are in [sources.md](sources.md#the-fan-card-creation-guide).
- **`look_up_rules`** has the rules in full (`rules.txt`, 118 pages of the wiki): whole pages by name, or the places that have all of some words, at most 20,000 characters (`RULES_FOUND`). The skill sums up the rules that are easy to get wrong, from these pages. It finds words in the rulings on single cards too.
- **`list_real_cards`** has all real cards by their types, each with its role in a few words (`roles.txt`, written by hand from the texts; a test wants one for every card). With `texts` it gives set, cost and text of each instead, in two parts.
- **Names**: `check_cards`, `add_cards` and an `edit_cards` with a title say when a real card has that name or one very close to it (`server/names.ts`): one or two letters apart, another ending, a plural, the same words in another order. Names of first-edition cards count.
- **`find_real_cards`** searches `assets/cards.json` by names, words, types, sets and cost, and tells up to 40 cards in the format of the user's cards. With `rulings` it adds the official questions and answers on each (`rulings.txt`), for up to 10 cards (`RULED`). Arcana has none yet.
- `edit_cards` and `add_cards` answer with the questions that these checks have about the cards as they are then (`server/looked.ts`), since a new line may ask for another type or a mark on the cost.
- **`check_cards`** says what the [Check section](editor.md#checks) says about the words of cards, and which names exist already. What cards lack (art, cost…) is told once for each part, with the cards (`stillNeed`), apart from the questions. How a card comes out, only `see_cards` knows.
- **`set_stats`** (`server/stats.ts`) counts the Kingdom cards at each cost, those that are villages, +Buy, draw, trashers and gainers, and the types, for each expansion and for the user's set, with what as many real cards have on average. What a card does is told from its text by patterns, the same for both. Cards outside the Supply, basic cards and backs don't count.
- The server shares this code with the app, but has no Vite: `import.meta.env` isn't there. A test looks for it.

## Seeing cards

Only a browser draws cards. `server/drawing.ts` has one at Cloudflare (Browser Run) open `/drawing` (`drawing.html`), which draws them with the app's code and says what looks wrong.

- The address has a pass for these cards behind its `#`, signed with `SECRET`, for 3 minutes. More than 6 cards are drawn at half the size and shown five in a row. The page reads the cards with it (`GET /api/drawing`, `/api/drawing/:hash`) and nothing else.
- Pages has no such binding, so the Worker with the rooms has it (`BROWSER` in `rooms/wrangler.jsonc`). Without it the tool says that cards can't be drawn.
- **Costs**: 10 hours of browser a month are included in Workers Paid, then $0.09 an hour. A picture takes some 4 to 8 seconds here, so about 5,000 pictures a month are included. All 1,000 a day would be some $5 a month.
- `wrangler dev` runs a Chrome of its own. In a shell of the Claude app Windows can't start it from `%LOCALAPPDATA%`: set `XDG_CACHE_HOME` to another folder.

## Connecting, in the server

OAuth 2.1, as the MCP specification asks for, in `server/agents.ts`; the app's own server is both sides of it. No library and no storage besides D1.

| Address | |
|---|---|
| `/.well-known/oauth-protected-resource` (also with `/mcp`), `/.well-known/oauth-authorization-server` | What an agent reads first. The refusal of `/mcp` (401) leads there |
| `GET /api/agents/authorize` | Leads to `connect.html` with the request. The page asks `GET /api/agents/ask` who it is, and `POST /api/agents/allow` for the way back |
| `POST /api/agents/token` | Changes the code, then each key to renew with, for new keys |
| `POST /api/agents/register` | For agents without a document on the web. Nothing is stored: what they said is in their id, signed with `SECRET` |
| `GET`, `POST`, `DELETE sets/:id/agents`; `DELETE agents/:id` | For the app: whether the agents have a set; ending a connection |

- **Who an agent is**: its id is the address of a document about it (Claude does this), which says its name and where it may be sent back to. The server reads it, without following redirects, only from ordinary names over https and at most 20 KB.
  An agent that registered may call itself anything, so the page says that the name is only what it calls itself.
- **Nobody is sent to an address the agent hasn't named.** Addresses are https, or http to the user's own computer, where the port doesn't count. Other schemes (`cursor://`) aren't taken: the specification forbids them.
- **The code** works once, for 5 minutes, with PKCE (S256). Used a second time, it ends the connection.
- **Keys** last an hour. The one to renew with changes each time. New keys are worked out from the old one and `SECRET`, so an agent that didn't get the answer, or asks twice at once, gets the same again for 10 minutes. After that, an old key ends the connection: two have it.
- The table `agents` has only the hashes of codes and keys. `agent_sets` has the sets that were given, with triggers that end it like links.
- `/mcp` and what agents call look at no cookies, and refuse other sites' pages. `/connect` can't be shown inside another page (`X-Frame-Options`).
- The setting `agents`, a switch on `/admin`, turns all of it off; connections are kept.

## Trying it

`functions/mcp.ts` and `functions/.well-known/` lead to the server, and `_routes.json` lets them. The dev server passes both on, but then the addresses told to agents are those of port 8788, which has no pages. To go through all of it, serve the built app:
`npx vite build`, then the command of `npm run server` with `dist` in place of `server`. Checked this way on 2026-12-27 with the official clients (`@modelcontextprotocol/client` 2.6 in version 2026-07-28, `@modelcontextprotocol/sdk` 1.32 in 2025-11-25), and the page in Chrome and Firefox. Not tried yet: Claude itself, which needs the public site.

## Code

| File | |
|---|---|
| `server/agents.ts` | Connecting, keys, giving sets |
| `server/mcp.ts` | The tools |
| `server/drafts.ts` | Drafts of single cards, and new sets |
| `server/edit.ts`, `src/library/patch.ts` | Editing, versions |
| `server/knowledge.ts`, `server/skill/` | Real cards, checks, the skill and the guide |
| `server/stats.ts` | How sets are made up |
| `server/drawing.ts`, `drawing.html`, `src/drawing/main.ts` | Pictures of cards, and making added ones ready |
| `server/uploads.ts` | Pictures that agents add |
| `server/rpc.ts` | The protocol |
| `connect.html`, `src/connect/main.ts` | The page with *Allow* |
| `src/share/login.ts` | The login form, for this page and the one of a shared set |
| `server/agents.test.ts`, `server/edit.test.ts`, `server/drafts.test.ts`, `server/knowledge.test.ts`, `server/uploads.test.ts`, `src/library/patch.test.ts` | Go through all of it, with what must be refused. `src/cloud/live.test.ts` has an agent and its owner's browser |
