import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { newDoc } from "../src/editor/model";
import { readText } from "../src/library/cardtext";
import { AGENTS } from "./agents";
import { DAY, LIMITS, prepareTables } from "./db";
import { AGENT_LIMITS } from "./mcp";
import { BEFORE_AGENTS, keyOf, SITE, testServer, testUser, type TestServer } from "./testing";

type User = Pick<Awaited<ReturnType<typeof testUser>>, "fetch" | "call">;
interface Keys {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  error?: string;
}
const CLAUDE = "https://claude.ai/oauth/mcp-oauth-client-metadata", BACK = "https://claude.ai/api/mcp/auth_callback";
const CODE = "https://claude.ai/oauth/claude-code-client-metadata";
const DOCS: Record<string, unknown> = {
  [CLAUDE]: { client_id: CLAUDE, client_name: "Claude", redirect_uris: [BACK], token_endpoint_auth_method: "none" },
  [CODE]: { client_id: CODE, client_name: "Claude Code", redirect_uris: ["http://localhost/callback", "http://127.0.0.1/callback"] },
  "https://evil.example/a.json": { client_id: CLAUDE, client_name: "Claude", redirect_uris: ["https://evil.example/back"] },
  "https://script.example/a.json": { client_id: "https://script.example/a.json", client_name: "X", redirect_uris: ["javascript:alert(1)"] },
};
const VERIFIER = "v".repeat(50), CHALLENGE = createHash("sha256").update(VERIFIER).digest("base64url");
const request = (more = {}) => ({ response_type: "code", client_id: CLAUDE, redirect_uri: BACK, code_challenge: CHALLENGE, code_challenge_method: "S256", state: "s1", resource: `${SITE}/mcp`, scope: "sets", ...more });

async function start() {
  const asked: string[] = [];
  const s = testServer(async (url) => {
    asked.push(String(url));
    return DOCS[String(url)] ? Response.json(DOCS[String(url)]) : String(url).includes("turnstile") ? Response.json({ success: true }) : String(url).startsWith("https://large") ? new Response("x".repeat(50_000)) : new Response(null, { status: 302, headers: { location: CLAUDE } });
  });
  const ada = await testUser(s, "Ada", "1.1.1.1"), bob = await testUser(s, "Bob", "2.2.2.2");
  const doc = { ...newDoc(), title: readText("Pixie"), types: readText("Action"), art: { id: "a".repeat(64), zoom: 1.5 } };
  const save = (u: User, set: string) => u.call("POST", `sets/${set}`, { create: true, set: { base: 1e9, doc: { name: `The ${set}`, created: 1, order: ["b", "a"] } }, cards: ["a", "b"].map((id) => ({ id, base: 1e9, doc: { doc, created: 1, modified: 1, link: "l1" } })) });
  await save(ada, "one");
  await save(ada, "two");
  return { s, ada, bob, save, asked };
}
const ask = (u: User, more = {}) => u.call<{ name: string; site: string | null; to: string; local: boolean; user: string | null; wrong: string | null; no: string; message?: string }>("GET", `agents/ask?${new URLSearchParams(request(more) as Record<string, string>)}`);
const token = async (s: TestServer, form: Record<string, string>): Promise<Keys & { status: number }> => {
  const r = await s.browser().fetch("/api/agents/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", origin: "" }, body: new URLSearchParams(form).toString() });
  return { ...((await r.json()) as Keys), status: r.status };
};
const allow = async (u: User, more = {}) => new URL((await u.call<{ to: string }>("POST", "agents/allow", request(more))).to);
const exchange = (code: string, more = {}) => ({ grant_type: "authorization_code", code, client_id: CLAUDE, redirect_uri: BACK, code_verifier: VERIFIER, resource: `${SITE}/mcp`, ...more });
const renew = (s: TestServer, refresh_token: string, more = {}) => token(s, { grant_type: "refresh_token", refresh_token, client_id: CLAUDE, ...more });
const connect = async (s: TestServer, u: User) => token(s, exchange((await allow(u)).searchParams.get("code")!));

