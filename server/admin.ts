// For the admin page. Who is an admin is set in the database by hand (docs/server.md). Nothing here opens a set.

import { quotaOf, removeUser } from "./accounts";
import { ceilings, DAY } from "./db";
import { body, Fail, json, log, me, type Context, type User } from "./http";
import { daysWith, report } from "./usage";

export function admin(c: Context): User {
  const u = me(c);
  if (u.role !== "admin") throw new Fail(403, "admin", "This page is for admins.");
  return u;
}

export async function overview(c: Context): Promise<Response> {
  admin(c);
  const [settings, users, days, sets, events] = await c.db.batch([
    c.db.prepare("SELECT key, value FROM settings"),
    c.db.prepare("SELECT COUNT(*) AS n, SUM(status = 'suspended') AS suspended, SUM(seen > ?) AS active FROM users").bind(c.now - 30 * DAY),
    c.db.prepare("SELECT CAST(created / ?1 AS INTEGER) AS day, COUNT(*) AS n FROM users WHERE created > ?2 GROUP BY day ORDER BY day").bind(DAY, c.now - 30 * DAY),
    c.db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(count), 0) AS cards FROM sets WHERE deleted IS NULL"),
    c.db.prepare("SELECT e.time, e.what, e.detail, COALESCE(u.name, e.user) AS name FROM events e LEFT JOIN users u ON u.id = e.user ORDER BY e.id DESC LIMIT 100"),
  ]);
  return json({
    settings: Object.fromEntries(settings!.results.map((r) => [r.key, r.value])), users: users!.results[0], days: days!.results, sets: sets!.results[0], events: events!.results,
    database: settings!.meta.size_after ?? 0, limits: ceilings(c.env),
  });
}

/** The same report that Claude gets with the key. */
export async function usageReport(c: Context): Promise<Response> {
  admin(c);
  return json(await report(c, c.url.searchParams.get("days"), c.url.searchParams.get("today") === "1"));
}
export async function usageDays(c: Context): Promise<Response> {
  admin(c);
  return json(await daysWith(c, c.url.searchParams));
}

/** By name or address, the largest first; with `idle`, only those not used for so many days, the longest unused first. */
export async function findUsers(c: Context): Promise<Response> {
  admin(c);
  const q = (c.url.searchParams.get("q") ?? "").toLowerCase().slice(0, 60), idle = Math.max(0, Number(c.url.searchParams.get("idle")) || 0);
  const { results } = await c.db.prepare(`SELECT u.*, (SELECT COALESCE(SUM(bytes), 0) FROM pictures WHERE owner = u.id) + (SELECT COALESCE(SUM(bytes), 0) FROM sets WHERE owner = u.id) AS bytes,
    (SELECT COUNT(*) FROM sets WHERE owner = u.id AND deleted IS NULL) AS sets, COUNT(*) OVER () AS found
    FROM users u WHERE (?1 = '' OR instr(name_key, ?1) OR instr(LOWER(COALESCE(email, '')), ?1)) AND u.seen <= ?2 ORDER BY ${idle ? "u.seen" : "bytes DESC"} LIMIT 100`)
    .bind(q, c.now - idle * DAY).all<User & { bytes: number; sets: number; seen: number; found: number }>();
  return json({ found: results[0]?.found ?? 0, users: results.map((u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, status: u.status, created: u.created, seen: u.seen, bytes: u.bytes, sets: u.sets, quota: quotaOf(u), ownQuota: u.quota })) });
}

export async function changeUser(c: Context, id: string): Promise<Response> {
  const by = admin(c), b = await body(c, 10_000);
  const u = await c.db.prepare("SELECT * FROM users WHERE id = ?").bind(id).first<User>();
  if (!u) throw new Fail(404, "gone", "There is no such account.");
  if (u.role === "admin" && u.id !== by.id && b.do !== "quota") throw new Fail(403, "admin", "That is an admin's account.");
  if (u.id === by.id && (b.do === "suspend" || b.do === "delete")) throw new Fail(400, "self", "That is your own account.");
  let detail = u.name;
  if (b.do === "quota") {
    const quota = typeof b.quota === "number" && b.quota >= 0 && b.quota <= 5e9 ? Math.round(b.quota) : null;
    await c.db.prepare("UPDATE users SET quota = ? WHERE id = ?").bind(quota, id).run();
    detail += quota === null ? ": usual" : `: ${quota / 1e6} MB`;
  } else if (b.do === "suspend" || b.do === "allow") {
    await c.db.batch([
      c.db.prepare("UPDATE users SET status = ? WHERE id = ?").bind(b.do === "suspend" ? "suspended" : "active", id),
      ...(b.do === "suspend" ? ["sessions", "agents"].map((t) => c.db.prepare(`DELETE FROM ${t} WHERE user = ?`).bind(id)) : []),
    ]);
  } else if (b.do === "end sessions") await c.db.batch(["sessions", "agents"].map((t) => c.db.prepare(`DELETE FROM ${t} WHERE user = ?`).bind(id)));
  else if (b.do === "delete") await removeUser(c, id);
  else throw new Fail(400, "bad", "That request can't be read.");
  await log(c, `admin: ${b.do}`, detail);
  return json({});
}

export async function changeSettings(c: Context): Promise<Response> {
  admin(c);
  const b = await body(c, 1000);
  for (const key of ["signups", "uploads", "shares", "agents", "usage"]) {
    if (typeof b[key] !== "boolean") continue;
    await c.db.prepare("UPDATE settings SET value = ? WHERE key = ?").bind(Number(b[key]), key).run();
    await log(c, `admin: ${key} ${b[key] ? "on" : "off"}`);
  }
  return json({});
}
