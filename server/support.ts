// What the server costs and how much of it has been contributed. Costs are set by hand on the admin page; payments are reported
// by Buy Me a Coffee. All amounts are US cents, months are in UTC. Who paid is never stored. See docs/accounts-and-sharing.md.

import { admin } from "./admin";
import { prepareTables, type Database, type Env } from "./db";
import { body, Fail, isRaw, json, log, same, sign, type Context, type Raw } from "./http";
import type { Options } from "./index";

export interface Support {
  /** Of this month. */
  cost: number;
  /** Contributed this month, after fees. */
  paid: number;
  /** Left over from the months before. */
  carried: number;
  /** Where to contribute. */
  link: string;
}

const LARGEST = 100_000;
/** Both, or there is no Support: a window whose numbers never move would be wrong. */
const pageOf = (env: Env): string | null => (env.SUPPORT_SECRET && env.SUPPORT_PAGE?.startsWith("https://") ? env.SUPPORT_PAGE : null);

/** Under /api/support. It needs no accounts, and doesn't look at who is logged in. */
export async function support(request: Request, path: string, env: Env, options: Options): Promise<Response> {
  const now = options.now ?? Date.now(), page = pageOf(env);
  if (request.method === "GET" && path === "") {
    if (!env.DB || !page) return json({});
    await prepareTables(env.DB);
    const n = await numbers(env.DB, now);
    return json(n.cost > 0 ? { ...n, link: page } satisfies Support : {});
  }
  if (request.method === "POST" && path === "/paid" && env.DB && env.SUPPORT_SECRET) return paid(request, env.DB, env.SUPPORT_SECRET, now);
  throw new Fail(404, "gone", "There is nothing here.");
}

/** 202612 for December 2026. */
const monthOf = (t: number): number => {
  const d = new Date(t);
  return d.getUTCFullYear() * 100 + d.getUTCMonth() + 1;
};
const after = (month: number): number => (month % 100 === 12 ? month + 89 : month + 1);

/** A cost goes on until another is set. What is more than the cost of a month goes to the next; what is missing doesn't. */
async function numbers(db: Database, now: number): Promise<Omit<Support, "link">> {
  const [costs, sums] = await db.batch([
    db.prepare("SELECT month, amount FROM support_costs ORDER BY month"),
    db.prepare("SELECT CAST(strftime('%Y%m', time / 1000, 'unixepoch') AS INTEGER) AS month, SUM(amount) AS amount FROM support WHERE refunded = 0 GROUP BY 1 ORDER BY 1"),
  ]) as unknown as { results: { month: number; amount: number }[] }[];
  const costOf = (m: number) => costs!.results.filter((x) => x.month <= m).at(-1)?.amount ?? 0;
  const paidIn = (m: number) => sums!.results.find((x) => x.month === m)?.amount ?? 0;
  const month = monthOf(now);
  let carried = 0;
  for (let m = Math.min(costs!.results[0]?.month ?? month, sums!.results[0]?.month ?? month); m < month; m = after(m)) carried = Math.max(0, carried + paidIn(m) - costOf(m));
  return { cost: costOf(month), paid: paidIn(month), carried };
}

/** What arrives. The service's own fee is in the message; the card's (2.9% + $0.30) and the one for paying out (0.5%) aren't. */
const net = (amount: number, fee: number): number => Math.max(0, Math.round(amount - fee - amount * 0.034 - 30));

const cents = (v: unknown): number => {
  const n = typeof v === "number" || (typeof v === "string" && v.trim()) ? Math.round(Number(v) * 100) : NaN;
  return n >= 0 && n <= 1e9 ? n : NaN;
};

/** A message from Buy Me a Coffee. An answer other than 2xx makes it send again, and turns it off after ten in a row: so
 *  whatever is genuine gets one, also what doesn't count. */
async function paid(request: Request, db: Database, secret: string, now: number): Promise<Response> {
  const text = Number(request.headers.get("content-length") ?? 0) > 100_000 ? "" : await request.text();
  if (!text || !same(await sign({ secret }, text), (request.headers.get("x-signature-sha256") ?? "").trim().toLowerCase())) throw new Fail(403, "signature", "That isn't from the payment service.");
  await prepareTables(db);
  const note = (what: string, detail: string) => db.prepare("INSERT INTO events (time, user, what, detail) VALUES (?, NULL, ?, ?)").bind(now, `support: ${what}`, detail.slice(0, 100)).run();
  const done = () => new Response(null, { status: 204 });
  let m: unknown;
  try {
    m = JSON.parse(text);
  } catch {
    /* below */
  }
  const type = isRaw(m) ? String(m.type) : "", d: Raw = isRaw(m) && isRaw(m.data) ? m.data : {};
  if (isRaw(m) && m.live_mode === false) {
    await note("test message arrived", type);
    return done();
  }
  const refund = type === "donation.refunded", id = d.transaction_id ?? d.id, amount = cents(d.amount), fee = cents(d.application_fee ?? 0), currency = String(d.currency ?? "").toUpperCase();
  if (!refund && type !== "donation.created") {
    await note("not counted", type);
    return done();
  }
  if ((typeof id !== "string" && typeof id !== "number") || !(amount > 0) || currency !== "USD") {
    await note("not counted", `${type}, ${Number.isNaN(amount) ? "no amount" : `${amount / 100} ${currency}`}`);
    return done();
  }
  const time = typeof d.created_at === "number" && d.created_at > 0 && d.created_at * 1000 <= now ? d.created_at * 1000 : now;
  // the same message can come again, and a refund before its payment
  await db.prepare(`INSERT INTO support (id, time, amount, gross, note, refunded) VALUES (?, ?, ?, ?, '', ?) ON CONFLICT (id) DO ${refund ? "UPDATE SET refunded = 1" : "NOTHING"}`)
    .bind(String(id).slice(0, 100), time, net(amount, Number.isNaN(fee) ? 0 : fee), amount, Number(refund)).run();
  return done();
}

// --- the admin page ----------------------------------------------------------------------------------

export async function supportForAdmin(c: Context): Promise<Response> {
  admin(c);
  const { results } = await c.db.prepare("SELECT time, amount, gross, note, refunded FROM support ORDER BY time DESC LIMIT 100").all();
  return json({ ...(await numbers(c.db, c.now)), on: !!pageOf(c.env), payments: results });
}

export async function changeSupport(c: Context): Promise<Response> {
  admin(c);
  const b = await body(c, 1000);
  const whole = (v: unknown, least: number): v is number => Number.isInteger(v) && (v as number) >= least && (v as number) <= LARGEST;
  if (whole(b.cost, 0)) {
    await c.db.prepare("INSERT INTO support_costs VALUES (?, ?) ON CONFLICT (month) DO UPDATE SET amount = excluded.amount").bind(monthOf(c.now), b.cost).run();
    await log(c, "admin: cost", `$${(b.cost / 100).toFixed(2)} a month`);
  } else if (whole(b.correction, -LARGEST) && b.correction !== 0) {
    await c.db.prepare("INSERT INTO support (id, time, amount, gross, note, refunded) VALUES (?, ?, ?, NULL, ?, 0)")
      .bind(`own ${crypto.randomUUID()}`, c.now, b.correction, typeof b.note === "string" ? b.note.trim().slice(0, 100) : "").run();
    await log(c, "admin: correction", `$${(b.correction / 100).toFixed(2)}`);
  } else throw new Fail(400, "bad", "That amount can't be used.");
  return json({});
}
