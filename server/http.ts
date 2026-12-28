import type { Bucket, Database, Env } from "./db";

/** An answer that isn't what was asked for. `code` is for the app, `message` for the user. */
export class Fail extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly more: Record<string, unknown> = {}) {
    super(message);
  }
}

export interface User {
  id: string;
  name: string;
  email: string | null;
  google: string | null;
  pass: string | null;
  salt: string | null;
  recovery: string | null;
  /** Wants emails about sharing; null when never asked. */
  notify: number | null;
  role: string;
  status: string;
  quota: number | null;
  created: number;
  tidied: number;
}

export interface Context {
  request: Request;
  url: URL;
  env: Env;
  db: Database;
  pictures: Bucket;
  secret: string;
  now: number;
  /** Headers for the answer: cookies. */
  headers: Headers;
  user: User | null;
  /** The database's name for this session. */
  token: string | null;
  fetch: typeof fetch;
  /** Goes on after the answer. */
  later(p: Promise<unknown>): void;
}

export const json = (value: unknown, status = 200): Response => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });

export function me(c: Context): User {
  if (!c.user) throw new Fail(401, "login", "Log in first.");
  return c.user;
}

export type Raw = Record<string, unknown>;
export const isRaw = (v: unknown): v is Raw => !!v && typeof v === "object" && !Array.isArray(v);

export async function body(c: Context, max: number): Promise<Raw> {
  const text = Number(c.request.headers.get("content-length") ?? 0) > max ? null : await c.request.text();
  if (text === null || text.length > max) throw new Fail(413, "large", "That is too much for one request.");
  try {
    const v = JSON.parse(text) as unknown;
    if (isRaw(v)) return v;
  } catch {
    /* below */
  }
  throw new Fail(400, "bad", "That request can't be read.");
}

const encoder = new TextEncoder();
const hex = (b: ArrayBuffer): string => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
export const sha256 = async (s: string | ArrayBuffer): Promise<string> => hex(await crypto.subtle.digest("SHA-256", typeof s === "string" ? encoder.encode(s) : s));
export async function sign(c: Pick<Context, "secret">, what: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(c.secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, encoder.encode(what)));
}
export const random = (bytes = 32): string => hex(crypto.getRandomValues(new Uint8Array(bytes)).buffer);
/** Compares without telling by the time it takes how much is right. */
export function same(a: string, b: string): boolean {
  let d = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i % (b.length || 1));
  return d === 0;
}

export const cookie = (c: Context, name: string): string | null => c.request.headers.get("cookie")?.split(/;\s*/).find((x) => x.startsWith(`${name}=`))?.slice(name.length + 1) ?? null;
export const setCookie = (c: Context, name: string, value: string, seconds: number): void =>
  c.headers.append("set-cookie", `${name}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Lax`);

export async function log(c: Context, what: string, detail = "", user: string | null = c.user?.id ?? null): Promise<void> {
  await c.db.prepare("INSERT INTO events (time, user, what, detail) VALUES (?, ?, ?, ?)").bind(c.now, user, what, detail).run();
}
