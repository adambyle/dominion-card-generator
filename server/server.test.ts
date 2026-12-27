import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { newDoc } from "../src/editor/model";
import { DAY, LIMITS } from "./db";
import { keyOf, SITE, testServer, testUser } from "./testing";

const card = (name: string) => ({ doc: { ...newDoc(), title: [...name].map((c) => ({ t: "c", c })) }, created: 1, modified: 1 });
const set = (name = "Set", more = {}) => ({ name, created: 1, order: [], ...more });
type Saved = { saved: Record<string, number>; seq: number; was: number; set: number | null; conflict: boolean };
type Read = { seq: number; more: boolean; set: { doc: { name: string } } | null; cards: { id: string; seq: number; doc: unknown }[] };
const png = (n: number, size = 100) => {
  const data = new Uint8Array(size);
  data.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, n]);
  return { data, hash: createHash("sha256").update(data).digest("hex") };
};
type Browser = ReturnType<ReturnType<typeof testServer>["browser"]>;
const send = (b: Browser, p: { data: Uint8Array<ArrayBuffer>; hash: string }) => b.fetch(`/api/pictures/${p.hash}`, { method: "PUT", headers: { "content-type": "image/png" }, body: p.data });

describe("accounts", () => {
  it("are off without a database", async () => {
    const s = testServer();
    s.env = {};
    expect(await s.browser().call("GET", "me")).toMatchObject({ off: true });
    expect((await s.browser().call("GET", "sets")).status).toBe(404);
  });

  it("sign up, log out and in, whatever the case of the name", async () => {
    const s = testServer(), b = await testUser(s, "Ada");
    expect(b.recovery).toMatch(/^([A-Z2-9]{5}-){3}[A-Z2-9]{5}$/);
    expect(await b.call("GET", "me")).toMatchObject({ user: { name: "Ada", quota: LIMITS.quota, admin: false } });
    await b.call("POST", "logout", {});
    expect(await b.call("GET", "me")).toMatchObject({ user: null });
    expect((await b.call("POST", "login", { name: "ADA", key: keyOf("Ada") })).status).toBe(200);
    expect(await b.call("GET", "me")).toMatchObject({ user: { name: "Ada" } });
    expect((await s.browser().call("POST", "signup", { name: "ada", key: keyOf("x"), human: "yes" })).code).toBe("taken");
  });

  it("keep nothing in the database that logs in", async () => {
    const s = testServer(), b = await testUser(s, "Ada");
    const all = JSON.stringify(["users", "sessions", "events", "limits"].map((t) => s.db.sql.prepare(`SELECT * FROM ${t}`).all()));
    for (const secret of [keyOf("Ada"), b.recovery, b.recovery.replace(/-/g, ""), ...b.cookies.values(), "1.2.3.4"]) expect(all).not.toContain(secret);
  });

  it("refuse bad names, bots, and more than a few accounts from one address", async () => {
    const s = testServer();
    for (const name of ["ab", "a b c", "Admin", "ünïcode", "x".repeat(25)]) expect((await s.browser().call("POST", "signup", { name, key: keyOf("x"), human: "y" })).code).toBe("name");
    expect((await s.browser().call("POST", "signup", { name: "bot", key: keyOf("x") })).code).toBe("human");
    for (const name of ["one", "two", "three"]) await testUser(s, name);
    expect((await s.browser().call("POST", "signup", { name: "four", key: keyOf("x"), human: "y" })).code).toBe("slow");
    await testUser(s, "five", "5.5.5.5");
    s.now += DAY + 1;
    await testUser(s, "four");
  });

  it("slow down guessing, but don't lock the owner out", async () => {
    const s = testServer(), b = await testUser(s, "Ada"), thief = s.browser("6.6.6.6");
    const guess = () => thief.call("POST", "login", { name: "ada", key: keyOf("guess"), human: "y" });
    for (let i = 0; i < 5; i++) expect((await guess()).code).toBe("wrong");
    expect((await guess()).code).toBe("slow");
    expect((await b.call("POST", "login", { name: "ada", key: keyOf("Ada") })).status).toBe(200);
    s.now += 6000;
    expect((await guess()).code).toBe("wrong");
    s.now += 6000;
    expect((await guess()).code).toBe("slow"); // longer each time
    // the same answer for a name that doesn't exist
    expect((await s.browser().call("POST", "login", { name: "nobody", key: keyOf("x") })).message).toBe((await s.browser().call("POST", "login", { name: "ada", key: keyOf("x") })).message);
  });

  it("a new password ends all sessions but this one, and changes the recovery code", async () => {
    const s = testServer(), a = await testUser(s, "Ada"), other = s.browser();
    await other.call("POST", "login", { name: "Ada", key: keyOf("Ada") });
    expect((await a.call<{ sessions: unknown[] }>("GET", "account")).sessions).toHaveLength(2);
    expect((await a.call("POST", "password", { key: keyOf("no"), next: keyOf("new") })).code).toBe("wrong");
    expect((await a.call("POST", "password", { key: keyOf("Ada"), next: keyOf("new") })).status).toBe(200);
    expect(await other.call("GET", "me")).toMatchObject({ user: null });
    expect(await a.call("GET", "me")).toMatchObject({ user: { name: "Ada" } });
    expect((await other.call("POST", "recover", { name: "ada", code: a.recovery, key: keyOf("x") })).code).toBe("wrong");
  });

  it("a changed SECRET stops passwords and codes, and can be put right (docs/setup.md)", async () => {
    const s = testServer(), a = await testUser(s, "Ada"), b = s.browser(), old = s.env.SECRET!;
    const logIn = async (key: string) => (await b.call("POST", "login", { name: "ada", key: keyOf(key) })).status;
    s.env.SECRET = "another";
    expect(await logIn("Ada")).toBe(403);
    expect((await b.call("POST", "recover", { name: "ada", code: a.recovery, key: keyOf("new") })).code).toBe("wrong");
    expect(await a.call("GET", "me")).toMatchObject({ user: { name: "Ada" } }); // still logged in
    s.env.SECRET = old;
    expect(await logIn("Ada")).toBe(200);
    // lost for good: whoever is logged in sets a new password
    s.env.SECRET = "another";
    s.db.sql.exec("UPDATE users SET salt = NULL, pass = NULL, recovery = NULL");
    expect(await logIn("Ada")).toBe(403);
    expect(await a.call("GET", "me")).toMatchObject({ user: { password: false } });
    const { recovery } = await a.call<{ recovery: string }>("POST", "password", { next: keyOf("new") });
    expect(await logIn("new")).toBe(200);
    expect((await b.call("POST", "recover", { name: "ada", code: recovery, key: keyOf("newer") })).status).toBe(200);
  });

  it("the recovery code sets a new password, once", async () => {
    const s = testServer(), a = await testUser(s, "Ada"), b = s.browser();
    expect((await b.call("POST", "recover", { name: "ada", code: a.recovery.toLowerCase(), key: keyOf("new") })).status).toBe(200);
    expect((await b.call("POST", "recover", { name: "ada", code: a.recovery, key: keyOf("new") })).code).toBe("wrong");
    expect((await s.browser().call("POST", "login", { name: "ada", key: keyOf("new") })).status).toBe(200);
  });

  it("sessions end by themselves, by hand, and with the account", async () => {
    const s = testServer(), a = await testUser(s, "Ada"), b = s.browser();
    await b.call("POST", "login", { name: "Ada", key: keyOf("Ada") });
    const { sessions } = await a.call<{ sessions: { id: string; current: boolean }[] }>("GET", "account");
    await a.call("DELETE", `sessions/${sessions.find((x) => !x.current)!.id}`);
    expect(await b.call("GET", "me")).toMatchObject({ user: null });
    s.now += 40 * DAY;
    expect(await a.call("GET", "me")).toMatchObject({ user: { name: "Ada" } });
    s.now += 40 * DAY; // since the last use
    expect(await a.call("GET", "me")).toMatchObject({ user: { name: "Ada" } });
    s.now += 61 * DAY;
    expect(await a.call("GET", "me")).toMatchObject({ user: null });
  });

  it("take no changes from other sites", async () => {
    const s = testServer(), a = await testUser(s, "Ada");
    const from = (origin: string, type = "application/json") => a.fetch("/api/logout", { method: "POST", headers: { origin, "content-type": type }, body: "{}" });
    expect((await from("https://evil.test")).status).toBe(403);
    expect((await from("null")).status).toBe(403);
    expect((await from(SITE, "text/plain")).status).toBe(415);
    expect((await from(SITE)).status).toBe(200);
  });

  it("are deleted with everything in them", async () => {
    const s = testServer(), a = await testUser(s, "Ada"), p = png(1);
    await send(a, p);
    await a.call("POST", "sets/s1", { create: true, set: { base: 0, doc: set() }, cards: [{ id: "c", base: 0, doc: card("A") }] });
    expect((await a.call("POST", "account/delete", { name: "Eve", key: keyOf("Ada") })).code).toBe("name");
    expect((await a.call("POST", "account/delete", { name: "ada", key: keyOf("no") })).code).toBe("wrong");
    expect((await a.call("POST", "account/delete", { name: "ada", key: keyOf("Ada") })).status).toBe(200);
    for (const t of ["users", "sessions", "sets", "cards", "pictures"]) expect(s.db.sql.prepare(`SELECT * FROM ${t}`).all()).toEqual([]);
    expect(s.files.size).toBe(0);
    expect(s.db.sql.prepare("SELECT value FROM settings WHERE key = 'bytes'").get()!.value).toBe(0);
  });
});

