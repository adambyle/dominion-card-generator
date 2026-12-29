// Agents of a user, such as Claude, that reach sets through MCP (mcp.ts). The user connects one by OAuth 2.1, as the MCP specification
// (2026-07-28, "Authorization") has it: the agent sends them to our page (connect.html), they log in and allow it, and it gets a key
// that lasts an hour and one to renew it with. An agent only reaches the sets that the user gives to their agents in the Share window.

import { count } from "./accounts";
import { DAY, LIMITS } from "./db";
import { body, Fail, isRaw, json, log, me, random, same, sha256, sign, type Context, type Raw, type User } from "./http";
import { tellRoom } from "./rooms";
import { isOn } from "./sets";
import { whyNot } from "./shares";
import { takeFile } from "./uploads";

const HOUR = 3_600_000, MINUTE = 60_000;
export const AGENTS = {
  /** How long a code waits to be changed for keys. */
  code: 5 * MINUTE,
  /** How long a key works. */
  key: HOUR,
  /** How long the old key to renew with is still taken: the answer with the new one may have been lost. */
  again: 10 * MINUTE,
  /** Connections of one user, and new ones a day. */
  each: 20,
  perDay: 50,
};
const SCOPE = "sets";

export const mcpAddress = (c: Pick<Context, "url">) => `${c.url.origin}/mcp`;
const closed = () => new Fail(503, "closed", "Agents can’t be used right now.");

// --- what agents ask first ------------------------------------------------------------------------------

const resource = (c: Context) => json({ resource: mcpAddress(c), authorization_servers: [c.url.origin], scopes_supported: [SCOPE], bearer_methods_supported: ["header"], resource_name: "Dominion Generator" });
const server = (c: Context) => {
  const at = `${c.url.origin}/api/agents/`;
  return json({
    issuer: c.url.origin, authorization_endpoint: `${at}authorize`, token_endpoint: `${at}token`, registration_endpoint: `${at}register`, scopes_supported: [SCOPE],
    response_types_supported: ["code"], response_modes_supported: ["query"], grant_types_supported: ["authorization_code", "refresh_token"], token_endpoint_auth_methods_supported: ["none"],
    code_challenge_methods_supported: ["S256"], authorization_response_iss_parameter_supported: true, client_id_metadata_document_supported: true,
  });
};
/** What programs call, not our pages: without cookies and from anywhere. Null for all other addresses. */
export function forPrograms(method: string, path: string): ((c: Context) => Promise<Response> | Response) | null {
  if (method === "GET") {
    if (path === "/.well-known/oauth-protected-resource/mcp" || path === "/.well-known/oauth-protected-resource") return resource;
    if (path === "/.well-known/oauth-authorization-server") return server;
    // the page does the rest: whoever comes here is a person
    if (path === "/api/agents/authorize") return (c) => new Response(null, { status: 302, headers: { location: `/connect.html${c.url.search}` } });
  }
  if (method === "PUT" && path === "/api/agents/picture") return takeFile;
  if (method === "POST" && path === "/api/agents/token") return giveKeys;
  if (method === "POST" && path === "/api/agents/register") return register;
  return null;
}

// --- which agent it is ----------------------------------------------------------------------------------

interface Client {
  name: string;
  /** Where it may send the user back to. */
  back: string[];
}
const LOCAL = ["localhost", "127.0.0.1", "[::1]"];
const readUrl = (v: unknown): URL | null => {
  try {
    return typeof v === "string" && v.length <= 2000 ? new URL(v) : null;
  } catch {
    return null;
  }
};
const isLocal = (u: URL) => u.protocol === "http:" && LOCAL.includes(u.hostname);
/** Back to a site over https, or to a program on the user's own computer. */
const goodBack = (v: unknown): v is string => {
  const u = readUrl(v);
  return !!u && !u.hash && !u.username && !u.password && (u.protocol === "https:" || isLocal(u));
};
/** What a program calls itself. Marks that turn or hide text are taken out. */
const cleanName = (v: unknown): string => (typeof v === "string" ? v.replace(/[\p{C}\p{Z}]+/gu, " ").trim().slice(0, 60) : "");

function readClient(v: unknown): Client | null {
  if (!isRaw(v) || !Array.isArray(v.redirect_uris) || !v.redirect_uris.length || v.redirect_uris.length > 10 || !v.redirect_uris.every(goodBack)) return null;
  return { name: cleanName(v.client_name), back: v.redirect_uris };
}

const pack = (v: unknown) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(v)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unpack = (s: string): unknown => {
  try {
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (x) => x.charCodeAt(0))));
  } catch {
    return null;
  }
};

