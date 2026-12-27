# Proposal: accounts, cloud storage, sharing, collaboration, support

**Built: the [Rules view](editor.md#rules), [accounts, cloud storage and the admin page](server.md)**, which are open, and **[sharing by link and with people](sharing.md)**.
Support is built, and described here. Of collaboration, the right to edit is built ([sharing.md](sharing.md#people-who-can-edit)); the rest is decided, and described here. When a part gets built, its description moves to the page of its area and leaves this one.

Prices and limits were read in Cloudflare's documentation on 2026-12-24 ([sources](#sources)). What is still
unchecked is listed under [to check first](#to-check-first).

## The idea

1. **The app stays what it is.** Without logging in nothing changes. The browser's library stays the working copy, so
   editing never waits for the server, and goes on when the server is down or a daily limit is reached.
2. **A set is on this computer or in the cloud**, and the user says which, set by set. Logging in uploads nothing.
3. **The set is the unit** of storage, sharing and collaboration. The card is the unit of saving, so that two
   computers, and later two people, can change different cards of one set without meeting.
4. **One owner for each set.** It counts toward the owner's storage, and only the owner decides who gets in.

## Decisions for the user

| | Question | Recommendation |
|---|---|---|
| 1 | Free plan, or Workers Paid ($5 a month for the whole Cloudflare account)? | **Decided: Workers Paid**, bought on 2026-12-27, for the [processor time](server.md#processor-time) and [the rooms](#which-server) ([setup.md](setup.md#d-moving-to-the-paid-plan)) |
| 2 | Which domain does email come from? | **Decided: a subdomain of `adambyle.net`**, sent by Resend ([server.md](server.md#email)) |
| 3 | What is email for? | **Decided: getting back into an account, and telling people that something was shared with them** |
| 4 | Storage for each user | **Decided: 300 MB for everyone** (100 MB until 2026-12-27) |
| 5 | Two people in the same text box at once | One types, the other sees it ([collaboration](#collaboration-a-later-phase)) |

## What sharing and collaboration add to the server

| Risk | Measure |
|---|---|
| Finding out who has an account | Emails are never confirmed as registered. Usernames can be found, since sharing by username needs that |
| Using it as a file host | Pictures are served only inside a set, to someone who may see it |
| Spam through sharing | Built: 10 emails a day from one user, 5 to one; no free text in them; only to confirmed addresses; a link in each to stop them |
| Offensive or infringing sets | Built: the admin can suspend an account, or turn all links off. Not built, and not wanted for now (decided): "Report" on shared sets |

Live rooms for collaboration need a small separate Worker: Pages can't define Durable Objects.

## Sharing

**By link and with people**, to look at, is built: [sharing.md](sharing.md). Decided against: an end date for a link, which works until it is ended, and blocking a sender; a person can take a set out of their list and turn the emails off. Unused accounts are not deleted either; the [admin page](server.md) finds them.

Whoever can see a card can take a picture of it, and ending a share doesn't take back copies already made.

## Rules

Built: the [Rules view](editor.md#rules). Each card has one formatted text (`EditorDoc.rules`). Being part of the card's document, it is stored,
shared and duplicated with the card without work of its own; the shared view only has to show it.

## Collaboration (a later phase)

The owner lets people edit a set in the Share window; nobody has to accept. That much is built, with the normal saving: changes arrive after some seconds. It is built in this order, and each part can be tried by itself:

1. **The right to edit**: built, see [sharing.md](sharing.md#people-who-can-edit).
2. **Undo of one's own changes only**, and element ids that are unique everywhere.
3. **Live editing**: the live server takes over the saving of these sets.
4. **Presence**: the initials of who is there in the top bar, each in a color, with "Collaborating live"; colored cursors and selections; who is on which card; an outline in their color around a chosen part that isn't text.

Decided:

- **One person at a time types in a line or field** (title, types, cost, each paragraph), not in a card. The others see the text and the cursor live. It is free again after a few seconds without typing.
- **A set that others can edit always saves through the live server**, with no sign of it while one is alone in it. All other sets never use it.
- **Undo** takes back only one's own changes. **Without a connection** editing goes on, and what was changed is sent later; for the same thing, what reaches the server last counts.
- Up to 10 people can edit a set.

| | Owner | Collaborator | Viewer |
|---|---|---|---|
| See cards, rules | yes | yes | yes |
| Export, duplicate | yes | yes | if allowed |
| Add, edit, move, delete cards; the set's name, colors, symbols, icons | yes | yes | no |
| Share, invite, end access; delete the set | yes | no | no |
| Pays with storage | yes | no | no |

### One place decides the order

Each set being worked on has a **room**: one Durable Object, which everyone in the set is connected to by WebSocket.

1. A change is made on screen at once and sent as a small operation with its own id: "card 12, element 3, size, 41".
2. The room checks the person's right and the value, gives the operation the set's next number, and sends it to everyone.
3. Each browser applies operations in that order. Its own unconfirmed ones are put back on top, so typing doesn't jump.
4. The room writes each operation to **its own storage before it confirms it**, and brings the changed cards to D1 every few seconds. An alarm does that, which is run again when it fails.
   Rooms are stopped without notice, for updates of Cloudflare's own too, so nothing may exist only in a room's memory.
5. Each browser keeps its operations in IndexedDB until they are confirmed, and sends them again after a lost connection.

So an operation is always in at least one lasting place: the browser that made it, the room, or D1.

While a room is open, it is the only way to write to that set, for the owner too. After a lost connection, the browser
catches up from its last number and sends what is waiting; the ids stop anything from being applied twice.

| At the same time | Result |
|---|---|
| Different cards, or different properties of one card | Both stay |
| The same property | The later one, for everyone |
| The same line or field | The first to type holds it; others see who, and the text as it changes. Free again after a few seconds without typing |
| One edits a card, another deletes it | It is deleted, and is in the owner's *Recently deleted* with the last change in it |
| Two reorder cards | Each move is one operation ("after card 7"), applied in order |
| Access is ended | The room closes that connection; unsent changes are refused |
| The owner's storage is full | Text goes on, pictures are refused, with the reason |

The alternative is a CRDT library such as Yjs, which merges two people's letters in one text box. It would be the app's first runtime
dependency and a second form of every document. Holding a line is enough for cards with three lines of text. If that proves wrong, only the text
boxes would need to change.

### What it changes in the app

- **Undo** restores a snapshot of the whole card today (`src/editor/editor.ts`), which would undo other people's work. It has to
  undo one's own operations. This is the largest piece.
- **Element ids** are counted in each browser (`newId()` in `src/editor/model.ts`), so two people would create the same id. They must be unique.
- **Lists of the set** (icons, colors, symbols) are written whole. They need an operation for each entry.
- **Order** (`pos`) is rewritten for neighbors when cards move. The room does that instead.
- **Two cards at once** (Heirloom and its card, two sides): one operation may touch several cards, all or nothing.

### What is there already

One row for each card, numbered changes, markers for deleted cards, an operation id on every save, and who may edit (`grants.edit`).
With these, collaboration adds a room and an undo; it doesn't replace the storage.

### Which server

**Durable Objects on Workers Paid**, $5 a month for the whole Cloudflare account. The plan is bought; the rooms aren't built.

| | Durable Objects | A small rented server | A service for live documents |
|---|---|---|---|
| Fits what is there | Same account, logins, database | Needs its own way to D1 and to the logins | A second copy of every document, with another company |
| When it fails | Cloudflare starts the room again, with its storage | One machine: down until somebody looks | Theirs to repair |
| Upkeep | None | Updates, certificates, backups | None |

The free plan would run it, but a daily limit is a hard stop: when it is reached, by any app of the account, rooms fail until midnight UTC. On the paid plan more use costs more instead.

| | Free | Workers Paid includes | Then |
|---|---|---|---|
| Requests (20 incoming messages count as one, outgoing are free) | 100,000 a day | 1 million a month | $0.15 a million |
| Time a room is awake, at 128 MB | 13,000 GB-s a day, about 28 hours | 400,000 GB-s a month, about 880 hours | $12.50 a million GB-s |

An estimate: a person who edits without a break sends about 2 operations a second, 360 requests an hour. Even if the room never slept, the paid plan includes some 880 hours of rooms and 2,700 hours of people a month.
Rooms have to use the WebSocket Hibernation API: an idle room is then free, and connections survive most deployments. While something is dragged, a browser sends at most about 5 operations a second.

The room is a small Worker of its own, deployed by the same workflow *before* the app, which is bound to it. For a moment new and old versions meet, so each has to understand the other's messages.

## Support (phase 5)

**Built** (`server/support.ts`, `src/app/support.ts`); it shows once `SUPPORT_SECRET` and `SUPPORT_PAGE` are set ([setup.md](setup.md#f-contributions)).

A link **Support** at the bottom left of the middle, with About, GitHub and Disclosure (`#links` in `index.html`). It opens a small window that says
openly what the server costs this month and how much of it users have paid. It needs a server, but no accounts: everyone sees the same numbers.

- The window: the cost, a bar, "$0.00 covered this month." with thanks once it is more than that (`supportText`), that the money goes only toward the server, which the owner's other projects use too, and one button, **Contribute**, to the owner's page at Buy Me a Coffee. Card data never touches this site.
- It never opens by itself, and nothing in the app depends on having paid. No names of contributors are shown or stored.
- **The link shows only while the month's cost is above $0** (decided). The app asks `GET /api/support` once after it has started. The link is hidden in `index.html`, so it never appears and vanishes again. The window asks again when it is opened, and says so when there is no answer.

### Where the costs come from

**By hand** (decided: $5 a month to start with): an amount on the admin page, which counts from the month it is set in. A fixed plan costs the same each month, so there is nothing to read. Cloudflare can send an email when use beyond the plan
costs more than a chosen amount (**Billing** → budget alerts); then the amount is changed.

Reading it automatically is possible only in part (Cloudflare's reference, read 2026-12-27; no answer for this account has been seen, as the connection used gets a 403):

| Cost | Endpoint | |
|---|---|---|
| Use beyond the plan | `GET /accounts/{account_id}/billable-usage` | Lines with `ServiceName`, `BilledCost`, `BillingCurrency`. Called version 1, alpha. Leaves out the $5 |
| The plan | `GET /accounts/{account_id}/subscriptions` | `price`, `frequency`, `current_period_end`. Whether Workers Paid is listed there isn't said |

Both need a token that may read all billing of the account, and count the owner's other apps too. Not worth it for a number that seldom changes.

### Where the contributions come from

What arrives of $5 is worked out from the published US card fees (2.9% + $0.30).

| | Buy Me a Coffee | Ko-fi | GitHub Sponsors | Stripe alone |
|---|---|---|---|---|
| Made for this | Yes | Yes | Yes, for open source | Unclear: a tip must be for a service provided, a donation for a charitable purpose; money for a free app is neither for certain |
| Payer needs an account | No | No | On GitHub | No |
| Its own fee | 5%, and 0.5% for paying out | 5% on tips unless *Contributor* is turned off, then none | None from personal accounts | None |
| Of $5 arrives | about $4.28 | about $4.55 | $5.00 | about $4.55 |
| Tells the server | Signed message for each payment **and refund**, sent again up to 4 times within hours | Message for each payment, with a shared token. No word on refunds or repeats was found | Message for each payment; nothing said about repeats. The total can be asked for | Message, and the total can be asked for |
| Owner needs a Stripe account | **Yes** | No: PayPal will do | **Yes** | **Yes** |

**Decided: Buy Me a Coffee**, which pays out through the owner's Stripe account. Not Stripe directly: its rules allow a tip only for a good or service provided and a donation only for a charitable purpose, and it's doubtful that paying for a server is either.
Whether that also matters for money that comes through Buy Me a Coffee isn't known. Ko-fi, paid into PayPal, is the only one of these that works without Stripe.
Ko-fi's pages refuse automated reading, so its column is from search results; the others are from the services' own pages.

### On the server

- `GET /api/support` answers `{ cost, paid, carried, link }` for the calendar month (UTC), in cents, or `{}` while the cost is 0 or the settings are missing. It is worked out from two small tables, `support_costs(month, amount)`, where a cost goes on until the next one, and `support`. No nightly job.
- `POST /api/support/paid` takes the messages of Buy Me a Coffee ([fields](https://cdn.buymeacoffee.com/assets/integrations/bmc-webhooks-openapi.json)), signed with HMAC-SHA256 over the raw body. A payment goes by its `transaction_id`, as each message comes again if the answer was lost. `donation.refunded` takes the whole amount back.
- **Everything genuine is answered with 204**, also what isn't counted: after ten failures in a row the service turns the webhook off. Test messages, other kinds (memberships, shop) and other currencies than USD are only noted in the log of the admin page.
- **After fees** (`net`): the service's own fee is in the message; the card's (2.9% + $0.30) and the one for paying out (0.5%) are worked out from the published rates, so the window says "about".
- **No names, addresses or messages of supporters are stored**, though the service sends them.
- What is more than the cost carries over to the next month; what is missing isn't made up later.
- The admin page has the monthly cost, the last 100 payments, and an entry for corrections, such as a lost dispute, for which there is no message.

### To check

- The terms of Buy Me a Coffee on projects that use someone else's game. They have to be read by a person: the page refuses automated reading.
- Contributions may be taxable income.

## Order of work

| | Phase | Done when |
|---|---|---|
| 0 | Decisions above, and [to check first](#to-check-first) | Google login works on a test page |
| 1 | Rules view | Built; needs no server |
| 2 | [Accounts, cloud storage, admin page](server.md) | Open since 2026-12-26 (UTC), with Google login ([setup.md](setup.md#c-accounts)) |
| 3 | [Sharing by link](sharing.md) | Built, tried on a phone by the user |
| 4 | Collaboration | Its own session and branch |
| any | [Usage statistics](telemetry.md) | Its own steps; starts once the database is there, before accounts open |
| 5 | [Support](#support-phase-5) | A test payment shows up in the window, and a refund leaves it. Needs only the server part of phase 2, not the accounts |

Opening phase 2 is the large step, and the one that can't be taken back easily: from then on there are other people's data and
passwords to look after, and a server that can fail. Sharing by link is the most useful part for most users, and needs it.

Test deployments must use a separate database and bucket, never the real ones: preview addresses are public.

## To check first

- What takes the most [processor time](server.md#processor-time). It matters little on Workers Paid.
- Which plan the Cloudflare account has, and how much of the daily limits the other apps use.

## Sources

Cloudflare: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/),
[Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/),
[D1 limits](https://developers.cloudflare.com/d1/platform/limits/),
[D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/),
[R2 pricing](https://developers.cloudflare.com/r2/pricing/),
[Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/), their [lifecycle](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/) and [WebSockets](https://developers.cloudflare.com/durable-objects/best-practices/websockets/) (read 2026-12-27),
[Pages Functions](https://developers.cloudflare.com/pages/functions/),
[Turnstile](https://developers.cloudflare.com/turnstile/).
Support: Cloudflare's [billable usage](https://developers.cloudflare.com/billing/manage/billable-usage/), its [announcement of the API](https://blog.cloudflare.com/billable-usage-api/) and
[API reference](https://developers.cloudflare.com/api/resources/billing/); Stripe's [customer chooses price](https://docs.stripe.com/payments/checkout/pay-what-you-want),
[balance transactions](https://docs.stripe.com/api/balance_transactions/object), [webhooks](https://docs.stripe.com/webhooks), [keys](https://docs.stripe.com/keys), [prices](https://stripe.com/pricing) and
[rules for tips and donations](https://support.stripe.com/questions/requirements-for-accepting-tips-or-donations); [fees of GitHub Sponsors](https://docs.github.com/en/billing/concepts/third-party-payments/github-sponsors);
Ko-fi's [beginner questions](https://help.ko-fi.com/hc/en-us/articles/29745501815709-Beginner-FAQs) (seen as a search result);
Buy Me a Coffee's [fees](https://help.buymeacoffee.com/en/articles/8105744), [webhooks](https://help.buymeacoffee.com/en/articles/15743173-how-to-setup-and-use-buy-me-a-coffee-webhooks) and their [fields](https://cdn.buymeacoffee.com/assets/integrations/bmc-webhooks-openapi.json).
Password rounds: OWASP's [Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).
Shared domains: the [Public Suffix List](https://publicsuffix.org/).
