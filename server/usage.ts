// Usage statistics: takes the counts of the app, remembers with a cookie of two dates whether a browser was here before, and
// reads the numbers back for the owner and for Claude. It never reads the login cookie, and stores no address and nothing that says who.
// Counts go to Cloudflare's Analytics Engine, which forgets them after 3 months; finished days are added up in D1. See docs/telemetry.md.

import { ABOUT, ABOUT_FIELDS, CATALOG, known, knownAbout, MOST, type AboutField, type AboutVisit, type Event } from "../src/usage/catalog";
import { DAY, prepareTables, type Database, type Env } from "./db";
import { Fail, isRaw, json, same, sha256, type Raw } from "./http";
import type { Options } from "./index";

interface Asked {
  request: Request;
  url: URL;
  env: Env;
  now: number;
  headers: Headers;
  fetch: typeof fetch;
}

export async function usage(request: Request, url: URL, path: string, env: Env, options: Options, headers: Headers): Promise<Response> {
  const a: Asked = { request, url, env, headers, now: options.now ?? Date.now(), fetch: options.fetch ?? ((...x) => fetch(...x)) };
  if (request.method === "POST" && path === "") return take(a);
  if (request.method === "POST" && path === "visit") return visit(a);
  if (path === "mcp" || (request.method === "GET" && (path === "report" || path === "query"))) {
    await unlock(a);
    if (path === "mcp") return request.method === "POST" ? connector(a) : new Response(null, { status: 405, headers: { allow: "POST" } });
    const q = url.searchParams;
    return json(await (path === "report" ? report(a, q.get("days"), q.get("today") === "1") : query(a, Object.fromEntries(q))));
  }
  throw new Fail(404, "gone", "There is nothing here.");
}

// --- counting ----------------------------------------------------------------------------------------

/** From the app itself, and the owner hasn't turned counting off. */
async function counts({ request, url, env }: Asked): Promise<boolean> {
  const from = request.headers.get("origin");
  if (!env.USAGE || !env.DB || !from || (from !== url.origin && !env.ORIGINS?.split(" ").includes(from))) return false;
  try {
    await prepareTables(env.DB);
    return (await env.DB.prepare("SELECT value FROM settings WHERE key = 'usage'").first<{ value: number }>())?.value !== 0;
  } catch (e) {
    console.error(e); // the database's free amount may be used up; counting doesn't need it
    return true;
  }
}

const nothing = () => new Response(null, { status: 204 });
const whole = (v: unknown, most: number): number => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= most ? v : -1);

/** Writes down a message. The answer is always the same, so there is nothing the page could trip over. */
async function take(a: Asked): Promise<Response> {
  try {
    if (Number(a.request.headers.get("content-length") ?? 0) > MOST.bytes) return nothing();
    const text = await a.request.text();
    if (text.length > MOST.bytes) return nothing();
    const m = JSON.parse(text) as unknown;
    if (!isRaw(m) || m.v !== 1 || !isRaw(m.about) || !Array.isArray(m.counts) || m.counts.length > MOST.counters) return nothing();
    const about = m.about;
    if (!ABOUT_FIELDS.every((f) => knownAbout(f, about[f])) || !(await counts(a))) return nothing();
    const cf = (a.request as { cf?: { country?: unknown } }).cf?.country;
    const said = { ...(about as unknown as AboutVisit), country: typeof cf === "string" && /^[A-Z]{2}$/.test(cf) ? cf.toLowerCase() : "other" };
    const blobs = DETAILS.map((f) => said[f]);
    // Cloudflare keeps only some of many points written at once under one index. A counter comes once in a message, so each has its own.
    const write = (event: string, value: string, more: string, times: number, seconds: number, first: number) =>
      a.env.USAGE!.writeDataPoint({ indexes: [`${event}/${value}/${more}`], blobs: [event, value, more, ...blobs], doubles: [times, seconds, first] });
    for (const c of m.counts as unknown[]) {
      if (!Array.isArray(c)) continue;
      const [event, value, more] = c as unknown[], times = whole(c[3], 10_000), seconds = whole(c[4], 3600), first = whole(c[5], 3);
      if (!known(event, value, more) || times < 0 || seconds < 0 || times + seconds < 1 || first < 0) continue;
      write(event as string, value as string, more as string, times, seconds, first);
      // what is known about the visit is counted like the rest, so that it can be added up by day
      if (event === "visit" && first === 3) for (const f of DETAILS) if (f !== "page") write(`about-${f}`, said[f], "", 1, 0, 3);
    }
  } catch (e) {
    if (!(e instanceof SyntaxError)) console.error(e);
  }
  return nothing();
}

