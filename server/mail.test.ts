import { describe, expect, it } from "vitest";
import { DAY, LIMITS } from "./db";
import { BEFORE_GRANTS, keyOf, testServer, testUser } from "./testing";

interface Email {
  to: string[];
  subject: string;
  text: string;
}
/** A server that sends emails, and what it sent. `down`: Resend refuses. */
function mailServer() {
  const sent: Email[] = [], state = { down: false, idToken: "" };
  const s = testServer(async (url, init) => {
    if (!String(url).startsWith("https://api.resend.com/")) return Response.json({ success: true, id_token: state.idToken });
    if (state.down) return new Response("no", { status: 500 });
    sent.push(JSON.parse(init!.body as string) as Email);
    return Response.json({ id: "1" });
  });
  Object.assign(s.env, { RESEND_KEY: "key", MAIL_FROM: "Cards <a@b.test>" });
  const tokens = (e = sent.at(-1)!) => [...e.text.matchAll(/https:\/\/cards\.test\/email\.html#([0-9a-f]{64})/g)].map((m) => m[1]!);
  const signUp = async (name: string, email: string, ip?: string) => {
    const b = s.browser(ip), r = await b.call<{ recovery: string; mail?: boolean }>("POST", "signup", { name, key: keyOf(name), human: "y", email });
    return { ...b, r };
  };
  /** An account with a confirmed address. */
  const confirmed = async (name: string, email: string, ip?: string) => {
    const b = await signUp(name, email, ip);
    expect((await s.browser().call("POST", "email/confirm", { token: tokens()[0] })).status).toBe(200);
    return b;
  };
  const emailOf = (name: string) => (s.db.sql.prepare("SELECT email FROM users WHERE name = ?").get(name) as { email: string | null }).email;
  const forgot = (who: string, ip = "9.9.9.9") => s.browser(ip).call("POST", "forgot", { who, human: "y" });
  return { s, sent, state, tokens, signUp, confirmed, emailOf, forgot };
}

describe("email", () => {
  it("is off without a key, and signing up goes on without it", async () => {
    const s = testServer(), b = await testUser(s, "Ada");
    expect(await b.call("GET", "me")).toMatchObject({ mail: false });
    expect((await b.call("POST", "email", { email: "a@b.co", key: keyOf("Ada") })).code).toBe("off");
    expect((await b.call("POST", "forgot", { who: "ada", human: "y" })).code).toBe("off");
  });

  it("is optional, and has to look like an address", async () => {
    const m = mailServer();
    expect((await m.signUp("Ada", "")).r).toMatchObject({ status: 200 });
    expect(m.sent).toEqual([]);
    for (const bad of ["ada", "a@b", "a b@c.de", "a@b.co, c@d.co", "<a@b.co>"]) expect((await m.signUp("Eve", bad)).r).toMatchObject({ status: 400, code: "email" });
  });

  it("counts only once it is confirmed, and the link works once", async () => {
    const m = mailServer(), a = await m.signUp("Ada", " Ada@Example.com ");
    expect(a.r.mail).toBe(true);
    expect(m.sent[0]).toMatchObject({ to: ["ada@example.com"] });
    expect(m.emailOf("Ada")).toBeNull();
    expect(await a.call("GET", "account")).toMatchObject({ pending: "ada@example.com" });
    const token = m.tokens()[0], other = m.s.browser();
    expect(JSON.stringify(m.s.db.sql.prepare("SELECT * FROM links").all())).not.toContain(token);
    expect(await other.call("POST", "email/link", { token })).toMatchObject({ what: "confirm", name: "Ada", email: "ada@example.com" });
    expect(m.emailOf("Ada")).toBeNull(); // looking isn't confirming
    expect((await other.call("POST", "reset", { token, key: keyOf("x") })).status).toBe(400);
    expect((await other.call("POST", "email/confirm", { token })).status).toBe(200);
    expect(m.emailOf("Ada")).toBe("ada@example.com");
    expect(await a.call("GET", "account")).toMatchObject({ pending: null });
    expect((await other.call("POST", "email/confirm", { token })).code).toBe("gone");
  });

  it("an account is made even if the email can't be sent, which can be tried again", async () => {
    const m = mailServer();
    m.state.down = true;
    const a = await m.signUp("Ada", "a@b.co");
    expect(a.r).toMatchObject({ status: 200, mail: false });
    expect((await a.call("POST", "email/again", {})).code).toBe("mail");
    m.state.down = false;
    expect((await a.call("POST", "email/again", {})).status).toBe(200);
    expect(m.tokens()).toHaveLength(1);
  });

  it("changing needs the password; the old address stays until the new one is confirmed", async () => {
    const m = mailServer(), a = await m.confirmed("Ada", "old@b.co");
    expect((await a.call("POST", "email", { email: "new@b.co", key: keyOf("no") })).code).toBe("wrong");
    expect((await a.call("POST", "email", { email: "newer@b.co", key: keyOf("Ada") })).status).toBe(200);
    const first = m.tokens()[0];
    expect((await a.call("POST", "email", { email: "new@b.co", key: keyOf("Ada") })).status).toBe(200);
    expect((await a.call("POST", "email/confirm", { token: first })).code).toBe("gone"); // only the last one
    expect(m.emailOf("Ada")).toBe("old@b.co");
    await m.forgot("ada");
    const old = m.tokens()[0], link = m.tokens(m.sent.at(-2))[0];
    await a.call("POST", "email/confirm", { token: link });
    expect(m.emailOf("Ada")).toBe("new@b.co");
    expect((await a.call("POST", "reset", { token: old, key: keyOf("x") })).code).toBe("gone"); // sent to the old address
  });

  it("can be taken away: first the one that waits, then the confirmed one", async () => {
    const m = mailServer(), a = await m.confirmed("Ada", "a@b.co");
    await a.call("POST", "email", { email: "c@d.co", key: keyOf("Ada") });
    await a.call("POST", "email/remove", {});
    expect(await a.call("GET", "account")).toMatchObject({ pending: null });
    expect(m.emailOf("Ada")).toBe("a@b.co");
    await a.call("POST", "email/remove", {});
    expect(m.emailOf("Ada")).toBeNull();
  });

  it("sends few emails to one address and in all", async () => {
    const m = mailServer();
    for (let i = 0; i < 5; i++) await m.signUp(`user${i}`, "victim@b.co", `1.1.1.${i}`);
    expect(m.sent).toHaveLength(LIMITS.confirmsPerAddress);
    for (let i = 0; i < 50; i++) await m.signUp(`other${i}`, `x${i}@b.co`, `2.2.2.${i}`);
    expect(m.sent.length).toBeLessThanOrEqual(LIMITS.confirmsPerDay);
    // sign-ups leave room for new passwords
    await m.s.browser().call("POST", "email/confirm", { token: m.tokens()[0] });
    const before = m.sent.length;
    await m.forgot(m.sent.at(-1)!.to[0]!);
    expect(m.sent).toHaveLength(before + 1);
  });
});

describe("a new password by email", () => {
  it("works once, ends all sessions, logs nobody in, and changes the recovery code", async () => {
    const m = mailServer(), a = await m.confirmed("Ada", "a@b.co"), b = m.s.browser();
    expect((await m.forgot("ADA")).status).toBe(200);
    const token = m.tokens()[0];
    expect(await b.call("POST", "email/link", { token })).toMatchObject({ what: "reset", name: "Ada" });
    expect((await b.call("POST", "email/confirm", { token })).status).toBe(400);
    const r = await b.call<{ recovery: string }>("POST", "reset", { token, key: keyOf("new") });
    expect(r.recovery).toMatch(/^([A-Z2-9]{5}-){3}/);
    expect(await b.call("GET", "me")).toMatchObject({ user: null });
    expect(await a.call("GET", "me")).toMatchObject({ user: null });
    expect((await b.call("POST", "reset", { token, key: keyOf("again") })).code).toBe("gone");
    expect((await b.call("POST", "login", { name: "ada", key: keyOf("Ada") })).code).toBe("wrong");
    expect((await b.call("POST", "login", { name: "ada", key: keyOf("new") })).status).toBe(200);
    expect((await b.call("POST", "recover", { name: "ada", code: a.r.recovery, key: keyOf("x") })).code).toBe("wrong");
  });

  it("ends after a while, and when the password changes otherwise", async () => {
    const m = mailServer(), a = await m.confirmed("Ada", "a@b.co");
    await m.forgot("ada");
    const first = m.tokens()[0];
    await a.call("POST", "password", { key: keyOf("Ada"), next: keyOf("two") });
    expect((await a.call("POST", "reset", { token: first, key: keyOf("x") })).code).toBe("gone");
    await m.forgot("ada");
    m.s.now += LIMITS.resetMinutes * 60_000 + 1;
    expect((await a.call("POST", "reset", { token: m.tokens()[0], key: keyOf("x") })).code).toBe("gone");
  });

  it("doesn't tell who has an account, and writes only to confirmed addresses", async () => {
    const m = mailServer();
    await m.confirmed("Ada", "a@b.co");
    await m.signUp("Eve", "eve@b.co");
    m.sent.length = 0;
    const real = await m.forgot("a@b.co");
    expect(m.sent).toHaveLength(1);
    for (const who of ["nobody", "eve", "eve@b.co", "", "%"]) expect(await m.forgot(who)).toEqual(real);
    expect(m.sent).toHaveLength(1);
    m.s.db.sql.exec("UPDATE users SET status = 'suspended'");
    expect(await m.forgot("ada")).toEqual(real);
    expect(m.sent).toHaveLength(1);
  });

  it("has a link for each account of an address, and needs the check for bots", async () => {
    const m = mailServer();
    await m.confirmed("Ada", "a@b.co");
    await m.confirmed("Bob", "a@b.co");
    await m.forgot("a@b.co");
    expect(m.tokens()).toHaveLength(2);
    expect((await m.s.browser().call("POST", "forgot", { who: "ada" })).code).toBe("human");
  });

  it("is limited for each account and each asker", async () => {
    const m = mailServer();
    await m.confirmed("Ada", "a@b.co");
    m.sent.length = 0;
    for (let i = 0; i < 8; i++) await m.forgot("ada", `3.3.3.${i}`);
    expect(m.sent).toHaveLength(LIMITS.resetsPerUser);
    for (let i = 0; i < LIMITS.resetsPerAddress; i++) await m.forgot("x");
    expect((await m.forgot("x")).code).toBe("slow");
    m.s.now += DAY + 1;
    await m.forgot("ada");
    expect(m.sent).toHaveLength(LIMITS.resetsPerUser + 1);
  });
});

describe("email with Google", () => {
  const google = async (m: ReturnType<typeof mailServer>, b: ReturnType<ReturnType<typeof testServer>["browser"]>, email: string, start = "/api/google/start") => {
    const to = new URL((await b.fetch(start)).headers.get("location")!);
    m.state.idToken = `x.${Buffer.from(JSON.stringify({ iss: "https://accounts.google.com", aud: "id", exp: 9e9, nonce: to.searchParams.get("nonce"), sub: email, email, email_verified: true })).toString("base64url")}.x`;
    await b.fetch(`/api/google/back?code=1&state=${to.searchParams.get("state")}`);
  };

  it("Google's own address needs no link; another does; none is fine", async () => {
    const m = mailServer();
    for (const [name, typed, kept, emails] of [["Ada", "Ada@gmail.com", "ada@gmail.com", 0], ["Bob", "bob@b.co", null, 1], ["Cyd", "", null, 1]] as const) {
      const b = m.s.browser();
      await google(m, b, `${name}@gmail.com`);
      expect(await b.call("GET", "google/new")).toMatchObject({ email: `${name.toLowerCase()}@gmail.com` });
      expect((await b.call("POST", "google/signup", { name, email: typed })).status).toBe(200);
      expect(m.emailOf(name)).toBe(kept);
      expect(m.sent).toHaveLength(emails);
    }
  });

  it("adding Google confirms the address that waits, and never replaces another", async () => {
    const m = mailServer(), a = await m.signUp("Ada", "ada@gmail.com"), b = await m.confirmed("Bob", "bob@b.co");
    await google(m, a, "ada@gmail.com", "/api/google/start?link");
    expect(m.emailOf("Ada")).toBe("ada@gmail.com");
    expect(await a.call("GET", "account")).toMatchObject({ pending: null });
    await google(m, b, "bob@gmail.com", "/api/google/start?link");
    expect(m.emailOf("Bob")).toBe("bob@b.co");
  });
});

it("a database from before gets what is new, and an account takes its links with it", async () => {
  const m = mailServer(), a = await m.signUp("Ada", "a@b.co");
  expect(m.s.db.sql.prepare("SELECT * FROM links").all()).toHaveLength(1);
  await a.call("POST", "account/delete", { name: "ada", key: keyOf("Ada") });
  expect(m.s.db.sql.prepare("SELECT * FROM links").all()).toEqual([]);
  // as the live one is now: the same tables without the new one
  m.s.db.sql.exec(`${BEFORE_GRANTS}; DROP TABLE links; DROP INDEX users_email`);
  m.s.env.DB = { prepare: (q) => m.s.db.prepare(q), batch: (l) => m.s.db.batch(l) };
  expect((await m.signUp("Bob", "b@b.co")).r).toMatchObject({ status: 200, mail: true });
});
