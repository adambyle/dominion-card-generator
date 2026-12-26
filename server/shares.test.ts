import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { newDoc, ownIconKey } from "../src/editor/model";
import { readShared } from "../src/share/load";
import { DAY } from "./db";
import { readSession } from "./accounts";
import { Fail, json, type Context } from "./http";
import { SHARE_ROUTES, SHARES_SCHEMA, SHARING } from "./shares";
import { keyOf, SITE, testServer as plainServer, testUser, type TestServer } from "./testing";

/** Until index.ts has the routes and db.ts the tables: a server with both. */
function testServer(): TestServer {
  const s = plainServer(), plain = s.browser.bind(s);
  let ready = false;
  s.browser = (ip) => {
    const b = plain(ip);
    const fetch: typeof b.fetch = async (path, init = {}) => {
      if (!ready) {
        ready = true;
        await b.fetch("/api/me"); // makes the other tables
        await s.db.batch(SHARES_SCHEMA.map((q) => s.db.prepare(q)));
      }
      const url = new URL(SITE + path), at = url.pathname.slice(5), method = init.method ?? "GET", route = SHARE_ROUTES.find(([m, p]) => m === method && p.test(at));
      if (!route) return b.fetch(path, init);
      const headers = new Headers(init.headers);
      headers.set("cookie", [...b.cookies].map(([k, v]) => `${k}=${v}`).join("; "));
      const c: Context = { request: { headers } as Request, url, env: s.env, db: s.db, pictures: s.env.PICTURES!, secret: "test", now: s.now, headers: new Headers(), user: null, token: null, fetch: globalThis.fetch, later: () => {} };
      await readSession(c);
      return route[2](c, route[1].exec(at)![1] ?? "").catch((e: unknown) => {
        if (e instanceof Fail) return json({ code: e.code, message: e.message }, e.status);
        throw e;
      });
    };
    return { ...b, fetch, call: async <T>(method: string, path: string, body?: unknown) => {
      const r = await fetch(`/api/${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { ...((await r.json()) as T), status: r.status };
    } };
  };
  return s;
}

const picture = (n: number, size = 100) => {
  const data = new Uint8Array(size).fill(n);
  data.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return { data, hash: createHash("sha256").update(data).digest("hex") };
};
type User = Awaited<ReturnType<typeof testUser>>;
const card = (name: string, art?: string) => ({ doc: { ...newDoc(), title: [...name].map((c) => ({ t: "c", c })), ...(art ? { art: { id: art } } : {}) }, created: 1, modified: 1 });
const withIcon = (c: ReturnType<typeof card>, icon: string) => ({ ...c, doc: { ...c.doc, icon: ownIconKey(icon) } });
const save = async (u: User, set: string, cards: Record<string, unknown>, doc = {}) => {
  const list = Object.entries(cards).map(([id, d]) => ({ id, base: 1e9, doc: d }));
  for (let i = 0; i === 0 || i < list.length; i += 20) {
    const r = await u.call("POST", `sets/${set}`, { create: true, set: { base: 1e9, doc: { name: `The ${set}`, created: 1, order: Object.keys(cards), ...doc } }, cards: list.slice(i, i + 20) });
    expect(r.status).toBe(200);
  }
};
const send = (u: User, p: { data: Uint8Array<ArrayBuffer>; hash: string }) => u.fetch(`/api/pictures/${p.hash}`, { method: "PUT", headers: { "content-type": "image/png" }, body: p.data });
const link = async (u: User, set: string) => (await u.call<{ link: string }>("POST", `sets/${set}/link`)).link;

/** What the page of a shared set gets, in a browser without an account. */
const visit = (s: TestServer, id: string) => {
  const b = s.browser("9.9.9.9");
  return readShared(id, (path, init) => b.fetch(path, init));
};
const codeOf = (p: Promise<unknown>) => p.then(() => "fine", (e: { code: string }) => e.code);

describe("sharing by link", () => {
  it("shows the set as it is now, without an account and without saying whose it is", async () => {
    const s = testServer(), ada = await testUser(s, "Ada");
    await save(ada, "one", { b: card("B"), a: card("A") });
    await save(ada, "two", { x: card("Secret") });
    const id = await link(ada, "one"), there = await visit(s, id);
    expect(there.set.name).toBe("The one");
    expect(there.cards.map((c) => c.id)).toEqual(["b", "a"]);
    expect(JSON.stringify(there)).not.toMatch(/Ada|Secret/);
    await save(ada, "one", { b: card("New"), a: null });
    expect((await visit(s, id)).cards.map((c) => c.id)).toEqual(["b"]);
  });

  it("gives a set one link, and only its owner can make or end it", async () => {
    const s = testServer(), ada = await testUser(s, "Ada"), eve = await testUser(s, "Eve");
    await save(ada, "one", { a: card("A") });
    expect((await ada.call("GET", "sets/one/link")).link).toBe(null);
    const id = await link(ada, "one");
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(await link(ada, "one")).toBe(id);
    expect((await ada.call("GET", "sets/one/link")).link).toBe(id);
    expect((await eve.call("GET", "sets/one/link")).link).toBe(null);
    expect((await eve.call("POST", "sets/one/link")).code).toBe("gone");
    await eve.call("DELETE", "sets/one/link");
    expect((await visit(s, id)).cards).toHaveLength(1);
    expect((await s.browser().call("POST", "sets/one/link")).code).toBe("login");
    await ada.call("DELETE", "sets/one/link");
    expect(await codeOf(visit(s, id))).toBe("ended");
    expect(await link(ada, "one")).not.toBe(id);
    expect(await codeOf(visit(s, "0".repeat(32)))).toBe("ended");
    expect(await codeOf(visit(s, "x"))).toBe("ended");
  });

  it("ends with the set, and doesn't come back with it", async () => {
    const s = testServer(), ada = await testUser(s, "Ada");
    await save(ada, "one", { a: card("A") });
    const id = await link(ada, "one");
    await ada.call("DELETE", "sets/one");
    expect(await codeOf(visit(s, id))).toBe("ended");
    expect((await ada.call("POST", "sets/one/link")).code).toBe("gone");
    await ada.call("POST", "sets/one/restore");
    expect(await codeOf(visit(s, id))).toBe("ended");
  });

  it("stops while the account is suspended or sharing is off, and ends with the account", async () => {
    const s = testServer(), ada = await testUser(s, "Ada");
    await save(ada, "one", { a: card("A") });
    const id = await link(ada, "one"), sql = (q: string) => s.db.sql.exec(q);
    sql("UPDATE users SET status = 'suspended'");
    expect(await codeOf(visit(s, id))).toBe("ended");
    sql("UPDATE users SET status = 'active'");
    sql("UPDATE settings SET value = 0 WHERE key = 'shares'");
    expect(await codeOf(visit(s, id))).toBe("closed");
    expect((await ada.call("POST", "sets/one/link")).code).toBe("closed");
    sql("UPDATE settings SET value = 1 WHERE key = 'shares'");
    expect((await visit(s, id)).cards).toHaveLength(1);
    expect((await ada.call("POST", "account/delete", { name: "Ada", key: keyOf("Ada") })).status).toBe(200);
    expect(await codeOf(visit(s, id))).toBe("ended");
    expect(s.db.sql.prepare("SELECT * FROM shares").all()).toEqual([]);
  });

  it("gives the pictures of the set and no others", async () => {
    const s = testServer(), ada = await testUser(s, "Ada"), art = picture(1), icon = picture(2, 70_000), other = picture(3), late = picture(4);
    for (const p of [art, icon, other]) await send(ada, p);
    await save(ada, "one", { a: withIcon(card("A", art.hash), icon.hash), l: card("Late", late.hash) }, { icons: [{ id: icon.hash, name: "Icon" }] });
    await save(ada, "two", { x: card("X", other.hash) });
    const there = await visit(s, await link(ada, "one"));
    expect(new Uint8Array(await (await there.picture(art.hash))!.arrayBuffer())).toEqual(art.data);
    const got = (await there.picture(icon.hash))!;
    expect([got.type, got.size]).toEqual(["image/png", 70_000]);
    expect(await there.picture(late.hash)).toBe(null);
    expect(await there.picture(other.hash)).toBe(null);
    // asked for by hand
    const r = await s.browser().fetch(`/api/shared/pictures?picture=${other.hash}&card=x&card=a`, { headers: { "x-share": await link(ada, "one") } });
    expect(await r.text()).toBe("[]\n");
  });

  it("asks for a large set in parts, and for its pictures by six", async () => {
    const s = testServer(), ada = await testUser(s, "Ada"), art = Array.from({ length: 14 }, (_, i) => picture(i + 1));
    for (const p of art) await send(ada, p);
    await save(ada, "big", Object.fromEntries(Array.from({ length: 205 }, (_, i) => [`c${i}`, card(`Card ${i}`, art[i]?.hash)])));
    const id = await link(ada, "big"), b = s.browser(), asked: string[] = [];
    const there = await readShared(id, (path, init) => {
      asked.push(path);
      return b.fetch(path, init);
    });
    expect(there.cards.map((c) => c.id)).toEqual(Array.from({ length: 205 }, (_, i) => `c${i}`));
    expect(asked).toHaveLength(3);
    const all = await Promise.all(art.map((p) => there.picture(p.hash)));
    expect(all.every((p) => p?.size === 100)).toBe(true);
    expect(asked).toHaveLength(6);
  });

  it("has a limit for each day", async () => {
    const s = testServer(), ada = await testUser(s, "Ada");
    await save(ada, "one", Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`c${i}`, card("A")])));
    const id = await link(ada, "one");
    await visit(s, id);
    await visit(s, id);
    expect(s.db.sql.prepare("SELECT used FROM shares").get()).toEqual({ used: 6 });
    s.db.sql.prepare("UPDATE shares SET used = ?").run(SHARING.daily);
    expect(await codeOf(visit(s, id))).toBe("busy");
    s.now += DAY;
    expect((await visit(s, id)).cards).toHaveLength(10);
    expect(s.db.sql.prepare("SELECT used FROM shares").get()).toEqual({ used: 3 });
  });
});
