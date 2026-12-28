import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { newDoc, ownIconKey } from "../src/editor/model";
import { readShared } from "../src/share/load";
import { copyShared } from "../src/share/copy";
import { memoryStore } from "../src/library/db";
import { Library } from "../src/library/library";
import { DAY, prepareTables } from "./db";
import { sharePage } from "./preview";
import { SHARING } from "./shares";
import { BEFORE_GRANTS, keyOf, testAgent, testServer, testUser, type TestServer } from "./testing";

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
const link = async (u: User, set: string) => (await u.call<{ link: string }>("POST", `sets/${set}/link`, {})).link;

/** What the page of a shared set gets, in a browser without an account. */
const visit = (s: TestServer, id: string) => {
  const b = s.browser("9.9.9.9");
  return readShared(id, (path, init) => b.fetch(path, init));
};
const codeOf = (p: Promise<unknown>) => p.then(() => "fine", (e: { code: string }) => e.code);

describe("sharing by link", () => {
  it("shows the set as it is now, without an account", async () => {
    const s = testServer(), ada = await testUser(s, "Ada");
    await save(ada, "one", { b: card("B"), a: card("A") });
    await save(ada, "two", { x: card("Secret") });
    const id = await link(ada, "one"), there = await visit(s, id);
    expect(there.set.name).toBe("The one");
    expect(there.cards.map((c) => c.id)).toEqual(["b", "a"]);
    expect(there.by).toBe("Ada");
    expect(JSON.stringify(there)).not.toMatch(/Secret/);
    expect(JSON.stringify(there)).not.toContain((s.db.sql.prepare("SELECT id FROM users").get() as { id: string }).id);
    await save(ada, "one", { b: card("New"), a: null });
    expect((await visit(s, id)).cards.map((c) => c.id)).toEqual(["b"]);
  });

  it("names the set in what chats show of its link", async () => {
    const s = testServer(), ada = await testUser(s, "Ada"), page = readFileSync("share.html", "utf8");
    await testUser(s, "Bob", "2.2.2.2");
    await save(ada, "one", { a: card("A"), b: card("B") }, { name: `Cats & "Dogs" <b> $& $1` });
    await save(ada, "two", { a: card("A") });
    const get = async (id: string) => (await sharePage(s.env, id, async () => new Response(page, { headers: { etag: "x" } }))).text();
    const id = await link(ada, "one"), html = await get(id);
    expect(html).toContain('<meta property="og:title" content="Cats &amp; &quot;Dogs&quot; &lt;b&gt; $&amp; $1" />');
    expect(html).toContain('<meta property="og:description" content="2 custom Dominion cards, shared by Ada" />');
    expect(html.length).toBeGreaterThan(page.length - 100);
    expect(await get(await link(ada, "two"))).toContain('content="1 custom Dominion card, shared by Ada"');
    // a person's link tells nothing, nor does one that doesn't work
    await ada.call("POST", "sets/one/people", { who: "bob" });
    const own = (s.db.sql.prepare("SELECT id FROM grants").get() as { id: string }).id;
    for (const other of [own, "0".repeat(32), "", "x' OR 1"]) expect(await get(other)).toBe(page);
    s.db.sql.exec("UPDATE settings SET value = 0 WHERE key = 'shares'");
    expect(await get(id)).toBe(page);
    s.db.sql.exec("UPDATE settings SET value = 1 WHERE key = 'shares'");
    s.db.sql.exec("UPDATE users SET status = 'suspended' WHERE name = 'Ada'");
    expect(await get(id)).toBe(page);
    s.db.sql.exec("UPDATE users SET status = 'active'");
    expect(await get(id)).not.toBe(page);
    await ada.call("DELETE", "sets/one/link");
    expect(await get(id)).toBe(page);
  });

  it("is made by an agent that has the set, to look at only unless more is said", async () => {
    const s = testServer(), ada = await testUser(s, "Ada"), claude = testAgent(s, "Ada"), ask = (set: string, more = {}) => claude("share_link", { set, ...more });
    await testUser(s, "Bob", "2.2.2.2");
    for (const set of ["one", "two", "three", "bare"]) await save(ada, set, { a: card("A") });
    expect(await ask("one", { make: true })).toHaveProperty("failed"); // not given to it
    for (const set of ["one", "two", "three", "bare"]) await ada.call("POST", `sets/${set}/agents`);
    const now = async (set: string) => { const { link, copy, export: save } = await ada.call<{ link: string | null; copy: boolean; export: boolean }>("GET", `sets/${set}/link`); return { link, copy, save }; };
    expect(await ask("one", { copy: true })).toMatchObject({ link: null });
    for (const wrong of [{ make: "yes" }, { make: true, copy: 1 }]) expect(await ask("one", wrong)).toHaveProperty("failed");
    expect((await now("one")).link).toBe(null);
    const r = await ask("one", { make: true }), id = r.link.split("/share/")[1];
    expect(r).toEqual({ link: `https://cards.test/share/${id}`, made: true, viewers: { copy: false, export: false } });
    expect(await now("one")).toEqual({ link: id, copy: false, save: false });
    expect((await visit(s, id)).cards).toHaveLength(1);
    // it stays, and so does what viewers may do; without a yes it is only told
    expect(await ask("one", { make: true, copy: true })).toMatchObject({ link: r.link, made: false, viewers: { copy: false }, note: expect.stringContaining("Share window") });
    expect(await ask("one")).toEqual({ ...r, made: false });
    expect(await now("one")).toEqual({ link: id, copy: false, save: false });
    const own = await link(ada, "two");
    expect(await ask("two", { make: true })).toMatchObject({ link: `https://cards.test/share/${own}`, made: false, viewers: { copy: true, export: false } });
    // shared with somebody already: the same for all
    await ada.call("POST", "sets/three/people", { who: "bob" });
    expect((await ask("three", { make: true })).failed).toContain('"copy": true, "export": false');
    expect((await now("three")).link).toBe(null);
    expect(await ask("three", { make: true, copy: true })).toMatchObject({ made: true, viewers: { copy: true, export: false } });
    // nothing to see, turned off, and another user's agent
    s.db.sql.prepare("UPDATE sets SET doc = json_set(doc, '$.noPictures', json('true')) WHERE id = 'bare'").run();
    expect(await ask("bare", { make: true })).toHaveProperty("failed");
    expect(await testAgent(s, "Bob", "Other")("share_link", { set: "one" })).toHaveProperty("failed");
    await ada.call("DELETE", "sets/one/agents");
    expect(await ask("one")).toHaveProperty("failed");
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
    expect((await eve.call("POST", "sets/one/link", {})).code).toBe("gone");
    await eve.call("DELETE", "sets/one/link");
    expect((await visit(s, id)).cards).toHaveLength(1);
    expect((await s.browser().call("POST", "sets/one/link", {})).code).toBe("login");
    await ada.call("DELETE", "sets/one/link");
    expect(await codeOf(visit(s, id))).toBe("ended");
    expect(await link(ada, "one")).not.toBe(id);
    expect(await codeOf(visit(s, "0".repeat(32)))).toBe("ended");
    expect(await codeOf(visit(s, "x"))).toBe("ended");
  });

  it("lets the owner say whether viewers are offered a copy", async () => {
    const s = testServer(), ada = await testUser(s, "Ada");
    await save(ada, "one", { a: card("A") });
    const id = await link(ada, "one");
    expect((await visit(s, id)).copy).toBe(true);
    expect(await ada.call("POST", "sets/one/link", { copy: false })).toMatchObject({ link: id, copy: false });
    expect(await ada.call("POST", "sets/one/link", {})).toMatchObject({ link: id, copy: false });
    expect((await visit(s, id)).copy).toBe(false);
  });

  it("lets the owner say whether viewers may export and print, apart from copying", async () => {
    const s = testServer(), ada = await testUser(s, "Ada");
    await save(ada, "one", { a: card("A") });
    const id = await link(ada, "one");
    expect(await ada.call("GET", "sets/one/link")).toMatchObject({ copy: true, export: false });
    expect((await visit(s, id)).export).toBe(false);
    expect(await ada.call("POST", "sets/one/link", { export: true })).toMatchObject({ link: id, copy: true, export: true });
    expect(await ada.call("POST", "sets/one/link", { copy: false })).toMatchObject({ link: id, copy: false, export: true });
    expect(await visit(s, id)).toMatchObject({ copy: false, export: true });
  });

  it("is only for a set with its pictures in the cloud, and ends when they leave it", async () => {
    const s = testServer(), ada = await testUser(s, "Ada");
    await save(ada, "one", { a: card("A") }, { noPictures: true });
    expect(await ada.call("POST", "sets/one/link", {})).toMatchObject({ status: 409, code: "pictures" });
    await save(ada, "one", { a: card("A") });
    const id = await link(ada, "one");
    await save(ada, "one", { a: card("B") });
    expect((await visit(s, id)).cards).toHaveLength(1);
    await save(ada, "one", { a: card("B") }, { noPictures: true });
    expect(await codeOf(visit(s, id))).toBe("ended");
  });

  it("gets its new column where the table is already, and keeps the links", async () => {
    const s = testServer(), ada = await testUser(s, "Ada");
    await save(ada, "one", { a: card("A") });
    const id = await link(ada, "one");
    s.db.sql.exec(`${BEFORE_GRANTS}; ALTER TABLE shares DROP COLUMN export; DROP TRIGGER shares_bare; DROP TABLE links`);
    s.env.DB = { prepare: s.db.prepare, batch: s.db.batch }; // as after a deploy
    expect(await visit(s, id)).toMatchObject({ copy: true, export: false });
    expect((await ada.call("POST", "sets/one/link", { export: true })).export).toBe(true);
    await save(ada, "one", { a: card("A") }, { noPictures: true });
    expect(await codeOf(visit(s, id))).toBe("ended");
  });

  it("gets its table where the others are already", async () => {
    const s = testServer();
    await testUser(s, "Ada");
    s.db.sql.exec(`${BEFORE_GRANTS}; DROP TRIGGER shares_trash; DROP TRIGGER shares_gone; DROP TRIGGER shares_bare; DROP TABLE shares; DROP TABLE links; DELETE FROM settings WHERE key = 'shares'; UPDATE settings SET value = 0 WHERE key = 'signups'`);
    const db = { prepare: s.db.prepare, batch: s.db.batch }; // as after a deploy
    await prepareTables(db);
    expect(s.db.sql.prepare("SELECT * FROM shares").all()).toEqual([]);
    expect(s.db.sql.prepare("SELECT value FROM settings WHERE key = 'signups'").get()).toEqual({ value: 0 });
    expect(s.db.sql.prepare("SELECT name FROM users").all()).toEqual([{ name: "Ada" }]);
  });

  it("can be copied into a library, all of it under new ids", async () => {
    const s = testServer(), ada = await testUser(s, "Ada"), art = picture(1), back = picture(2);
    for (const p of [art, back]) await send(ada, p);
    await save(ada, "one", { a: { ...card("A", art.hash), link: "l", reverse: "b" }, b: { ...card("B"), link: "l" } }, { backs: { portrait: back.hash }, order: ["b", "a"] });
    const lib = new Library(memoryStore()), id = await copyShared(await visit(s, await link(ada, "one")), lib), cards = lib.cardsOf(id);
    expect(lib.set(id)).toMatchObject({ name: "The one", backs: { portrait: back.hash } });
    expect(cards.map((c) => c.doc.title.map((n) => (n.t === "c" ? n.c : "")).join(""))).toEqual(["B", "A"]);
    expect([cards[1]!.reverse, cards[1]!.link]).toEqual([cards[0]!.id, cards[0]!.link]);
    expect(cards.map((c) => c.id)).not.toContain("a");
    expect(await lib.lacking(id)).toEqual([]);
  });

  it("ends with the set, and doesn't come back with it", async () => {
    const s = testServer(), ada = await testUser(s, "Ada");
    await save(ada, "one", { a: card("A") });
    const id = await link(ada, "one");
    await ada.call("DELETE", "sets/one");
    expect(await codeOf(visit(s, id))).toBe("ended");
    expect((await ada.call("POST", "sets/one/link", {})).code).toBe("gone");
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
    expect((await ada.call("POST", "sets/one/link", {})).code).toBe("closed");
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
