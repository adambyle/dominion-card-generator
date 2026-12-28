import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { newDoc } from "../src/editor/model";
import { readText } from "../src/library/cardtext";
import { LIMITS } from "./db";
import { testAgent, testServer, testUser } from "./testing";
import { UPLOADS } from "./uploads";

const png = (n: number, size = 20) => new Uint8Array(size).fill(n).map((x, i) => [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a][i] ?? x);
const sum = (b: Uint8Array) => createHash("sha256").update(b).digest("hex"), SVG = '<svg viewBox="0 0 9 9"><circle r="4"/></svg>';

/** `web`: what is at addresses outside. The browser makes each file into `made`, or says what is wrong. */
async function start(web: Record<string, () => Response> = {}, made: (file: string) => Uint8Array | string = () => png(9)) {
  const asked: string[] = [], got: string[] = [];
  const s = testServer(async (url) => (asked.push(String(url)), String(url).includes("challenges.cloudflare") ? Response.json({ success: true }) : web[String(url)]?.() ?? new Response(null, { status: 404 })));
  s.env = { ...s.env, BROWSER: { quickAction: async (_, { url }) => {
    const pass = new URL(url as string).hash.slice("#make:".length), page = (path: string, init: RequestInit = {}) => s.browser().fetch(`/api/drawing/make${path}`, { ...init, headers: { "x-drawing": pass, "content-type": "image/png" } });
    const { files } = (await (await page("")).json()) as { files: unknown[] }, told: (string | null)[] = [];
    for (const i of files.keys()) {
      got.push(await (await page(`/${i}`)).text());
      const x = made(got.at(-1)!);
      told.push(typeof x === "string" ? x : null);
      if (typeof x !== "string") await page(`/${i}`, { method: "PUT", body: x as BodyInit });
    }
    return Response.json({ result: { screenshot: "cGlj", content: `<script type="application/json" id="told">${JSON.stringify({ made: told })}</script>` } });
  } } };
  const rooms = s.live(), ada = await testUser(s, "Ada", "1.1.1.1");
  await ada.call("POST", "sets/one", { create: true, set: { base: 1e9, doc: { name: "One", created: 1, order: ["a", "b"] } }, cards: ["a", "b"].map((id) => ({ id, base: 1e9, doc: { doc: { ...newDoc(), title: readText(id) }, created: 1, modified: 1 } })) });
  await ada.call("POST", "sets/one/agents");
  const claude = testAgent(s, "Ada"), add = (...pictures: object[]) => claude("add_pictures", { set: "one", pictures });
  const send = (address: string, body: Uint8Array | string) => s.browser().fetch(address.replace("https://cards.test", ""), { method: "PUT", body: body as BodyInit });
  return { s, rooms, ada, claude, add, send, asked, got, kept: () => [...s.files.keys()].map((k) => k.split("/")[1]) };
}

