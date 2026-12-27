// The optional email address of an account: confirming it, a new password by a link sent to it, and word that a set was shared. An address is in `users`
// only once it is confirmed; until then it is in `links`, with the link that confirms it. Resend sends the emails.

import { address, checkHuman, checkKey, confirm, count, replacePassword } from "./accounts";
import { DAY, LIMITS } from "./db";
import { body, Fail, json, log, me, random, sha256, sign, type Context, type User } from "./http";

export const mailOn = (c: Context): boolean => !!c.env.RESEND_KEY && !!c.env.MAIL_FROM;
function needMail(c: Context): void {
  if (!mailOn(c)) throw new Fail(404, "off", "Emails can't be sent here.");
}

const ADDRESS = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/;
/** An address as it is kept, or null for none. */
export function readAddress(v: unknown): string | null {
  const s = typeof v === "string" ? v.trim().toLowerCase() : "";
  if (!s) return null;
  if (s.length > 254 || !ADDRESS.test(s)) throw new Fail(400, "email", "That email address doesn't look right.");
  return s;
}

// --- sending -------------------------------------------------------------------------------------------

async function send(c: Context, to: string, subject: string, text: string): Promise<void> {
  if (c.env.RESEND_KEY === "log") return console.log(`Email to ${to}: ${subject}\n${text}`); // working on it (npm run server)
  const r = await c.fetch("https://api.resend.com/emails", {
    method: "POST", headers: { authorization: `Bearer ${c.env.RESEND_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ from: c.env.MAIL_FROM, to: [to], subject, text }),
  }).catch(() => null);
  if (r?.ok) return;
  console.error(`Resend: ${r ? `${r.status} ${await r.text()}` : "no answer"}`);
  throw new Fail(502, "mail", "The email couldn't be sent. Try again later.");
}

type What = "confirm" | "reset" | "quiet";
interface Link {
  user: string;
  what: What;
  email: string;
  until: number;
}

/** The app's address: while working on it that isn't the server's. Which ones may ask is checked in index.ts. */
const home = (c: Context): string => c.request.headers.get("origin") ?? c.url.origin;

/** Makes a link that works once. Its secret is behind the #, which browsers don't send along, and only its hash is kept. */
async function makeLink(c: Context, user: string, what: What, email: string, lasts: number): Promise<string> {
  const token = random();
  await c.db.batch([
    c.db.prepare("DELETE FROM links WHERE until < ?1 OR (?2 = 'confirm' AND user = ?3 AND what = 'confirm')").bind(c.now, what, user), // only the last address counts
    c.db.prepare("INSERT INTO links VALUES (?, ?, ?, ?, ?)").bind(await sha256(token), user, what, email, c.now + lasts),
  ]);
  return `${home(c)}/email.html#${token}`;
}

const NO_REPLY = "This address doesn't read replies.";

/** Sends the link that confirms an address. */
export async function sendConfirm(c: Context, user: Pick<User, "id" | "name">, email: string): Promise<void> {
  const url = await makeLink(c, user.id, "confirm", email, LIMITS.confirmDays * DAY);
  const to = (await sign(c, `email:${email}`)).slice(0, 24);
  if ((await count(c, `confirm:${user.id}`, DAY)) > LIMITS.confirmsPerUser || (await count(c, `confirm:${to}`, DAY)) > LIMITS.confirmsPerAddress || (await count(c, "confirm", DAY)) > LIMITS.confirmsPerDay)
    throw new Fail(429, "slow", "Too many emails today. Try again tomorrow.");
  await send(c, email, "Confirm your email address", `The account "${user.name}" on the Dominion Card Generator was given this email address. To confirm it, open this link:

${url}

The link works for ${LIMITS.confirmDays} days. If this wasn't you, ignore this email: the address is then not used.

${NO_REPLY}`);
}

/** For a new account: what goes wrong with the email doesn't undo the account. */
export async function tryConfirm(c: Context, id: string, name: string, email: string): Promise<boolean> {
  return sendConfirm(c, { id, name }, email).then(() => true, (e: unknown) => {
    if (!(e instanceof Fail)) console.error(e);
    return false;
  });
}

/** The address that waits to be confirmed. */
export const pendingOf = async (c: Context, user: string): Promise<string | null> =>
  (await c.db.prepare("SELECT email FROM links WHERE user = ? AND what = 'confirm' AND until > ?").bind(user, c.now).first<{ email: string }>())?.email ?? null;

// --- the address of an account ------------------------------------------------------------------------------

/** Needs the password: whoever has the address can set a new one. */
export async function changeEmail(c: Context): Promise<Response> {
  needMail(c);
  const u = me(c), b = await body(c, 10_000), email = readAddress(b.email);
  if (!email) throw new Fail(400, "email", "Type an email address.");
  await confirm(c, u, b.key);
  if (email === u.email) throw new Fail(400, "email", "That is your address already.");
  await sendConfirm(c, u, email);
  return json({});
}

export async function confirmAgain(c: Context): Promise<Response> {
  needMail(c);
  const u = me(c), email = await pendingOf(c, u.id);
  if (!email) throw new Fail(404, "gone", "There is no address to confirm.");
  await sendConfirm(c, u, email);
  return json({});
}

/** Takes away the address that waits, or else the confirmed one. Links that were sent to it stop working. */
export async function removeEmail(c: Context): Promise<Response> {
  const u = me(c);
  if (await pendingOf(c, u.id)) await c.db.prepare("DELETE FROM links WHERE user = ? AND what = 'confirm'").bind(u.id).run();
  else {
    await c.db.batch([c.db.prepare("UPDATE users SET email = NULL WHERE id = ?").bind(u.id), c.db.prepare("DELETE FROM links WHERE user = ?").bind(u.id)]);
    await log(c, "remove email");
  }
  return json({});
}

// --- links from emails (email.html) ---------------------------------------------------------------------------

async function linkOf(c: Context, token: unknown): Promise<Link & { name: string }> {
  const row = await c.db.prepare("SELECT l.*, u.name FROM links l JOIN users u ON u.id = l.user WHERE l.token = ? AND l.until > ? AND u.status = 'active'")
    .bind(await sha256(typeof token === "string" ? token : ""), c.now).first<Link & { name: string }>();
  if (!row) throw new Fail(404, "gone", "This link doesn't work any more. It may be too old, or used already.");
  return row;
}

/** What a link is for. It changes nothing: programs that check emails open links too. */
export async function readLink(c: Context): Promise<Response> {
  const { what, name, email } = await linkOf(c, (await body(c, 1000)).token);
  return json({ what, name, email });
}

export async function confirmEmail(c: Context): Promise<Response> {
  const l = await linkOf(c, (await body(c, 1000)).token);
  if (l.what !== "confirm") throw new Fail(400, "bad", "That request can't be read.");
  await c.db.batch([c.db.prepare("UPDATE users SET email = ?, notify = COALESCE(notify, 1) WHERE id = ?").bind(l.email, l.user), c.db.prepare("DELETE FROM links WHERE user = ?").bind(l.user)]);
  await log(c, "confirm email", "", l.user);
  return json({});
}

/** Sends a link for a new password. The answer is the same, and as fast, whether there is such an account or not. */
export async function forgot(c: Context): Promise<Response> {
  needMail(c);
  const b = await body(c, 10_000), who = typeof b.who === "string" ? b.who.trim().toLowerCase().slice(0, 254) : "";
  await checkHuman(c, b.human);
  if ((await count(c, `forgot:${await address(c)}`, DAY)) > LIMITS.resetsPerAddress) throw new Fail(429, "slow", "Too many emails today. Try again tomorrow, or use your recovery code.");
  c.later((async () => {
    // a username can't hold an @, so it is never mistaken for an address
    const { results } = await c.db.prepare("SELECT id, name, email FROM users WHERE (name_key = ?1 OR email = ?1) AND email IS NOT NULL AND status = 'active' LIMIT 5").bind(who).all<{ id: string; name: string; email: string }>();
    const lines: string[] = [];
    for (const u of results) if ((await count(c, `reset:${u.id}`, DAY)) <= LIMITS.resetsPerUser) lines.push(`${u.name}: ${await makeLink(c, u.id, "reset", u.email, LIMITS.resetMinutes * 60_000)}`);
    if (!lines.length || (await count(c, "reset", DAY)) > LIMITS.resetsPerDay) return;
    await send(c, results[0]!.email, "Set a new password", `Somebody asked for a new password on the Dominion Card Generator. To set one, open the link beside your username:

${lines.join("\n\n")}

It works once, for ${LIMITS.resetMinutes} minutes. If this wasn't you, ignore this email: your password stays as it is.

${NO_REPLY}`);
  })());
  return json({});
}

/** Sets the new password. It logs nobody in: this browser may be in use by another account. */
export async function reset(c: Context): Promise<Response> {
  const b = await body(c, 10_000), key = checkKey(b.key), l = await linkOf(c, b.token);
  if (l.what !== "reset") throw new Fail(400, "bad", "That request can't be read.");
  const used = await c.db.prepare("DELETE FROM links WHERE token = ? RETURNING user").bind(await sha256(b.token as string)).first();
  if (!used) throw new Fail(404, "gone", "This link was used already.");
  const recovery = await replacePassword(c, { id: l.user }, key, "reset by email", false);
  await c.db.prepare("DELETE FROM limits WHERE key = ?").bind(`login:${l.name.toLowerCase()}:${await address(c)}`).run(); // the guesses before
  return json({ recovery });
}

// --- word that a set was shared -------------------------------------------------------------------------------

/** Tells a person that a set was shared with them (shares.ts), if they have a confirmed address and want to know. The email holds nothing
 *  that the sender wrote but the username, so it can't be used to send messages. */
export async function tellShared(c: Context, by: User, id: string, to: { user: string | null; email: string | null }): Promise<void> {
  if (!mailOn(c)) return;
  const u = await c.db.prepare("SELECT id, email FROM users WHERE (id = ?1 OR email = ?2) AND email IS NOT NULL AND status = 'active' AND notify = 1 LIMIT 1").bind(to.user, to.email).first<{ id: string; email: string }>();
  if (!u || (await count(c, `notice:from:${by.id}`, DAY)) > LIMITS.noticesPerSender || (await count(c, `notice:to:${u.id}`, DAY)) > LIMITS.noticesPerUser || (await count(c, "notice", DAY)) > LIMITS.noticesPerDay) return;
  const quiet = await makeLink(c, u.id, "quiet", u.email, LIMITS.noticeDays * DAY);
  await send(c, u.email, `${by.name} shared a set of cards with you`, `${by.name} shared a set of Dominion cards with you on the Dominion Card Generator. To see it, open this link and log in:

${home(c)}/share.html#${id}

To get no more emails like this, open this link:

${quiet}

${NO_REPLY}`);
}

/** From the link in such an email, without logging in. It is for the address, whichever accounts have it. */
export async function stopNotices(c: Context): Promise<Response> {
  const l = await linkOf(c, (await body(c, 1000)).token);
  if (l.what !== "quiet") throw new Fail(400, "bad", "That request can't be read.");
  await c.db.prepare("UPDATE users SET notify = 0 WHERE email = ?").bind(l.email).run();
  return json({});
}

export async function setNotices(c: Context): Promise<Response> {
  const u = me(c), on = (await body(c, 1000)).on === true;
  await c.db.prepare("UPDATE users SET notify = ? WHERE id = ?").bind(Number(on), u.id).run();
  return json({});
}
