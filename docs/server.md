# Accounts and the cloud

An account is optional. It keeps sets on a server so that they can be worked on from several computers. **Open
since 2026-12-26 (UTC)**, on the free plan, with Google login and email since 2026-12-27 ([opening and closing](#opening-and-closing)). There are other people's data and passwords on it now.
Sets can be [shared](sharing.md) by link and with people. Sets that others edit are saved [live](live.md). What is planned on top is in [accounts-and-sharing.md](accounts-and-sharing.md).

## The idea

1. The browser's library stays the working copy. Editing never waits for the server, and goes on when it is down or a daily limit is reached.
2. A set is on this computer or in the cloud, and the user says which, set by set. Logging in uploads nothing.
3. The card is the unit of saving, so two computers can change different cards of one set without meeting.

## For the user

- One button at the top right: *Log in*, or the username, which opens the **account window**: storage, password, email, Google, where they are
  logged in, all cloud sets as files, delete account, log out.
- **Under the set's name** in the left pane: *Save to cloud*, or *In the cloud*, which opens the [Cloud view](#the-cloud-view-and-pictures). Logged out, it opens the login window and goes on by itself once the user is in
  (not after Google, which leaves the page). After signing up from the top right, a message says that nothing is in the cloud yet and offers the open set.
- The login and sign-up windows say that an account is optional and what it is for.
- The set's menu has **Save to cloud** too, and for a cloud set **Remove from cloud**. The menu of sets and *Your sets* mark cloud sets
  and list the ones that aren't in this browser; one is downloaded when it is opened.
- The save state says "Saved", "Saving to the cloud…", "Not saved to the cloud yet" (the reason is its tooltip), "No room in the cloud", "Pictures not in the cloud yet" (all else is saved) or "Log in to save to the cloud".
- Logging out saves everything first, then takes the cloud sets out of the browser. Folders, versions and the trash are kept only on each computer.
- A set deleted anywhere goes from the cloud and, on other computers, to *Recently deleted*. The cloud keeps it for 30 days, and it counts toward the storage until then.
- A picture over 2 MB, or of a kind the cloud doesn't take, is drawn anew at up to 3000 px (`src/cloud/picture.ts`). Keeping a set in the cloud asks about that once.

### The Cloud view and pictures

The *Cloud* tab of the set (`src/app/cloudpage.ts`) has its state with the buttons to keep it in the cloud or on this computer only, whether its pictures are in the cloud, and its storage: what its cards
and pictures take, the account's use against its limit, and every picture by size, with the cards that show it and whether it is here, in the cloud, or in another browser.

- **Store pictures in the cloud** is on unless the user turns it off (`noPictures`, one setting of the set for all computers; it can be set before the set goes to the cloud). Off, a picture is only in the browser where it was added.
  Cards keep the reference: elsewhere they say *Art is in another browser*, and nothing done there takes the picture from the card.
- **Turning it off** first gets the pictures this browser lacks, then deletes them from the cloud. Browsers that have them keep them. Pictures that another set of the user shows stay.
- **Turning it on** uploads what this browser has. Any other browser that has more uploads them when it opens the set.
- What is lost with a browser's data is said where it matters: when turning it off, and when logging out of a browser that has such pictures.
- Exporting, printing and sharing ask first when pictures are missing.

### Set files and the cloud

- A file holds the pictures that are in this browser, and the references to the others; saving says how many are missing. Opened where they are, in place of the set, **nothing is lost** ([card-files.md](card-files.md)).
- **Replacing** a cloud set from a file changes it on all computers, and the question says so. The set stays in the cloud, with or without its pictures as before: that isn't in the file. No sync runs between
  removing the old set and adding the new one (`Cloud.still`), which would delete it from the cloud.
- A set that is in the cloud but not in this browser is asked about in the same way, and downloaded before it is replaced.
- **Add pictures** is offered when the file has pictures that the library's set lacks. It leaves the cards as they are: the way to bring pictures to another computer without the cloud.

## Where it runs

| Part | What for |
|---|---|
| Cloudflare Pages | The app, `/privacy`, `/share` and `/admin` |
| Pages Functions (`functions/api/[[path]].ts`, which calls `server/index.ts`) | The server, under `/api/*` of the same address, and what [agents](agents.md) call (`/mcp`, `/.well-known/*`), and the page of a [shared set](sharing.md#the-page) (`/share/*`). `_routes.json`, written by `vite.config.ts`, keeps all other files off the request limit |
| D1 (SQLite), binding `DB` | Accounts, sets, cards. Sets and cards are JSON documents, one in each row |
| Worker `dominion-generator-rooms`, binding `ROOMS` | [Live editing](live.md) of sets that others can edit. Without it they save as all others |
| R2, binding `PICTURES` | Pictures, under the user's id and the picture's SHA-256 |

The server has no dependencies. It makes its tables on first use (`server/db.ts`); a **changed** table needs its `ALTER TABLE` in `ADDED`, which runs after `SCHEMA` and may fail where it is done already. A **new** table is made in the
existing database too, at the first request after a deploy: `prepareTables` asks for the newest column, and runs both lists when it is missing. That question has to name what was added last.
Without `DB`, `PICTURES` and `SECRET`, `/api/me` answers `{"off":true}` and the app hides everything about accounts.

**The account is on Workers Paid** since 2026-12-27; the server was made to fit the free plan and still does: 100,000 requests and 100,000 written rows a day, 10 ms of processor time for each request, 500 MB for a database, 10 GB in R2. The daily ones are shared by
everything in the Cloudflare account. R2 bills what is over instead of refusing it, so the server stops at 8 GB. The variable `PLAN` = `paid`, which is set, makes its ceilings those for Workers Paid, 50 GB of pictures and 5 GB of database ([moving up](setup.md#d-moving-to-the-paid-plan)). Saves go in parts of up to 20 cards or 150 KB
to stay within the 10 ms ([processor time](#processor-time)).

### Processor time

Measured on the live server, 1,129 requests on 2026-12-26 and 27: half took under 3 ms, but the slowest hundredth 62 ms on the first day and 14 ms on the second, the slowest of all 113 ms. **None was stopped**: Cloudflare lets a Worker
go over now and then, and stops it when that is frequent. Which requests are the slow ones isn't known: Cloudflare doesn't tell by address. That was on the free plan, with 10 ms. Workers Paid allows 30 seconds, for what is deployed after the purchase.

What happens when a request is stopped (error 1102, a page without our JSON):

| | |
|---|---|
| Saving | Nothing is lost: the change is in the browser, and is sent again after a minute, five times, then every 10 minutes (`SOON` in `sync.ts`). Parts that did arrive are recognized |
| Logging in, sharing, settings | The user sees that it failed, and tries again |
| An email being sent | It may be missing, without a word. To confirm an address or a password it can be asked for again; a notice about sharing isn't repeated, but the set is in the list |

### How many users that is

Rows for each action, counted with the real server code on Wrangler's local D1 (2026-12-25), for a user with 300 cards in 3 sets:

| Action | Read | Written |
|---|---|---|
| Save one changed card | 15 | 3 |
| Save a new card | 13 | 4 |
| Open the app (`me`, `sets`) | 20 | 1 |
| Tidying, once a day | 330 | 7 |
| First upload | 3 for each card | 3 for each card |

Reading grows with the number of sets, not of cards, except for the tidying: keep it so, as nothing that runs at each save may go through all cards of a user. **Written rows run out first.** Someone who edits for an hour or two
makes around 100 saves, so some 300 written rows, and 100,000 a day are enough for about 300 such users in one day, less what the other apps of the account write.
That is the free plan. Workers Paid includes 50 million written rows a month, enough for over 5,000 such users each day.
Pictures are the limit for accounts in all: 50 GB is 5,000 users with 10 MB each, or 166 who fill their 300 MB. After that uploads are refused for everyone, and text goes on.

## Code

| File | |
|---|---|
| `server/index.ts` | All routes; what every request goes through |
| `server/accounts.ts` | Signing up, logging in, sessions, limits on attempts, deleting an account |
| `server/google.ts` | "Continue with Google" |
| `server/mail.ts`, `email.html`, `src/email/` | [Email addresses](#email): confirming one, a new password by email; the page their links open |
| `server/sets.ts`, `pictures.ts` | Saving and reading; the daily tidying of a user's data |
| `server/shares.ts` | [Sharing sets](sharing.md) |
| `server/rooms.ts`, `room.ts`, `rooms/` | [Live editing](live.md): the way to a set's room, the room, and its Worker |
| `server/agents.ts`, `mcp.ts`, `rpc.ts`, `src/connect/` | [Agents](agents.md): connecting them, their tools, the protocol. `edit.ts`, `drawing.ts` and `knowledge.ts`: how they edit and see cards, and what they can look up. `drafts.ts`: single cards in no set, and new sets |
| `server/admin.ts`, `src/admin/main.ts`, `usage.ts` | The admin page; its [usage dashboard](telemetry.md#the-dashboard) |
| `server/support.ts`, `src/app/support.ts` | [Costs and contributions](accounts-and-sharing.md#support-phase-5). Works without accounts |
| `server/usage.ts` | [Usage statistics](telemetry.md): counting, the report, the connector. Works without accounts |
| `server/db.ts` | Tables, and all limits (`LIMITS`; `CEILINGS` for all users together, by plan) |
| `server/testing.ts` | Stand-ins for D1 and R2 for the tests |
| `src/cloud/sync.ts` | Syncing, in the browser |
| `src/cloud/live.ts`, `ops.ts` | [Live editing](live.md), in the browser; the operations, for both sides |
| `src/cloud/records.ts` | What a set and a card are in the cloud: one definition for app and server, on top of `src/library/clean.ts` |
| `src/cloud/password.ts`, `api.ts` | The browser's part of keeping a password; calls to the server |
| `src/app/account.ts` | The windows |
| `src/app/cloudpage.ts` | The Cloud view |

## Syncing

A set's document holds the order of its cards, so moving a card changes only that. Every set has a number, `seq`, that goes up with each change, and every
card has the number of its last one. Sets that others may edit save through [the live server](live.md) instead.

- For each cloud set the browser keeps a record (store `cloud`) of the numbers and a sum of the content as they were when it last met the server. **What differs from it was
  changed here.** Nothing else is noted down, so a closed window or a lost connection costs nothing.
- **Saving** starts 10 s after the last change, at least every 60 s, and at once when the card or the page is left. Each card is sent with the number it was based on; one that is newer on the server is refused.
  A save is one transaction that only goes ahead if the set is as it was when the server looked at it.
- **Catching up** asks for everything after the known number: at the start, when a cloud set is opened, when the window gets focus or the connection returns, and when a save finds news. No polling.
- **The same card changed twice**: the server's stays, and the other becomes a version of the card, "Your change from this computer", with a message. A card deleted on one side and changed on the other stays.
  For the set itself this goes part by part (name, colors, symbols…); lists get the entries of both.
- **Back from deleted**: a set that is sent again after it was deleted starts empty, and everything in it gets new numbers, also what has not changed.
- **A lost answer**: what is sent is noted down first (`sending`), so when the server has it but the answer never came, it is known as this browser's own and not taken for a change from elsewhere. Requests end after 60 s, those with pictures after 5 minutes,
  and without a connection the next try is a minute later.
- **A card moved to another set** is first deleted from the old set and then new in the other, in two requests. All news is read before anything is sent, so that both are seen. If it was changed elsewhere meanwhile, one text is kept as a version,
  "Change from another computer" or "Your change from this computer". If the card ends up in both sets, it becomes two cards, with the same new id on every computer (`twinOf`). Versions of a card that was deleted elsewhere go after a week, as it may come back in another set.
- **A card moved the opposite way on two computers** would be deleted from both sets. So once a moved card has left its old set, it is sent to its new one again if the server had it there (`checkIn`). A card that is gone from the set it is in here
  goes to another one that the server still has it in: the one it was to leave, or one it was sent to without an answer (`alsoIn`). If it is in neither, and nobody answered that it left its old set, it is sent again. All this holds for sets that are [edited live](live.md) too.
- **Pictures** go by their sum. After the cards, each side's list is compared: a browser uploads what the server asks for, and is asked again as long as something is missing (`syncPictures`). The server
  doesn't count or keep pictures that only sets with `noPictures` show.
- One tab at a time talks to the server (`navigator.locks`); the others follow through the library.
- Anything that replaces the library must clear the `cloud` store too, or the missing sets are deleted from the cloud (`__dcg.seed()` does).

## Safety

- **Passwords**: the browser computes PBKDF2-SHA256 with 600,000 rounds, salted with the username and a fixed site name; the server stores the HMAC of that with a random salt and `SECRET`. The slow part is in the browser because of
  the 10 ms. So the username can't be changed without the password, and `SITE` in `password.ts` and `SECRET` must never change, or nobody can log in ([if it does](setup.md#if-secret-changes)).
- **Password managers**: the fields have `autocomplete` values, and names of their own (`dominion-generator-…`): Firefox offers what was typed in a field of the same name on any site. The change of a password holds the username in a field out of sight. Tried in Firefox: it offers to save after signing up and logging in, to update after a change, and fills both fields in.
- **Recovery code**, shown once at sign-up and after each new password: a way back that needs neither Google nor an [email address](#email).
- **Google**: redirect with PKCE, `state` and `nonce`. The account is tied to Google's id, never to the address: an existing account gets Google only from its own window.
- **Sessions**: a random token in a `__Host-` cookie, only its hash in the database, 60 days from the last use. A new password ends all others, and the connections of [agents](agents.md).
- Every change needs the site's own `Origin` and JSON or a picture as its type.
- **Limits**: 300 MB for each user (`LIMITS` in `server/db.ts`; the admin page can change it for one user); 50 sets, 2,000 cards in each, 5 MB for a picture; 3 new accounts a day from one address and 200 in all. Failed logins slow down the next
  ones, by name and address together, and never lock the owner out; after five, Turnstile asks too. Addresses are kept only as a keyed hash.
- **When there is no room for a picture**, or it is refused for another reason, the texts are saved without it and it is tried again with the next sync. A save of texts is refused only when they alone are over the limit, and taking pictures or the set out of the cloud always works. Pictures that nothing shows any more go with the daily tidying, or after an hour when their room is needed.
- **Pictures** are JPEG, PNG or WebP, checked by content, and only their owner gets them, or whoever has the [link](sharing.md) to a set that shows them, with `nosniff` and a sandbox policy.

## Email

Always optional, and used for two things: a new password when the old one is forgotten, and word that [somebody shared a set](sharing.md#with-people). Live since 2026-12-27. It needs `RESEND_KEY` and `MAIL_FROM` ([setup.md](setup.md#e-email)); without them the app shows no trace of it.
[Resend](https://resend.com) sends the emails, from an address under `adambyle.net` (decided 2026-12-27; the app itself stays on `pages.dev`).

- **"Email (optional)"** is in the sign-up form, also after Google, where Google's address is filled in and can be taken out. The account window adds, changes and removes it; adding and changing need the password, as whoever has the address can set a new one.
- **An address counts once it is confirmed**, by a link that works for 3 days. Until then it is only in the table `links`; `users.email` is always a confirmed one. The old address stays until the new one is confirmed. Google's own address needs no link: adding Google confirms the same address if it is waiting, and fills in an empty one, but never replaces another.
- **A new password**: "Forgot your password?" asks for the username or the address and sends a link that works once, for 30 minutes. The answer never tells whether there is such an account. An address may belong to several accounts, and then gets a link for each.
  A new password ends all sessions, changes the recovery code and logs nobody in. A link stops working when the password or the address changes.
- **The links** open `email.html`, which works on phones. Their secret is behind the `#`, and only its hash is in the database. Opening one changes nothing until a button is pressed, as programs that check emails open links too.
- **Limits** (`LIMITS`): 40 emails a day to confirm, 30 for passwords and 25 about sharing, within Resend's free 100 a day and 3,000 a month. Each has a share of its own, so that none can use up the others'. Also by account, by address and by asker, and "Forgot your password?" always has Turnstile. When an email can't be sent, the new account is made all the same.

## Admin page

`/admin`: the [usage dashboard](telemetry.md#the-dashboard), storage and database against their limits, accounts, sets, sign-ups by day, users (last use, to a day; a filter for those not used for 30 days up to a year; limit, log out, suspend, delete), switches for new accounts, uploads, links to sets, agents and counting usage, costs and contributions, and the log (90 days). It can't open sets. Requests and written rows of the day are
in Cloudflare's dashboard. The role is given in the database:

```
npx wrangler@4 d1 execute <database> --remote --command "UPDATE users SET role = 'admin' WHERE name_key = '<username in lower case>'"
```

## Working on it

`npm run server` ("server" in `.claude/launch.json`) runs the server on port 8788 with a local database and bucket in `.wrangler/`, and `npm run rooms` the [rooms](live.md#running-it) of sets that others can edit; the dev server sends `/api` there. It uses Turnstile's public test keys, and Google is off. Emails aren't sent but shown on its console (`RESEND_KEY=log`).
The tests run the real server code against SQLite in memory: `server/server.test.ts` for the server, `src/cloud/sync.test.ts` for two computers and one account, `latency.test.ts` for lost requests, lost answers and slow ones. `stress.test.ts` lets three computers change, move and delete cards at random over a bad connection and checks
that they agree, that no text is lost and that no card is gone that nobody deleted. Its clock is simulated, so a seed that fails always fails the same way (`FROM=661 STRESS=1` plays seed 662); `STRESS=300 FROM=1000 npx vitest run src/cloud/stress.test.ts` runs more rounds. `livestress.test.ts` is the same for sets that are [edited live](live.md#running-it).

## Opening and closing

The owner's steps are in [setup.md](setup.md), in parts: the database first, then the usage statistics, accounts last. Accounts open when `SECRET` is set. Without it `/api/me` says `{"off":true}`, even with a database, and the app shows no trace of accounts: removing it and deploying closes them and deletes nothing. The same value must come back later. To stop only new accounts, use the switch on `/admin`.

Decided against: deleting accounts that are no longer used, a Content-Security-Policy for the app. A user's data is tidied when they use the app, so a deleted set of someone who never returns stays in the database.
