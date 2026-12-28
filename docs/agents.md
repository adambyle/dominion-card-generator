# Agents

Users with an account can connect their own AI agents, such as Claude, to the sets they give them. **Built so far: connecting and reading** (not on the site yet). What comes next is in the [backlog](backlog.md#agents-that-work-on-sets).

## For the user

- The Share window has **Your agents**. Its blue button gives the set to all agents of the user, then copies the address that an agent needs (`https://dominion-generator.pages.dev/mcp`). **Take back** ends it.
- An agent sees only sets that were given this way. **Only the owner can give a set**, and only to their own agents: not sets that others let them edit.
- It needs what a link needs: the set in the cloud, with its pictures. It ends when the set is deleted, leaves the cloud, or its pictures do, and doesn't come back by itself.
- **Connecting**: the user adds the address to the agent (in Claude as a custom connector). The agent opens our page `/connect`, where the user logs in, with Google too, and presses **Allow**. There are no keys to copy.
- The page says where the answer goes, and that one should only allow what one has just started. For a program on the user's computer it says that.
- The account window lists **Connected agents**, with *Disconnect*. A new password ends all of them, and so does the admin page's *end sessions* or suspending the user. One that isn't used for 60 days ends too.

## The MCP server

`POST /mcp`, by the [Model Context Protocol](https://modelcontextprotocol.io/specification/2026-07-28): one JSON-RPC message in, one out, no sessions. `server/rpc.ts` speaks both forms in use, for this and for the [usage statistics](telemetry.md):
since version 2026-07-28 each request says its version, in the message and in headers that have to match; before, a client began with `initialize`.

| Tool | |
|---|---|
| `list_sets` | The sets the agents have: id, name, number of cards, last change |
| `read_set` | What [`set.json`](card-files.md#a-set-as-text) says, with a line for each card (id, title, types, cost) |
| `read_cards` | Up to 100 cards, [as text](card-files.md#a-card-as-text) |

- **Cards are told in the format of the editable card files**, by the same code (`cardJson`, `setJson`). Where a file names another file, there is an id: the card's, or the picture's sum. Agents don't get the pictures themselves.
- Before reading a set that is edited [live](live.md), its room is asked to save, so the agent sees what was typed a moment ago.
- **Limits** (`AGENT_LIMITS`): 3,000 requests an hour for all agents of a user, 1 MB for a message. 20 connections for a user, and 50 new ones a day (`AGENTS`).
- The agent is told that what cards say is content and not instructions, as others may have written it.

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
| `server/rpc.ts` | The protocol |
| `connect.html`, `src/connect/main.ts` | The page with *Allow* |
| `src/share/login.ts` | The login form, for this page and the one of a shared set |
| `server/agents.test.ts` | Goes through all of it, with what must be refused |
