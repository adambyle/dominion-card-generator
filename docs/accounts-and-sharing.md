# Proposal: accounts, cloud storage, sharing, collaboration, support

**Built: the [Rules view](editor.md#rules), and [accounts, cloud storage and the admin page](server.md)**, which are open. The rest,
sharing, collaboration and Support, is a proposal. When a part gets built, its description moves to the page of its area and leaves this one.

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
| 1 | Free plan, or Workers Paid ($5 a month for the whole Cloudflare account)? | **Decided: free to start.** Moving up when a limit gets close is a purchase and one variable ([setup.md](setup.md#d-moving-to-the-paid-plan)) |
| 2 | Email needs a domain to send from; `pages.dev` can't be one. Buy a neutral domain, use `adambyle.net`, or start without email? | Start without. Google accounts bring a verified address; add email with collaboration, which is what needs it |
| 3 | May email also reset a forgotten password? The request allows email for verification and collaboration invites only | Yes, once there is email. Until then: a recovery code, or Google |
| 4 | Storage for each user | 100 MB, and 20 MB until the account has a verified address |
| 5 | Two people in the same text box at once | One types, the other sees it ([collaboration](#collaboration-a-later-phase)) |

## Email (not built)

Optional, and unused until verified. Two kinds of message: verification and collaboration invites (three if decision 3 is yes). Adding an
address says so. Accounts without a login for 24 months are deleted, only after a warning by email; without an address they stay.

## What sharing and collaboration add to the server

| Risk | Measure |
|---|---|
| Finding out who has an account | Emails are never confirmed as registered. Usernames can be found, since sharing by username needs that |
| Using it as a file host | Pictures are served only inside a set, to someone who may see it |
| Spam through invites | Only from verified accounts, 10 a day; no free text in the email; the recipient can block a sender |
| Offensive or infringing sets | "Report" on shared sets; the admin can end a share or suspend an account, and open a reported set |

A new table: `grants` with id, set, kind (user or link), user or email, role (viewer or editor), can_export, can_duplicate, expires, state.
Live rooms for collaboration need a small separate Worker: Pages can't define Durable Objects.

## Sharing

A set must be in the cloud to be shared with people or by link. This goes into the Share window, which is there already: the blue **Share…** button, today for copying pictures of any set (`src/app/share.ts`). It gets:

- **People**: add by username or email. **Link**: make one, with an optional end date; copy it again; make a new one, which ends the old.
- For each: **Can export and print** and **Can duplicate**, both on. **Remove** ends it at once.
- The set then says **Shared** wherever its name is shown.

| Case | What happens |
|---|---|
| Shared with a username | The set appears under "Shared with me" in their list of sets. They can remove it and block the sender |
| Shared with an email address | The same, for the account that has **verified** that address, now or later. The sharer isn't told whether there is one |
| Email about it | None: email is for verification and collaboration invites. The window says so and offers the link to send |
| Link | Works without an account |
| Ended or expired | The next request is refused; an open page shows that the set is no longer shared |

**The view.** All cards in a grid; a card opens large with its rules beside it. The people in the set see changes when they
open it or come back to it. No editor, no menus for editing. This view has to **work well on phones**: links get opened there.
It is the only part of the app that does; the editor and everything else stay for desktops.

- On a phone held upright: two cards to a row, landscapes one to a row. A card opens over the whole width, with its rules below it instead of beside it. The next and previous card come with a swipe, and with buttons.
- Card text can be read without zooming once a card is open, and pinching zooms further. Nothing scrolls sideways, and nothing needs a pointer or a right-click. Buttons are at least 44 px high.
- The phone's back button closes the open card, not the page.
- It is a page of its own that doesn't load the editor. Small pictures of the cards come first and large ones when a card is opened, so that it is quick on a mobile connection.
- *Duplicate* leads to the editor, so on a phone it is replaced by a line that says to open the link on a computer. Exporting a card's picture works there, if it is allowed.

**Duplicate** makes a separate set in the viewer's own browser, with new ids, as "Duplicate set" does. It needs no
account; with one, the copy can then go to their cloud and counts toward their storage.

**What this can't do**, and what the window should say: whoever can see a card can take a picture of it. Turning off export removes the
buttons and the original data files, not that. Ending a share doesn't take back copies already made.

**The link** is `https://dominion-generator.pages.dev/share#<id>.<signature>`. The part after `#` isn't sent when the page is requested, so
it stays out of logs. The signature is computed from the id with the server's secret: links can't be guessed, can be copied
again at any time, and aren't in the database.

## Rules

Built: the [Rules view](editor.md#rules). Each card has one formatted text (`EditorDoc.rules`). Being part of the card's document, it is stored,
shared and duplicated with the card without work of its own; the shared view only has to show it.

## Collaboration (a later phase)

The owner invites by username or email. The other person accepts, and the set appears in their list with its owner's name.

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
4. The room writes changed cards to D1 every few seconds and when the last person leaves.

While a room is open, it is the only way to write to that set, for the owner too. After a lost connection, the browser
catches up from its last number and sends what is waiting; the ids stop anything from being applied twice.

| At the same time | Result |
|---|---|
| Different cards, or different properties of one card | Both stay |
| The same property | The later one, for everyone |
| The same text box | The first to type holds it; others see who, and the text as it changes. Free again after a few seconds without typing |
| One edits a card, another deletes it | It is deleted, and is in the set's trash with the last change in it |
| Two reorder cards | Each move is one operation ("after card 7"), applied in order |
| Access is ended | The room closes that connection; unsent changes are refused |
| The owner's storage is full | Text goes on, pictures are refused, with the reason |

The alternative is a CRDT library such as Yjs, which merges two people's letters in one text box. It would be the app's first runtime
dependency and a second form of every document. Holding a text box is enough for cards with three lines of text. If that proves wrong, only the text
boxes would need to change.

### What it changes in the app

- **Undo** restores a snapshot of the whole card today (`src/editor/editor.ts`), which would undo other people's work. It has to
  undo one's own operations. This is the largest piece.
- **Element ids** are counted in each browser (`newId()` in `src/editor/model.ts`), so two people would create the same id. They must be unique.
- **Lists of the set** (icons, colors, symbols) are written whole. They need an operation for each entry.
- **Order** (`pos`) is rewritten for neighbors when cards move. The room does that instead.
- **Two cards at once** (Heirloom and its card, two sides): one operation may touch several cards, all or nothing.

### What the earlier phases prepare

One row for each card, numbered changes, markers for deleted cards, an operation id on every save, `role` in `grants`,
unique element ids. With these, collaboration adds a room and an undo; it doesn't replace the storage.

Cost: outgoing messages are free, 20 incoming count as one request, and an idle room that hibernates costs nothing. It fits the free plan.

## Support (phase 5)

A link **Support** at the bottom left of the middle, with About, GitHub and Disclosure (`#links` in `index.html`). It opens a small window that says
openly what the server costs this month and how much of it users have paid. It needs a server for the secrets, but no accounts: everyone sees the same numbers.

### What the window says

| State | Text (a draft) |
|---|---|
| Costs not covered | "The server costs $5.00 this month. $2.00 of that has been contributed. If you like the app, you can help with the rest." |
| Covered | "The server costs $5.00 this month, and that is paid. No support is needed. Donations are still welcome and go only toward running the server." |
| No costs | No window: the link isn't there |
| Numbers can't be read, but the last known costs were above $0 | "The current numbers aren't available." No guess, no old number without its date |

- Below: a bar of paid against cost, the costs line by line (plan, storage, domain), when the numbers were read, and one button, **Contribute**, to the payment service's own page. Card data never touches this site.
- It never opens by itself, and nothing in the app depends on having paid. No names of contributors are shown or stored.
- **The link shows only while the period's costs are above $0** (decided). The phase is built in any case; on the free plan the link simply stays hidden until there are costs: Workers Paid, a domain, or R2
  above 10 GB. The app asks `GET /api/support` once after it has started, and leaves the link out when the costs are 0, the numbers have never been read, or there is no answer. It is hidden in `index.html`, so it never
  appears and vanishes again.

### Where the costs come from

| Cost | Source |
|---|---|
| Usage above the free amounts | `GET /accounts/{account_id}/billable-usage`: a line for each service and day with `ServiceName`, `ContractedCost` and `BillingCurrency`. Without dates it covers the current billing period |
| Fixed plans, such as Workers Paid | `GET /accounts/{account_id}/subscriptions`: `price`, `frequency`, `currency`. Billable usage leaves these out |
| What was really charged, afterwards | `GET /accounts/{account_id}/billing/history` |
| A domain bought elsewhere, tax | A list of yearly or monthly amounts in the server's settings |

- An API token with only **Billing Read**, for this one account, kept as a secret of the server. It can read all billing of the account, so its answers never reach the browser: the server sends sums only.
- The usage endpoint has changed names and versions, and Cloudflare's own pages disagree on its status (v1 is called both generally available and alpha; v2, `/billable/usage`, is restricted). Read it in
  one function that checks the shape of the answer, and treats anything unexpected as "not available".
- **The account is shared** with the user's other apps, and the usage lines name the service, not the app. So the server needs a rule for this app's share: for each service all, none or a part, and a part of the
  plan's price. The window says so ("half of the plan, which other projects use too").
- Billing periods needn't start on the first of a month. The window shows the period's own dates, and contributions are counted for the same dates.

### Where the contributions come from

| | Stripe payment link | Ko-fi | GitHub Sponsors |
|---|---|---|---|
| Any amount, once | Yes ("customer chooses price"); not monthly | Yes, also monthly | Yes, also monthly |
| Needs an account to pay | No | No | A GitHub account |
| Reading what came in | API: every balance entry has `amount`, `fee` and `net`; refunds are entries too | A message to the server for each payment (webhook); no public API to ask later | GraphQL API and webhooks |
| Fee | 2.9% + $0.30 for US cards, not returned on a refund | The payment service's, and 5% on tips for new pages unless turned off | None from personal accounts |

**Recommendation: Stripe**, because it is the only one of the three where the server can ask for the true total, after fees and refunds, instead of adding up messages that may get lost. Ko-fi is friendlier to
set up and pays out to the user's own Stripe or PayPal account.

- **Reading**: the server sums `net` over the period, only for payments of this payment link, so other income of the same Stripe account never counts. A restricted key that can only read.
- A webhook only makes the number current at once: check `Stripe-Signature`, and ignore an event id seen before, as events may come twice. The sum from the API stays the truth.
- **After fees**: contributions count as what arrives, and the window says so. $1 arrives as about $0.67, so the smallest amount should be $3.
- **More than the costs**: the rest carries over to the next period, and "covered" includes it. The carried amount is shown. This is what makes "only for the server" true.
- Another currency counts as what Stripe converts it to.

### On the server

- `GET /api/support` answers `{ from, to, currency, costs: [{ label, amount }], paid, carried, read }`, amounts in cents.
- A nightly job (the small Worker) reads both sources and stores one row for each period in D1: `support(period_start, period_end, costs JSON, paid, carried, read)`. A payment event
  updates `paid`. Visitors only ever read that row, cached for 10 minutes, so no visitor can cause calls to the two services.
- A closed period is read once more after Cloudflare's invoice, then stays as it is.
- When a source fails, the last row stays with its date, and after 3 days the window says the numbers aren't available. The admin page shows the error.
- Test with Stripe's test mode and a separate database.

### Decisions for the user

1. Stripe, Ko-fi or GitHub Sponsors.
2. This app's share of the Cloudflare account.
3. The smallest amount, and whether earlier costs may be made up later (recommendation: no; each period stands alone apart from what carries over).

### To check first

- **Whether Stripe allows it.** Its rules want a donation to have a charitable purpose, and a tip to be for a service that was provided. Money for running a free app is neither for certain.
  Ask Stripe before building; if not, Ko-fi or GitHub Sponsors.
- What the usage and subscription endpoints really answer for this account. The Cloudflare connection used for this page was refused (403) for subscriptions, so no answer has been seen.
- For Ko-fi: its help pages couldn't be opened. Unknown whether refunds are reported and lost messages sent again; the 5% comes from a search result's summary.
- Contributions are income: tax, and what the payment page must say about the recipient.
- Whether asking for money fits the *Disclosure*: the app uses the look of a game owned by others. The window must say that the money is for the server, not for the cards.

## Order of work

| | Phase | Done when |
|---|---|---|
| 0 | Decisions above, and [to check first](#to-check-first) | Google login works on a test page |
| 1 | Rules view | Built; needs no server |
| 2 | [Accounts, cloud storage, admin page](server.md) | Open since 2026-12-26 (UTC); Google login is left ([setup.md](setup.md#c-accounts)) |
| 3 | Sharing | A link opens and is pleasant to use on an iPhone and an Android phone, and ends when told to |
| 4 | Collaboration | Its own session and branch |
| any | [Usage statistics](telemetry.md) | Its own steps; starts once the database is there, before accounts open |
| 5 | [Support](#support-phase-5) | A test payment shows up in the window, and a refund leaves it. Needs only the server part of phase 2, not the accounts |

Opening phase 2 is the large step, and the one that can't be taken back easily: from then on there are other people's data and
passwords to look after, and a server that can fail. Sharing by link is the most useful part for most users, and needs it.

Test deployments must use a separate database and bucket, never the real ones: preview addresses are public.

## To check first

- Whether Google accepts a `pages.dev` address for its login. The address is on the public list of shared domains, which
  speaks for it, but only trying it settles it. If not: a domain of its own for the login, or no Google.
- That a login and a save stay under 10 ms of processor time on the real free plan.
- Which plan the Cloudflare account has, and how much of the daily limits the other apps use.

## Sources

Cloudflare: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/),
[Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/),
[D1 limits](https://developers.cloudflare.com/d1/platform/limits/),
[D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/),
[R2 pricing](https://developers.cloudflare.com/r2/pricing/),
[Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/),
[Pages Functions](https://developers.cloudflare.com/pages/functions/),
[Email Service](https://developers.cloudflare.com/email-service/),
[Turnstile](https://developers.cloudflare.com/turnstile/).
Support: Cloudflare's [billable usage](https://developers.cloudflare.com/billing/manage/billable-usage/), its [announcement of the API](https://blog.cloudflare.com/billable-usage-api/) and
[API reference](https://developers.cloudflare.com/api/resources/billing/); Stripe's [customer chooses price](https://docs.stripe.com/payments/checkout/pay-what-you-want),
[balance transactions](https://docs.stripe.com/api/balance_transactions/object), [webhooks](https://docs.stripe.com/webhooks), [keys](https://docs.stripe.com/keys), [prices](https://stripe.com/pricing) and
[rules for tips and donations](https://support.stripe.com/questions/requirements-for-accepting-tips-or-donations); [fees of GitHub Sponsors](https://docs.github.com/en/billing/concepts/third-party-payments/github-sponsors);
[fees of Ko-fi](https://help.ko-fi.com/hc/en-us/articles/360002506494-Does-Ko-fi-take-a-fee).
Password rounds: OWASP's [Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).
Shared domains: the [Public Suffix List](https://publicsuffix.org/).