const send = (s: TestServer, key: string, m: unknown, headers = {}) => s.browser().fetch("/mcp", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}`, ...headers }, body: JSON.stringify(m) });
interface Answer {
  result: { content: { text: string }[]; isError?: boolean };
}
const use = async (s: TestServer, key: string, name: string, args = {}) => {
  const { result } = (await (await send(s, key, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } })).json()) as Answer;
  return result.isError ? { failed: result.content[0]!.text } : (JSON.parse(result.content[0]!.text) as Record<string, any>);
};

describe("connecting an agent", () => {
  it("goes from a refusal to a key, as the specification says", async () => {
    const { s, ada } = await start(), web = s.browser();
    const no = await web.fetch("/mcp", { method: "POST", body: "{}" });
    expect(no.status).toBe(401);
    const at = /resource_metadata="([^"]+)"/.exec(no.headers.get("www-authenticate")!)![1]!;
    const about = (await (await web.fetch(new URL(at).pathname)).json()) as { resource: string; authorization_servers: string[] };
    expect(about).toMatchObject({ resource: `${SITE}/mcp`, authorization_servers: [SITE] });
    const oauth = (await (await web.fetch("/.well-known/oauth-authorization-server")).json()) as Record<string, string>;
    expect(oauth).toMatchObject({ issuer: SITE, code_challenge_methods_supported: ["S256"], client_id_metadata_document_supported: true });
    const page = await web.fetch(`${new URL(oauth.authorization_endpoint!).pathname}?${new URLSearchParams(request())}`);
    expect(page.headers.get("location")).toMatch(/^\/connect\.html\?response_type=code&/);

    expect(await ask(web)).toMatchObject({ user: null, name: "Claude" });
    expect(await ask(ada)).toMatchObject({ user: "Ada", name: "Claude", site: "claude.ai", to: "claude.ai", local: false, wrong: null });
    const to = await allow(ada);
    expect([to.origin + to.pathname, to.searchParams.get("state"), to.searchParams.get("iss")]).toEqual([BACK, "s1", SITE]);
    const keys = await token(s, exchange(to.searchParams.get("code")!));
    expect(keys).toMatchObject({ status: 200, token_type: "Bearer", expires_in: 3600 });
    expect(await use(s, keys.access_token, "list_sets")).toEqual({ sets: [] });
    // nothing that opens anything is kept as it is
    const kept = JSON.stringify(s.db.sql.prepare("SELECT * FROM agents").all());
    for (const secret of [keys.access_token, keys.refresh_token, to.searchParams.get("code")!]) expect(kept).not.toContain(secret);
  });

  it("needs the user, on our own page", async () => {
    const { s, ada } = await start();
    expect((await s.browser().call("POST", "agents/allow", request())).code).toBe("login");
    expect((await ada.fetch("/api/agents/allow", { method: "POST", headers: { origin: "https://evil.example", "content-type": "application/json" }, body: JSON.stringify(request()) })).status).toBe(403);
    expect(new URL((await ask(ada)).no).searchParams.get("error")).toBe("access_denied");
  });

  it("never sends anybody to an address that the agent hasn't named", async () => {
    const { ada, asked } = await start();
    for (const more of [
      { redirect_uri: "https://evil.example/back" }, { redirect_uri: `${BACK}/x` }, { redirect_uri: "http://localhost/callback" }, { client_id: "made-up" }, { client_id: "https://script.example/a.json", redirect_uri: "javascript:alert(1)" },
      { client_id: "https://evil.example/a.json", redirect_uri: "https://evil.example/back" }, // says that it is Claude
      { client_id: "https://moved.example/a.json" }, { client_id: "https://large.example/a.json" },
    ]) {
      expect(await ask(ada, more), JSON.stringify(more)).toMatchObject({ status: 400, code: "client" });
      expect((await ada.call("POST", "agents/allow", request(more))).status).toBe(400);
    }
    asked.length = 0;
    for (const client_id of ["https://127.0.0.1/a", "https://localhost/a", "https://10.0.0.1/a", "https://[::1]/a", "https://a.internal/a", "https://a.example:8080/a", "https://a.example/", "https://u:p@a.example/a", `${SITE}/a`]) expect((await ask(ada, { client_id })).status).toBe(400);
    expect(asked).toEqual([]);
  });

  it("tells the agent what it did wrong", async () => {
    const { ada } = await start();
    for (const [more, wrong] of [[{ response_type: "token" }, "unsupported_response_type"], [{ code_challenge: "" }, "invalid_request"], [{ code_challenge_method: "plain" }, "invalid_request"], [{ resource: "https://other.example/mcp" }, "invalid_target"]] as const) {
      expect((await ask(ada, more)).wrong).toBe(wrong);
      const to = await allow(ada, more);
      expect([to.searchParams.get("error"), to.searchParams.get("code")]).toEqual([wrong, null]);
    }
  });

  it("works for programs on the user's computer, on any port", async () => {
    const { s, ada } = await start(), more = { client_id: CODE, redirect_uri: "http://localhost:51234/callback" };
    expect(await ask(ada, more)).toMatchObject({ name: "Claude Code", local: true, to: "localhost" });
    expect((await ask(ada, { ...more, redirect_uri: "http://localhost:51234/other" })).status).toBe(400);
    const code = (await allow(ada, more)).searchParams.get("code")!;
    expect((await token(s, exchange(code, more))).status).toBe(200);
  });

  it("works for programs that register, without keeping anything", async () => {
    const { s, ada } = await start(), web = s.browser();
    const register = (b: unknown) => web.call<{ client_id: string }>("POST", "agents/register", b);
    const { client_id, status } = await register({ client_name: "My\u202eAgent \n x", redirect_uris: ["https://agent.example/back"] });
    expect(status).toBe(201);
    expect(await ask(ada, { client_id, redirect_uri: "https://agent.example/back" })).toMatchObject({ name: "My Agent x", site: null, to: "agent.example" });
    const [said, signature] = client_id.split(".");
    const forged = `${Buffer.from(JSON.stringify(["Claude", "https://evil.example/back"])).toString("base64url")}.${signature}`;
    expect(said).toBeTruthy();
    expect((await ask(ada, { client_id: forged, redirect_uri: "https://evil.example/back" })).status).toBe(400);
    for (const redirect_uris of [undefined, [], ["http://evil.example/"], ["javascript:alert(1)"], ["https://a.example/#x"]]) expect((await register({ redirect_uris })).status).toBe(400);
  });

  it("takes a code once, soon, and only from the program that asked", async () => {
    const { s, ada } = await start(), fresh = async () => (await allow(ada)).searchParams.get("code")!;
    for (const more of [{ code_verifier: "wrong" }, { client_id: CODE }, { redirect_uri: "https://claude.ai/other" }, { code: "0" }]) expect(await token(s, { ...exchange(await fresh()), ...more })).toMatchObject({ status: 400, error: "invalid_grant" });
    expect((await token(s, exchange(await fresh(), { resource: "https://other.example" }))).error).toBe("invalid_target");
    const late = await fresh();
    s.now += AGENTS.code + 1;
    expect((await token(s, exchange(late))).error).toBe("invalid_grant");
    // used twice, somebody else had it: the connection ends
    const code = await fresh(), keys = await token(s, exchange(code));
    expect((await token(s, exchange(code))).error).toBe("invalid_grant");
    expect((await send(s, keys.access_token, {})).status).toBe(401);
  });

  it("renews keys, forgives a lost answer, and ends when an old key comes back", async () => {
    const { s, ada } = await start(), first = await connect(s, ada);
    s.now += AGENTS.key + 1;
    expect((await send(s, first.access_token, {})).headers.get("www-authenticate")).toContain('error="invalid_token"');
    expect((await renew(s, first.refresh_token, { client_id: CODE })).status).toBe(400);
    const [a, b] = await Promise.all([renew(s, first.refresh_token), renew(s, first.refresh_token)]);
    expect(a).toEqual(b);
    expect(a.refresh_token).not.toBe(first.refresh_token);
    s.now += 60_000;
    expect(await renew(s, first.refresh_token)).toMatchObject({ access_token: a.access_token, expires_in: 3540 });
    const next = await renew(s, a.refresh_token);
    expect(await use(s, next.access_token, "list_sets")).toEqual({ sets: [] });
    expect((await send(s, a.access_token, {})).status).toBe(401);
    s.now += AGENTS.again + 1;
    expect((await renew(s, a.refresh_token)).error).toBe("invalid_grant");
    expect((await send(s, next.access_token, {})).status).toBe(401);
    expect((await renew(s, next.refresh_token)).status).toBe(400);
  });

  it("ends in the account, with a new password, when unused, and with the account", async () => {
    const { s, ada, bob } = await start(), works = async (k: Keys) => (await send(s, k.access_token, { jsonrpc: "2.0", id: 1, method: "ping" })).status === 200;
    const list = async (u: User) => (await u.call<{ agents: { id: string; name: string }[] }>("GET", "account")).agents;
    const one = await connect(s, ada);
    await allow(ada); // never fetched: not in the list
    expect(await list(ada)).toMatchObject([{ name: "Claude" }]);
    const { id } = (await list(ada))[0]!;
    await bob.call("DELETE", `agents/${id}`);
    expect(await works(one)).toBe(true);
    await ada.call("DELETE", `agents/${id}`);
    expect(await works(one)).toBe(false);

    const two = await connect(s, ada);
    await ada.call("POST", "password", { key: keyOf("Ada"), next: keyOf("next") });
    expect(await works(two)).toBe(false);

    const three = await connect(s, ada);
    s.now += (LIMITS.sessionDays + 1) * DAY;
    expect((await renew(s, three.refresh_token)).status).toBe(400);

    const other = await testUser(s, "Cleo", "4.4.4.4"), four = await connect(s, other);
    s.db.sql.exec("UPDATE users SET status = 'suspended' WHERE name = 'Cleo'");
    expect([await works(four), (await renew(s, four.refresh_token)).status]).toEqual([false, 400]);
    s.db.sql.exec("UPDATE users SET status = 'active' WHERE name = 'Cleo'");
    await other.call("POST", "account/delete", { name: "Cleo", key: keyOf("Cleo") });
    expect(await works(four)).toBe(false);
  });

  it("has a limit, and rests when the owner of the site says so", async () => {
    const { s, ada } = await start(), keys = await connect(s, ada);
    for (let i = 1; i < AGENTS.each; i++) await allow(ada);
    expect((await ada.call("POST", "agents/allow", request())).code).toBe("many");
    s.now += AGENTS.code + 1; // those that never came for their key make room
    expect((await allow(ada)).searchParams.get("code")).toBeTruthy();
    s.db.sql.exec("UPDATE settings SET value = 0 WHERE key = 'agents'");
    expect([(await send(s, keys.access_token, {})).status, (await ask(ada)).status, (await renew(s, keys.refresh_token)).status, (await ada.call("POST", "sets/one/agents")).status]).toEqual([503, 503, 503, 503]);
  });

  it("gets its tables in a database that is older", async () => {
    const { s } = await start();
    s.db.sql.exec(BEFORE_AGENTS);
    await prepareTables({ ...s.db });
    expect(s.db.sql.prepare("SELECT value FROM settings WHERE key = 'agents'").get()).toEqual({ value: 1 });
    expect(s.db.sql.prepare("SELECT * FROM agent_sets, agents").all()).toEqual([]);
  });

  it("begins after a login with Google too", async () => {
    const { s } = await start(), to = await s.browser().fetch("/api/google/start?connect");
    expect(to.headers.getSetCookie()[0]).toMatch(/\.connect;/);
  });
});

describe("the sets of agents", () => {
  it("are those that their owner gives them, until they are taken back", async () => {
    const { s, ada, bob, save } = await start(), keys = await connect(s, ada), key = keys.access_token;
    expect(await use(s, key, "read_set", { set: "one" })).toHaveProperty("failed");
    expect(await ada.call("POST", "sets/one/agents")).toMatchObject({ given: true, address: `${SITE}/mcp`, agents: ["Claude"] });
    expect((await use(s, key, "list_sets")).sets).toMatchObject([{ id: "one", name: "The one", cards: 2 }]);
    expect(await use(s, key, "read_set", { set: "two" })).toHaveProperty("failed");
    // a set of somebody else stays theirs, even one that the user may edit
    await save(bob, "bobs");
    const { people } = await bob.call<{ people: { id: string }[] }>("POST", "sets/bobs/people", { who: "ada", edit: true });
    for (const id of ["bobs", people[0]!.id]) {
      expect((await ada.call("POST", `sets/${id}/agents`)).status).toBe(410);
      expect(await use(s, key, "read_set", { set: id })).toHaveProperty("failed");
    }
    await bob.call("POST", "sets/bobs/agents");
    expect((await use(s, key, "list_sets")).sets).toHaveLength(1);

    expect(await ada.call("DELETE", "sets/one/agents")).toMatchObject({ given: false });
    expect(await use(s, key, "read_cards", { set: "one", cards: ["a"] })).toHaveProperty("failed");
  });

  it("aren't given back by themselves after the set was deleted or lost its pictures", async () => {
    const { ada, save } = await start(), given = async (set: string) => (await ada.call<{ given: boolean }>("GET", `sets/${set}/agents`)).given;
    await ada.call("POST", "sets/one/agents");
    await ada.call("DELETE", "sets/one");
    await ada.call("POST", "sets/one/restore");
    expect(await given("one")).toBe(false);
    await save(ada, "two");
    await ada.call("POST", "sets/two/agents");
    await ada.call("POST", "sets/two", { set: { base: 1e9, doc: { name: "Two", created: 1, order: [], noPictures: true } }, cards: [] });
    expect(await given("two")).toBe(false);
    expect((await ada.call("POST", "sets/two/agents")).code).toBe("pictures");
  });

  it("read like card files, with ids for the names of files", async () => {
    const { s, ada } = await start(), { access_token: key } = await connect(s, ada);
    await ada.call("POST", "sets/one/agents");
    expect(await use(s, key, "read_set", { set: "one" })).toMatchObject({ format: "dominion-set", id: "one", name: "The one", linked: [["b", "a"]], cards: [{ id: "b", title: "Pixie", types: "Action" }, { id: "a" }] });
    const { cards, missing } = await use(s, key, "read_cards", { set: "one", cards: ["a", "a", "nope"] });
    expect(cards).toEqual([{ format: "dominion-card", v: 1, id: "a", title: "Pixie", types: "Action", text: [], art: { file: "a".repeat(64), zoom: 1.5 } }]);
    expect(missing).toEqual(["nope"]);
    for (const list of [[], "a", Array.from({ length: AGENT_LIMITS.read + 1 }, (_, i) => `${i}`)]) expect(await use(s, key, "read_cards", { set: "one", cards: list })).toHaveProperty("failed");
  });

  it("can be read so often in an hour", async () => {
    const { s, ada } = await start(), { access_token: key } = await connect(s, ada);
    await use(s, key, "list_sets");
    s.db.sql.exec(`UPDATE limits SET count = ${AGENT_LIMITS.requests} WHERE key LIKE 'agent:%'`);
    expect((await use(s, key, "list_sets")).failed).toMatch(/requests in an hour/);
    s.now += AGENTS.key - 1;
    const keys = await connect(s, ada);
    s.now += 2;
    expect(await use(s, keys.access_token, "list_sets")).toHaveProperty("sets");
  });
});

describe("the protocol", () => {
  const META = "io.modelcontextprotocol/protocolVersion";
  it("is spoken as it is since 2026-07-28", async () => {
    const { s, ada } = await start(), { access_token: key } = await connect(s, ada);
    const go = async (method: string, params = {}, headers: Record<string, string> = {}, version = "2026-07-28") => {
      const r = await send(s, key, { jsonrpc: "2.0", id: 7, method, params: { ...params, _meta: { [META]: version } } }, { "mcp-protocol-version": version, "mcp-method": method, ...headers });
      return { status: r.status, ...((await r.json()) as { result?: Record<string, any>; error?: { code: number; data?: unknown } }) };
    };
    expect(await go("server/discover")).toMatchObject({ status: 200, result: { resultType: "complete", supportedVersions: expect.arrayContaining(["2026-07-28"]), capabilities: { tools: {} }, ttlMs: expect.any(Number), cacheScope: "public" } });
    expect((await go("tools/list")).result!.tools).toHaveLength(14);
    expect((await go("tools/call", { name: "list_sets" }, { "mcp-name": "list_sets" })).result).toMatchObject({ resultType: "complete" });
    expect((await go("tools/call", { name: "list_sets" }, { "mcp-name": `=?base64?${btoa("list_sets")}?=` })).status).toBe(200);
    for (const [params, headers] of [[{ name: "list_sets" }, {}], [{ name: "list_sets" }, { "mcp-name": "read_set" }], [{ name: "list_sets" }, { "mcp-name": "list_sets", "mcp-method": "tools/list" }], [{ name: "list_sets" }, { "mcp-name": "list_sets", "mcp-protocol-version": "2025-11-25" }]] as const)
      expect(await go("tools/call", params, headers)).toMatchObject({ status: 400, error: { code: -32020 } });
    expect(await go("tools/list", {}, {}, "2030-01-01")).toMatchObject({ status: 400, error: { code: -32022, data: { requested: "2030-01-01" } } });
    for (const method of ["ping", "initialize", "resources/list"]) expect(await go(method)).toMatchObject({ status: 404, error: { code: -32601 } });
  });

  it("is spoken as before, too", async () => {
    const { s, ada } = await start(), { access_token: key } = await connect(s, ada);
    const r = (await (await send(s, key, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } })).json()) as { result: Record<string, unknown> };
    expect(r.result).toMatchObject({ protocolVersion: "2025-06-18", serverInfo: { name: "dominion-card-generator" }, instructions: expect.any(String) });
    expect(r.result).not.toHaveProperty("resultType");
    expect((await send(s, key, { jsonrpc: "2.0", method: "notifications/initialized" })).status).toBe(202);
    expect((await s.browser().fetch("/mcp", { headers: { authorization: `Bearer ${key}` } })).status).toBe(405);
  });

  it("isn't open to other sites, nor to the cookies of the app", async () => {
    const { s, ada } = await start(), { access_token: key } = await connect(s, ada);
    expect((await send(s, key, {}, { origin: "https://evil.example" })).status).toBe(403);
    expect((await ada.fetch("/mcp", { method: "POST", body: "{}" })).status).toBe(401);
  });
});
