# Spec: usage statistics

**Not built.** What the app counts about its own use, where that goes, the dashboard, and how a Claude agent reads it for a regular summary.
Cloudflare's and Claude's documentation were read on 2026-12-25; what they leave open is under [to check first](#to-check-first).

## Requirements

From the user:

1. Page visits and the use of single features, in fine detail.
2. No way to opt out in the app.
3. It never sees users' cards or sets.
4. A Claude agent can read it, so that a routine task in Claude Duet can fetch the numbers and give takeaways.

Added here, because the four need them:

5. **Nothing that says who.** No cookie, no id kept in the browser, no stored address, no link to an account. This is also what makes 2 easier to defend ([law](#no-opt-out-and-the-law)).
6. The site says plainly what is counted. Today it says the opposite ([texts](#texts-that-must-change)).
7. It can never slow the editor down, break it, or use up what saving to the cloud needs.

## Decisions for the user

| | Question | Recommendation |
|---|---|---|
| 1 | Should it tell new from returning users? That needs something kept in the browser: the day of the first visit, sent only as "today", "this week", "this month" or "longer" | Not at first. It is the one part that clearly stores something on the user's device for statistics |
| 2 | May the *size* of a set be sent, as a range (1, 2–10, 11–50, more)? | No. It is a fact about the user's set, and requirement 3 is easier to believe without exceptions |
| 3 | Start before accounts open, or with them? | Before. It needs neither the accounts nor their database, and shows what the opening changes |

## What is counted

A **visit** is one page load. It gets a random number that lives only in the page's memory: a reload is a new visit, and two visits can't be tied together.
So there are no "users" in the numbers, only visits.

Sent once for each visit:

| Field | Values |
|---|---|
| `page` | `app`, `about`, `privacy` |
| `from` | The kind of site that linked here, from a fixed list: `none`, `google`, `bing`, `duckduckgo`, `reddit`, `discord`, `bgg`, `github`, `youtube`, `other`. The browser turns the address into one of these; the address itself is never sent |
| `browser`, `system` | `chrome`, `edge`, `firefox`, `safari`, `other`; `windows`, `mac`, `linux`, `android`, `ios`, `other` |
| `width` | Of the window: under 600, 600–899, 900–1399, 1400 or more |
| `language` | The browser's, without the region: `en`, `de`… (two letters, else `other`) |
| `country` | Two letters, added by the server from `request.cf.country` |
| `version` | The build: the first 7 characters of the commit |
| `account` | Logged in: yes or no |

Counted during the visit, each with how often:

| Event | Value |
|---|---|
| `view` | `card`, `rules`, `cards`, `style`, `print`; the seconds in each while the window is in front |
| `edit` | Which part: `title`, `types`, `cost`, `text`, `corner`, `credits`, `art`, `rules`. Once for each time the part is entered and changed, never per key |
| `command` | Every item of the menus, by a fixed name: `new-card`, `start-from-real`, `duplicate-card`, `move-card`, `delete-card`, `sort-set`, `check-set`… |
| `by` | How a command was started: `menu`, `right-click`, `key`, `button`, `search` |
| `share` | `open`; `copy-gallery` with the tiling (`2x4`); `copy-card`; `to-export` |
| `export` | `png`, `svg`, `pdf`, `single`, `editable`, each for `card`, `cards` or `set` |
| `print` | `sheets` or `service`; paper; one copy or as in a game; backs |
| `setting` | Which setting of the panes was changed by hand (`shape`, `color`, `icon`, `scroll`, `text-size`…), not to what |
| `own` | Made one: `color`, `symbol`, `icon`, `back`, `type-color` |
| `art` | How it came: `drop`, `paste`, `file`, `link` |
| `file` | `open-set`, `open-card`, `import-old`, `save-set` |
| `help` | `start`, `guide`, `export-guide`, `print-guide`, `disclosure` |
| `preference` | Which one, `on` or `off` |
| `cloud` | `signup`, `login`, `keep-set`, `release-set`, `conflict`, `quota-full` |
| `error` | Where: `draw`, `export`, `copy`, `save`, `open-file`, `cloud`. Never the message, which can hold a file's or a card's name |
| `first` | Seconds from the start of the visit to the first edit and the first export or share, in ranges |

### How it can't see cards or sets

The rule is in the code, not in good intentions: **no text a person wrote and no value read from a card or set may be sent.**

- All names and values are one list, `src/usage/catalog.ts`, used by the app and the server. `count("export", "png", "set")` with anything that isn't in it doesn't compile.
- The server checks every message against the same list and throws away what isn't in it. There is no field for free text anywhere, so there is no place to put a title.
- `src/usage/` may not import from `src/library/` or `src/editor/`; a test checks that.
- Menu labels are never used as names: some contain the names of sets.
- Not sent, although it would be interesting: titles, texts, types, costs, colors, languages of cards, how many cards there are, which real card was started from, what was typed in quick search, ids, picture links.

## From the browser to the server

`src/usage/count.ts`: `count(event, value?, more?)` adds one to a counter in memory. Nothing else in the app knows about sending.

- **Sent** when the page is hidden or left, and every 5 minutes if there is something new. So 1 to 4 requests for a usual visit.
- `POST /api/usage` with `fetch(…, { keepalive: true, credentials: "omit" })`. *Omit* matters: `sendBeacon` would send the login cookie along, and the count would arrive with a name on it.
- At most 100 different counters in a message and 20 messages in a visit. A message that fails is dropped: no retry, nothing kept in the browser, no notice to the user.
- Off in the dev server, in tests, and at any address but the real one, so preview deployments don't count.
- Messages, in full: `{ v: 1, visit, about?: { page, from, browser, system, width, language, version, account }, counts: [[event, value, more, times, seconds?]] }`.

There is no setting to turn it off. Blockers and browsers that block such requests will; the app neither notices nor works around that, and the address isn't disguised. The numbers are therefore always a little low.

## On the server

`server/usage.ts`, a route in `server/index.ts`. It has to come **before** the check for `DB`, `PICTURES` and `SECRET`, as it must work while accounts are closed. Without the binding `USAGE` it answers 204 and does nothing.

1. Check `Origin`, the size (8 KB) and every value against the catalog.
2. Add the country. The address and the `User-Agent` line are used for nothing and stored nowhere.
3. Write one data point for each counter. Answer 204 in every case, so the page learns nothing it could trip over.

### Where it is kept

**Workers Analytics Engine**, not D1.

| | Analytics Engine | D1 |
|---|---|---|
| Free each day | 100,000 data points, of its own | 100,000 written rows, shared with accounts |
| When that is used up | Statistics have a gap | **Queries fail for the whole Cloudflare account until midnight UTC, saving cards included** (enforced since 2026-09-01) |
| Kept | 3 months, then deleted by itself | Until deleted |
| Large amounts | Sampled; sums must be weighted | Exact |

At about 20 counters in a visit, the free amount lasts for some 5,000 visits a day. Cloudflare doesn't bill for it yet; planned is $0.25 for each further million on the paid plan.
Requests are the shared part: 4 for each visit against the 100,000 a day that saving also uses. The admin page therefore gets a switch, **Count usage**, for the owner. Above 50,000 requests a day, send only on leaving the page.

A data point (dataset `usage`):

| Column | Content |
|---|---|
| `index1` | The visit's random number |
| `blob1`–`blob3` | Event, value, more |
| `blob4`–`blob12` | Page, from, browser, system, width, language, country, version, account |
| `double1`, `double2` | Times, seconds |

Every query multiplies by `_sample_interval`, or it is wrong as soon as Cloudflare samples.

**Longer than 3 months**: `usage_days (day, event, value, more, visits, uses, seconds)` in D1, one row for each counter and finished day, some hundred rows a day. There is no timer in Pages, so whoever
reads the report first fills in the finished days that are missing. A weekly task does that by itself. Without `DB` this is left out.

## Reading it

One function makes the report; the dashboard and the agent get the same numbers.

`GET /api/usage/report?days=7` (1 to 90), always beside the same number of days before:

```json
{
  "from": "2026-12-18", "to": "2026-12-24", "complete": true,
  "visits": { "now": 412, "before": 371 },
  "edited": { "now": 188, "before": 160 },
  "finished": { "now": 73, "before": 70 },
  "days": [{ "day": "2026-12-18", "visits": 55, "edited": 24, "finished": 9 }],
  "features": [{ "event": "export", "value": "png", "more": "set", "visits": 41, "uses": 66, "before": 38 }],
  "unused": ["print/service", "own/back"],
  "about": { "from": [["reddit", 120]], "country": [["us", 160]], "browser": [], "system": [], "width": [], "language": [] },
  "versions": [{ "version": "95c6e9a", "first": "2026-12-25", "visits": 90 }],
  "errors": [{ "where": "copy", "visits": 3, "before": 1 }],
  "notes": ["Counts are estimates: Cloudflare sampled this period."]
}
```

- *Edited*: visits with at least one `edit`. *Finished*: visits with an export, share, print or saved file. A feature's `visits` says how many used it, `uses` how often.
- `unused` lists what is in the catalog and wasn't used at all. Counting alone never shows that, and it is what helps most in keeping the app simple.
- Countries, languages and combinations with fewer than 5 visits are joined as `other`.
- Only finished days (UTC). `complete` is false if a day is missing.

`GET /api/usage/query?by=country&event=export&days=30` answers narrower questions: one or two fields from the table above, a filter, a period. It takes names from the catalog, never SQL.

### The dashboard

A **Usage** part of `/admin`, above the users, for admins only. In the look of that page: plain tables, no chart library.

1. The period: 7, 30 or 90 days, always against the one before.
2. Visits, edited, finished, as numbers with the change, and a line for each by day. New versions are marked on the days.
3. From visit to result: visit → edited → finished, with the share that goes on.
4. Features, one row each: visits, share of visits, uses, change. Sorted by visits, can be searched; a click shows the days and what goes with it. Then the unused ones.
5. Where visits come from, countries, browsers, widths. Errors by place and version.

Until accounts open nobody can log in there, so the agent's report is the only view. That is enough for a start.

### For the Claude agent

The same two questions are offered in two ways, both read-only, both with one key:

| | For | How |
|---|---|---|
| **Connector** (remote MCP server), `POST /api/usage/mcp` | Claude Duet, Claude chat and scheduled tasks | Added once under *Customize → Connectors* by its address, with the request header `Authorization: Bearer <key>`. Tools: `usage_report(days)` and `usage_query(by, event, days)`, marked read-only |
| **Plain request**, `GET /api/usage/report` | A scheduled task in Claude Code | The key is saved as a network secret of the task's environment for `dominion-generator.pages.dev`, so the task never sees it |

- The connector is Streamable HTTP without sessions: `initialize`, `tools/list` and `tools/call` as JSON. That is small enough to write without a dependency, as the rest of the server is.
- **The key** is the secret `USAGE_KEY`, 32 random bytes, compared in constant time. It opens nothing but these totals: no accounts, no sets, no writing. A new value ends the old one.
  Without the secret, the addresses answer 404. An admin's login works for the plain requests too, for the dashboard. Never put the key into the task's text.
- **The answers contain only words from the catalog**, numbers, dates and two-letter codes. Anyone can send messages to `/api/usage`, and this way nobody can use them to write instructions that the agent then reads. This is why
  `from` is a fixed list and not the linking site's name. It must stay so.
- Answers stay under 20,000 characters: at most 60 features, and a note when some were left out.

**The task**, weekly, on Monday after 00:00 UTC so that the week is complete. A text to start with:

> Get the usage report of the Dominion card generator for the last 7 days with the connector "Card generator usage", and for the last 30 days for context. Write me at most 10 lines:
> what changed and by how much, what people use most, what nobody uses, and errors that went up. If a new version came out in the week, say what changed after it, and that this alone doesn't prove it was the cause.
> Then up to 3 things I could do about it, each with the number behind it. Don't make much of small numbers: under 30 visits, give counts and no percentages. If nothing notable happened, say so in one line.
> If the report can't be read or `complete` is false, say that first. Only read; change nothing.

## No opt-out, and the law

Not legal advice; the user has to be comfortable with this before it goes live.

- **EU data protection law (GDPR)** gives people a right to object to the use of *personal* data. The design keeps none: no address, no lasting id, small groups joined. Then there is nobody whose data could be left out.
- **EU rules on devices (ePrivacy, Article 5(3))** ask for consent to store or read something on a user's device unless the service needs it, *personal or not*. The design stores nothing. Whether the window's width or the browser's kind, sent by a script,
  already count as "reading" is disputed, and the regulators' guidelines read the rule widely. Without an opt-out, that risk stays, and it is the smallest one this requirement allows.
- Decision 1 (the day of the first visit) would clearly fall under that rule.
- Browser signals such as *Do Not Track* and *Global Privacy Control* are not looked at. The privacy page says so.
- If this ever has to change, `count.ts` is the only place that sends.

## Texts that must change

In the same release as the counting, never later:

| Where | Now | Then |
|---|---|---|
| `privacy.html` | "They are not sent anywhere. There are no ads and no tracking." | "Your cards and pictures stay in your browser. There are no ads." and the part below |
| `about.html` | "Nothing is uploaded unless you make an account…" | "No card is uploaded unless…", and "The site counts how it is used, without knowing who you are" |
| `index.html` | The Privacy link shows only with accounts | Always |

A draft for `privacy.html`, for everyone, before "With an account":

> **What the site counts.** The site counts visits and which features are used, to see what is worth improving: for example that someone exported a set as PDF. It also notes the kind of browser and system, the width of the window, the language, the country,
> and the kind of site you came from. It never sends your cards, sets, pictures, file names or anything you type. No cookie or number is kept to recognize you, your internet address is not stored, and nothing is connected to an account. So the counts
> can't be traced to you, and there is no setting to turn them off; Do Not Track signals are not looked at. Single counts are deleted after three months; daily totals are kept.

## Tests

- Messages with an unknown name, a title as value, too many counters, another `Origin`: nothing is written, the answer is 204.
- `src/usage/` imports nothing from the library or the editor. Every menu item has a name in the catalog.
- Through the browser: make a card with a rare word in its title, text, set name and art link, use every menu, and look for the word in all requests to `/api/usage`. It must not be there, and neither may a cookie.
- The server unreachable, or answering 500: the editor behaves as always, no error is shown.
- The report from known data points, sampled ones included; missing days are filled once and only once.
- The key: none, a wrong one, the right one. The connector is tried from Claude itself.

## Order of work

| | Step | Done when |
|---|---|---|
| 0 | The decisions, and what is to be checked first | The law section is accepted |
| 1 | Catalog, `count.ts`, the server's route, the new texts | Real visits arrive, and the test with the rare word passes |
| 2 | Report, query, key, connector | Claude answers "how many visits last week?" |
| 3 | The weekly task | Its first summary has arrived and its numbers match Cloudflare's |
| 4 | The dashboard on `/admin` | Once accounts are open; reads the same report |

From the owner of the Cloudflare account: the binding `USAGE` (Analytics Engine, dataset `usage`) for **production only**, the secret `USAGE_KEY`, and for step 2 a way to query (below).

## To check first

- **Claude Duet**: no official documentation of it was found. News reports describe it as a research preview that works with the same connected apps as Claude. Not confirmed: that it takes connectors added by address, and that it
  runs tasks on a schedule. If not, a scheduled task in Claude or Claude Code does the same with the same key; those are documented.
- That a connector added by address can be chosen in a scheduled task. The documentation says "your connected connectors" and doesn't mention this case.
- **How Pages reads Analytics Engine.** Writing from Pages Functions is documented. The binding for reading (Analytics SQL, beta) is documented for Workers only. Otherwise: the SQL API with a token that has only *Account Analytics: Read*, as a secret.
- That a message stays under the 10 ms of processor time on the free plan.

## Sources

Cloudflare: Analytics Engine [limits](https://developers.cloudflare.com/analytics/analytics-engine/limits/), [pricing](https://developers.cloudflare.com/analytics/analytics-engine/pricing/),
[Pages binding](https://developers.cloudflare.com/pages/functions/wrangler-configuration/), [reading from a Worker](https://developers.cloudflare.com/analytics/sql-api/workers-binding/);
D1 [pricing](https://developers.cloudflare.com/d1/platform/pricing/) and [enforcement of the free limits](https://developers.cloudflare.com/changelog/post/2026-09-01-d1-free-tier-limit-enforcement/).
Claude: [connectors by address](https://claude.com/docs/connectors/custom/add-unlisted.md), [building one](https://claude.com/docs/connectors/building/index.md),
[scheduled tasks](https://code.claude.com/docs/en/routines.md), [environments and network secrets](https://code.claude.com/docs/en/cloud-environments.md).
Duet, reports only: [Zapier](https://zapier.com/blog/claude-duet/), [Interesting Engineering](https://interestingengineering.com/ai-robotics/new-claude-duet-business-task-automation) (seen as search summaries, not read in full).
