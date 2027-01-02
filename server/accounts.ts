// Accounts and sessions. The browser does the slow part of keeping passwords (src/cloud/password.ts); what it sends is
// treated as a password here: mixed with a salt and the server's secret, and never kept as it came.

import { agentsOf } from "./agents";
import { DAY, LIMITS } from "./db";
import { mailOn, pendingOf, readAddress, tryConfirm } from "./mail";
import { body, cookie, Fail, json, log, me, random, same, setCookie, sha256, sign, type Context, type User } from "./http";

const SESSION = "__Host-session";
const NAME = /^[A-Za-z0-9_-]{3,24}$/;
const RESERVED = ["admin", "administrator", "root", "system", "support", "help", "moderator", "owner", "dominion", "anonymous", "null", "undefined"];
const KEY = /^[0-9a-f]{64}$/;

const text = (v: unknown): string => (typeof v === "string" ? v : "");

export function checkName(v: unknown): string {
  const name = text(v);
  if (!NAME.test(name)) throw new Fail(400, "name", "A username has 3 to 24 letters, digits, - or _.");
  if (RESERVED.includes(name.toLowerCase())) throw new Fail(400, "name", "That username is reserved.");
  return name;
}
export function checkKey(v: unknown): string {
  if (!KEY.test(text(v))) throw new Fail(400, "bad", "That request can't be read.");
  return text(v);
}

// --- limits ------------------------------------------------------------------------------------------

/** Who is asking, without keeping the address itself. An IPv6 customer has a whole block, so the block counts. */
export async function address(c: Context): Promise<string> {
  const ip = c.request.headers.get("cf-connecting-ip") ?? "";
  return (await sign(c, `ip:${ip.includes(":") ? ip.split(":").slice(0, 4).join(":") : ip}`)).slice(0, 24);
}

/** Counts something in a period, and says how often it has happened in it now. */
export async function count(c: Context, key: string, period: number, by = 1): Promise<number> {
  const r = await c.db.prepare(`INSERT INTO limits VALUES (?1, ?4, ?2) ON CONFLICT (key) DO UPDATE SET
    count = CASE WHEN until < ?3 THEN ?4 ELSE count + ?4 END, until = CASE WHEN until < ?3 THEN ?2 ELSE until END RETURNING count`).bind(key, c.now + period, c.now, by).first<{ count: number }>();
  return r!.count;
}

/** Failed logins slow down the next ones: from one address to one name soon, for a name from everywhere late and briefly,
 *  so that nobody can lock others out. `wait` in ms by the number of failures. */
const SLOW: [key: (name: string, ip: string) => string, wait: (n: number) => number][] = [
  [(name, ip) => `login:${name}:${ip}`, (n) => (n < 5 ? 0 : Math.min(15 * 60_000, 2 ** (n - 5) * 5000))],
  [(_, ip) => `login::${ip}`, (n) => (n < 30 ? 0 : Math.min(15 * 60_000, 2 ** (n - 30) * 5000))],
  [(name) => `login:${name}:`, (n) => (n < 30 ? 0 : 5000)],
];
/** Failures are forgotten after this long without one. */
const FORGET = DAY / 4;

async function slowDown(c: Context, name: string): Promise<{ failed(): Promise<void>; passed(): Promise<void>; human: boolean }> {
  const ip = await address(c), keys = SLOW.map(([key]) => key(name, ip));
  const { results } = await c.db.prepare(`SELECT key, count, until FROM limits WHERE key IN (?, ?, ?) AND until > ?`).bind(...keys, c.now).all<{ key: string; count: number; until: number }>();
  let left = 0;
  SLOW.forEach(([, wait], i) => {
    const r = results.find((x) => x.key === keys[i]);
    if (r) left = Math.max(left, r.until - FORGET + wait(r.count) - c.now);
  });
  if (left > 0) throw new Fail(429, "slow", `Too many attempts. Try again in ${left < 90_000 ? `${Math.ceil(left / 1000)} seconds` : `${Math.ceil(left / 60_000)} minutes`}.`);
  const mark = (sql: string) => c.db.batch(keys.map((k) => c.db.prepare(sql).bind(...(sql.startsWith("DELETE") ? [k] : [k, c.now + FORGET, c.now]))));
  return {
    human: (results.find((x) => x.key === keys[0])?.count ?? 0) >= 5,
    failed: async () => void (await mark("INSERT INTO limits VALUES (?1, 1, ?2) ON CONFLICT (key) DO UPDATE SET count = CASE WHEN until < ?3 THEN 1 ELSE count + 1 END, until = ?2")),
    // the counts of the address and of the name stay: one right guess doesn't undo the wrong ones
    passed: async () => void (await c.db.prepare("DELETE FROM limits WHERE key = ?").bind(keys[0]).run()),
  };
}