describe("Google", () => {
  const token = (claims: object) => `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.x`;
  async function comeBack(b: Browser, claims: object, answer: { token: string }, start = "/api/google/start") {
    const to = new URL((await b.fetch(start)).headers.get("location")!);
    answer.token = token({ iss: "https://accounts.google.com", aud: "id", exp: 9e9, nonce: to.searchParams.get("nonce"), ...claims });
    return (await b.fetch(`/api/google/back?code=1&state=${to.searchParams.get("state")}`)).headers.get("location");
  }
  const server = () => {
    const answer = { token: "" };
    return { answer, s: testServer(async () => Response.json({ success: true, id_token: answer.token })) };
  };

  it("signs up with a username, then logs in", async () => {
    const { s, answer } = server(), b = s.browser(), who = { sub: "42", email: "a@example.com", email_verified: true };
    expect(await comeBack(b, who, answer)).toBe("/?google=new");
    expect((await b.call("POST", "google/signup", { name: "Ada" })).status).toBe(200);
    expect(await b.call("GET", "me")).toMatchObject({ user: { name: "Ada", google: true, password: false, quota: LIMITS.quota } });
    expect((await b.call("POST", "google/remove", {})).code).toBe("password");
    const again = s.browser();
    expect(await comeBack(again, who, answer)).toBe("/?google=in");
    expect(await again.call("GET", "me")).toMatchObject({ user: { name: "Ada" } });
  });

  it("is added to an account only by its user, not by the same address", async () => {
    const { s, answer } = server(), a = await testUser(s, "Ada");
    expect(await comeBack(a, { sub: "42" }, answer, "/api/google/start?link")).toBe("/?google=linked");
    const eve = await testUser(s, "Eve");
    expect(await comeBack(eve, { sub: "42" }, answer, "/api/google/start?link")).toBe("/?google=taken");
  });

  it("isn't believed when something is off", async () => {
    const { s, answer } = server();
    for (const claims of [{ sub: "1", aud: "other" }, { sub: "1", nonce: "x" }, { sub: "1", exp: 5 }, { sub: "1", iss: "https://evil.test" }, {}])
      expect(await comeBack(s.browser(), claims, answer)).toBe("/?google=failed");
    expect((await s.browser().fetch("/api/google/back?code=1&state=x")).headers.get("location")).toBe("/?google=failed");
    const b = s.browser();
    b.cookies.set("__Host-google-new", `${Buffer.from('{"sub":"1","until":9e15}').toString("base64url")}.00`);
    expect((await b.call("POST", "google/signup", { name: "Ada" })).code).toBe("again");
  });
});

