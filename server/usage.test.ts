import { describe, expect, it } from "vitest";
import type { Counted } from "../src/usage/catalog";
import { DAY } from "./db";
import { change, scaleTop, share } from "../src/admin/usage";
import { SITE, testServer, testUser } from "./testing";

type Point = { indexes: string[]; blobs: string[]; doubles: number[] };
const about = { page: "app", from: "reddit", browser: "firefox", system: "linux", width: "900-1399", language: "de", version: "0123abc", account: "no", last: "week", since: "month" };
const message = (counts: unknown[] = [["edit", "title", "", 2, 0, 3]], more = {}) => ({ v: 1, about, counts, ...more });
const KEY = "k".repeat(43);

/** A server with accounts closed. Its Analytics Engine adds up what was written, or answers with `rows`. */
function counting() {
  const points: (Point & { day: string; weight: number })[] = [], asked: string[] = [];
  const state = { broken: 0, weight: 1 };
  const s = testServer(async (url, init) => {
    if (String(url).includes("turnstile")) return Response.json({ success: true });
    const sql = String(init?.body);
    asked.push(sql);
    if (state.broken) return new Response("no", { status: state.broken });
    const [from, to] = [...sql.matchAll(/toDateTime\('(\S+) /g)].map((m) => m[1]!);
    const kind = /blob1 = '([a-z-]+)'/.exec(sql)?.[1], keys = /SELECT ([\s\S]*?), sumIf/.exec(sql)![1]!.split(/, (?=\w+(?:\(.*\))? AS)/).map((x) => /^(\S+?)(\(.*\))? AS (\w+)$/.exec(x.trim())!);
    const groups = new Map<string, Record<string, unknown> & Record<"visits" | "valued" | "evented" | "uses" | "seconds" | "sampled", number>>();
    for (const p of points.filter((x) => x.day >= from! && x.day < to! && (!kind || x.blobs[0] === kind))) {
      const by = Object.fromEntries(keys.map(([, column, , name]) => [name, column!.startsWith("blob") ? p.blobs[Number(column!.slice(4)) - 1] : `${p.day} 00:00:00`]));
      const g = groups.get(JSON.stringify(by)) ?? { ...by, visits: 0, valued: 0, evented: 0, uses: 0, seconds: 0, sampled: 0 }, [times, seconds, first] = p.doubles as [number, number, number], w = p.weight;
      if (first >= 1) g.visits += w;
      if (first >= 2) g.valued += w;
      if (first >= 3) g.evented += w;
      g.uses += w * times;
      g.seconds += w * seconds;
      g.sampled = Math.max(g.sampled, w);
      groups.set(JSON.stringify(by), g);
    }
    // whole numbers come as text
    return Response.json({ data: [...groups.values()].map((g) => ({ ...g, visits: String(g.visits), valued: String(g.valued), evented: String(g.evented) })) });
  });
  const day = () => new Date(s.now).toISOString().slice(0, 10);
  s.env = { DB: s.db, USAGE: { writeDataPoint: (p) => void points.push({ ...p, day: day(), weight: state.weight }) }, ACCOUNT_ID: "a", USAGE_TOKEN: "t", USAGE_KEY: KEY };
  const b = s.browser();
  const send = (body: unknown, headers: Record<string, string> = {}) => b.fetch("/api/usage", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
  const read = async (path: string, key = KEY) => {
    const r = await b.fetch(`/api/usage/${path}`, { headers: { authorization: `Bearer ${key}` } });
    return { ...((await r.json()) as Record<string, any>), status: r.status } as Record<string, any>;
  };
  /** A visit of its own. */
  const visit = (counts: Counted[], more = {}) => send(message([["visit", "app", "", 1, 0, 3], ...counts], { about: { ...about, ...more } }));
  return { s, b, points, asked, state, send, read, visit };
}

describe("counting", () => {
  it("writes what is in the catalog, while accounts are closed", async () => {
    const { points, send } = counting();
    expect((await send(message([["edit", "title", "", 2, 0, 3], ["view", "card", "", 0, 30, 0]]))).status).toBe(204);
    expect(points.map((p) => p.doubles)).toEqual([[2, 0, 3], [0, 30, 0]]);
    expect(points[0]).toMatchObject({ indexes: ["edit/title/"], blobs: ["edit", "title", "", "app", "reddit", "firefox", "linux", "900-1399", "de", "other", "0123abc", "no", "week", "month"] });
  });

  it("gives every point of a message an index of its own, or Cloudflare would keep only some", async () => {
    const { points, visit } = counting();
    await visit([["export", "png", "set", 1, 0, 3], ["export", "png", "card", 1, 0, 1], ["edit", "title", "", 1, 0, 3]]);
    expect(points.length).toBeGreaterThan(10);
    expect(new Set(points.map((p) => p.indexes[0])).size).toBe(points.length);
    for (const p of points) expect(p.indexes[0]!.length).toBeLessThanOrEqual(96);
  });

  it("answers the same to everything else, and writes nothing", async () => {
    const { points, send, s, b } = counting();
    const bad: unknown[] = [
      "no json", "null", "[]", message([["edit", "Witch", "", 1, 0, 3], ["secret", "title", "", 1, 0, 3], ["edit", "title", "Witch", 1, 0, 3], ["edit", "title", "", -1, 0, 3], ["edit", "title", "", 1.5, 0, 3], ["edit", "title", "", 1, 0, 9], "x", null]),
      message(Array.from({ length: 101 }, () => ["edit", "title", "", 1, 0, 3])), message(undefined, { about: { ...about, from: "https://secret.test" } }), message(undefined, { about: { ...about, language: "Witch" } }), message(undefined, { v: 2 }),
      message(undefined, { long: "x".repeat(9000) }),
    ];
    for (const m of bad) expect((await send(m)).status).toBe(204);
    expect((await send(message(), { origin: "https://evil.test" })).status).toBe(204);
    s.db.sql.exec("UPDATE settings SET value = 0 WHERE key = 'usage'"); // turned off by the owner
    expect((await send(message())).status).toBe(204);
    expect((await b.call("POST", "usage/visit", {}))).toMatchObject({ last: "unknown" });
    expect(b.cookies.size).toBe(0);
    s.env = {};
    expect((await send(message())).status).toBe(204);
    expect(points).toEqual([]);
  });

  it("goes on when the database fails", async () => {
    const { points, send, s } = counting();
    s.env.DB = { prepare: () => { throw new Error("limit"); }, batch: async () => { throw new Error("limit"); } };
    await send(message());
    expect(points).toHaveLength(1);
  });
});

describe("the cookie", () => {
  it("holds two days, and tells how long ago they were", async () => {
    const { s, b } = counting(), ask = () => b.call("POST", "usage/visit", {}), start = s.now;
    const after = async (days: number) => {
      s.now = start + days * DAY;
      const { last, since } = await ask();
      return [last, since, b.cookies.get("__Host-seen")];
    };
    expect(await after(0)).toEqual(["first", "first", "2026-12-25.2026-12-25"]);
    expect(await after(0)).toEqual(["day", "week", "2026-12-25.2026-12-25"]);
    expect(await after(8)).toEqual(["month", "month", "2026-12-25.2027-01-02"]);
    expect(await after(60)).toEqual(["longer", "quarter", "2026-12-25.2027-02-23"]);
    expect(await after(200)).toEqual(["longer", "longer", "2026-12-25.2027-07-13"]);
    expect((await after(396)).slice(0, 2)).toEqual(["first", "first"]); // 13 months are over
    for (const broken of ["x", "2026-12-25", "2027-02-01.2026-12-25", "2026-99-99.2026-12-25", "2199-01-01.2199-01-01"]) {
      b.cookies.set("__Host-seen", broken);
      expect(await ask()).toMatchObject({ last: "first", since: "first" });
    }
  });

  it("ends 13 months after the first visit, can't be read by scripts, and is the same for everyone", async () => {
    const { s } = counting(), set = async (b: ReturnType<typeof s.browser>) => (await b.fetch("/api/usage/visit", { method: "POST", body: "{}" })).headers.get("set-cookie");
    const [a, b] = [s.browser(), s.browser("9.9.9.9")];
    expect(await set(a)).toBe(`__Host-seen=2026-12-25.2026-12-25; Path=/; Max-Age=${395 * 86400}; HttpOnly; Secure; SameSite=Strict`);
    await set(b);
    s.now += 95 * DAY;
    expect(await set(a)).toContain(`Max-Age=${300 * 86400};`);
    expect(await set(a)).toBe(await set(b));
    expect(await s.browser().call("POST", "usage/visit", {})).toMatchObject({ last: "first" });
    expect((await a.fetch("/api/usage/visit", { method: "POST", headers: { origin: "https://evil.test" }, body: "{}" })).headers.get("set-cookie")).toBeNull();
  });
});

describe("the report", () => {
  it("needs the key", async () => {
    const { read, s, b } = counting();
    expect((await b.call("GET", "usage/report")).status).toBe(401);
    expect((await read("report", "k")).status).toBe(401);
    expect((await read("report")).status).toBe(200);
    s.env.USAGE_KEY = "";
    expect((await read("report", "")).status).toBe(404);
    expect(SITE).toBeTruthy();
  });

  it("adds up finished days, once, beside the days before", async () => {
    const { read, visit, s, asked } = counting();
    await visit([["edit", "title", "", 1, 0, 3], ["first", "edit", "under-1m", 1, 0, 3]]);
    s.now += 7 * DAY;
    for (let i = 0; i < 6; i++) await visit([["edit", "title", "", 1, 0, 3], ["edit", "cost", "", 1, 0, 2], ["export", "png", "set", 3, 0, 3], ["set", "cards", "2-10", 1, 0, 3], ["first", "edit", "under-1m", 1, 0, 3], ...(i < 2 ? [["first", "finish", "1-5m", 1, 0, 2] as Counted] : [])], { last: i < 4 ? "first" : i < 5 ? "day" : "unknown" });
    expect((await read("report?days=7")).visits).toEqual({ now: 1, before: 0 }); // today isn't over
    expect((await read("report?days=7&today=1")).visits).toEqual({ now: 6, before: 1 });
    s.now += DAY;
    const r = await read("report?days=7");
    expect(r).toMatchObject({
      from: "2026-12-26", to: "2027-01-01", complete: true, visits: { now: 6, before: 1 }, edited: { now: 6, before: 1 }, finished: { now: 2, before: 0 }, returning: { known: 5, first: 4, day: 1, week: 0 },
      days: expect.arrayContaining([{ day: "2027-01-01", visits: 6, edited: 6, finished: 2 }]), sets: { cards: [["2-10", 6]] }, versions: [{ version: "0123abc", first: "2027-01-01", visits: 6 }],
      about: { from: [["reddit", 6]], country: [["other", 6]], language: [["de", 6]] },
    });
    expect(r.days).toHaveLength(7);
    expect(r.features).toContainEqual({ event: "export", value: "png", more: "set", visits: 6, uses: 18, before: 0 });
    expect(r.unused).toContain("print/service");
    expect(r.unused).not.toContain("export/png");
    const n = asked.length;
    await read("report?days=7");
    expect(asked).toHaveLength(n); // every day is there
    expect((s.db.sql.prepare("SELECT COUNT(*) AS n FROM usage_days WHERE event = 'export'").get() as { n: number }).n).toBe(1);
    expect(JSON.stringify(await read("report?days=90")).length).toBeLessThan(20_000);
    expect((await read("report?days=91")).status).toBe(400);
  });

  it("weighs what was sampled, and says so", async () => {
    const { read, visit, s, state } = counting();
    state.weight = 10;
    await visit([]);
    s.now += DAY;
    const r = await read("report?days=1");
    expect(r.visits.now).toBe(10);
    expect(r.notes.join()).toContain("sampled");
  });

  it("joins small groups, and says when Cloudflare refuses", async () => {
    const { read, visit, s, state } = counting();
    for (const language of ["de", "de", "de", "de", "de", "fr", "it"]) await visit([["export", "png", "set", 1, 0, 3]], { language });
    s.now += DAY;
    expect((await read("report?days=1")).about.language).toEqual([["de", 5], ["other", 2]]);
    expect(await read("query?by=language&event=export&days=1")).toMatchObject({ rows: [{ language: "de", visits: 5, uses: 5 }], other: { visits: 2, uses: 2 } });
    expect((await read("query?by=language&days=1")).rows).toEqual([{ language: "de", visits: 5, uses: 5 }]);
    for (const q of ["by=", "by=secret", "by=event,value,more", "by=event&event=x'--", "by=event&event=export&value=x'--", "by=event&value=png"]) expect((await read(`query?${q}`)).status).toBe(400);
    state.broken = 403;
    s.now += DAY;
    expect(await read("report")).toMatchObject({ status: 502, message: expect.stringContaining("USAGE_TOKEN") });
  });
});

describe("the dashboard", () => {
  it("shows an admin the same report, without the key, and nobody else", async () => {
    const { s, visit, read } = counting(), closed = testServer().env;
    await visit([["export", "png", "set", 3, 0, 3]]);
    s.now += DAY;
    expect((await s.browser().call("GET", "admin/usage")).code).toBe("off"); // accounts are closed
    s.env = { ...closed, ...s.env, SECRET: "test" };
    const ada = await testUser(s, "Ada");
    for (const path of ["admin/usage", "admin/usage/days?event=export&value=png&more=set&days=7"]) {
      expect((await s.browser().call("GET", path)).code).toBe("login");
      expect((await ada.call("GET", path)).code).toBe("admin");
    }
    s.db.sql.exec("UPDATE users SET role = 'admin' WHERE name = 'Ada'");
    expect(await ada.call("GET", "admin/usage?days=7")).toEqual(await read("report?days=7"));
    expect((await ada.call<any>("GET", "admin/usage?days=7")).visits.now).toBe(1);
    expect((await ada.call<any>("GET", "admin/usage/days?event=export&value=png&more=set&days=7")).days).toEqual([{ day: "2026-12-25", visits: 1, uses: 3 }]);
    expect((await ada.call("GET", "admin/usage?days=1000")).status).toBe(400);
  });

  it("gives no shares of small numbers, and a round scale", () => {
    expect([share(5, 29), share(15, 30)]).toEqual(["", "50 %"]);
    expect([change({ now: 9, before: 3 }), change({ now: 45, before: 60 }), change({ now: 60, before: 30 })]).toEqual(["3 before", "60 before, −25 %", "30 before, +100 %"]);
    expect([0, 5, 11, 60, 99, 101, 730].map(scaleTop)).toEqual([4, 6, 20, 60, 100, 200, 800]);
  });
});

describe("the connector", () => {
  const rpc = (c: ReturnType<typeof counting>, body: unknown, key = KEY) => c.s.browser().fetch("/api/usage/mcp", { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify(body) });

  it("speaks MCP, for who has the key", async () => {
    const c = counting(), ask = async (method: string, params = {}) => (await (await rpc(c, { jsonrpc: "2.0", id: 1, method, params })).json()) as any;
    expect((await rpc(c, { jsonrpc: "2.0", id: 1, method: "tools/list" }, "wrong")).status).toBe(401);
    expect((await ask("initialize", { protocolVersion: "2025-06-18" })).result).toMatchObject({ protocolVersion: "2025-06-18", capabilities: { tools: {} } });
    expect((await rpc(c, { jsonrpc: "2.0", method: "notifications/initialized" })).status).toBe(202);
    const { tools } = (await ask("tools/list")).result;
    expect(tools.map((t: any) => [t.name, t.annotations.readOnlyHint])).toEqual([["usage_report", true], ["usage_query", true]]);
    await c.visit([]);
    c.s.now += DAY;
    const said = (await ask("tools/call", { name: "usage_report", arguments: { days: 1 } })).result;
    expect(JSON.parse(said.content[0].text)).toMatchObject({ visits: { now: 1 } });
    expect((await ask("tools/call", { name: "usage_query", arguments: { by: ["browser"] } })).result.isError).toBeUndefined();
    expect((await ask("tools/call", { name: "usage_query", arguments: { by: ["x"] } })).result.isError).toBe(true);
    expect((await ask("tools/call", { name: "drop" })).error.code).toBe(-32602);
    expect((await ask("secrets")).error.code).toBe(-32601);
    expect((await c.b.fetch("/api/usage/mcp", { headers: { authorization: `Bearer ${KEY}` } })).status).toBe(405);
  });
});