type Detail = AboutField | "country";
/** In the order of the columns blob4 to blob14. */
const DETAILS: Detail[] = ["page", "from", "browser", "system", "width", "language", "country", "version", "account", "last", "since"];

const SEEN = "__Host-seen", KEPT = 395; // 13 months
const dayOf = (t: number): string => new Date(t).toISOString().slice(0, 10);
const timeOf = (day: string): number => (/^\d{4}-\d\d-\d\d$/.test(day) ? Date.parse(`${day}T00:00:00Z`) : NaN);

/** Says how long ago this browser was here, and notes the day. The cookie holds the days of the first and the last visit, nothing else. */
async function visit(a: Asked): Promise<Response> {
  if (!(await counts(a))) return json({ last: "unknown", since: "unknown" });
  const today = dayOf(a.now), at = timeOf(today);
  const was = a.request.headers.get("cookie")?.split(/;\s*/).find((x) => x.startsWith(`${SEEN}=`))?.slice(SEEN.length + 1).split(".") ?? [];
  let [first, last] = was.map(timeOf) as [number?, number?];
  const good = was.length === 2 && first! <= last! && last! <= at && at - first! < KEPT * DAY;
  if (!good) first = last = undefined;
  const ago = (t: number | undefined, steps: [number, string][]) => (t === undefined ? "first" : steps.find(([days]) => at - t <= days * DAY)?.[1] ?? "longer");
  const left = Math.round(((first ?? at) + KEPT * DAY - at) / 1000);
  a.headers.append("set-cookie", `${SEEN}=${dayOf(first ?? at)}.${today}; Path=/; Max-Age=${left}; HttpOnly; Secure; SameSite=Strict`);
  return json({ last: ago(last, [[1, "day"], [7, "week"], [31, "month"]]), since: ago(first, [[7, "week"], [31, "month"], [92, "quarter"]]) });
}

// --- reading -----------------------------------------------------------------------------------------

/** Reports are for who has the key. Without a key in the settings there are none. */
async function unlock({ request, env }: Asked): Promise<void> {
  const key = env.USAGE_KEY?.trim();
  if (!key || !env.DB) throw new Fail(404, "gone", "There is nothing here.");
  const given = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
  if (!same(await sha256(given), await sha256(key))) throw new Fail(401, "key", "That needs the key for the statistics.");
}

async function ask(a: Asked, sql: string): Promise<Raw[]> {
  const { ACCOUNT_ID, USAGE_TOKEN } = a.env;
  if (!ACCOUNT_ID || !USAGE_TOKEN) throw new Fail(503, "settings", "The settings ACCOUNT_ID and USAGE_TOKEN are missing.");
  const r = await a.fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID.trim()}/analytics_engine/sql`, { method: "POST", headers: { authorization: `Bearer ${USAGE_TOKEN.trim()}` }, body: sql });
  if (!r.ok) {
    console.error(`Analytics Engine: ${r.status} ${(await r.text()).slice(0, 300)}`);
    throw new Fail(502, "source", `Cloudflare didn't give the statistics (HTTP ${r.status}).${r.status === 401 || r.status === 403 ? " Check the secret USAGE_TOKEN." : ""}`);
  }
  return ((await r.json()) as { data: Raw[] }).data;
}