describe("sets", () => {
  const start = async () => {
    const s = testServer(), a = await testUser(s, "Ada");
    const r = await a.call<Saved>("POST", "sets/s1", { create: true, set: { base: 0, doc: set("Court") }, cards: [{ id: "a", base: 0, doc: card("A") }, { id: "b", base: 0, doc: card("B") }] });
    return { s, a, r };
  };

  it("come back as they were saved, and only to their owner", async () => {
    const { s, a, r } = await start();
    expect(r).toMatchObject({ was: 0, seq: 3, saved: { a: 1, b: 2 }, set: 3, conflict: false });
    expect(await a.call("GET", "sets")).toMatchObject({ sets: [{ id: "s1", name: "Court", seq: 3, count: 2, deleted: null }] });
    const got = await a.call<Read>("GET", "sets/s1");
    expect(got).toMatchObject({ seq: 3, more: false, set: { doc: { name: "Court" } } });
    expect(got.cards.map((c) => c.doc)).toEqual([card("A"), card("B")]);
    const eve = await testUser(s, "Eve");
    expect((await eve.call("GET", "sets/s1")).code).toBe("gone");
    expect((await eve.call("POST", "sets/s1", { cards: [{ id: "a", base: 1, doc: null }] })).code).toBe("gone");
    expect((await eve.call("DELETE", "sets/s1")).status).toBe(200);
    expect(await a.call("GET", "sets")).toMatchObject({ sets: [{ deleted: null }] });
    expect((await s.browser().call("GET", "sets/s1")).code).toBe("login");
  });

  it("don't overwrite what was changed since", async () => {
    const { a } = await start();
    expect(await a.call("POST", "sets/s1", { cards: [{ id: "a", base: 1, doc: card("A2") }] })).toMatchObject({ was: 3, seq: 4, saved: { a: 4 }, conflict: false });
    expect(await a.call("POST", "sets/s1", { cards: [{ id: "a", base: 1, doc: card("A3") }, { id: "b", base: 2, doc: card("B2") }] })).toMatchObject({ saved: { b: 5 }, conflict: true });
    // the answer got lost and the same is sent again: that is no conflict
    expect(await a.call("POST", "sets/s1", { cards: [{ id: "b", base: 2, doc: card("B2") }] })).toMatchObject({ seq: 5, saved: { b: 5 }, conflict: false });
    expect(await a.call("GET", "sets/s1?after=3")).toMatchObject({ seq: 5, set: null, cards: [{ id: "a", doc: card("A2") }, { id: "b", doc: card("B2") }] });
    expect(await a.call("POST", "sets/s1", { set: { base: 1, doc: set("X") } })).toMatchObject({ set: null, conflict: true });
  });

  it("saves at the same time don't mix", async () => {
    const { a } = await start();
    const all = await Promise.all([1, 2, 3].map((n) => a.call<Saved>("POST", "sets/s1", { cards: [{ id: "a", base: 1, doc: card(`A${n}`) }, { id: `n${n}`, base: 0, doc: card("N") }] })));
    expect(all.filter((r) => !r.conflict)).toHaveLength(1);
    const got = await a.call<Read>("GET", "sets/s1");
    expect(new Set(got.cards.map((c) => c.seq)).size).toBe(got.cards.length);
    expect(got.cards).toHaveLength(5);
  });

  it("deleted cards leave a mark; one that was changed elsewhere comes back", async () => {
    const { a } = await start();
    await a.call("POST", "sets/s1", { cards: [{ id: "a", base: 1, doc: null }] });
    expect(await a.call("GET", "sets/s1?after=3")).toMatchObject({ cards: [{ id: "a", doc: null }] });
    expect(await a.call("GET", "sets")).toMatchObject({ sets: [{ count: 1 }] });
    expect(await a.call("POST", "sets/s1", { cards: [{ id: "a", base: 1, doc: card("A2") }] })).toMatchObject({ saved: { a: 5 }, conflict: false });
  });

  it("are read in parts", async () => {
    const { a } = await start();
    for (let i = 0; i < 6; i++) await a.call("POST", "sets/s1", { cards: Array.from({ length: 20 }, (_, k) => ({ id: `x${i}-${k}`, base: 0, doc: card("X") })) });
    const one = await a.call<Read>("GET", "sets/s1");
    expect([one.cards.length, one.more]).toEqual([100, true]);
    const two = await a.call<Read>("GET", `sets/s1?after=${one.cards.at(-1)!.seq}`);
    expect([two.cards.length, two.more]).toEqual([22, false]);
  });

  it("can be brought back for 30 days, or be made anew under the same id", async () => {
    const { s, a } = await start();
    await a.call("DELETE", "sets/s1");
    expect((await a.call("GET", "sets/s1")).code).toBe("gone");
    expect((await a.call("POST", "sets/s1", { cards: [] })).code).toBe("gone");
    await a.call("POST", "sets/s1/restore", {});
    expect((await a.call<Read>("GET", "sets/s1")).cards).toHaveLength(2);
    await a.call("DELETE", "sets/s1");
    const r = await a.call<Saved>("POST", "sets/s1", { create: true, set: { base: 0, doc: set("New") }, cards: [{ id: "a", base: 0, doc: card("A") }] });
    expect(r).toMatchObject({ conflict: false });
    const got = await a.call<Read>("GET", "sets/s1?after=3");
    expect(got.set!.doc.name).toBe("New");
    expect(got.cards.map((c) => [c.id, !!c.doc]).sort()).toEqual([["a", true], ["b", false]]);
    expect(await a.call("GET", "sets")).toMatchObject({ sets: [{ count: 1 }] });
    await a.call("DELETE", "sets/s1");
    s.now += 31 * DAY;
    await a.call("GET", "sets");
    expect(s.db.sql.prepare("SELECT * FROM cards").all()).toEqual([]);
  });

  it("keep within the limits", async () => {
    const { s, a } = await start();
    s.db.sql.exec("UPDATE sets SET count = 1999");
    expect((await a.call("POST", "sets/s1", { cards: [{ id: "x", base: 0, doc: card("X") }, { id: "y", base: 0, doc: card("Y") }] })).code).toBe("full");
    s.db.sql.exec("UPDATE users SET quota = (SELECT bytes FROM sets)");
    expect((await a.call("POST", "sets/s1", { cards: [{ id: "x", base: 0, doc: card("X") }] })).code).toBe("full");
    expect((await a.call("POST", "sets/s1", { cards: [{ id: "a", base: 1, doc: null }] })).status).toBe(200); // less is always possible
    s.db.sql.exec("UPDATE users SET quota = NULL");
    for (let i = 0; i < 49; i++) await a.call("POST", `sets/n${i}`, { create: true, set: { base: 0, doc: set() } });
    expect((await a.call("POST", "sets/more", { create: true, set: { base: 0, doc: set() } })).code).toBe("full");
    expect((await a.call("POST", "sets/s1", { cards: [{ id: "x", base: 0, doc: card("X".repeat(9000)) }] })).code).toBe("large");
    expect((await a.call("POST", "sets/s1", { cards: Array.from({ length: 21 }, (_, i) => ({ id: `${i}`, base: 0, doc: null })) })).code).toBe("bad");
  });

  it("the sizes add up", async () => {
    const { s, a } = await start();
    await a.call("POST", "sets/s1", { set: { base: 3, doc: set("A longer name") }, cards: [{ id: "a", base: 1, doc: card("Longer") }, { id: "b", base: 2, doc: null }] });
    const { bytes, count } = s.db.sql.prepare("SELECT bytes, count FROM sets").get()!;
    expect(bytes).toBe(s.db.sql.prepare("SELECT (SELECT SUM(LENGTH(doc)) FROM sets) + (SELECT SUM(LENGTH(doc)) FROM cards) AS n").get()!.n);
    expect(count).toBe(1);
  });
});

