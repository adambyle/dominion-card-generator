// Stand-ins for D1 and R2, for the tests: SQLite in memory, and a map. And a browser: a client that keeps its cookies.

import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { Bucket, Database, Env, Result, Statement } from "./db";
import { handle } from "./index";
import { RoomOfSet, type RoomSocket } from "./room";

type Value = string | number | null;

export function memoryDatabase(): Database & { sql: DatabaseSync } {
  const sql = new DatabaseSync(":memory:");
  interface Own extends Statement {
    go(): Result<never>;
  }
  const statement = (text: string, values: Value[] = []): Own => {
    const go = (): Result<never> => {
      const s = sql.prepare(text), reads = /^\s*(SELECT|WITH)\b|RETURNING/i.test(text);
      const results = reads ? (s.all(...values).map((r) => ({ ...r })) as never[]) : [];
      return { results, meta: { changes: reads ? results.length : Number(s.run(...values).changes), size_after: 4096 } };
    };
    return {
      go, bind: (...v) => statement(text, v as Value[]),
      first: async <T>() => (go().results[0] as T | undefined) ?? null, all: async <T>() => go() as unknown as Result<T>, run: async () => go(),
    };
  };
  return {
    sql,
    prepare: (text) => statement(text),
    batch: async (list) => {
      sql.exec("BEGIN");
      try {
        const r = list.map((s) => (s as Own).go());
        sql.exec("COMMIT");
        return r;
      } catch (e) {
        sql.exec("ROLLBACK");
        throw e;
      }
    },
  };
}