/** Every number is weighted, as Cloudflare may keep only some of the points. Visits: how many had this counter (`visits`), this value of
 *  the event with whatever more (`valued`), or the event at all (`evented`): each adds up over the rows it is meant for. */
const NUMBERS = `sumIf(_sample_interval, double3 >= 1) AS visits, sumIf(_sample_interval, double3 >= 2) AS valued, sumIf(_sample_interval, double3 >= 3) AS evented,
  SUM(_sample_interval * double1) AS uses, SUM(_sample_interval * double2) AS seconds, MAX(_sample_interval) AS sampled`;
const between = (from: string, to: string) => `timestamp >= toDateTime('${from} 00:00:00') AND timestamp < toDateTime('${dayOf(timeOf(to) + DAY)} 00:00:00')`;
const ROWS = 10_000;

interface Row {
  day: string;
  event: string;
  value: string;
  more: string;
  visits: number;
  valued: number;
  evented: number;
  uses: number;
  seconds: number;
}

/** The counts of some days, each added up, with a row for each day that says it is there. */
async function daysFrom(a: Asked, from: string, to: string, budget: { left: number }): Promise<Row[]> {
  if (budget.left-- <= 0) return [];
  const rows = await ask(a, `SELECT toStartOfInterval(timestamp, INTERVAL '1' DAY) AS day, blob1 AS event, blob2 AS value, blob3 AS more, ${NUMBERS}
    FROM usage WHERE ${between(from, to)} GROUP BY day, event, value, more LIMIT ${ROWS}`);
  if (rows.length >= ROWS && from !== to) {
    const middle = dayOf(timeOf(from) + Math.floor((timeOf(to) - timeOf(from)) / DAY / 2) * DAY);
    return [...(await daysFrom(a, from, middle, budget)), ...(await daysFrom(a, dayOf(timeOf(middle) + DAY), to, budget))];
  }
  const sampled = new Set(rows.filter((r) => Number(r.sampled) > 1).map((r) => String(r.day).slice(0, 10)));
  const none = { more: "", visits: 0, valued: 0, evented: 0, uses: 0, seconds: 0 };
  const marks = daysOf(from, to).map((day): Row => ({ day, event: "day", value: sampled.has(day) ? "sampled" : "exact", ...none }));
  return [...marks, ...rows.map((r): Row => ({
    day: String(r.day).slice(0, 10), event: String(r.event), value: String(r.value), more: String(r.more),
    visits: Number(r.visits), valued: Number(r.valued), evented: Number(r.evented), uses: Number(r.uses), seconds: Number(r.seconds),
  }))];
}
const daysOf = (from: string, to: string): string[] => Array.from({ length: Math.max(0, Math.round((timeOf(to) - timeOf(from)) / DAY) + 1) }, (_, i) => dayOf(timeOf(from) + i * DAY));

const COLUMNS = ["day", "event", "value", "more", "visits", "valued", "evented", "uses", "seconds"];
const FROM_JSON = `SELECT ${COLUMNS.map((c) => `json_extract(value, '$.${c}') AS ${c}`).join(", ")} FROM json_each(?1)`;

