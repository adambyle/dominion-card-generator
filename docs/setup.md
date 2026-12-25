# Setting up the server: what the owner does

In order, and in parts: each part can be done on its own day, and nothing shows on the site before the part says so. The code reads these settings; none of them is in the repository.
How the server works is in [server.md](server.md), the statistics are in [telemetry.md](telemetry.md).

**State, read from Cloudflare on 2026-12-25**: the Pages project `dominion-generator` has no bindings, variables or secrets. R2 is active on the account. Nothing below is done yet.

| Part | What it gives | Can be done |
|---|---|---|
| [A](#a-database-and-pictures) | Database and place for pictures | Now |
| [B](#b-usage-statistics) | Usage statistics | The settings now; they start once the code for them is built and deployed |
| [C](#c-accounts) | Accounts, closed until the last step | When accounts are to open |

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
4. Set a billing alert: dashboard → **Notifications** → **Add** → a billing or usage alert, at $1. The free plan stops by itself, but R2 charges for what is over 10 GB. The server stops taking pictures at 8 GB.

*Check*: the site works as before, with no "Log in" at the top right.

## B. Usage statistics

1. Add a binding: kind **Analytics engine**, variable name `USAGE`, dataset `usage`. If Cloudflare asks to turn on Analytics Engine first, do so; it is free up to 100,000 entries a day.
2. Make a token for reading: dashboard → **My Profile** → **API Tokens** → **Create Token** → **Custom token**. Permission: **Account – Account Analytics – Read**, nothing else, for this account only. Save it as the secret `USAGE_TOKEN`.
3. Save the account's id (on the overview of **Workers & Pages**, at the right) as the variable `ACCOUNT_ID`.
4. Make the key for the Claude agent, and save it as the secret `USAGE_KEY`. Keep a copy in the password manager; it is needed again in step 7.

   ```
   node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
   ```

5. Tell a Claude session that A and B are done. It builds the [spec](telemetry.md), then merges `accounts-and-sharing` into `master`, which deploys it. Accounts stay closed.
6. *Check*: open the site, use it for a minute, close the tab. A few minutes later this shows visits (put the key in place of `KEY`):

   ```
   curl -H "Authorization: Bearer KEY" "https://dominion-generator.pages.dev/api/usage/report?days=1&today=1"
   ```

7. Connect Claude: claude.ai → **Customize** → **Connectors** → **Add custom connector**. Address `https://dominion-generator.pages.dev/api/usage/mcp`, with the request header `Authorization` and the value `Bearer KEY`.
8. Ask Claude "How many visits did the card generator have yesterday?", then make the weekly task with the [text in the spec](telemetry.md#for-the-claude-agent). In Claude Duet if it offers the connector; otherwise as a scheduled task in Claude.

## C. Accounts

Needs part A.

1. Turnstile, the check against bots: dashboard → **Turnstile** → **Add widget**, for the hostname `dominion-generator.pages.dev`, mode *Managed*. Save the site key as the variable `TURNSTILE_KEY` and the secret key as the secret `TURNSTILE_SECRET`. Without them nobody can sign up.
2. Google (optional, can come later): Google Cloud console → an OAuth client of the kind *Web application*, with the redirect address `https://dominion-generator.pages.dev/api/google/back`. Save its id as the variable `GOOGLE_ID` and its secret as
   the secret `GOOGLE_SECRET`. Whether Google accepts a `pages.dev` address isn't known yet.
3. **This opens accounts.** Make a long random text with the command of B4, **keep a copy in the password manager**, and save it as the secret `SECRET`. It must never change: without it nobody can log in with a password again.
4. Deploy. "Log in" appears at the top right. Sign up at once with your own username.
5. Make yourself the admin (your username in lower case):

   ```
   npx wrangler@4 d1 execute dominion-generator --remote --command "UPDATE users SET role = 'admin' WHERE name_key = 'yourname'"
   ```

6. `/admin` now works for you. To look around alone first, turn **new accounts** off there.
7. *Check*: keep a set in the cloud, open it in another browser, change a card, and see it arrive in the first. In Cloudflare's dashboard the processor time of the functions stays under 10 ms.

## Undoing it

| To stop | Do this |
|---|---|
| New accounts, or uploads | The switches on `/admin` |
| Everything about accounts | Remove `PICTURES` from the bindings and deploy: hides them, loses nothing. Leave `SECRET` alone |
| The statistics | Remove the binding `USAGE` and deploy |
| The agent's access | Put a new value into `USAGE_KEY` and deploy |

Never delete the database, the bucket or `SECRET` to turn something off.
