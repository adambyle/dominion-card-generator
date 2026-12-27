// Stand-ins for D1 and R2, for the tests: SQLite in memory, and a map. And a browser: a client that keeps its cookies.

import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { Bucket, Database, Env, Result, Statement } from "./db";
import { handle } from "./index";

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

export const SITE = "https://cards.test";

export interface TestServer {
  env: Env;
  db: ReturnType<typeof memoryDatabase>;
  files: Map<string, ArrayBuffer>;
  now: number;
  /** Another browser. */
  browser(ip?: string): { fetch(path: string, init?: RequestInit): Promise<Response>; call<T = Record<string, unknown>>(method: string, path: string, body?: unknown): Promise<T & { status: number; code?: string }>; cookies: Map<string, string> };
}

export function testServer(outside: typeof fetch = async () => Response.json({ success: true })): TestServer {
  const db = memoryDatabase(), bucket = memoryBucket();
  const s: TestServer = {
    env: { DB: db, PICTURES: bucket, SECRET: "test", TURNSTILE_SECRET: "x", TURNSTILE_KEY: "x", GOOGLE_ID: "id", GOOGLE_SECRET: "x" }, db, files: bucket.files, now: Date.UTC(2026, 11, 25),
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

/** Makes a database as it was before people could be let edit a set. */
export const BEFORE_EDITORS = "ALTER TABLE grants DROP COLUMN edit; ALTER TABLE cards DROP COLUMN editor";
/** Makes a database as it was before contributions. */
export const BEFORE_SUPPORT = `${BEFORE_EDITORS}; DROP TABLE support; DROP TABLE support_costs`;
/** Makes a database as it was before sets could be shared with people. */
export const BEFORE_GRANTS = `${BEFORE_SUPPORT}; DROP TRIGGER grants_trash; DROP TRIGGER grants_gone; DROP TRIGGER grants_bare; DROP TABLE grants; ALTER TABLE users DROP COLUMN notify`;
