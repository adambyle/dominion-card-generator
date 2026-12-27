import { createHmac } from "node:crypto";
import { expect, it } from "vitest";
import { prepareTables } from "./db";
import { BEFORE_SUPPORT, testServer, testUser } from "./testing";

const PAGE = "https://buymeacoffee.com/someone";
function supportServer() {
  const s = testServer();
  Object.assign(s.env, { SUPPORT_SECRET: "hook", SUPPORT_PAGE: PAGE });
  const anyone = s.browser(), numbers = () => anyone.call("GET", "support");
  /** As Buy Me a Coffee sends it: from no site. */
  const hook = async (type: string, data: object, more: object = {}, secret = "hook") => {
    const body = JSON.stringify({ event_id: 1, type, live_mode: true, created: 1, attempt: 1, data, ...more });
    return (await anyone.fetch("/api/support/paid", { method: "POST", body, headers: { origin: "", "content-type": "application/json", "x-signature-sha256": createHmac("sha256", secret).update(body).digest("hex") } })).status;
  };
  const gift = (id: string, amount = 5, more: object = {}) => ({ id: 1, transaction_id: id, amount, currency: "USD", application_fee: amount * 0.05, created_at: s.now / 1000, supporter_name: "Alex Secret", supporter_email: "alex@example.com", support_note: "Hi", ...more });
  const rows = () => s.db.sql.prepare("SELECT * FROM support").all();
  const events = () => s.db.sql.prepare("SELECT what, detail FROM events WHERE what LIKE 'support%'").all().map((e) => `${e.what} ${e.detail}`);
  return { s, numbers, hook, gift, rows, events };
}

it("counts contributions after fees, each once, and forgets who paid", async () => {
  const { numbers, hook, gift, rows } = supportServer();
  expect(await numbers()).toEqual({ status: 200, cost: 500, paid: 0, carried: 0, link: PAGE });
  expect(await hook("donation.created", gift("a"))).toBe(204);
  expect(await hook("donation.created", gift("a"), { event_id: 2, attempt: 2 })).toBe(204);
  expect(await numbers()).toMatchObject({ paid: 428 }); // 5.00 - 0.25 - 0.17 - 0.30
  await hook("donation.created", gift("b", 0.1)); // less than its fees
  expect(await numbers()).toMatchObject({ paid: 428 });
  expect(rows()).toHaveLength(2);
  expect(JSON.stringify(rows())).not.toMatch(/alex|hi"/i);
});

it("takes refunds back, also one that arrives before its payment", async () => {
  const { numbers, hook, gift } = supportServer();
  await hook("donation.created", gift("a"));
  await hook("donation.refunded", gift("a"));
  await hook("donation.refunded", gift("b"));
  await hook("donation.created", gift("b"));
  expect(await numbers()).toMatchObject({ paid: 0 });
});

it("refuses what isn't signed, and counts neither tests nor what it doesn't know", async () => {
  const { s, numbers, hook, gift, rows, events } = supportServer();
  expect(await hook("donation.created", gift("a"), {}, "wrong")).toBe(403);
  expect((await s.browser().call("POST", "support/paid", gift("a"))).status).toBe(403);
  expect(await hook("donation.created", gift("a"), { live_mode: false })).toBe(204);
  expect(await hook("membership.started", gift("a"))).toBe(204);
  expect(await hook("donation.created", gift("a", 5, { currency: "EUR" }))).toBe(204);
  expect(await hook("donation.created", gift("a", 5, { amount: null }))).toBe(204);
  expect(rows()).toEqual([]);
  expect(await numbers()).toMatchObject({ paid: 0 });
  expect(events()).toEqual(["support: test message arrived donation.created", "support: not counted membership.started", "support: not counted donation.created, 5 EUR", "support: not counted donation.created, no amount"]);
});

it("carries over what is more than a month's cost, but not what is missing", async () => {
  const { s, numbers, hook, gift } = supportServer();
  await hook("donation.created", gift("a", 20)); // 18.02 after fees, in December
  s.now = Date.UTC(2027, 0, 1);
  expect(await numbers()).toMatchObject({ cost: 500, paid: 0, carried: 1802 - 500 });
  s.now = Date.UTC(2027, 3, 30);
  expect(await numbers()).toMatchObject({ carried: 0 }); // January to March took it all
  await hook("donation.created", gift("b"));
  expect(await numbers()).toMatchObject({ paid: 428, carried: 0 });
  s.now = Date.UTC(2027, 4, 1);
  expect(await numbers()).toMatchObject({ paid: 0, carried: 0 });
});

it("lets only an admin set the cost and correct the sum", async () => {
  const { s, numbers } = supportServer(), ada = await testUser(s, "Ada"), bob = await testUser(s, "Bob");
  s.db.sql.exec("UPDATE users SET role = 'admin' WHERE name = 'Ada'");
  expect((await bob.call("GET", "admin/support")).status).toBe(403);
  expect((await bob.call("POST", "admin/support", { cost: 0 })).status).toBe(403);
  expect((await ada.call("POST", "admin/support", { cost: -1 })).status).toBe(400);
  expect((await ada.call("POST", "admin/support", { correction: 0.5 })).status).toBe(400);
  await ada.call("POST", "admin/support", { cost: 750 });
  await ada.call("POST", "admin/support", { correction: 300, note: "By hand" });
  await ada.call("POST", "admin/support", { correction: -100 });
  expect(await numbers()).toMatchObject({ cost: 750, paid: 200 });
  expect(await ada.call("GET", "admin/support")).toMatchObject({ on: true, cost: 750, paid: 200, payments: [{ amount: 300, gross: null, note: "By hand" }, { amount: -100 }] });
  await ada.call("POST", "admin/support", { cost: 0 });
  expect(await numbers()).toEqual({ status: 200 });
});

it("shows nothing until it is set up, and works without accounts", async () => {
  const { s, numbers, hook, gift } = supportServer();
  delete s.env.SECRET;
  expect(await numbers()).toMatchObject({ cost: 500 });
  s.env.SUPPORT_PAGE = "javascript:alert(1)";
  expect(await numbers()).toEqual({ status: 200 });
  s.env.SUPPORT_PAGE = PAGE;
  delete s.env.SUPPORT_SECRET;
  expect(await numbers()).toEqual({ status: 200 });
  expect(await hook("donation.created", gift("a"))).toBe(404);
});

it("gets its tables where the others are already", async () => {
  const { s, numbers } = supportServer();
  await testUser(s, "Ada");
  s.db.sql.exec(BEFORE_SUPPORT);
  const db = { prepare: s.db.prepare, batch: s.db.batch }; // as after a deploy
  await prepareTables(db);
  s.env.DB = db;
  expect(await numbers()).toMatchObject({ cost: 500, paid: 0 });
  expect(s.db.sql.prepare("SELECT name FROM users").all()).toEqual([{ name: "Ada" }]);
});