describe("pictures", () => {
  it("are kept once, checked, and shown only to their owner", async () => {
    const s = testServer(), a = await testUser(s, "Ada"), p = png(1);
    expect(await a.call("POST", "pictures", { pictures: [p.hash, "x"] })).toMatchObject({ missing: [p.hash] });
    expect((await send(a, p)).status).toBe(200);
    expect(await a.call("POST", "pictures", { pictures: [p.hash] })).toMatchObject({ missing: [] });
    const r = await a.fetch(`/api/pictures/${p.hash}`);
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(p.data);
    expect([r.headers.get("content-type"), r.headers.get("x-content-type-options"), r.headers.get("content-security-policy")]).toEqual(["image/png", "nosniff", "sandbox; default-src 'none'"]);
    expect((await send(a, { data: png(2).data, hash: p.hash.replace(/^./, "0") })).status).toBe(400);
    const text = new TextEncoder().encode("<svg onload='alert(1)'/>");
    expect((await send(a, { data: text, hash: createHash("sha256").update(text).digest("hex") })).status).toBe(400);
    const eve = await testUser(s, "Eve");
    expect((await eve.fetch(`/api/pictures/${p.hash}`)).status).toBe(404);
    expect(await eve.call("POST", "pictures", { pictures: [p.hash] })).toMatchObject({ missing: [p.hash] });
  });

  it("and cards count once toward the storage", async () => {
    const s = testServer(), a = await testUser(s, "Ada");
    await send(a, png(1));
    await a.call("POST", "sets/s1", { create: true, set: { base: 0, doc: set() }, cards: [{ id: "a", base: 0, doc: card("A") }, { id: "b", base: 0, doc: card("B") }] });
    const { n } = s.db.sql.prepare("SELECT (SELECT SUM(LENGTH(doc)) FROM sets) + (SELECT SUM(LENGTH(doc)) FROM cards) AS n").get() as { n: number };
    expect(await a.call("GET", "account")).toMatchObject({ usage: { bytes: n + 100, pictures: 100 } });
  });

  it("stop at the user's limit and at the site's", async () => {
    const s = testServer(), a = await testUser(s, "Ada");
    s.db.sql.exec("UPDATE users SET quota = 250");
    expect([(await send(a, png(1))).status, (await send(a, png(2))).status, (await send(a, png(3))).status]).toEqual([200, 200, 413]);
    s.db.sql.exec("UPDATE users SET quota = NULL; UPDATE settings SET value = 8e9 WHERE key = 'bytes'");
    expect((await send(a, png(3))).status).toBe(507);
    s.env.PLAN = "paid";
    expect((await send(a, png(3))).status).toBe(200);
    s.db.sql.exec("UPDATE settings SET value = 50e9 WHERE key = 'bytes'");
    expect((await send(a, png(4))).status).toBe(507);
    s.db.sql.exec("UPDATE settings SET value = 0 WHERE key IN ('bytes', 'uploads')");
    expect((await send(a, png(4))).status).toBe(503);
    expect(s.files.size).toBe(3);
  });

  it("nothing uses are let go after a day", async () => {
    const s = testServer(), a = await testUser(s, "Ada"), [used, unused, fresh] = [png(1), png(2), png(3)];
    await send(a, used);
    await send(a, unused);
    await a.call("POST", "sets/s1", { create: true, set: { base: 0, doc: set() }, cards: [{ id: "a", base: 0, doc: { ...card("A"), doc: { ...card("A").doc, art: { id: used.hash } } } }] });
    s.now += 2 * DAY;
    await send(a, fresh);
    await a.call("GET", "sets");
    expect([...s.files.keys()].map((k) => k.split("/")[1]).sort()).toEqual([used.hash, fresh.hash].sort());
  });
});