/** Cloudflare's check for bots. */
export async function checkHuman(c: Context, answer: unknown): Promise<void> {
  if (!c.env.TURNSTILE_SECRET) throw new Fail(503, "closed", "New accounts can't be made right now.");
  const form = new URLSearchParams({ secret: c.env.TURNSTILE_SECRET, response: text(answer), remoteip: c.request.headers.get("cf-connecting-ip") ?? "" });
  const r = text(answer) ? await c.fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form }) : null;
  if (!r?.ok || (await r.json() as { success?: boolean }).success !== true) throw new Fail(403, "human", "The bot check failed. Try again.");
}

/** Before a new account: are there to be any, and does this look like one person? */
export async function checkSignup(c: Context): Promise<void> {
  const open = await c.db.prepare("SELECT value FROM settings WHERE key = 'signups'").first<{ value: number }>();
  if (!open?.value) throw new Fail(503, "closed", "New accounts can't be made right now.");
  if ((await count(c, `signup:${await address(c)}`, DAY)) > LIMITS.signupsPerAddress || (await count(c, "signup", DAY)) > LIMITS.signupsPerDay)
    throw new Fail(429, "slow", "Too many new accounts today. Try again tomorrow.");
}

// --- secrets -----------------------------------------------------------------------------------------

export async function passFields(c: Context, key: string): Promise<{ salt: string; pass: string }> {
  const salt = random(16);
  return { salt, pass: await sign(c, `pass:${salt}:${key}`) };
}
/** Without letters and digits that look alike. */
const LETTERS = "ABCDEFGHJKMNPQRSTVWXYZ23456789";
export async function newRecovery(c: Context, id: string): Promise<{ code: string; stored: string }> {
  const bytes = crypto.getRandomValues(new Uint8Array(20)), code = [...bytes].map((b) => LETTERS[b % LETTERS.length]).join("").replace(/.{5}(?=.)/g, "$&-");
  return { code, stored: await sign(c, `recovery:${id}:${code.replace(/-/g, "")}`) };
}

async function rightKey(c: Context, u: User, key: string): Promise<boolean> {
  return !!u.pass && same(await sign(c, `pass:${u.salt}:${key}`), u.pass);
}

// --- sessions ----------------------------------------------------------------------------------------

const device = (agent: string): string => {
  const browser = /Edg\//.test(agent) ? "Edge" : /Firefox\//.test(agent) ? "Firefox" : /Chrome\//.test(agent) ? "Chrome" : /Safari\//.test(agent) ? "Safari" : "Browser";
  const system = /Android/.test(agent) ? "Android" : /iPhone|iPad/.test(agent) ? "iOS" : /Windows/.test(agent) ? "Windows" : /Mac OS/.test(agent) ? "Mac" : /Linux|CrOS/.test(agent) ? "Linux" : "";
  return system ? `${browser} on ${system}` : browser;
};

export async function startSession(c: Context, user: string): Promise<void> {
  const token = random();
  await c.db.batch([
    c.db.prepare("INSERT INTO sessions VALUES (?, ?, ?, ?, ?, ?)").bind(await sha256(token), random(8), user, c.now, c.now, device(c.request.headers.get("user-agent") ?? "")),
    c.db.prepare("UPDATE users SET seen = ? WHERE id = ?").bind(c.now, user),
  ]);
  setCookie(c, SESSION, token, LIMITS.sessionDays * 86400);
}

/** Finds out who is asking. */
export async function readSession(c: Context): Promise<void> {
  const token = cookie(c, SESSION);
  if (!token) return;
  const id = await sha256(token);
  const row = await c.db.prepare("SELECT u.*, s.seen AS session_seen FROM sessions s JOIN users u ON u.id = s.user WHERE s.token = ? AND s.seen > ?").bind(id, c.now - LIMITS.sessionDays * DAY).first<User & { session_seen: number }>();
  if (!row || row.status !== "active") return;
  [c.user, c.token] = [row, id];
  if (row.session_seen < c.now - DAY) {
    await c.db.batch([c.db.prepare("UPDATE sessions SET seen = ? WHERE token = ?").bind(c.now, id), c.db.prepare("UPDATE users SET seen = ? WHERE id = ?").bind(c.now, row.id)]);
    setCookie(c, SESSION, token, LIMITS.sessionDays * 86400);
  }
}

