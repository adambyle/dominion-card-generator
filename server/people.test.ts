import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { newDoc } from "../src/editor/model";
import { readShared } from "../src/share/load";
import { DAY, LIMITS, prepareTables } from "./db";
import { BEFORE_EDITORS, keyOf, testServer, testUser } from "./testing";

type User = Pick<Awaited<ReturnType<typeof testUser>>, "fetch" | "call">;
type State = { link: string | null; copy: boolean; export: boolean; people: { id: string; who: string }[]; code?: string };
interface Email {
  to: string[];
  subject: string;
  text: string;
}
const save = async (u: User, set: string, doc = {}) => {
  const card = { doc: newDoc(), created: 1, modified: 1 };
  expect((await u.call("POST", `sets/${set}`, { create: true, set: { base: 1e9, doc: { name: `The ${set}`, created: 1, order: ["a"], ...doc } }, cards: [{ id: "a", base: 1e9, doc: card }] })).status).toBe(200);
};
const visit = (u: User, id: string) => readShared(id, (path, init) => u.fetch(path, init));
const codeOf = (p: Promise<unknown>) => p.then(() => "fine", (e: { code: string }) => e.code);
const share = (u: User, who: string, set = "one") => u.call<State>("POST", `sets/${set}/people`, { who });
const mine = async (u: User) => (await u.call<{ sets: { id: string; name: string; by: string; count: number }[] }>("GET", "shared/mine")).sets;

async function start() {
  const sent: Email[] = [], google = { token: "" };
  const s = testServer(async (url, init) => {
    if (String(url).startsWith("https://api.resend.com/")) sent.push(JSON.parse(init!.body as string) as Email);
    return Response.json({ success: true, id_token: google.token });
  });
  Object.assign(s.env, { RESEND_KEY: "key", MAIL_FROM: "Cards <a@b.test>" });
  const ada = await testUser(s, "Ada", "1.1.1.1"), bob = await testUser(s, "Bob", "2.2.2.2"), eve = await testUser(s, "Eve", "3.3.3.3");
  await save(ada, "one");
  const linkIn = (page: string, e = sent.at(-1)!) => new RegExp(`https://cards\\.test/${page}\\.html#(\\w+)`).exec(e.text)![1]!;
  const giveEmail = async (u: User, name: string, email: string) => {
    await u.call("POST", "email", { email, key: keyOf(name) });
    await u.call("POST", "email/confirm", { token: linkIn("email") });
    sent.length = 0;
  };
  return { s, sent, google, ada, bob, eve, linkIn, giveEmail };
}