describe("the admin page", () => {
  it("is for admins", async () => {
    const s = testServer(), a = await testUser(s, "Ada");
    for (const path of ["admin", "admin/users", "admin/usage", "admin/usage/days"]) expect((await a.call("GET", path)).code).toBe("admin");
    expect((await a.call("POST", "admin/settings", { signups: false })).code).toBe("admin");
    expect((await a.call("POST", "admin/users/x", { do: "delete" })).code).toBe("admin");
  });

  it("finds the accounts that aren't used", async () => {
    const s = testServer(), a = await testUser(s, "Ada"), day = 86_400_000;
    s.db.sql.exec("UPDATE users SET role = 'admin'");
    for (const [i, days] of [10, 400, 100].entries()) {
      await testUser(s, `User${i}`, `${i}.1.1.1`);
      s.db.sql.exec(`UPDATE users SET seen = ${s.now - days * day} WHERE name = 'User${i}'`);
    }
    const find = async (q: string) => {
      const r = await a.call<{ found: number; users: { name: string }[] }>("GET", `admin/users?${q}`);
      return [r.found, ...r.users.map((u) => u.name)];
    };
    expect((await find(""))[0]).toBe(4);
    expect(await find("idle=90")).toEqual([2, "User1", "User2"]); // the longest unused first
    expect(await find("idle=90&q=user2")).toEqual([1, "User2"]);
    expect(await find("idle=500")).toEqual([0]);
    expect((await find("idle=x"))[0]).toBe(4);
  });

  it("shows totals, changes and suspends users, and logs it", async () => {
    const s = testServer(), a = await testUser(s, "Ada"), b = await testUser(s, "Bob");
    s.db.sql.exec("UPDATE users SET role = 'admin' WHERE name = 'Ada'");
    await send(b, png(1));
    expect(await a.call("GET", "admin")).toMatchObject({ settings: { bytes: 100, signups: 1 }, users: { n: 2 }, days: [{ n: 2 }] });
    const { users } = await a.call<{ users: { id: string; name: string; bytes: number }[] }>("GET", "admin/users?q=BO");
    expect(users).toMatchObject([{ name: "Bob", bytes: 100 }]);
    const id = users[0]!.id;
    await a.call("POST", `admin/users/${id}`, { do: "quota", quota: 5e6 });
    expect(await b.call("GET", "me")).toMatchObject({ user: { quota: 5e6 } });
    await a.call("POST", `admin/users/${id}`, { do: "suspend" });
    expect(await b.call("GET", "me")).toMatchObject({ user: null });
    expect((await b.call("POST", "login", { name: "bob", key: keyOf("Bob") })).code).toBe("suspended");
    await a.call("POST", `admin/users/${id}`, { do: "delete" });
    await a.call("POST", "admin/settings", { signups: false });
    expect((await s.browser("9.9.9.9").call("POST", "signup", { name: "new", key: keyOf("x"), human: "y" })).code).toBe("closed");
    expect(s.db.sql.prepare("SELECT what FROM events").all().map((e) => e.what)).toEqual(["sign up", "sign up", "admin: quota", "admin: suspend", "admin: delete", "admin: signups off"]);
    const me = (await a.call<{ user: { id: string } }>("GET", "me")).user.id;
    expect((await a.call("POST", `admin/users/${me}`, { do: "delete" })).code).toBe("self");
  });
});

