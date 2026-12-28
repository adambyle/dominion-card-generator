# Setting up the server: what the owner does

In order, and in parts: each part can be done on its own day, and nothing shows on the site before the part says so. The code reads these settings; none of them is in the repository.
How the server works is in [server.md](server.md), the statistics are in [telemetry.md](telemetry.md).

**State, read from Cloudflare on 2026-12-25**: part A is done. The database `dominion-generator` and the bucket `dominion-generator-pictures` exist, in eastern North America, and are bound to Production as `DB` and `PICTURES`. Of part B, steps 1 to 4 are done (the binding `USAGE`, the variable `ACCOUNT_ID`, the secrets `USAGE_TOKEN` and `USAGE_KEY`) and so are steps 5 to 7: the statistics are live, and Claude reads them. The weekly task (step 8) is left. Part C is done but for Google login (2026-12-26, UTC): accounts are open, and `adambyle` is the admin. D is not done.

| Part | What it gives | Can be done |
|---|---|---|
| [A](#a-database-and-pictures) | Database and place for pictures | **Done** |
| [B](#b-usage-statistics) | Usage statistics | Counting is on; the weekly task is left |
| [C](#c-accounts) | Accounts | **Done**, with Google login |
| [E](#e-email) | Email addresses for forgotten passwords | **Done**, except the check in step 6 |
| [F](#f-contributions) | The Support window | **Done** |
| [G](#g-live-editing) | Live editing of sets that others can edit | **Not done**; needs part D |
| [D](#d-moving-to-the-paid-plan) | More room, paid by use | When a free limit gets close |

**It started on the free plan**, and the account moved to Workers Paid on 2026-12-27 (part D): a purchase and one variable, no code and no moving of data.

**The setting `SECRET` is what opens accounts.** Without it the app shows no trace of them, whatever else is set. So leave it for the last step of part C.

Two kinds of steps come up again and again:

- *Binding*: Cloudflare dashboard → **Workers & Pages** → `dominion-generator` → **Settings** → choose **Production** at the top → **Bindings** → **Add**.
- *Variable or secret*: the same page → **Variables and Secrets** → **Add**; for a secret choose **Encrypt**. It can't be read again afterwards.

Always **Production**, never Preview: preview addresses are public, and would write into the real data. Settings count from the next deployment: GitHub → **Actions** → **Deploy** → **Run workflow** on `master`.

## A. Database and pictures

1. Make both, in a terminal in this repository (`npx wrangler@4 login` first, if it asks):

   ```
   npx wrangler@4 d1 create dominion-generator
   npx wrangler@4 r2 bucket create dominion-generator-pictures
   ```

   Wrangler may offer to write them into a settings file: answer **no**. With such a file in the repository, the settings on the dashboard would no longer count.
2. Add two bindings:

   | Kind | Variable name | Choose |
   |---|---|---|
   | D1 database | `DB` | `dominion-generator` |
   | R2 bucket | `PICTURES` | `dominion-generator-pictures` |

3. Nothing to fill in: the server makes its tables when it first uses the database.
4. A budget alert: Cloudflare has made one by itself, with emails at $10, $20, $50 and $100. For an earlier one: dashboard → **Manage Account** → **Billing** → **Billable Usage** → **Set Budget Alert**, at $1. It sends an email and stops nothing. The free plan stops by itself, but R2 charges for what is over 10 GB, on either plan. The server stops taking pictures at 8 GB.

*Check*: the site works as before, with no "Log in" at the top right.

## B. Usage statistics

1. (Done) Add a binding: kind **Analytics engine**, variable name `USAGE`, dataset `usage`. If Cloudflare asks to turn on Analytics Engine first, do so; it is free up to 100,000 entries a day.
2. (Done) Make a token for reading: dashboard → **My Profile** → **API Tokens** → **Create Token** → **Custom token**. Permission: **Account – Account Analytics – Read**, nothing else, for this account only. Save it as the secret `USAGE_TOKEN`.
3. (Done) Save the account's id (on the overview of **Workers & Pages**, at the right) as the variable `ACCOUNT_ID`.
4. (Done) Make the key for the Claude agent, and save it as the secret `USAGE_KEY`. Keep a copy in the password manager; it is needed again in step 7.

   ```
   node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
   ```

5. (Done) The [statistics](telemetry.md) are deployed: `accounts-and-sharing` is merged into `master`. Accounts stay closed.
6. (Done) *Check*: open the site, use it for a minute, close the tab. A few minutes later this shows visits (put the key in place of `KEY`):

   ```
   curl -H "Authorization: Bearer KEY" "https://dominion-generator.pages.dev/api/usage/report?days=1&today=1"
   ```

7. (Done) Connect Claude: claude.ai → **Customize** → **Connectors** → **Add custom connector**. Address `https://dominion-generator.pages.dev/api/usage/mcp`, with the request header `Authorization` and the value `Bearer KEY`.
8. Ask Claude "How many visits did the card generator have yesterday?", then make the weekly task with [this text](telemetry.md#for-the-claude-agent). In Claude Duet if it offers the connector; otherwise as a scheduled task in Claude.

## C. Accounts

Needs part A.

1. (Done) Turnstile, the check against bots: dashboard → **Turnstile** → **Add widget**, for the hostname `dominion-generator.pages.dev`, mode *Managed*. Save the site key as the variable `TURNSTILE_KEY` and the secret key as the secret `TURNSTILE_SECRET`. Without them nobody can sign up.
2. (Done) Google: Google Cloud console → an OAuth client of the kind *Web application*, with the redirect address `https://dominion-generator.pages.dev/api/google/back`. Save its id as the variable `GOOGLE_ID` and its secret as
   the secret `GOOGLE_SECRET`. Google accepts this `pages.dev` address (checked 2026-12-27).
3. (Done) **This opens accounts.** Make a long random text with the command of B4, **keep a copy in the password manager**, and save it as the secret `SECRET`. It must never change: without it nobody can log in with a password again.
4. (Done) Deploy. "Log in" appears at the top right. Sign up at once as `adambyle`, before anyone else can take the name.
5. (Done) Make yourself the admin, once you are logged in as `adambyle` (the command goes by the name, whoever has it):

   ```
   npx wrangler@4 d1 execute dominion-generator --remote --command "UPDATE users SET role = 'admin' WHERE name_key = 'adambyle'"
   ```

6. (Done) `/admin` now works for you, with the [usage dashboard](telemetry.md#the-dashboard). To look around alone first, turn **new accounts** off there.
7. (Done) *Check*: keep a set in the cloud, open it in another browser, change a card, and see it arrive in the first. In Cloudflare's dashboard the processor time of the functions stays under 10 ms.

### If `SECRET` changes

It is mixed into the stored form of every password and recovery code, so with another value none of them fits. Nothing else depends on it: sets, cards and pictures aren't encrypted with it, whoever is logged in stays logged in
(60 days from the last use), and Google login goes on working. Cloudflare doesn't show a saved secret again, so the copy in the password manager is the only one.

- **The old value is known**: save it again and deploy. Everything is as before, except for passwords and accounts made in between, which need the other value.
- **It is lost**: save a new one, deploy, and clear the passwords that can't fit any more:

  ```
  npx wrangler@4 d1 execute dominion-generator --remote --command "UPDATE users SET salt = NULL, pass = NULL, recovery = NULL"
  ```

  Whoever is still logged in can then choose *Set…* beside *Password* in the account window without the old password, and gets a new recovery code. Tell users not to log out before.
  Who is logged out everywhere gets in with Google, or with a [confirmed email address](server.md#email). Without either they can't: nothing proves who they are. Their sets are still in the database, and in the browsers they were used in.
- **Somebody else has it**: alone it opens nothing. With a copy of the database it allows guessing passwords, slowly. There is no way yet to change it without the steps above.

## D. Moving to the paid plan

**When**: Cloudflare sends an email that a daily limit was reached, `/admin` shows the database near 450 MB or the pictures near 8 GB, or requests fail because they take over 10 ms of processor time.
Until then the site goes on: what can't be saved to the cloud stays in the browser and is sent later.

**What it costs**: Workers Paid is at least $5 a month for the whole Cloudflare account, used or not. Included each month are 10 million requests, 30 million ms of processor time, 50 million written rows and 5 GB of database;
what is over is billed by itself. At the ceilings below, storage adds about $0.75 a month (40 GB in R2), if nothing else in the account uses the included amounts. Prices: [Workers and D1](https://developers.cloudflare.com/workers/platform/pricing/), [R2](https://developers.cloudflare.com/r2/pricing/).

1. (Done) Dashboard → **Workers & Pages** → **Plans** → Workers Paid. The daily limits end, typically within minutes.
2. (Done) Save the variable `PLAN` with the value `paid`, and deploy. Deploying is needed for the processor time too: what was uploaded on the free plan keeps its 10 ms. It raises the server's ceilings from 8 to 50 GB of pictures and from 450 MB to 5 GB of database (`CEILINGS` in `server/db.ts`). Never set it on the free plan: the database would then fail at 500 MB instead of saying that the cloud is full.
3. Optional: **Billing** → **Spend limits** → a limit for Workers. When it is reached, *all* Workers of the account stop. It covers requests and processor time only; for storage, the ceilings are what stops the costs.
4. *Check*: `/admin` shows the new limits.

**Going back**: possible while the database is under 500 MB. Remove `PLAN` and deploy, then cancel the plan.

## Undoing it

| To stop | Do this |
|---|---|
| New accounts, or uploads | The switches on `/admin` |
| Everything about accounts | Remove `PICTURES` from the bindings and deploy: hides them, loses nothing. Leave `SECRET` alone |
| The statistics | Remove the binding `USAGE` and deploy |
| The agent's access | Put a new value into `USAGE_KEY` and deploy |

Never delete the database, the bucket or `SECRET` to turn something off.

## E. Email

Needs part C. Without it the app shows nothing about email. `adambyle.net` is at Cloudflare and receives email there (Email Routing); sending from a subdomain leaves that alone.

1. (Done, like steps 2 to 5) [resend.com](https://resend.com): make an account, on the free plan (100 emails a day, 3,000 a month).
2. Resend → **Domains** → **Add Domain** → `mail.adambyle.net`. Leave click and open tracking off: it would rewrite the links.
3. Add the DNS records that Resend shows to the zone `adambyle.net` in Cloudflare, by its automatic setup or by hand, as *DNS only*. They all belong to names under `mail`; the existing `MX` and `TXT` records of `adambyle.net` itself stay as they are. Wait until Resend says *Verified*.
4. Resend → **API Keys** → **Create API Key**, permission *Sending access*, only for this domain.
5. Cloudflare → the Pages project `dominion-generator` → **Settings** → **Variables and Secrets**, for Production: the key as the **secret** `RESEND_KEY`, and the variable `MAIL_FROM` with `Dominion Card Generator <noreply@mail.adambyle.net>`.
6. Deploy. *Check*: add your address in your account window, open the link on a phone, then try "Forgot your password?" in another browser. Look whether the emails land in spam.

## F. Contributions

Needs part A. Without both settings below the app shows no Support link. How it works: [accounts-and-sharing.md](accounts-and-sharing.md#support-phase-5).

1. (Done, like steps 2 to 5; live since 2026-12-27) [buymeacoffee.com](https://buymeacoffee.com): a page, with payouts connected. Its currency has to be **US dollars**: others aren't counted. One-time support only; leave memberships off, as they aren't counted either.
2. Its dashboard → **Integrations** → **Webhooks** → a new webhook to `https://dominion-generator.pages.dev/api/support/paid`, for the events `donation.created` and `donation.refunded`. Copy the signing secret from the webhook's own page.
3. Cloudflare → `dominion-generator` → **Settings** → **Variables and Secrets**, for Production: the signing secret as the **secret** `SUPPORT_SECRET`, and the address of the page, with `https://`, as the variable `SUPPORT_PAGE`.
4. Deploy. The link **Support** appears at the bottom left.
5. *Check*: send a test event from the webhook's page. The log on `/admin` shows "support: test message arrived"; the amount doesn't change.
6. The cost is $5 a month from December 2026. `/admin` → **Monthly cost…** changes it; 0 hides the link.

## G. Live editing

How it works: [live.md](live.md). Done, and live since 2026-12-27. Without step 3, sets that others can edit save as all others, and changes arrive after some seconds.

1. **Let the deployment publish Workers**: dashboard → **My Profile** → **API Tokens** → the token that GitHub uses (`CLOUDFLARE_API_TOKEN`) → **Edit** → add **Account – Workers Scripts – Edit**. The token itself stays the same. Without it the next deployment stops before the app is published.
2. Deploy: push to `master`. *Check*: **Workers & Pages** lists `dominion-generator-rooms`.
3. *Binding* of the kind **Durable Object** on `dominion-generator`, name `ROOMS`, namespace `dominion-generator-rooms` / `Room`. Then deploy again.
4. *Check*: with a second account, open a set that both can edit in two browsers. What one types shows in the other within a second.

**Turning it off**: remove the binding and deploy. Everything is in the database a few seconds after the last change; wait a minute with nobody editing.