describe("sharing with people", () => {
  it("lets one user see the set as it is, and nobody else", async () => {
    const { s, ada, bob, eve } = await start();
    await save(ada, "two");
    const { people } = await share(ada, " BOB ");
    expect(people).toEqual([{ id: expect.stringMatching(/^p[0-9a-f]{32}$/), who: "Bob", edit: false }]);
    const id = people[0]!.id;
    expect((await visit(bob, id)).set.name).toBe("The one");
    expect((await visit(bob, id)).by).toBe("Ada");
    expect(await mine(bob)).toMatchObject([{ id, name: "The one", by: "Ada", count: 1 }]);
    expect(await mine(eve)).toEqual([]);
    expect(await codeOf(visit(eve, id))).toBe("other");
    expect(await codeOf(visit(s.browser(), id))).toBe("login");
    expect((await visit(ada, id)).cards).toHaveLength(1); // the owner may look
    const r = await eve.fetch(`/api/shared/pictures?picture=${"0".repeat(64)}`, { headers: { "x-share": id } });
    expect(r.status).toBe(403);
    expect(await codeOf(visit(bob, id.slice(1)))).toBe("ended"); // it is no link for everybody
  });

  it("can't be used to change the set", async () => {
    const { ada, bob } = await start();
    await share(ada, "bob");
    expect((await bob.call("GET", "sets/one")).status).not.toBe(200);
    expect((await share(bob, "eve")).code).toBe("gone");
    expect((await bob.call<State>("GET", "sets/one/link")).people).toEqual([]);
  });

  it("goes to whoever has confirmed the address, now or later, and doesn't tell the owner", async () => {
    const { ada, bob, eve, giveEmail } = await start();
    await giveEmail(bob, "Bob", "bob@b.co");
    const a = await share(ada, "Bob@b.co"), b = await share(ada, "eve@b.co");
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(b.people.map((p) => p.who).sort()).toEqual(["bob@b.co", "eve@b.co"]); // not the usernames
    expect(await mine(bob)).toHaveLength(1);
    const id = b.people.find((p) => p.who === "eve@b.co")!.id;
    await eve.call("POST", "email", { email: "eve@b.co", key: keyOf("Eve") });
    expect(await mine(eve)).toEqual([]); // typing it isn't enough
    expect(await codeOf(visit(eve, id))).toBe("other");
    await giveEmail(eve, "Eve", "eve@b.co");
    expect(await mine(eve)).toHaveLength(1);
    expect((await visit(eve, id)).cards).toHaveLength(1);
    await eve.call("POST", "email/remove", {});
    expect(await codeOf(visit(eve, id))).toBe("other");
  });

  it("says when a name is wrong, and has limits", async () => {
    const { ada } = await start();
    expect((await share(ada, "nobody")).code).toBe("nobody");
    expect((await share(ada, "ada")).code).toBe("self");
    expect((await share(ada, "")).code).toBe("who");
    expect((await share(ada, "a@b")).code).toBe("email");
    expect((await share(ada, "bob", "none")).code).toBe("gone");
    for (let i = 0; i < LIMITS.peoplePerDay; i++) await share(ada, "nobody");
    expect((await share(ada, "bob")).code).toBe("slow");
  });

  it("ends when a person is removed, only by the owner, and leaves the link and the others", async () => {
    const { s, ada, bob, eve } = await start();
    const { link } = await ada.call<State>("POST", "sets/one/link", {});
    await share(ada, "bob");
    const { people } = await share(ada, "eve"), [b, e] = ["Bob", "Eve"].map((n) => people.find((p) => p.who === n)!.id);
    await eve.call("DELETE", `people/${b}`);
    expect((await visit(bob, b!)).cards).toHaveLength(1);
    await ada.call("DELETE", `people/${b}`);
    expect(await codeOf(visit(bob, b!))).toBe("ended");
    expect((await visit(eve, e!)).cards).toHaveLength(1);
    await ada.call("DELETE", "sets/one/link");
    expect(await codeOf(visit(s.browser(), link!))).toBe("ended");
    expect((await visit(eve, e!)).cards).toHaveLength(1);
  });

  it("offers all viewers the same, whichever way came first", async () => {
    const { s, ada, bob } = await start();
    const id = (await share(ada, "bob")).people[0]!.id;
    expect(await ada.call("POST", "sets/one/allow", { copy: false, export: true })).toMatchObject({ link: null, copy: false, export: true });
    expect(await visit(bob, id)).toMatchObject({ copy: false, export: true });
    const { link } = await ada.call<State>("POST", "sets/one/link", {});
    expect(await visit(s.browser(), link!)).toMatchObject({ copy: false, export: true });
    await ada.call("POST", "sets/one/allow", { copy: true });
    expect([(await visit(bob, id)).copy, (await visit(s.browser(), link!)).copy]).toEqual([true, true]);
  });

  it("ends with the set, with its pictures, and with either account", async () => {
    const { s, ada, bob } = await start(), grants = () => s.db.sql.prepare("SELECT * FROM grants").all();
    await share(ada, "bob");
    await save(ada, "one", { noPictures: true });
    expect(grants()).toEqual([]);
    expect((await share(ada, "bob")).code).toBe("pictures");
    await save(ada, "one");
    await share(ada, "bob");
    await ada.call("DELETE", "sets/one");
    expect(grants()).toEqual([]);
    await save(ada, "two");
    const id = (await share(ada, "bob", "two")).people[0]!.id;
    s.db.sql.exec("UPDATE users SET status = 'suspended' WHERE name = 'Ada'");
    expect(await mine(bob)).toEqual([]);
    expect(await codeOf(visit(bob, id))).toBe("ended");
    s.db.sql.exec("UPDATE users SET status = 'active'; UPDATE settings SET value = 0 WHERE key = 'shares'");
    expect(await codeOf(visit(bob, id))).toBe("closed");
    expect((await share(ada, "eve", "two")).code).toBe("closed");
    await bob.call("POST", "account/delete", { name: "bob", key: keyOf("Bob") });
    expect(grants()).toEqual([]);
  });

  it("can be taken out of the list, and sharing again doesn't bring it back", async () => {
    const { ada, bob, eve } = await start();
    const id = (await share(ada, "bob")).people[0]!.id;
    await eve.call("DELETE", `shared/${id}`);
    expect(await mine(bob)).toHaveLength(1);
    await bob.call("DELETE", `shared/${id}`);
    expect(await mine(bob)).toEqual([]);
    expect((await share(ada, "bob")).people).toHaveLength(1);
    expect(await mine(bob)).toEqual([]);
  });
});