export const quotaOf = (u: Pick<User, "quota">): number => u.quota ?? LIMITS.quota;

export async function usage(c: Context, user: string): Promise<{ bytes: number; deleted: number; pictures: number }> {
  const [p, s, d] = await c.db.batch([
    c.db.prepare("SELECT COALESCE(SUM(bytes), 0) AS n FROM pictures WHERE owner = ?").bind(user),
    // a set's bytes include its cards: reading those too would count them twice, and cost a row for each card at every save
    c.db.prepare("SELECT COALESCE(SUM(bytes), 0) AS n FROM sets WHERE owner = ?").bind(user),
    c.db.prepare("SELECT COUNT(*) AS n FROM sets WHERE owner = ? AND deleted IS NOT NULL").bind(user),
  ]);
  const n = (r: typeof p) => Number(r!.results[0]!.n);
  return { bytes: n(p) + n(s), deleted: n(d), pictures: n(p) };
}

/** What the app needs to know when it starts. */
export async function about(c: Context): Promise<Response> {
  const u = c.user, site = { turnstile: c.env.TURNSTILE_KEY ?? null, google: !!c.env.GOOGLE_ID, mail: mailOn(c) };
  if (!u) return json({ user: null, ...site });
  return json({ ...site, user: { id: u.id, name: u.name, email: u.email, notify: !!u.notify, google: !!u.google, password: !!u.pass, admin: u.role === "admin", quota: quotaOf(u), created: u.created } });
}

export async function details(c: Context): Promise<Response> {
  const u = me(c);
  const { results } = await c.db.prepare("SELECT id, token, created, seen, device FROM sessions WHERE user = ? AND seen > ? ORDER BY seen DESC").bind(u.id, c.now - LIMITS.sessionDays * DAY).all<{ id: string; token: string; created: number; seen: number; device: string }>();
  return json({ usage: await usage(c, u.id), quota: quotaOf(u), pending: await pendingOf(c, u.id), agents: await agentsOf(c, u.id), sessions: results.map(({ token, ...s }) => ({ ...s, current: token === c.token })) });
}

// --- what users do ------------------------------------------------------------------------------------

/** Adds an account and logs in. The recovery code is told once. `email` is a confirmed address; `confirm` is one that isn't yet, and
 *  `mail` in the answer says whether the link to confirm it was sent. */
export async function addUser(c: Context, name: string, more: { salt?: string; pass?: string; google?: string; email?: string | null; confirm?: string | null }): Promise<{ recovery: string; mail?: boolean }> {
  const id = random(12), { code, stored } = await newRecovery(c, id);
  const r = await c.db.prepare("INSERT INTO users (id, name, name_key, email, google, salt, pass, recovery, created, seen, notify) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING")
    .bind(id, name, name.toLowerCase(), more.email ?? null, more.google ?? null, more.salt ?? null, more.pass ?? null, stored, c.now, c.now, more.email && mailOn(c) ? 1 : null).run();
  if (!r.meta.changes) throw new Fail(409, "taken", "That username is taken.");
  await log(c, "sign up", more.google ? "Google" : "", id);
  await startSession(c, id);
  return { recovery: code, ...(more.confirm ? { mail: await tryConfirm(c, id, name, more.confirm) } : {}) };
}

export async function signUp(c: Context): Promise<Response> {
  const b = await body(c, 10_000), name = checkName(b.name), key = checkKey(b.key), email = mailOn(c) ? readAddress(b.email) : null;
  await checkHuman(c, b.human);
  if (await c.db.prepare("SELECT 1 FROM users WHERE name_key = ?").bind(name.toLowerCase()).first()) throw new Fail(409, "taken", "That username is taken.");
  await checkSignup(c);
  return json(await addUser(c, name, { ...(await passFields(c, key)), confirm: email }));
}

const byName = (c: Context, name: string) => c.db.prepare("SELECT * FROM users WHERE name_key = ?").bind(name).first<User>();

export async function logIn(c: Context): Promise<Response> {
  const b = await body(c, 10_000), name = text(b.name).toLowerCase().slice(0, 24), key = checkKey(b.key);
  const slow = await slowDown(c, name);
  if (slow.human && c.env.TURNSTILE_SECRET) await checkHuman(c, b.human);
  const u = await byName(c, name);
  // the same work when there is no such user
  const right = await rightKey(c, u ?? { salt: "", pass: "0".repeat(64) } as User, key);
  if (!u || !right) {
    await slow.failed();
    throw new Fail(403, "wrong", "The username or the password is wrong.");
  }
  if (u.status !== "active") throw new Fail(403, "suspended", "This account is suspended.");
  await slow.passed();
  await startSession(c, u.id);
  return json({});
}

