import { describe, expect, it } from "vitest";
import { newDoc } from "../src/editor/model";
import { readShared } from "../src/share/load";
import { DAY, LIMITS } from "./db";
import { keyOf, testServer, testUser } from "./testing";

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
    expect(people).toEqual([{ id: expect.stringMatching(/^p[0-9a-f]{32}$/), who: "Bob" }]);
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