describe("emails about sharing", () => {
  it("go once to a confirmed address, without anything the sender wrote", async () => {
    const { ada, bob, sent, giveEmail, linkIn } = await start();
    await share(ada, "eve"); // has no address
    await share(ada, "stranger@b.co");
    expect(sent).toEqual([]);
    await giveEmail(bob, "Bob", "bob@b.co");
    const { people } = await share(ada, "bob");
    await share(ada, "bob");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: ["bob@b.co"], subject: "Ada shared a set of cards with you" });
    expect(sent[0]!.text).not.toContain("The one");
    expect(linkIn("share")).toBe(people.find((p) => p.who === "Bob")!.id);
  });

  it("stop with the link in them, or in the account", async () => {
    const { s, ada, bob, sent, giveEmail, linkIn } = await start(), wants = async () => (await bob.call<{ user: { notify: boolean } }>("GET", "me")).user.notify;
    await giveEmail(bob, "Bob", "bob@b.co");
    for (const x of ["two", "three", "four"]) await save(ada, x);
    expect(await wants()).toBe(true);
    await share(ada, "bob");
    const token = linkIn("email");
    expect(await s.browser().call("POST", "email/link", { token })).toMatchObject({ what: "quiet" });
    expect((await s.browser().call("POST", "email/confirm", { token })).status).toBe(400);
    expect((await s.browser().call("POST", "reset", { token, key: keyOf("x") })).status).toBe(400);
    expect((await s.browser().call("POST", "email/quiet", { token })).status).toBe(200);
    expect(await wants()).toBe(false);
    await share(ada, "bob", "two");
    expect(sent).toHaveLength(1);
    await giveEmail(bob, "Bob", "new@b.co"); // another address doesn't turn them on again
    await share(ada, "bob", "three");
    expect(sent).toHaveLength(0);
    await bob.call("POST", "email/notify", { on: true });
    await share(ada, "bob", "four");
    expect(sent).toHaveLength(1);
  });

  it("don't go to who gave the address before there were any", async () => {
    const { s, ada, bob, sent, giveEmail } = await start();
    await giveEmail(bob, "Bob", "bob@b.co");
    s.db.sql.exec("UPDATE users SET notify = NULL");
    await share(ada, "bob");
    expect(sent).toEqual([]);
    expect(await mine(bob)).toHaveLength(1);
  });

  it("are few for each user", async () => {
    const { s, ada, bob, sent, giveEmail } = await start();
    await giveEmail(bob, "Bob", "bob@b.co");
    for (let i = 0; i < 8; i++) {
      await save(ada, `s${i}`);
      await share(ada, "bob", `s${i}`);
    }
    expect(sent).toHaveLength(LIMITS.noticesPerUser);
    s.now += DAY + 1;
    await save(ada, "later");
    await share(ada, "bob", "later");
    expect(sent).toHaveLength(LIMITS.noticesPerUser + 1);
  });
});