describe("requests that cross", () => {
  it("never make more sets than allowed, and a restored one says why it can't", async () => {
    const s = testServer(), b = await testUser(s, "Ada");
    for (let i = 0; i < LIMITS.sets - 1; i++) await b.call("POST", `sets/set-${i}`, { create: true, set: { base: 0, doc: set() } });
    const both = await Promise.all(["x", "y", "z"].map((id) => b.call("POST", `sets/new-${id}`, { create: true, set: { base: 0, doc: set() } })));
    expect(both.filter((r) => r.status === 200)).toHaveLength(1);
    expect((await b.call<{ sets: { deleted?: number | null }[] }>("GET", "sets")).sets.filter((x) => !x.deleted)).toHaveLength(LIMITS.sets);
    await b.call("DELETE", "sets/set-0");
    await b.call("POST", "sets/more", { create: true, set: { base: 0, doc: set() } });
    expect(await b.call("POST", "sets/set-0/restore", {})).toMatchObject({ status: 413, code: "full" });
    expect(await b.call("POST", "sets/never/restore", {})).toMatchObject({ code: "gone" });
  });

  it("leave nothing of an account that was deleted meanwhile", async () => {
    const s = testServer(), b = await testUser(s, "Ada"), p = png(1), put = s.env.PICTURES!.put;
    s.env.PICTURES!.put = async (...a) => {
      s.db.sql.exec("DELETE FROM users");
      return put(...a);
    };
    expect((await send(b, p)).ok).toBe(false);
    expect(s.db.sql.prepare("SELECT * FROM pictures").all()).toEqual([]);
    expect(s.files.size).toBe(0);
  });

  it("a picture whose file is missing can be sent again", async () => {
    const s = testServer(), b = await testUser(s, "Ada"), p = png(1);
    await send(b, p);
    s.files.clear();
    expect((await b.fetch(`/api/pictures/${p.hash}`)).status).toBe(404);
    expect((await send(b, p)).status).toBe(200);
    expect((await b.fetch(`/api/pictures/${p.hash}`)).status).toBe(200);
  });

  it("replaced pictures make room after an hour", async () => {
    const s = testServer(), b = await testUser(s, "Ada");
    s.db.sql.exec("UPDATE users SET quota = 2500");
    await send(b, png(1, 2000));
    expect((await send(b, png(2, 2000))).status).toBe(413);
    s.now += DAY / 24 + 1;
    expect((await send(b, png(2, 2000))).status).toBe(200);
  });
});
