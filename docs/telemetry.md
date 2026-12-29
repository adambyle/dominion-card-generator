# Usage statistics

**Live since 2026-12-26 (UTC).** The weekly task is still to come ([order of work](#order-of-work)). What the app counts about its own use, where that goes, the dashboard, and how a Claude agent reads it for a regular summary.
Cloudflare's and Claude's documentation were read on 2026-12-25; what they leave open is under [to check first](#to-check-first).

## Requirements

From the user:

1. Page visits and the use of single features, in fine detail.
2. No way to opt out in the app.
3. It never sees the text or the art of cards and sets. It may see how large sets are and which features are used on them: own colors and icons, formatting, each item of each menu.
4. It tells returning visitors from new ones, with a cookie, and the privacy page says so.
5. It starts before accounts open, once the database is set up ([setup.md](setup.md), parts A and B).
6. A Claude agent can read it, so that a routine task in Claude Duet can fetch the numbers and give takeaways.

Added here, because these need them:

7. **Nothing that says who.** The cookie holds two dates and no id; no stored address, no link to an account. This is also what makes 2 easier to defend ([law](#no-opt-out-and-the-law)).
8. The site says plainly what is counted ([texts](#what-the-site-says)).
9. It can never slow the editor down, break it, or use up what saving to the cloud needs.

## Decided

The cookie is set for everyone, in every country, without a banner (the user's call, 2026-12-25, knowing [the risk](#no-opt-out-and-the-law)). It is disclosed on the privacy page. If a user asks for more privacy, this is changed: see [when someone objects](#when-someone-objects).

## What is counted

A **visit** is one page load. A reload is a new visit. Visits get no number, so nothing ties two of them together, or two messages of one.
So there are no "users" in the numbers, only visits, and for each whether someone was here before ([the cookie](#the-cookie)).

Known about each visit, and sent with every message, as the server remembers nothing between two:

| Field | Values |
|---|---|
| `page` | `app`, `about`, `privacy`, `share` (the page of a [shared set](sharing.md)) |
| `from` | The kind of site that linked here, from a fixed list: `none`, `google`, `bing`, `duckduckgo`, `reddit`, `discord`, `bgg`, `github`, `youtube`, `other`. The browser turns the address into one of these; the address itself is never sent |
| `browser`, `system` | `chrome`, `edge`, `firefox`, `safari`, `other`; `windows`, `mac`, `linux`, `android`, `ios`, `other` |
| `width` | Of the window: under 600, 600–899, 900–1399, 1400 or more |
| `language` | The browser's, without the region: `en`, `de`… (two letters, else `other`) |
| `country` | Two letters, added by the server from `request.cf.country` |
| `version` | The build: the first 7 characters of the commit |
| `account` | Logged in: yes or no |
| `last` | Since the last visit: `first`, `day`, `week`, `month`, `longer`; `unknown` if the server didn't answer |
| `since` | Since the first visit: `first`, `week`, `month`, `quarter`, `longer`, `unknown` |

Counted during the visit, each with how often:

| Event | Value |
|---|---|
| `view` | `card`, `rules`, `cards`, `style`, `print`, `cloud`; the seconds in each while the window is in front |
| `edit` | Which part: `title`, `types`, `cost`, `text`, `corner`, `credits`, `art`, `rules`… Once for each time the part is entered and changed on the card itself, never per key. What is changed in a pane is a `setting` |
| `command` | Every item of every menu, by a fixed name: `new-card`, `start-from-real`, `duplicate-card`, `move-card`, `delete-card`, `sort-set`, `check-set`…, with the menu it was in: `file`, `edit`, `view`, `insert`, `card`, `set`, `help`, the right-click menus of a part, a card and a set, the strip beside the card; or `pane`, `key`, `button`, `search` |
| `by` | How a command was started: `menu`, `right-click`, `key`, `button`, `search` |
| `menu` | Each menu that was opened, also when nothing was chosen in it |
| `share` | `open`; `copy-gallery` with the tiling (`2x4`); `copy-card`; `make-link`, `copy-link`, `end-link`; `copy-set`, by a viewer; `add-person`, `add-editor`, `remove-person`; `give-agents`, `take-back`, `copy-address`, for the user's agents; `to-export` |
| `export` | `png`, `svg`, `pdf`, `single`, `editable`, each for `card`, `cards` or `set`. Viewers of a shared set count here too, and under `print` |
| `print` | `sheets` or `service`; paper; one copy or as in a game; backs |
| `setting` | Which setting of the panes was changed, and to what if the app offers a list: `shape` `landscape`, `color` `night`, `scroll` `study`. Something of the user's own is `own`, a number only `changed`, automatic again `auto` |
| `format` | Tweaks on the card: `bold`, `italic`, `list`, `large-symbols`, `level-symbols`, `size` (also the length of a dividing line), `move-line`, `resize-line`, `move-symbol`, `move-text-box`, `spacing`, `crop-art`; `reset` with which of them |
| `own` | Made one: `color`, `symbol`, `icon`, `back`, `type-color` |
| `art` | How it came: `drop`, `paste`, `file`, `link` |
| `file` | `open-set`, `open-card`, `import-old`, `save-set` |
| `help` | `start`, `guide`, `export-guide`, `print-guide`, `disclosure`, `support` (the window), `contribute` (its button) |
| `preference` | Which one, `on` or `off`; `shortcuts` when the characters for symbols were changed (not to what), `defaults` |
| `set` | Once in a visit, for the set that is open when the first edit is made, each as a range (0, 1, 2–10, 11–25, 26–50, more): `cards`, `landscapes`, `with-art`, `own-colors`, `type-colors`, `own-symbols`, `own-icons`, `own-backs`, `linked`, `with-rules`, `moved-by-hand`, `own-sizes` |
| `library` | Once in a visit, as ranges: `sets`, `folders`, `cards` in all |
| `cloud` | `signup`, `login`, `keep-set`, `release-set`, `open-shared`, `leave-set`, `conflict`, `quota-full`, `pictures-on`, `pictures-off` |
| `error` | Where: `draw`, `export`, `copy`, `save`, `open-file`, `cloud`. Never the message, which can hold a file's or a card's name |
| `first` | `edit`, any change to a card, and `finish`, an export, share, print or saved file: once each, with the time since the start of the visit as a range |

### The cookie

`__Host-seen`, holding the day of the first and of the last visit, such as `2026-12-25.2027-01-03`, and nothing else. Everyone who came on the same days has the same cookie, so it recognizes nobody.

- **The server sets it**, with `Secure; HttpOnly; SameSite=Strict; Path=/` and 13 months from the first visit, which later visits don't extend. Safari deletes cookies set by scripts after 7 days, which would make returning visitors look new.
- Once in each visit, `POST /api/usage/visit` reads it, answers `{ last, since }` and sets the new one. The app puts the two words into its messages. If the browser refuses cookies, every visit looks like the first.
- This one request brings the login cookie along, as browsers send all or none. The route doesn't read it, and stores nothing.
- "First" means first in this browser since its cookies were cleared. There is no exact number of people in this, and the report doesn't claim one.

### How it can't see text or art

The rule is in the code, not in good intentions: **no text a person wrote, and nothing taken from a picture, may be sent.**

- All names and values are one list, `src/usage/catalog.ts`, used by the app and the server. `count("export", "png", "set")` with anything that isn't in it doesn't compile.
- The server checks every message against the same list and throws away what isn't in it. There is no field for free text anywhere, so there is no place to put a title.
- Only `src/usage/shape.ts` may look at a set, and it returns ranges from the catalog. Nothing else in `src/usage/` may import from outside it; a test checks that.
- `src/usage/names.ts` turns the app's inner names (undo steps, ids of settings) into names of the catalog. What it doesn't know, such as an undo step with a version's name in it, isn't counted.
- Menu labels are never used as names: some contain the names of sets.
- Not sent: titles, texts, types, costs, credits and rules; the names of sets, folders, own colors, symbols and icons, and the values of own colors; pictures, their links and file names; what was typed in quick search; ids; which real card was started from.

## From the browser to the server

`src/usage/count.ts`: `count(event, value, more?)` adds one to a counter in memory. Nothing else in the app knows about sending.
Most is counted in one place for all: menus in `ui.ts` (every `MenuItem` needs an `id` from the catalog), panes in `controls.ts`, quick search in `palette.ts`, keys and buttons in `main.ts`, changes on the card through `EditorHost.onStep`.
**A new command, setting or option needs its name in `catalog.ts`**; without it, the types or a test fail.

- `POST /api/usage/visit` at the start ([the cookie](#the-cookie)). If it fails, the visit counts with `unknown`.
- **Sent** when the page is hidden or left, and every 5 minutes if there is something new. So 2 to 5 requests for a usual visit, the one at the start included.
- `POST /api/usage` with `fetch(…, { keepalive: true, credentials: "omit" })`. *Omit* matters: `sendBeacon` would send the login cookie along, and the count would arrive with a name on it.
- At most 100 different counters in a message and 20 messages in a visit. A message that fails is dropped: no retry, nothing kept in the browser, no notice to the user.
- Off in the dev server, in tests, and at any address but the real one, so preview deployments don't count. To try it: `VITE_COUNT=1` in `.env.local`, which must not be committed or left in place for a deployment by hand.
- Messages, in full: `{ v: 1, about: { page, from, browser, system, width, language, version, account, last, since }, counts: [[event, value, more, times, seconds, first]] }`.
  `first` says what is new in this visit: 3 the event, 2 this value of it, 1 only this `more`, 0 nothing. With it, visits can be added up without counting one twice.

There is no setting to turn it off. Blockers and browsers that block such requests will; the app neither notices nor works around that, and the address isn't disguised. The numbers are therefore always a little low.

## On the server

`server/usage.ts`, a route in `server/index.ts`. It has to come **before** the check for `DB`, `PICTURES` and `SECRET`, as it must work while accounts are closed. It needs `DB` and `USAGE`; without them it answers 204 and does nothing.

1. Check `Origin`, the size (8 KB) and every value against the catalog.
2. Add the country. The address and the `User-Agent` line are used for nothing and stored nowhere.
3. Write one data point for each counter, and at the start of a visit one for each thing known about it (`about-browser`, `about-country`…), so that these can be added up by day like the rest. Answer 204 in every case, so the page learns nothing it could trip over.

### Where it is kept

**Workers Analytics Engine**, not D1.

| | Analytics Engine | D1 |
|---|---|---|
| Free each day | 100,000 data points, of its own | 100,000 written rows, shared with accounts |
| When that is used up | Statistics have a gap | **Queries fail for the whole Cloudflare account until midnight UTC, saving cards included** (enforced since 2026-09-01) |
| Kept | 3 months, then deleted by itself | Until deleted |
| Large amounts | Sampled; sums must be weighted | Exact |

At about 50 data points in a visit, the free amount lasts for some 2,000 visits a day. Cloudflare doesn't bill for it yet; planned is $0.25 for each further million on the paid plan.
Requests are the shared part: up to 5 for each visit against the 100,000 a day that saving also uses. A setting `usage` in the table `settings` therefore turns counting off for the owner, with a switch on the admin page once accounts are open. Above 50,000 requests a day, send only on leaving the page.

A data point (dataset `usage`):

| Column | Content |
|---|---|
| `index1` | `event/value/more`. Cloudflare samples when many points come at once under one index, even a dozen from one visit; each counter is once in a message, so this way none are lost at usual traffic |
| `blob1`–`blob3` | Event, value, more |
| `blob4`–`blob14` | Page, from, browser, system, width, language, country, version, account, last, since |
| `double1`, `double2`, `double3` | Times, seconds, `first` |

**Reading** goes through Cloudflare's SQL address with the secret `USAGE_TOKEN` (*Account Analytics: Read*) and the variable `ACCOUNT_ID`. The newer binding for it is in beta and documented for Workers only.

Every query multiplies by `_sample_interval`, or it is wrong as soon as Cloudflare samples.

**Longer than 3 months**: `usage_days (day, event, value, more, visits, valued, evented, uses, seconds)` in D1, one row for each counter and finished day, some hundred rows a day, and a row with the event `day` that says the day is there.
`visits` had this counter, `valued` this value with any `more`, `evented` the event at all; each is noted where it came first in the visit, so sums over rows are right. There is no timer in Pages, so whoever
reads the report first fills in the finished days that are missing. A weekly task does that by itself. The route prepares the tables as the accounts do, since it may be the first to use the database.

## Reading it

One function makes the report, from `usage_days`; the dashboard and the agent get the same numbers.

`GET /api/usage/report?days=7` (1 to 90), always beside the same number of days before:

```json
{
  "from": "2026-12-18", "to": "2026-12-24", "complete": true,
  "visits": { "now": 412, "before": 371 },
  "edited": { "now": 188, "before": 160 },
  "finished": { "now": 73, "before": 70 },
  "returning": { "known": 260, "first": 170, "day": 22, "week": 40, "month": 18, "longer": 10 },
  "days": [{ "day": "2026-12-18", "visits": 55, "edited": 24, "finished": 9 }],
  "features": [{ "event": "export", "value": "png", "more": "set", "visits": 41, "uses": 66, "before": 38 }],
  "unused": ["print/service", "own/back"],
  "about": { "from": [["reddit", 120]], "country": [["us", 160]], "browser": [], "system": [], "width": [], "language": [], "since": [] },
  "sets": { "cards": [["2-10", 80], ["11-25", 61]], "own-colors": [["0", 150], ["1", 24]] },
  "versions": [{ "version": "95c6e9a", "first": "2026-12-25", "visits": 90 }],
  "errors": [{ "where": "copy", "visits": 3, "before": 1 }],
  "notes": ["Counts are estimates: Cloudflare sampled this period."]
}
```

- *Returning* counts only visits where it is known, so shares are of `known`, not of all.
- *Edited*: visits with any change to a card. *Finished*: visits with an export, share, print or saved file. A feature's `visits` says how many used it, `uses` how often.
- `unused` lists what is in the catalog and wasn't used at all. Counting alone never shows that, and it is what helps most in keeping the app simple.
- Countries, languages and combinations with fewer than 5 visits are joined as `other`.
- Only finished days (UTC), unless `today=1` adds the current one. `complete` is false if a day is missing.

`GET /api/usage/query?by=country&event=export&days=30` answers narrower questions: one or two fields, a filter, up to 90 days, straight from Analytics Engine. It takes names from the catalog, never SQL.

### The dashboard

The **Usage** part of [`/admin`](server.md#admin-page), above the rest (`src/admin/usage.ts`), for admins only; the account window of an admin has a link to the page. `GET /api/admin/usage?days=7` checks the login and the role,
then gives the same report as above, so it needs no key and always has the same numbers as Claude. It works only while accounts are open, as nobody can log in before.

1. The period: 7, 30 or 90 days, always beside the one before. *Include today* adds the current day (UTC).
2. Visits, with an edit, with a finished card: number, share of visits, change. Under 30, no shares and no percentages are given.
3. The three by day in one chart, drawn without a library, with new versions marked; the same as a table.
4. Errors, if there were any.
5. Features: visits, share, uses, visits before. They can be searched; a click shows the days (`GET /api/admin/usage/days`, finished days only). Then what was not used at all.
6. When visitors were last here, where they come from, countries, languages, browsers, systems, widths; how large sets are and what they use; versions.

### For the Claude agent

The same two questions are offered in two ways, both read-only, both with one key:

| | For | How |
|---|---|---|
| **Connector** (remote MCP server), `POST /api/usage/mcp` | Claude Duet, Claude chat and scheduled tasks | Added once under *Customize → Connectors* by its address, with the request header `Authorization: Bearer <key>`. Tools: `usage_report(days)` and `usage_query(by, event, days)`, marked read-only |
| **Plain request**, `GET /api/usage/report` | A scheduled task in Claude Code | The key is saved as a network secret of the task's environment for `dominion-generator.pages.dev`, so the task never sees it |

- The connector is Streamable HTTP without sessions: `initialize`, `tools/list` and `tools/call` as JSON. That is small enough to write without a dependency, as the rest of the server is.
- **The key** is the secret `USAGE_KEY`, 32 random bytes, compared in constant time. It opens nothing but these totals: no accounts, no sets, no writing. A new value ends the old one.
  Without the secret, the addresses answer 404; with a wrong key 401. Never put the key into the task's text.
- **The answers contain only words from the catalog**, numbers, dates and two-letter codes. Anyone can send messages to `/api/usage`, and this way nobody can use them to write instructions that the agent then reads. This is why
  `from` is a fixed list and not the linking site's name. It must stay so.
- Answers stay under 20,000 characters: at most 60 features, and a note when some were left out.

**The task**, weekly, on Monday after 00:00 UTC so that the week is complete. A text to start with:

> Get the usage report of the Dominion card generator for the last 7 days with the connector "Dominion-generator MCP", and for the last 30 days for context. Write me at most 10 lines:
> what changed and by how much, what people use most, what nobody uses, and errors that went up. If a new version came out in the week, say what changed after it, and that this alone doesn't prove it was the cause.
> Then up to 3 things I could do about it, each with the number behind it. Don't make much of small numbers: under 30 visits, give counts and no percentages. If nothing notable happened, say so in one line.
> If the report can't be read or `complete` is false, say that first. Only read; change nothing.

## No opt-out, and the law

Not legal advice.

- **A cookie that only counts returning visitors does need more than disclosure in some places.** The EU's rule on devices (ePrivacy, Article 5(3)) is about storing or reading *anything* on someone's device that the service itself doesn't need, personal or not, first-party or not. Statistics
  aren't counted as needed. Some countries make exceptions: France for narrow, first-party audience measurement, the UK since its Data (Use and Access) Act 2025 for statistics that improve the service. As reported, the UK's exception still requires telling people and an easy way to object, which
  this has not. Elsewhere, the United States included, a cookie like this one generally needs no consent, only an honest privacy page.
- The cookie is set there all the same; the user carries that risk. Whether the window's width or the browser's kind, sent by a script, already count as "reading" is disputed; that smaller risk stays.
- **EU data protection law (GDPR)** gives people a right to object to the use of *personal* data. The design keeps none: no address, no lasting id, dates shared by many, small groups joined. Then there is nobody whose data could be left out.
- Browser signals such as *Do Not Track* and *Global Privacy Control* are not looked at. The privacy page says that there is no opt-out.

### When someone objects

`count.ts` is the only place that sends, and `/api/usage/visit` the only one that sets the cookie, so each of these is a small change:

1. No cookie in some countries: the server knows the country there. It answers `unknown`, sets none, and deletes the one that is there.
2. No cookie at all: the same for everyone. Everything else goes on.
3. A setting to turn counting off, under *Preferences*. The privacy page then says so.

## What the site says

`privacy.html`, in the user's own words, says that feature usage, language and country are recorded, that there is no opt-out, and what the cookies are for. `about.html` links to it. The Privacy link in the app always shows.
**When something else is counted, these texts change in the same release.**

## Tests

`src/usage/usage.test.ts`: the catalog, the names, a visit and its limits, what the server's failures do (nothing), the ranges of a set. `server/usage.test.ts`: bad messages, another `Origin`, counting turned off, the cookie, the report from known and sampled points,
days filled once, the key, the connector, the dashboard's routes. The stand-in for Analytics Engine there adds up the written points itself; the SQL was tried against the real one.

By hand after larger changes, with `VITE_COUNT=1`: make a card with a rare word in its title, text, set name and art link, use the menus, and look for the word in all requests to `/api/usage`. It must not be there, and the login cookie must be in none but `/api/usage/visit`.

## Order of work

| | Step | Done when |
|---|---|---|
| 1 | The weekly task, which the user sets up in Claude Duet | Its first summary has arrived and its numbers match Cloudflare's |

What the owner has to set is in [setup.md](setup.md#b-usage-statistics).

## To check first

- **Claude Duet**: no official documentation of it was found. News reports describe it as a research preview that works with the same connected apps as Claude. Not confirmed: that it takes connectors added by address, and that it
  runs tasks on a schedule. If not, a scheduled task in Claude or Claude Code does the same with the same key; those are documented.
- That a connector added by address can be chosen in a scheduled task. The documentation says "your connected connectors" and doesn't mention this case.
- That a message, and the first report over 90 days, stay under the 10 ms of processor time on the free plan.

## Sources

Cloudflare: Analytics Engine [limits](https://developers.cloudflare.com/analytics/analytics-engine/limits/), [pricing](https://developers.cloudflare.com/analytics/analytics-engine/pricing/),
[Pages binding](https://developers.cloudflare.com/pages/functions/wrangler-configuration/), [Pages bindings](https://developers.cloudflare.com/pages/functions/bindings/), [reading over HTTP](https://developers.cloudflare.com/analytics/analytics-engine/worker-querying/);
D1 [pricing](https://developers.cloudflare.com/d1/platform/pricing/) and [enforcement of the free limits](https://developers.cloudflare.com/changelog/post/2026-09-01-d1-free-tier-limit-enforcement/).
Claude: [connectors by address](https://claude.com/docs/connectors/custom/add-unlisted.md), [building one](https://claude.com/docs/connectors/building/index.md),
[scheduled tasks](https://code.claude.com/docs/en/routines.md), [environments and network secrets](https://code.claude.com/docs/en/cloud-environments.md).
Cookies, second-hand summaries, not the regulators' own texts: [the ICO's guidance explained](https://marketinglaw.osborneclarke.com/advertising-regulation/new-exceptions-explained-in-ico-final-guidance-on-storage-and-access-technologies-could-online-advertising-be-next/),
[the French exception](https://www.cnil.fr/en/sheet-ndeg16-use-analytics-your-websites-and-applications).
Duet, reports only: [Zapier](https://zapier.com/blog/claude-duet/), [Interesting Engineering](https://interestingengineering.com/ai-robotics/new-claude-duet-business-task-automation) (seen as search summaries, not read in full).