describe("agents add pictures", () => {
  it("that they draw, find on the web or send, each in its place", async () => {
    const art = png(1), { claude, add, send, got, kept, rooms, s } = await start({ "https://pics.example.com/a": () => new Response(null, { status: 302, headers: { location: "/b.png" } }), "https://pics.example.com/b.png": () => new Response(art as BodyInit) });
    const r = await add({ as: "symbol", svg: SVG, name: "Mask", holds_number: true }, { as: "art", url: "https://pics.example.com/a", card: "a", credit: "Illustration: Ada Lane" }, { as: "back", card: "b" });
    expect(r.added).toEqual([{ as: "symbol", file: sum(png(9)), name: "Mask", use: "{symbol:mask 3}" }, { as: "art", file: sum(art), card: "a" }]);
    // a drawing says what it is, or browsers don't draw it
    expect(got).toEqual([SVG.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"')]);
    expect(kept().sort()).toEqual([sum(png(9)), sum(art)].sort()); // nothing is left of making them
    expect((await claude("read_set", { set: "one" })).symbols).toMatchObject([{ name: "Mask", holdsNumber: true }]);
    expect((await claude("edit_cards", { set: "one", cards: [{ id: "a", text: ["Take {mask 2}."] }] })).cards[0].text).toEqual(["Take {symbol:mask 2}."]);
    const back = png(3), sent = await send(r.send[0].address, back);
    expect(await sent.json()).toEqual({ added: [{ as: "back", file: sum(back), card: "b" }] });
    const { cards } = await claude("read_cards", { set: "one" });
    expect(cards).toMatchObject([{ art: { file: sum(art) }, illustration: "Illustration: Ada Lane" }, { back: { file: sum(back) } }]);
    // the user can go back to how it was
    await rooms.ring();
    expect(s.db.sql.prepare("SELECT card FROM kept ORDER BY card").all().map((x) => x.card)).toEqual(["", "a", "b"]);
  });

  it("and backs of all cards and icons", async () => {
    const { claude, add, send } = await start(), { send: [to] } = await add({ as: "back", shape: "landscape" });
    expect((await send(to.address, png(4))).status).toBe(200);
    await add({ as: "icon", svg: SVG, name: "Moon" });
    expect(await claude("read_set", { set: "one" })).toMatchObject({ icons: [{ name: "Moon", file: sum(png(9)) }], backs: { landscape: { file: sum(png(4)) } } });
  });

  it("but nothing at all if one is wrong", async () => {
    const big = () => new Response(png(1, LIMITS.picture + 1) as BodyInit);
    const { add, claude, kept, asked, s } = await start({ "https://pics.example.com/page": () => new Response("<html>"), "https://pics.example.com/big": big, "https://pics.example.com/in": () => new Response(null, { status: 302, headers: { location: "http://10.0.0.1/x.png" } }) }, () => "That picture is empty.");
    const good = { as: "art", url: "https://pics.example.com/ok", card: "a" }, before = await claude("read_set", { set: "one" });
    for (const [wrong, why] of [
      [{ as: "photo", svg: SVG }, /"as"/], [{ as: "symbol", svg: SVG }, /"name"/], [{ as: "art", svg: SVG }, /"card"/], [{ as: "art", svg: SVG, card: "nope" }, /no card "nope"/], [{ as: "back", svg: SVG }, /back is/],
      [{ as: "back", svg: SVG, card: "a", shape: "portrait" }, /back is/], [{ as: "icon", svg: "a moon", name: "x" }, /<svg>/], [{ as: "icon", svg: SVG, url: "https://x.com/y", name: "x" }, /not both/], [{ ...good, size: 3 }, /no "size"/],
      [good, /answers 404/], [{ ...good, url: "https://pics.example.com/page" }, /isn't a JPEG/], [{ ...good, url: "https://pics.example.com/big" }, /too large/], [{ ...good, url: "https://pics.example.com/in" }, /usual https/],
      ...["http://pics.example.com/x", "https://localhost/x", "https://127.0.0.1/x", "https://a.internal/x", "https://cards.test/api/me", "file:///etc/x", "https://u:p@pics.example.com/x", "https://pics.example.com:8080/x"].map((url) => [{ ...good, url }, /usual https/] as const),
      [{ as: "symbol", svg: SVG, name: "x" }, /picture 1 can't be used. That picture is empty/],
    ] as const) expect((await add(wrong)).failed, JSON.stringify(wrong)).toMatch(why);
    expect(asked.filter((x) => !x.startsWith("https://pics.example.com/") && !x.includes("challenges.cloudflare"))).toEqual([]);
    expect([kept(), await claude("read_set", { set: "one" })]).toEqual([[], before]);
    expect(await claude("add_pictures", { set: "two", pictures: [good] })).toHaveProperty("failed");
    s.db.sql.exec("UPDATE settings SET value = 0 WHERE key = 'uploads'");
    expect((await add({ as: "art", svg: SVG, card: "a" })).failed).toMatch(/no new pictures/);
  });

  it("two symbols don't have one name", async () => {
    let n = 5;
    const { add } = await start({}, () => png(n++));
    await add({ as: "symbol", svg: SVG, name: "Mask" });
    expect((await add({ as: "symbol", svg: SVG, name: "mask" })).failed).toMatch(/already/);
  });

  it("an address works for a while, for its picture, while the agent has the set", async () => {
    const { s, ada, add, send } = await start(), address = async () => (await add({ as: "art", card: "a" })).send[0].address as string, a = await address();
    expect([(await send(a, "text")).status, (await send(a.replace(/.$/, (x) => (x === "0" ? "1" : "0")), png(1))).status, (await send(a, png(1, LIMITS.picture + 1))).status]).toEqual([400, 403, 400]);
    expect((await send(a, png(1))).status).toBe(200);
    s.now += UPLOADS.address + 1;
    expect((await send(a, png(1))).status).toBe(403);
    const b = await address();
    await ada.call("DELETE", "sets/one/agents");
    expect((await send(b, png(2))).status).toBe(404);
    await ada.call("POST", "sets/one/agents");
    s.db.sql.exec("DELETE FROM agents");
    expect((await send(b, png(2))).status).toBe(403);
  });

  it("within the user's storage and some number a day", async () => {
    const { s, add, send, kept } = await start(), { send: [to] } = await add({ as: "art", card: "a" });
    s.db.sql.exec("UPDATE users SET quota = 10");
    const r = await send(to.address, png(1));
    expect([r.status, ((await r.json()) as { message: string }).message, kept()]).toEqual([413, "The user's cloud storage is full.", []]);
    s.db.sql.exec(`UPDATE limits SET count = ${UPLOADS.hour} WHERE key LIKE 'agent adds:%'`);
    expect((await add({ as: "art", svg: SVG, card: "a" })).failed).toMatch(/an hour/);
  });
});