/** Adds up the finished days that nobody has added up yet: there is no timer that could do it. */
async function fill(a: Asked, db: Database): Promise<void> {
  await db.prepare(`CREATE TABLE IF NOT EXISTS usage_days (day TEXT NOT NULL, event TEXT NOT NULL, value TEXT NOT NULL, more TEXT NOT NULL, visits INTEGER NOT NULL, valued INTEGER NOT NULL,
    evented INTEGER NOT NULL, uses INTEGER NOT NULL, seconds INTEGER NOT NULL, PRIMARY KEY (day, event, value, more)) WITHOUT ROWID`).run();
  const first = dayOf(a.now - 89 * DAY), last = dayOf(a.now - DAY);
  const { results } = await db.prepare("SELECT DISTINCT day FROM usage_days WHERE day >= ? AND event = 'day'").bind(first).all<{ day: string }>();
  const there = new Set(results.map((r) => r.day)), missing = daysOf(first, last).filter((d) => !there.has(d));
  const budget = { left: 20 };
  while (missing.length && budget.left > 0) {
    let n = 1;
    while (missing[n] && timeOf(missing[n]!) - timeOf(missing[n - 1]!) === DAY) n++;
    const run = missing.splice(0, n), rows = await daysFrom(a, run[0]!, run.at(-1)!, budget);
    await db.prepare(`INSERT OR IGNORE INTO usage_days (${COLUMNS.join(", ")}) ${FROM_JSON}`).bind(JSON.stringify(rows)).run();
  }
}

/** Fewer than this many visits are not told apart by country or language. */
const FEW = 5;
type Pair = [string, number];
const joined = (list: Pair[]): Pair[] => {
  const few = list.filter(([k, n]) => n < FEW && k !== "other").reduce((s, [, n]) => s + n, 0) + (list.find(([k]) => k === "other")?.[1] ?? 0);
  return [...list.filter(([k, n]) => n >= FEW && k !== "other"), ...(few ? [["other", few] as Pair] : [])];
};

/** Not features: they say something about the visit, or are told elsewhere in the report. */
const APART = new Set<string>(["visit", "set", "library", "first", "error"]);
const MOST_FEATURES = 60;

function daysAsked(v: unknown): number {
  const n = v === null || v === undefined || v === "" ? 7 : Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 90) throw new Fail(400, "bad", "days is a whole number from 1 to 90.");
  return n;
}