export function memoryBucket(): Bucket & { files: Map<string, ArrayBuffer> } {
  const files = new Map<string, ArrayBuffer>();
  return {
    files,
    put: async (key, body, options) => {
      if (options?.sha256 && createHash("sha256").update(new Uint8Array(body)).digest("hex") !== options.sha256) throw new Error("wrong sum");
      files.set(key, body);
    },
    get: async (key) => (files.has(key) ? { body: new Response(files.get(key)).body } : null),
    delete: async (keys) => [keys].flat().forEach((k) => files.delete(k)),
    list: async ({ prefix }) => ({ objects: [...files.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false }),
  };
}

/** A connection as the browser sees it. Messages arrive in order, a moment later. */
export interface TestSocket {
  onmessage: ((e: { data: string }) => void) | null;
  onclose: ((e: { code: number }) => void) | null;
  onopen: (() => void) | null;
  send(data: string): void;
  close(): void;
}

/** Stands in for the Worker with the rooms. */
export function memoryRooms(env: () => Env, now: () => number) {
  interface Own {
    room: RoomOfSet;
    sockets: Set<RoomSocket>;
    storage: DatabaseSync;
    alarm: number | null;
    fetch: RoomOfSet["fetch"];
    /** Rings the alarm. */
    ring(): Promise<void>;
    /** Begins the room, or stops it and begins it again. */
    start(): void;
  }
  const rooms = new Map<string, Own>();
  const make = (): Own => {
    const sockets = new Set<RoomSocket>(), o = { sockets, storage: new DatabaseSync(":memory:"), alarm: null } as unknown as Own;
    /** What the room is in the middle of: how each ends if the room is stopped. */
    const busy = new Set<() => void>();
    const during = <T>(p: Promise<T>, stopped: (ok: (x: T) => void, no: (e: Error) => void) => void) => new Promise<T>((ok, no) => {
      const end = () => stopped(ok, no);
      busy.add(end);
      p.finally(() => busy.delete(end)).then(ok, no);
    });
    const state = {
      storage: {
        sql: { exec: (q: string, ...v: Value[]) => {
          const rows = o.storage.prepare(q).all(...v).map((r) => ({ ...r })) as Record<string, unknown>[];
          return { toArray: () => rows };
        } },
        transactionSync: <T>(f: () => T): T => {
          o.storage.exec("BEGIN");
          try {
            const r = f();
            o.storage.exec("COMMIT");
            return r;
          } catch (e) {
            o.storage.exec("ROLLBACK");
            throw e;
          }
        },
        getAlarm: async () => o.alarm, setAlarm: async (t: number) => void (o.alarm = t), deleteAlarm: async () => void (o.alarm = null),
        deleteAll: async () => {
          o.storage.close();
          o.storage = new DatabaseSync(":memory:");
        },
      },
      acceptWebSocket: (ws: RoomSocket) => void sockets.add(ws), getWebSockets: () => [...sockets], setWebSocketAutoResponse: () => {},
    };
    o.fetch = (r) => during(o.room.fetch(r), (_, no) => no(new Error("the room was stopped")));
    o.ring = () => {
      o.alarm = null;
      return during(o.room.alarm(), (ok) => { // rings again
        o.alarm = now();
        ok();
      });
    };
    o.start = () => {
      // As on Cloudflare: a room that was stopped does nothing more, whatever it waits for. If it was in the middle of something, all
      // connections break off and requests fail.
      const ends = [...busy];
      busy.clear();
      ends.forEach((end) => end());
      const alive = async <T>(p: Promise<T>): Promise<T> => {
        const x = await p.catch((e: unknown) => (o.room === room ? Promise.reject(e) : new Promise<T>(() => {})));
        return o.room === room ? x : new Promise<T>(() => {});
      };
      const asked = new WeakMap<Statement, Statement>(), ask = (s: Statement): Statement => {
        const own: Statement = { bind: (...v) => ask(s.bind(...v)), first: <T>() => alive(s.first<T>()), all: <T>() => alive(s.all<T>()), run: () => alive(s.run()) };
        asked.set(own, s);
        return own;
      };
      const all = env(), DB: Database = { prepare: (q) => ask(env().DB!.prepare(q)), batch: (list) => alive(env().DB!.batch(list.map((x) => asked.get(x)!))) };
      const room: RoomOfSet = o.room = new RoomOfSet(state, { ...all, DB }, { now, connect: () => {
        let open = true, note: unknown = null, inbox: Promise<unknown> = Promise.resolve();
        const close = (code: number) => {
          if (!open) return;
          open = false;
          sockets.delete(server);
          void o.room.left(server);
          setTimeout(() => browser.onclose?.({ code }));
        };
        const browser: TestSocket = { onmessage: null, onclose: null, onopen: null, close: () => close(1000), send: (data) => {
          if (!open) throw new Error("closed");
          inbox = inbox.then(() => new Promise((ok) => setTimeout(ok))).then(() => (open ? during(o.room.message(server, data), (ok) => ok()) : undefined));
        } };
        const server: RoomSocket = {
          send: (data) => {
            if (!open) throw new Error("closed");
            setTimeout(() => browser.onmessage?.({ data }));
          },
          close: (code = 1000) => close(code), serializeAttachment: (v) => (note = structuredClone(v)), deserializeAttachment: () => structuredClone(note),
        };
        setTimeout(() => browser.onopen?.());
        return { socket: server, answer: { status: 101, webSocket: browser } as unknown as Response };
      } });
      if (ends.length) for (const ws of [...sockets]) ws.close(1006);
    };
    o.start();
    return o;
  };
  return {
    rooms,
    binding: { idFromName: (n: string) => n, get: (id: unknown) => {
      const name = id as string, o = rooms.get(name) ?? rooms.set(name, make()).get(name)!;
      return { fetch: (url: string, init?: { headers?: Record<string, string>; body?: string }) => o.fetch({ url, headers: new Headers(init?.headers), text: async () => init?.body ?? "" }) };
    } },
    /** Rings all alarms that are set. */
    ring: async () => {
      for (const o of rooms.values()) if (o.alarm !== null) await o.ring();
    },
    /** Stops the rooms as Cloudflare may: what is only in memory is lost. */
    restart: () => rooms.forEach((o) => o.start()),
    /** Cuts all connections. */
    cut: () => rooms.forEach((o) => [...o.sockets].forEach((ws) => ws.close(1006))),
  };
}

export const SITE = "https://cards.test";

export interface TestServer {
  env: Env;
  db: ReturnType<typeof memoryDatabase>;
  files: Map<string, ArrayBuffer>;
  now: number;
  /** Sets that several may edit are edited live from then on. */
  live(): ReturnType<typeof memoryRooms>;
  /** Another browser. */
  browser(ip?: string): { fetch(path: string, init?: RequestInit): Promise<Response>; call<T = Record<string, unknown>>(method: string, path: string, body?: unknown): Promise<T & { status: number; code?: string }>; cookies: Map<string, string> };
}

export function testServer(outside: typeof fetch = async () => Response.json({ success: true })): TestServer {
  const db = memoryDatabase(), bucket = memoryBucket();
  const s: TestServer = {
    env: { DB: db, PICTURES: bucket, SECRET: "test", TURNSTILE_SECRET: "x", TURNSTILE_KEY: "x", GOOGLE_ID: "id", GOOGLE_SECRET: "x" }, db, files: bucket.files, now: Date.UTC(2026, 11, 25),
    live() {
      const rooms = memoryRooms(() => s.env, () => s.now);
      s.env = { ...s.env, ROOMS: rooms.binding };
      return rooms;
    },
    browser(ip = "1.2.3.4") {
      const cookies = new Map<string, string>();
      const send = async (path: string, init: RequestInit = {}): Promise<Response> => {
        const headers = new Headers(init.headers);
        headers.set("cookie", [...cookies].map(([k, v]) => `${k}=${v}`).join("; "));
        if (!headers.has("origin")) headers.set("origin", SITE);
        headers.set("cf-connecting-ip", ip);
        const waiting: Promise<unknown>[] = [];
        // not a real Request: those drop the cookie and origin headers
        const request = { method: init.method ?? "GET", url: SITE + path, headers, text: () => new Response(init.body).text(), arrayBuffer: () => new Response(init.body).arrayBuffer() } as Request;
        const r = await handle(request, s.env, { now: s.now, fetch: outside, later: (p) => waiting.push(p) });
        await Promise.all(waiting);
        if (r.status === 101) return r;
        for (const c of r.headers.getSetCookie()) {
          const [, k, v, age] = /^([^=]+)=([^;]*);.*Max-Age=(\d+)/.exec(c)!;
          if (age === "0") cookies.delete(k!);
          else cookies.set(k!, v!);
        }
        return r;
      };
      return {
        cookies, fetch: send,
        call: async <T>(method: string, path: string, body?: unknown) => {
          const r = await send(`/api/${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
          return { ...((await r.json()) as T), status: r.status };
        },
      };
    },
  };
  return s;
}

/** A browser with a new account. */
export async function testUser(s: TestServer, name: string, ip?: string) {
  const b = s.browser(ip), r = await b.call<{ recovery: string }>("POST", "signup", { name, key: keyOf(name), human: "yes" });
  if (r.status !== 200) throw new Error(JSON.stringify(r));
  return { ...b, recovery: r.recovery };
}
export const keyOf = (password: string): string => createHash("sha256").update(password).digest("hex");

/** Makes a database as it was before agents could change sets. */
export const BEFORE_KEPT = "DROP TABLE drafts; DROP TRIGGER kept_gone; DROP TABLE kept";
/** Makes a database as it was before agents. */
export const BEFORE_AGENTS = `${BEFORE_KEPT}; DROP TRIGGER agent_sets_trash; DROP TRIGGER agent_sets_gone; DROP TRIGGER agent_sets_bare; DROP TABLE agent_sets; DROP TABLE agents; DELETE FROM settings WHERE key = 'agents'`;
/** Makes a database as it was before people could be let edit a set. */
export const BEFORE_EDITORS = `${BEFORE_AGENTS}; ALTER TABLE grants DROP COLUMN edit; ALTER TABLE cards DROP COLUMN editor`;
/** Makes a database as it was before contributions. */
export const BEFORE_SUPPORT = `${BEFORE_EDITORS}; DROP TABLE support; DROP TABLE support_costs`;
/** Makes a database as it was before sets could be shared with people. */
export const BEFORE_GRANTS = `${BEFORE_SUPPORT}; DROP TRIGGER grants_trash; DROP TRIGGER grants_gone; DROP TRIGGER grants_bare; DROP TABLE grants; ALTER TABLE users DROP COLUMN notify`;
/** Connects an agent of a user without going through the pages. */
export function testAgent(s: TestServer, user: string, name = "Claude") {
  const id = createHash("sha256").update(name).digest("hex").slice(0, 32), key = `key-${name}`;
  s.db.sql.prepare("INSERT INTO agents (id, user, name, client, back, challenge, code, key, refresh, until, created, seen) SELECT ?, id, ?, 'x', 'x', 'x', id || name, ?, ?, ?, ?, ? FROM users WHERE name = ?").run(id, name, keyOf(key), keyOf(`${key} renew`), s.now + 1e12, s.now, s.now, user);
  /** What a tool answers, or why it failed; a picture is under `image`. */
  return async (tool: string, args: Record<string, unknown> = {}): Promise<Record<string, any>> => {
    const r = await s.browser().fetch("/mcp", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }) });
    const { result } = (await r.json()) as { result: { content: { text?: string; data?: string }[]; isError?: boolean } }, [first, image] = result.content;
    return result.isError ? { failed: first!.text } : { ...(JSON.parse(first!.text!) as object), ...(image ? { image } : {}) };
  };
}
