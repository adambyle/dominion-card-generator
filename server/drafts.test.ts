import { describe, expect, it } from "vitest";
import { readCardFile } from "../src/library/cardfile";
import { cardName } from "../src/library/library";
import { DAY, LIMITS } from "./db";
import { DRAFT_LIMITS } from "./drafts";
import { testAgent, testServer, testUser } from "./testing";

async function start({ browser = true } = {}) {
  const s = testServer(), opened: string[] = [];
  if (browser) s.env = { ...s.env, BROWSER: { quickAction: async (_, options) => {
    opened.push(options.url as string);
    return Response.json({ success: true, result: { screenshot: "cGlj", content: `<script type="application/json" id="told">{"issues":{}}</script>` } });
  } } };
  const rooms = s.live(), ada = await testUser(s, "Ada", "1.1.1.1"), claude = testAgent(s, "Ada");
  const count = (table: string) => s.db.sql.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()!.n as number;
  return { s, rooms, ada, claude, count, opened };
}
const CARD = { title: "Scrap Yard", types: "Action", cost: "4", text: ["+1 Card", "+2 Actions"] };
const path = (url: string) => new URL(url).pathname;

describe("a card that agents draft", () => {
  it("is a picture and a card file for whoever has the address, and in no set", async () => {
    const { s, claude, count, opened } = await start(), told = await claude("draft_card", { card: CARD });
    expect(told).toMatchObject({ title: "Scrap Yard", looksWrong: [], image: { data: "cGlj" } });
    expect([count("sets"), count("cards")]).toEqual([0, 0]);
    const web = s.browser(), file = await web.fetch(path(told.file));
    expect(file.headers.get("content-disposition")).toMatch(/attachment.*scrap-yard\.json/);
    const read = readCardFile(await file.text(), () => undefined);
    expect([cardName(read.doc), read.doc.art]).toEqual(["Scrap Yard", undefined]);
    expect(await (await web.fetch(path(told.picture))).text()).toBe("pic");
    // the page that draws it reads the card with its pass
    const pass = new URL(opened[0]!).hash.slice(1);
    expect(await (await web.fetch("/api/drawing", { headers: { "x-drawing": pass } })).json()).toMatchObject({ set: { name: "Draft" }, cards: [{ doc: { doc: { title: expect.anything() } } }] });
    expect(JSON.stringify(s.db.sql.prepare("SELECT * FROM drafts").all())).not.toContain(path(told.file).split("/")[3]);
    s.now += DRAFT_LIMITS.time + 1;
    expect((await web.fetch(path(told.file))).status).toBe(404);
    await claude("draft_card", { card: CARD });
    expect(count("drafts")).toBe(1);
  });

  it("closes with the switch for agents, and keeps the newest ones", async () => {
    const { s, claude, count } = await start(), first = await claude("draft_card", { card: CARD });
    for (let i = 0; i < DRAFT_LIMITS.kept; i++) await claude("draft_card", { card: CARD });
    expect(count("drafts")).toBe(DRAFT_LIMITS.kept);
    expect((await s.browser().fetch(path(first.file))).status).toBe(404);
    const last = await claude("draft_card", { card: CARD });
    s.db.sql.exec("UPDATE settings SET value = 0 WHERE key = 'agents'");
    expect((await s.browser().fetch(path(last.file))).status).toBe(404);
  });

  it("has no art, and is there without a picture when cards can't be drawn", async () => {
    const { claude, count } = await start({ browser: false });
    expect((await claude("draft_card", { card: { ...CARD, art: { file: "a".repeat(64) } } })).failed).toMatch(/can't have "art"/);
    expect((await claude("draft_card", { card: { ...CARD, shape: "poster" } })).failed).toMatch(/There is no shape/);
    const told = await claude("draft_card", { card: CARD });
    expect([told.picture, told.note, typeof told.file, count("drafts")]).toEqual([undefined, expect.stringMatching(/couldn't be drawn/), "string", 1]);
  });
});

describe("a set that agents make", () => {
  it("is the user's, is given to the agents, and has the cards", async () => {
    const { rooms, ada, claude } = await start(), made = await claude("create_set", { name: "Scraps", cards: [CARD] });
    expect(made).toMatchObject({ name: "Scraps", added: [{ title: "Scrap Yard" }] });
    await rooms.ring();
    expect((await ada.call<{ sets: unknown[] }>("GET", "sets")).sets).toMatchObject([{ id: made.set, name: "Scraps", count: 1, live: true }]);
    expect((await claude("list_sets")).sets).toMatchObject([{ id: made.set, name: "Scraps" }]);
    expect((await claude("read_set", { set: made.set })).cards).toMatchObject([{ title: "Scrap Yard", cost: "{coin:4}" }]);
    expect((await claude("create_set", { name: "Empty" })).added).toEqual([]);
  });

  it("leaves nothing behind when a card is wrong", async () => {
    const { claude, count } = await start();
    expect((await claude("create_set", { name: "Scraps", cards: [CARD, { shape: "poster" }] })).failed).toMatch(/Nothing was made\. Card 2/);
    expect((await claude("create_set", { name: " " })).failed).toMatch(/name/);
    expect([count("sets"), count("agent_sets")]).toEqual([0, 0]);
  });

  it("is one of a few a day, within what an account holds", async () => {
    const { s, claude, count } = await start();
    for (let i = 0; i < DRAFT_LIMITS.sets; i++) await claude("create_set", { name: `Set ${i}` });
    expect((await claude("create_set", { name: "One more" })).failed).toMatch(/a day/);
    s.now += DAY + 1;
    s.db.sql.exec(`INSERT INTO sets SELECT owner, t.id || n.value, doc, seq, doc_seq, bytes, count, pics, modified, deleted, op FROM (SELECT * FROM sets LIMIT 1) t, json_each('[1,2,3,4,5]') n`);
    s.db.sql.exec(`INSERT INTO sets SELECT owner, t.id || 'x' || n.value, doc, seq, doc_seq, bytes, count, pics, modified, deleted, op FROM (SELECT * FROM sets LIMIT 7) t, json_each('[1,2,3,4,5]') n`);
    expect(count("sets")).toBe(LIMITS.sets);
    expect((await claude("create_set", { name: "One more" })).failed).toMatch(/holds up to/);
  });
});