export async function report(a: Asked, asked: unknown, today = false): Promise<Raw> {
  const days = daysAsked(asked), db = a.env.DB!;
  await fill(a, db);
  const to = dayOf(a.now - (today ? 0 : DAY)), from = dayOf(timeOf(to) - (days - 1) * DAY), before = dayOf(timeOf(from) - days * DAY);
  const extra = JSON.stringify(today ? await daysFrom(a, to, to, { left: 1 }) : []);
  const all = `WITH d AS (SELECT ${COLUMNS.join(", ")} FROM usage_days WHERE day BETWEEN ?2 AND ?4 UNION ALL ${FROM_JSON})`;
  const ask4 = (sql: string) => db.prepare(`${all} ${sql}`).bind(extra, before, from, to);
  const [sums, byDay, marks] = await db.batch([
    ask4(`SELECT event, value, more, SUM(CASE WHEN day >= ?3 THEN visits ELSE 0 END) AS visits, SUM(CASE WHEN day >= ?3 THEN uses ELSE 0 END) AS uses, SUM(CASE WHEN day >= ?3 THEN seconds ELSE 0 END) AS seconds,
      SUM(CASE WHEN day < ?3 THEN visits ELSE 0 END) AS before, SUM(CASE WHEN day >= ?3 THEN evented ELSE 0 END) AS evented, SUM(CASE WHEN day < ?3 THEN evented ELSE 0 END) AS eventedBefore,
      SUM(CASE WHEN day >= ?3 THEN valued ELSE 0 END) AS valued, SUM(CASE WHEN day < ?3 THEN valued ELSE 0 END) AS valuedBefore, MIN(CASE WHEN day >= ?3 THEN day END) AS first FROM d WHERE event != 'day' GROUP BY event, value, more`),
    ask4(`SELECT day, SUM(CASE WHEN event = 'visit' THEN evented ELSE 0 END) AS visits, SUM(CASE WHEN event = 'first' AND value = 'edit' THEN valued ELSE 0 END) AS edited,
      SUM(CASE WHEN event = 'first' AND value = 'finish' THEN valued ELSE 0 END) AS finished FROM d WHERE day >= ?3 GROUP BY day ORDER BY day`),
    ask4("SELECT day, value FROM d WHERE event = 'day' ORDER BY day"),
  ]) as unknown as { results: Raw[] }[];
  type Sum = { event: string; value: string; more: string; visits: number; uses: number; seconds: number; before: number; evented: number; eventedBefore: number; valued: number; valuedBefore: number; first: string | null };
  const rows = sums!.results as unknown as Sum[];
  const total = (test: (r: Sum) => boolean, now: "evented" | "valued", was: "eventedBefore" | "valuedBefore") => {
    const mine = rows.filter(test);
    return { now: mine.reduce((s, r) => s + r[now], 0), before: mine.reduce((s, r) => s + r[was], 0) };
  };
  const pairs = (event: string, key: "value" | "more" = "value", value?: string): Pair[] =>
    rows.filter((r) => r.event === event && r.visits > 0 && (value === undefined || r.value === value)).map((r): Pair => [r[key], r.visits]).sort((x, y) => y[1] - x[1]);
  const last = Object.fromEntries(pairs("about-last"));
  const known = Object.entries(last).reduce((s, [k, n]) => s + (k === "unknown" ? 0 : n), 0);
  const features = rows.filter((r) => !APART.has(r.event) && !r.event.startsWith("about-") && r.visits > 0).sort((x, y) => y.visits - x.visits || y.uses - x.uses);
  const used = new Set(rows.filter((r) => r.uses > 0).map((r) => `${r.event}/${r.value}`));
  const have = new Set(marks!.results.map((r) => r.day)), sampled = marks!.results.some((r) => r.value === "sampled");
  const wanted = daysOf(from, to), complete = wanted.every((d) => have.has(d));
  const began = await db.prepare("SELECT MIN(day) AS day FROM usage_days WHERE event = 'visit'").first<{ day: string | null }>();
  const notes = [
    ...(complete ? [] : ["Some days couldn't be added up yet. Asking again adds more."]),
    ...(sampled ? ["Counts are estimates: Cloudflare sampled this period."] : []),
    ...(features.length > MOST_FEATURES ? [`${features.length - MOST_FEATURES} features with fewer visits were left out.`] : []),
    ...(!began?.day ? ["No finished day with visits yet."] : began.day > before ? [`Counting began on ${began.day}: the days before it are empty, not quiet.`] : []),
    ...(today ? ["The last day isn't over."] : []),
  ];
  return {
    from, to, complete,
    visits: total((r) => r.event === "visit", "evented", "eventedBefore"), pages: pairs("visit"),
    edited: total((r) => r.event === "first" && r.value === "edit", "valued", "valuedBefore"),
    finished: total((r) => r.event === "first" && r.value === "finish", "valued", "valuedBefore"),
    returning: { known, ...Object.fromEntries(ABOUT.last.filter((k) => k !== "unknown").map((k) => [k, last[k] ?? 0])) },
    days: byDay!.results,
    features: features.slice(0, MOST_FEATURES).map((r) => ({ event: r.event, value: r.value, ...(r.more ? { more: r.more } : {}), visits: r.visits, uses: r.uses, ...(r.seconds ? { seconds: r.seconds } : {}), before: r.before })),
    unused: (Object.keys(CATALOG) as Event[]).filter((e) => !APART.has(e) && e !== "cloud").flatMap((e) => CATALOG[e].value.map((v) => `${e}/${v}`)).filter((k) => !used.has(k)),
    about: Object.fromEntries((["from", "country", "browser", "system", "width", "language", "since"] as const).map((f) => [f, f === "country" || f === "language" ? joined(pairs(`about-${f}`)).slice(0, 25) : pairs(`about-${f}`)])),
    sets: Object.fromEntries(CATALOG.set.value.map((v) => [v, pairs("set", "more", v)])), library: Object.fromEntries(CATALOG.library.value.map((v) => [v, pairs("library", "more", v)])),
    until: Object.fromEntries(CATALOG.first.value.map((v) => [v, pairs("first", "more", v)])),
    versions: rows.filter((r) => r.event === "about-version" && r.visits > 0).sort((x, y) => (x.first! < y.first! ? 1 : -1)).slice(0, 12).map((r) => ({ version: r.value, first: r.first, visits: r.visits })),
    errors: rows.filter((r) => r.event === "error" && r.visits + r.before > 0).map((r) => ({ where: r.value, visits: r.visits, before: r.before })),
    notes,
  };
}