/** Programs without a document of their own on the web register here. Nothing is kept: what they said is in the id, signed. */
async function register(c: Context): Promise<Response> {
  const b = await body(c, 20_000).catch(() => null), client = readClient(b);
  if (!client) return refuse("invalid_redirect_uri", "redirect_uris: 1 to 10 addresses, each https or http://localhost.");
  const said = pack([client.name, ...client.back]);
  return json({ client_id: `${said}.${await sign(c, `agent:${said}`)}`, client_id_issued_at: Math.floor(c.now / 1000), client_name: client.name || "Agent", redirect_uris: client.back, grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" }, 201);
}

const MOST = 20_000;
/** Reads a small file, and no more of it than that. */
async function readSmall(r: Response): Promise<string | null> {
  const reader = r.body?.getReader(), decoder = new TextDecoder();
  if (!reader) return null;
  let text = "", size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    if ((size += value.length) > MOST) {
      void reader.cancel().catch(() => {});
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

/** Only a real site on the web: no bare numbers, names inside a network, other ports, or this site itself. */
export function webAddress(c: Pick<Context, "url">, address: string): URL | null {
  const u = readUrl(address);
  return u && u.protocol === "https:" && !u.username && !u.password && !u.port && u.hostname !== c.url.hostname && /^([a-z0-9-]+\.)+[a-z][a-z0-9-]*$/.test(u.hostname) && !/\.(local|internal|localhost|test)$/.test(u.hostname) ? u : null;
}

const unknown = () => new Fail(400, "client", "Agent not recognized. Start connecting again from the agent.");
/** An id is the address of a document about the agent ("Client ID Metadata Document"), or was given by `register`. */
async function clientOf(c: Context, id: string): Promise<Client> {
  if (!id.startsWith("https://")) {
    const [said = "", signature = ""] = id.split("."), v = unpack(said);
    if (!same(await sign(c, `agent:${said}`), signature) || !Array.isArray(v)) throw unknown();
    return { name: v[0] as string, back: v.slice(1) as string[] };
  }
  const u = webAddress(c, id);
  if (!u || u.href !== id || u.hash || u.pathname === "/") throw unknown();
  try {
    const r = await c.fetch(id, { headers: { accept: "application/json" }, redirect: "manual", signal: AbortSignal.timeout(5000) });
    const text = r.status === 200 ? await readSmall(r) : null, v = text === null ? null : (JSON.parse(text) as unknown);
    const client = readClient(v);
    if (client && (v as Raw).client_id === id) return client;
  } catch (e) {
    console.error(e);
  }
  throw unknown();
}

/** Programs on the user's computer take whichever port is free, so there the port doesn't count. */
function mayGoBack(client: Client, to: string): boolean {
  if (client.back.includes(to)) return true;
  const u = readUrl(to);
  if (!u || !isLocal(u) || !goodBack(to)) return false;
  return client.back.some((b) => {
    const x = new URL(b);
    return isLocal(x) && x.hostname === u.hostname && x.pathname === u.pathname && x.search === u.search;
  });
}

// --- the page where the user allows it ------------------------------------------------------------------

const text = (v: unknown): string => (typeof v === "string" ? v : "");
interface Asking {
  id: string;
  client: Client;
  to: URL;
  challenge: string;
  /** Where the browser goes next, with an answer for the agent. */
  back(answer: Record<string, string>): string;
  /** What the agent did wrong, in OAuth's words. */
  wrong: string | null;
}
/** What the agent asks for. Unless it is known and may be sent an answer, this fails, and nobody goes anywhere. */
async function readAsking(c: Context, q: Raw): Promise<Asking> {
  const id = text(q.client_id), client = await clientOf(c, id);
  if (!mayGoBack(client, text(q.redirect_uri))) throw unknown();
  const to = new URL(text(q.redirect_uri)), challenge = text(q.code_challenge), wanted = text(q.resource).replace(/\/$/, "");
  const wrong = q.response_type !== "code" ? "unsupported_response_type" : !/^[A-Za-z0-9_-]{43}$/.test(challenge) || q.code_challenge_method !== "S256" ? "invalid_request" : wanted && wanted !== mcpAddress(c) && wanted !== c.url.origin ? "invalid_target" : null;
  return { id, client, to, challenge, wrong, back: (answer) => {
    const u = new URL(to);
    for (const [k, v] of Object.entries({ ...answer, ...(text(q.state) ? { state: text(q.state) } : {}), iss: c.url.origin })) u.searchParams.set(k, v);
    return u.href;
  } };
}

/** For the page: who asks, and what the user should know. */
export async function askedFor(c: Context): Promise<Response> {
  if (!(await isOn(c, "agents"))) throw closed();
  const a = await readAsking(c, Object.fromEntries(c.url.searchParams));
  // a document on the web says for sure which site the agent belongs to; what a program calls itself, anybody can say
  const site = a.id.startsWith("https://") ? new URL(a.id).hostname : null;
  return json({ user: c.user?.name ?? null, google: !!c.env.GOOGLE_ID, name: a.client.name || "An agent", site, to: a.to.hostname, local: isLocal(a.to), wrong: a.wrong, no: a.back({ error: a.wrong ?? "access_denied" }) });
}

export async function allowAgent(c: Context): Promise<Response> {
  const u = me(c);
  if (!(await isOn(c, "agents"))) throw closed();
  const a = await readAsking(c, await body(c, 20_000));
  if (a.wrong) return json({ to: a.back({ error: a.wrong }) });
  if ((await count(c, `agents:${u.id}`, DAY)) > AGENTS.perDay) throw new Fail(429, "slow", "Daily limit for new agents reached. Try again tomorrow.");
  const code = random(), name = a.client.name || "Agent";
  await c.db.prepare("DELETE FROM agents WHERE user = ? AND (seen < ? OR (refresh IS NULL AND until < ?))").bind(u.id, c.now - LIMITS.sessionDays * DAY, c.now).run();
  const r = await c.db.prepare(`INSERT INTO agents (id, user, name, client, back, challenge, code, until, created, seen) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9 WHERE (SELECT COUNT(*) FROM agents WHERE user = ?2) < ?10`)
    .bind(random(8), u.id, name, a.id, a.to.href, a.challenge, await sha256(code), c.now + AGENTS.code, c.now, AGENTS.each).run();
  if (!r.meta.changes) throw new Fail(400, "many", `Up to ${AGENTS.each} agents can be connected. Disconnect one in your account first.`);
  return json({ to: a.back({ code }) });
}

// --- keys -----------------------------------------------------------------------------------------------

const refuse = (error: string, description: string, status = 400) => json({ error, error_description: description }, status);
const ended = () => refuse("invalid_grant", "This request has expired or was already used. Connect again.");

interface AgentRow {
  id: string;
  user: string;
  client: string;
  back: string;
  challenge: string;
  until: number;
  refresh: string | null;
  turned: number;
}

/** The keys that follow from a code or from the key to renew with. They are worked out from it, so asking twice gives the same. */
async function keysAfter(c: Context, secret: string) {
  const [key, renew] = await Promise.all([sign(c, `agent key:${secret}`), sign(c, `agent renew:${secret}`)]);
  return { key, renew, hashes: await Promise.all([sha256(key), sha256(renew)]) };
}
const handOver = (key: string, renew: string, left: number) => json({ access_token: key, token_type: "Bearer", expires_in: Math.max(1, Math.floor(left / 1000)), refresh_token: renew, scope: SCOPE });

async function giveKeys(c: Context): Promise<Response> {
  if (!(await isOn(c, "agents"))) return refuse("temporarily_unavailable", "Agents can't be used right now.", 503);
  const said = await c.request.text();
  if (said.length > 20_000 || !(c.request.headers.get("content-type") ?? "").startsWith("application/x-www-form-urlencoded")) return refuse("invalid_request", "Send a form.");
  const q = new URLSearchParams(said), get = (k: string) => q.get(k) ?? "", wanted = get("resource").replace(/\/$/, "");
  if (wanted && wanted !== mcpAddress(c) && wanted !== c.url.origin) return refuse("invalid_target", "There is no such resource here.");
  const find = (where: string, v: string) => c.db.prepare(`SELECT a.id, a.user, a.client, a.back, a.challenge, a.until, a.refresh, a.turned FROM agents a JOIN users u ON u.id = a.user AND u.status = 'active' WHERE ${where} = ? AND a.seen > ?`).bind(v, c.now - LIMITS.sessionDays * DAY).first<AgentRow>();
  const drop = (id: string) => c.db.prepare("DELETE FROM agents WHERE id = ?").bind(id).run();
  const kind = get("grant_type");

  if (kind === "authorization_code") {
    const code = get("code"), hash = await sha256(code), a = await find("a.code", hash);
    if (!a || a.client !== get("client_id")) return ended();
    if (a.refresh) {
      await drop(a.id); // somebody else had the code
      return ended();
    }
    const sum = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(get("code_verifier"))));
    const proof = btoa(String.fromCharCode(...sum)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    if (a.until < c.now || readUrl(get("redirect_uri"))?.href !== a.back || !same(proof, a.challenge)) return ended();
    const { key, renew, hashes } = await keysAfter(c, code);
    const r = await c.db.prepare("UPDATE agents SET key = ?, refresh = ?, until = ?, turned = ?, seen = ? WHERE id = ? AND refresh IS NULL").bind(...hashes, c.now + AGENTS.key, c.now, c.now, a.id).run();
    if (!r.meta.changes) return ended();
    await log(c, "connect agent", new URL(a.back).hostname, a.user);
    return handOver(key, renew, AGENTS.key);
  }

  if (kind === "refresh_token") {
    const old = get("refresh_token"), hash = await sha256(old), { key, renew, hashes } = await keysAfter(c, old);
    const a = await find("a.refresh", hash);
    if (a) {
      if (a.client !== get("client_id")) return ended();
      const r = await c.db.prepare("UPDATE agents SET key = ?, refresh = ?, before = ?, until = ?, turned = ?, seen = ? WHERE id = ? AND refresh = ?").bind(...hashes, hash, c.now + AGENTS.key, c.now, c.now, a.id, hash).run();
      if (r.meta.changes) return handOver(key, renew, AGENTS.key);
    }
    // it was renewed already. Soon after, the answer was lost, or the agent asked twice at once; later, two have the same key
    const was = await find("a.before", hash);
    if (!was || was.client !== get("client_id")) return ended();
    if (was.turned > c.now - AGENTS.again) return handOver(key, renew, was.until - c.now);
    await drop(was.id);
    return ended();
  }
  return refuse("unsupported_grant_type", "authorization_code or refresh_token.");
}

/** Who a request to the MCP server acts for. Without a good key, the answer says where to get one. */
export async function agentOf(c: Context): Promise<{ user: User; agent: { id: string; name: string } } | Response> {
  if (!(await isOn(c, "agents"))) return json({ code: "closed", message: closed().message }, 503);
  const key = /^Bearer +(\S+)$/i.exec(c.request.headers.get("authorization") ?? "")?.[1];
  const row = key && (await c.db.prepare("SELECT u.*, a.id AS agent, a.name AS agent_name, a.seen AS agent_seen FROM agents a JOIN users u ON u.id = a.user AND u.status = 'active' WHERE a.key = ? AND a.until > ?").bind(await sha256(key), c.now).first<User & { agent: string; agent_name: string; agent_seen: number }>());
  if (!row) return new Response(null, { status: 401, headers: { "www-authenticate": `Bearer ${key ? 'error="invalid_token", ' : ""}resource_metadata="${c.url.origin}/.well-known/oauth-protected-resource/mcp", scope="${SCOPE}"` } });
  const { agent, agent_name, agent_seen, ...user } = row;
  // the user is there too, in a way
  if (agent_seen < c.now - DAY) await c.db.batch([c.db.prepare("UPDATE agents SET seen = ? WHERE id = ?").bind(c.now, agent), c.db.prepare("UPDATE users SET seen = ? WHERE id = ?").bind(c.now, user.id)]);
  return { user, agent: { id: agent, name: agent_name } };
}

// --- in the account and Share windows --------------------------------------------------------------------

export async function agentsOf(c: Context, user: string): Promise<{ id: string; name: string; seen: number }[]> {
  return (await c.db.prepare("SELECT id, name, seen FROM agents WHERE user = ? AND refresh IS NOT NULL AND seen > ? ORDER BY seen DESC, created DESC").bind(user, c.now - LIMITS.sessionDays * DAY).all<{ id: string; name: string; seen: number }>()).results;
}
export async function endAgent(c: Context, id: string): Promise<Response> {
  await c.db.prepare("DELETE FROM agents WHERE id = ? AND user = ?").bind(id, me(c).id).run();
  return json({});
}

/** Whether the user's agents have a set, and which agents there are. */
export async function readAgentSet(c: Context, id: string): Promise<Response> {
  const u = me(c), given = await c.db.prepare("SELECT 1 FROM agent_sets WHERE owner = ? AND set_id = ?").bind(u.id, id).first();
  return json({ given: !!given, address: mcpAddress(c), agents: [...new Set((await agentsOf(c, u.id)).map((a) => a.name))] });
}
/** Gives a set to all of the user's agents. Only its owner can. */
export async function giveSet(c: Context, id: string): Promise<Response> {
  const u = me(c);
  if (!(await isOn(c, "agents"))) throw closed();
  await c.db.prepare("INSERT INTO agent_sets (owner, set_id, created) SELECT ?1, ?2, ?3 WHERE EXISTS (SELECT 1 FROM sets WHERE owner = ?1 AND id = ?2 AND deleted IS NULL AND json_extract(doc, '$.noPictures') IS NULL) ON CONFLICT DO NOTHING").bind(u.id, id, c.now).run();
  if (!(await c.db.prepare("SELECT 1 FROM agent_sets WHERE owner = ? AND set_id = ?").bind(u.id, id).first())) throw await whyNot(c, u.id, id);
  return readAgentSet(c, id);
}
export async function takeSetBack(c: Context, id: string): Promise<Response> {
  await c.db.prepare("DELETE FROM agent_sets WHERE owner = ? AND set_id = ?").bind(me(c).id, id).run();
  await tellRoom(c, me(c).id, id, "check"); // it may not be edited live any more
  return readAgentSet(c, id);
}