export async function logOut(c: Context): Promise<Response> {
  if (c.token) await c.db.prepare("DELETE FROM sessions WHERE token = ?").bind(c.token).run();
  setCookie(c, SESSION, "", 0);
  return json({});
}

/** A new password, with the recovery code in place of the old one. The code changes too. */
export async function recover(c: Context): Promise<Response> {
  const b = await body(c, 10_000), name = text(b.name).toLowerCase().slice(0, 24), key = checkKey(b.key);
  const slow = await slowDown(c, name), u = await byName(c, name);
  const code = await sign(c, `recovery:${u?.id}:${text(b.code).toUpperCase().replace(/[^A-Z0-9]/g, "")}`);
  if (!u?.recovery || !same(code, u.recovery)) {
    await slow.failed();
    throw new Fail(403, "wrong", "The username or the recovery code is wrong.");
  }
  if (u.status !== "active") throw new Fail(403, "suspended", "This account is suspended.");
  await slow.passed();
  return json({ recovery: await replacePassword(c, u, key, "recover") });
}

export async function replacePassword(c: Context, u: Pick<User, "id">, key: string, what: string, enter = true): Promise<string> {
  const { salt, pass } = await passFields(c, key), { code, stored } = await newRecovery(c, u.id);
  await c.db.batch([
    c.db.prepare("UPDATE users SET salt = ?, pass = ?, recovery = ? WHERE id = ?").bind(salt, pass, stored, u.id),
    c.db.prepare("DELETE FROM sessions WHERE user = ?").bind(u.id), // everywhere
    c.db.prepare("DELETE FROM agents WHERE user = ?").bind(u.id),
    c.db.prepare("DELETE FROM links WHERE user = ? AND what = 'reset'").bind(u.id),
  ]);
  await log(c, what, "", u.id);
  if (enter) await startSession(c, u.id);
  return code;
}

/** Asks for the password again before what matters. An account with only Google has none; its session has to do. */
export async function confirm(c: Context, u: User, key: unknown): Promise<void> {
  if (!u.pass) return;
  const slow = await slowDown(c, u.name.toLowerCase());
  if (await rightKey(c, u, checkKey(key))) return;
  await slow.failed();
  throw new Fail(403, "wrong", "The password is wrong.");
}

export async function changePassword(c: Context): Promise<Response> {
  const u = me(c), b = await body(c, 10_000), next = checkKey(b.next);
  await confirm(c, u, b.key);
  return json({ recovery: await replacePassword(c, u, next, "new password") });
}

export async function endSession(c: Context, id: string): Promise<Response> {
  await c.db.prepare("DELETE FROM sessions WHERE user = ? AND id = ?").bind(me(c).id, id).run();
  return json({});
}

export async function deleteAccount(c: Context): Promise<Response> {
  const u = me(c), b = await body(c, 10_000);
  if (text(b.name).toLowerCase() !== u.name.toLowerCase()) throw new Fail(400, "name", "That isn't the name of this account.");
  await confirm(c, u, b.key);
  await removeUser(c, u.id);
  await log(c, "delete account", "", u.id);
  setCookie(c, SESSION, "", 0);
  return json({});
}

/** Everything of a user. The pictures go first: without their rows nothing would lead to them any more. */
export async function removeUser(c: Context, id: string): Promise<void> {
  await c.db.batch([c.db.prepare("DELETE FROM sessions WHERE user = ?").bind(id), c.db.prepare("UPDATE users SET status = 'deleting' WHERE id = ?").bind(id)]);
  for (let i = 0; i < 20; i++) {
    const { objects, truncated } = await c.pictures.list({ prefix: `${id}/`, limit: 1000 });
    if (objects.length) await c.pictures.delete(objects.map((o) => o.key));
    if (!truncated) break;
  }
  await c.db.batch([...["pictures", "cards", "sets", "kept"].map((t) => c.db.prepare(`DELETE FROM ${t} WHERE owner = ?`).bind(id)), ...["agents", "links", "drafts"].map((t) => c.db.prepare(`DELETE FROM ${t} WHERE user = ?`).bind(id)), c.db.prepare("DELETE FROM grants WHERE user = ?").bind(id), c.db.prepare("DELETE FROM users WHERE id = ?").bind(id)]);
}