/** One counter by day, for the admin page. */
export async function daysWith(a: Asked, q: URLSearchParams): Promise<Raw> {
  const days = daysAsked(q.get("days"));
  const { results } = await a.env.DB!.prepare("SELECT day, visits, uses FROM usage_days WHERE event = ? AND value = ? AND more = ? AND day >= ? ORDER BY day")
    .bind(q.get("event") ?? "", q.get("value") ?? "", q.get("more") ?? "", dayOf(a.now - days * DAY)).all();
  return { days: results };
}

const FIELDS = ["day", "event", "value", "more", ...DETAILS] as const;
type Field = (typeof FIELDS)[number];
const column = (f: Field): string => (f === "day" ? "toStartOfInterval(timestamp, INTERVAL '1' DAY)" : `blob${FIELDS.indexOf(f)}`);

/** A narrower question: visits by one or two fields, for all visits or for those with an event. Only words of the catalog get into the SQL. */
async function query(a: Asked, q: Raw): Promise<Raw> {
  const by = String(q.by ?? "").split(",").filter(Boolean) as Field[], days = daysAsked(q.days);
  if (!by.length || by.length > 2 || new Set(by).size !== by.length || !by.every((f) => FIELDS.includes(f))) throw new Fail(400, "bad", `by is one or two of: ${FIELDS.join(", ")}.`);
  const event = q.event === undefined || q.event === "" ? null : String(q.event), value = q.value === undefined || q.value === "" ? null : String(q.value);
  if (event !== null && !Object.hasOwn(CATALOG, event)) throw new Fail(400, "bad", `event is one of: ${Object.keys(CATALOG).join(", ")}.`);
  const values: readonly string[] = event === null ? [] : CATALOG[event as Event].value;
  if (value !== null && !values.includes(value)) throw new Fail(400, "bad", event === null ? "value needs an event." : `value is one of: ${values.join(", ")}.`);
  // a visit counts once in each group: see NUMBERS
  const counted = by.includes("more") ? "visits" : value !== null || by.includes("value") ? "valued" : "evented";
  const all = event === null && !by.some((f) => f === "event" || f === "value" || f === "more");
  const to = dayOf(a.now - DAY), from = dayOf(timeOf(to) - (days - 1) * DAY);
  const rows = await ask(a, `SELECT ${by.map((f, i) => `${column(f)} AS by${i}`).join(", ")}, ${NUMBERS} FROM usage WHERE ${between(from, to)}${all ? " AND blob1 = 'visit'" : event === null ? " AND blob4 != ''" : ` AND blob1 = '${event}'`}${
    value === null ? "" : ` AND blob2 = '${value}'`} GROUP BY ${by.map((_, i) => `by${i}`).join(", ")} ORDER BY ${counted} DESC LIMIT 1000`);
  // small groups could be single people
  const small = by.some((f) => (DETAILS as string[]).includes(f) && f !== "page" && f !== "version"), few = { visits: 0, uses: 0 };
  const out: Raw[] = [];
  for (const r of rows) {
    const keys = by.map((f, i) => (f === "day" ? String(r[`by${i}`]).slice(0, 10) : String(r[`by${i}`]))), visits = Number(r[counted]), uses = Number(r.uses);
    if (keys.some((k, i) => by[i] === "event" && k.startsWith("about-"))) continue;
    if (small && visits < FEW) {
      few.visits += visits;
      few.uses += uses;
    } else if (out.length < 150) out.push({ ...Object.fromEntries(by.map((f, i) => [f, keys[i]])), visits, uses });
  }
  return { from, to, by, ...(event ? { event } : {}), ...(value ? { value } : {}), rows: out, ...(few.uses ? { other: few } : {}), ...(rows.some((r) => Number(r.sampled) > 1) ? { notes: ["Counts are estimates: Cloudflare sampled this period."] } : {}) };
}