it("Google leads back to the shared set", async () => {
  const { s, ada, google } = await start(), id = (await share(ada, "eve")).people[0]!.id;
  const come = async (start: string) => {
    const b = s.browser(), to = new URL((await b.fetch(start)).headers.get("location")!);
    google.token = `x.${Buffer.from(JSON.stringify({ iss: "https://accounts.google.com", aud: "id", exp: 9e9, nonce: to.searchParams.get("nonce"), sub: "7" })).toString("base64url")}.x`;
    return (await b.fetch(`/api/google/back?code=1&state=${to.searchParams.get("state")}`)).headers.get("location");
  };
  s.db.sql.exec("UPDATE users SET google = '7' WHERE name = 'Eve'");
  expect(await come(`/api/google/start?share=${id}`)).toBe(`/share.html#${id}`);
  expect(await come("/api/google/start?share=//evil.test")).toBe("/?google=in");
});

describe("people who may edit", () => {
  const edit = (u: User, who: string, set = "one") => u.call<State & { people: { id: string; edit: boolean }[] }>("POST", `sets/${set}/people`, { who, edit: true });
  const card = (n = 1) => ({ doc: newDoc(), created: n, modified: n });
  const listed = async (u: User) => (await u.call<{ shared: { id: string; via: string; by: string; name: string; closed: number }[] | null }>("GET", "sets")).shared;

  it("read and save the set by their grant, and it stays the owner's", async () => {
    const { s, ada, bob, eve } = await start();
    const { people } = await edit(ada, "bob"), via = people[0]!.id;
    expect(people[0]!.edit).toBe(true);
    expect(await listed(bob)).toMatchObject([{ id: "one", via, by: "Ada", name: "The one" }]);
    expect(await mine(bob)).toEqual([]); // it is among their sets instead
    expect(await listed(eve)).toEqual([]);
    expect((await bob.call("GET", `sets/${via}`)).status).toBe(200);
    expect((await eve.call("GET", `sets/${via}`)).code).toBe("ended");
    expect((await eve.call("POST", `sets/${via}`, { cards: [{ id: "a", base: 9, doc: null }] })).code).toBe("ended");
    expect((await bob.call("GET", "sets/one")).code).toBe("gone"); // by its own id it is only the owner's
    expect((await bob.call("POST", `sets/${via}`, { cards: [{ id: "b", base: 0, doc: card() }, { id: "a", base: 9, doc: null }] })).status).toBe(200);
    expect(s.db.sql.prepare("SELECT owner, id, doc IS NULL AS gone FROM cards ORDER BY id").all()).toEqual([{ owner: expect.any(String), id: "a", gone: 1 }, { owner: expect.any(String), id: "b", gone: 0 }]);
    expect(s.db.sql.prepare("SELECT COUNT(DISTINCT owner) AS n FROM cards").get()).toEqual({ n: 1 });
    // the owner is told who deleted a card
    const seen = await ada.call<{ cards: { id: string; by?: string }[] }>("GET", "sets/one?after=0");
    expect(seen.cards.map((c) => [c.id, c.by])).toEqual(expect.arrayContaining([["a", "Bob"], ["b", undefined]]));
  });

  it("can't delete or share it, or take its pictures away", async () => {
    const { ada, bob } = await start(), via = (await edit(ada, "bob")).people[0]!.id;
    for (const path of [via, "one"]) {
      await bob.call("DELETE", `sets/${path}`);
      expect((await bob.call("POST", `sets/${path}/link`, {})).status).not.toBe(200);
      expect((await bob.call("POST", `sets/${path}/people`, { who: "eve" })).status).not.toBe(200);
      expect((await bob.call("GET", `sets/${path}/storage`)).status).not.toBe(200);
    }
    await bob.call("POST", `people/${via}`, { edit: false });
    expect((await bob.call("POST", `sets/${via}`, { set: { base: 1e9, doc: { name: "X", created: 1, order: [], noPictures: true } }, cards: [] })).status).toBe(400);
    expect((await bob.call("GET", `sets/${via}`)).status).toBe(200);
  });

  it("send pictures to the owner's storage, and get only those of the set", async () => {
    const { s, ada, bob } = await start(), via = (await edit(ada, "bob")).people[0]!.id;
    const png = (n: number) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, n]), hash = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
    const put = (u: User, b: Uint8Array, set = "") => u.fetch(`/api/pictures/${hash(b)}${set}`, { method: "PUT", headers: { "content-type": "image/png" }, body: b as BodyInit });
    const get = async (b: Uint8Array) => (await bob.fetch(`/api/pictures/${hash(b)}?set=${via}`)).status;
    expect((await put(ada, png(1))).status).toBe(200);
    expect((await put(bob, png(2), `?set=${via}`)).status).toBe(200);
    expect(s.db.sql.prepare("SELECT COUNT(DISTINCT owner) AS n FROM pictures").get()).toEqual({ n: 1 });
    expect(await get(png(1))).toBe(404); // of another set
    expect(await get(png(2))).toBe(404);
    await bob.call("POST", `sets/${via}`, { cards: [{ id: "b", base: 0, doc: { ...card(), doc: { ...newDoc(), art: { id: hash(png(2)) } } } }] });
    expect(await get(png(2))).toBe(200);
    s.db.sql.exec("UPDATE users SET quota = 1 WHERE name = 'Ada'");
    const full = await put(bob, png(3), `?set=${via}`);
    expect(((await full.json()) as { message: string }).message).toMatch(/owner/);
  });

  it("lose it when the owner says so, and keep it while sharing rests", async () => {
    const { s, ada, bob } = await start(), via = (await edit(ada, "bob")).people[0]!.id;
    const code = async () => (await bob.call("GET", `sets/${via}`)).code;
    s.db.sql.exec("UPDATE settings SET value = 0 WHERE key = 'shares'");
    expect([await code(), await listed(bob)]).toEqual(["closed", null]);
    s.db.sql.exec("UPDATE settings SET value = 1 WHERE key = 'shares'; UPDATE users SET status = 'suspended' WHERE name = 'Ada'");
    expect([await code(), (await listed(bob))![0]!.closed]).toEqual(["closed", 1]);
    s.db.sql.exec("UPDATE users SET status = 'active'");
    await ada.call("POST", `people/${via}`, { edit: false });
    expect([await code(), await listed(bob), (await mine(bob)).length]).toEqual(["ended", [], 1]);
    await edit(ada, "bob"); // sharing it again lets them edit
    expect(await code()).toBe(undefined);
    await ada.call("DELETE", "sets/one");
    expect([await code(), await listed(bob)]).toEqual(["ended", []]);
  });

  it("can give it up", async () => {
    const { ada, bob } = await start(), via = (await edit(ada, "bob")).people[0]!.id;
    await bob.call("DELETE", `shared/${via}`);
    expect((await ada.call<State>("GET", "sets/one/link")).people).toEqual([]);
  });

  it("are up to ten for a set", async () => {
    const { s, ada } = await start();
    for (let i = 0; i < LIMITS.editors; i++) {
      await testUser(s, `User${i}`, `9.9.9.${i}`);
      expect((await edit(ada, `user${i}`)).status).toBe(200);
    }
    expect((await edit(ada, "bob")).code).toBe("many");
    const { people } = await share(ada, "bob"), id = people.find((p) => p.who === "Bob")!.id;
    expect((await ada.call("POST", `people/${id}`, { edit: true })).code).toBe("many");
    expect((await ada.call("POST", `people/${people.find((p) => p.who === "User1")!.id}`, { edit: true })).status).toBe(200); // may already
  });

  it("get the columns in a database that is older", async () => {
    const s = testServer();
    await testUser(s, "Ada");
    s.db.sql.exec(BEFORE_EDITORS);
    const db = { ...s.db };
    await prepareTables(db);
    expect(s.db.sql.prepare("SELECT edit FROM grants").all()).toEqual([]);
    expect(s.db.sql.prepare("SELECT editor FROM cards").all()).toEqual([]);
  });
});