// --- the connector for Claude ------------------------------------------------------------------------

const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];
const READS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const TOOLS = [
  {
    name: "usage_report", title: "Usage report", annotations: { title: "Usage report", ...READS },
    description: "How the Dominion Card Generator was used in the last finished days (UTC), beside the same number of days before: visits, visits with an edit and with a finished card, returning visits, features by visits and uses, unused features, where visits come from, sizes of sets, versions and errors. Visits are page loads, not people.",
    inputSchema: { type: "object", properties: { days: { type: "integer", minimum: 1, maximum: 90, default: 7, description: "How many days" }, today: { type: "boolean", default: false, description: "Also count today, which isn't over" } }, additionalProperties: false },
  },
  {
    name: "usage_query", title: "Usage query", annotations: { title: "Usage query", ...READS },
    description: "A narrower question about the use of the Dominion Card Generator: visits and uses by one or two fields, for all visits or for those with an event. Example: by country, event export, 30 days.",
    inputSchema: {
      type: "object", required: ["by"], additionalProperties: false,
      properties: {
        by: { type: "array", minItems: 1, maxItems: 2, items: { type: "string", enum: FIELDS } }, event: { type: "string", enum: Object.keys(CATALOG) },
        value: { type: "string", description: "A value of the event, as in the report" }, days: { type: "integer", minimum: 1, maximum: 90, default: 7 },
      },
    },
  },
];

/** A remote MCP server (Streamable HTTP, without sessions): one JSON-RPC message in, one out. */
async function connector(a: Asked): Promise<Response> {
  const wrong = (id: unknown, code: number, message: string, status = 200) => json({ jsonrpc: "2.0", id, error: { code, message } }, status);
  let m: unknown;
  try {
    const text = await a.request.text();
    m = text.length <= 20_000 ? JSON.parse(text) : null;
  } catch {
    return wrong(null, -32700, "That isn't JSON.", 400);
  }
  if (!isRaw(m) || typeof m.method !== "string") return isRaw(m) && ("result" in m || "error" in m) ? new Response(null, { status: 202 }) : wrong(null, -32600, "That isn't a request.", 400);
  if (m.id === undefined) return new Response(null, { status: 202 }); // a notification
  const { id, method } = m, params = isRaw(m.params) ? m.params : {}, right = (result: unknown) => json({ jsonrpc: "2.0", id, result });
  if (method === "initialize") {
    return right({ protocolVersion: VERSIONS.find((v) => v === params.protocolVersion) ?? VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: "dominion-card-generator-usage", title: "Card generator usage", version: "1.0.0" } });
  }
  if (method === "ping") return right({});
  if (method === "tools/list") return right({ tools: TOOLS });
  if (method !== "tools/call") return wrong(id, -32601, "There is no such method.");
  const args = isRaw(params.arguments) ? params.arguments : {};
  if (params.name !== "usage_report" && params.name !== "usage_query") return wrong(id, -32602, "There is no such tool.");
  try {
    const answer = params.name === "usage_report" ? await report(a, args.days, args.today === true) : await query(a, { ...args, by: Array.isArray(args.by) ? args.by.join(",") : args.by });
    return right({ content: [{ type: "text", text: JSON.stringify(answer) }] });
  } catch (e) {
    if (!(e instanceof Fail)) console.error(e);
    return right({ content: [{ type: "text", text: e instanceof Fail ? e.message : "The report couldn't be made." }], isError: true });
  }
}
