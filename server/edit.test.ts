import { describe, expect, it } from "vitest";
import { newDoc } from "../src/editor/model";
import { readText } from "../src/library/cardtext";
import { DAY, prepareTables } from "./db";
import { SEE } from "./drawing";
import { EDIT_LIMITS } from "./edit";
import { AGENT_STAYS } from "./room";
import { BEFORE_KEPT, testAgent, testServer, testUser } from "./testing";

const ART = "a".repeat(64);

async function start() {
  const s = testServer(), rooms = s.live(), ada = await testUser(s, "Ada", "1.1.1.1"), bob = await testUser(s, "Bob", "2.2.2.2");
  const doc = (title: string) => ({ ...newDoc(), title: readText(title), types: readText("Action"), art: { id: ART, zoom: 1.5 } });
  await ada.call("POST", "sets/one", { create: true, set: { base: 1e9, doc: { name: "One", created: 1, order: ["a", "b", "c"] } }, cards: ["a", "b", "c"].map((id) => ({ id, base: 1e9, doc: { doc: doc(`Card ${id}`), created: 1, modified: 1, ...(id === "c" ? {} : { link: "l1" }) } })) });
  await ada.call("POST", "sets/one/agents");
  const claude = testAgent(s, "Ada");
  /** The database's cards, once the room has given them. */
  const cards = async () => {
    await rooms.ring();
    return s.db.sql.prepare("SELECT id, doc, editor FROM cards ORDER BY id").all().map((x) => ({ id: x.id as string, editor: x.editor, doc: x.doc && JSON.parse(x.doc as string) }));
  };
  const kept = () => s.db.sql.prepare("SELECT n, card, name FROM kept ORDER BY n").all().map((x) => ({ ...x }));
  /** A change in a browser of the user, past the room. */
  const type = async (id: string, title: string) => {
    await cards();
    s.db.sql.prepare("UPDATE cards SET editor = NULL, doc = ? WHERE id = ?").run(JSON.stringify({ doc: doc(title), created: 1, modified: 2, ...(id === "c" ? {} : { link: "l1" }) }), id);
    await rooms.ring(); // the room empties
    s.now += AGENT_STAYS + 1;
    await rooms.ring();
    rooms.rooms.clear();
  };
  return { s, rooms, ada, bob, claude, cards, kept, type };
}
const titles = (r: Record<string, any>) => r.cards.map((x: { title: string }) => x.title).join(", ");

describe("agents edit", () => {
  it("cards through the room of the set, and tell what they are now", async () => {
    const { s, claude, cards } = await start();
    expect(await claude("edit_cards", { set: "one", cards: [{ id: "a", title: "Pixie", cost: "4", art: { zoom: 3 } }, { id: "c", text: ["+1 Card"] }] })).toEqual({ cards: [{ id: "a", title: "Pixie", cost: "{coin:4}", art: { file: ART, zoom: 3 } }, { id: "c", text: ["**+1 Card**"] }], check: [{ id: "a", says: [{ says: expect.stringContaining("A real card has this name") }] }] });
    const [a, b] = await cards();
    expect([a!.doc.doc.art, a!.doc.link, a!.editor, b!.editor]).toEqual([{ id: ART, zoom: 3 }, "l1", "agent:Claude", null]);
    expect(titles(await claude("read_set", { set: "one" }))).toBe("Pixie, Card b, Card c");
    expect(s.db.sql.prepare("SELECT seq > 4 AS more FROM sets").get()).toEqual({ more: 1 });
  });

  it("full art, pile markers and mats", async () => {
    const { claude, cards } = await start();
    const told = await claude("edit_cards", { set: "one", cards: [
      { id: "a", shape: "full-art", textInk: "white", textShadow: true, textPlace: "bottom" }, { id: "b", shape: "pile-marker", color1: "reserve" }, { id: "c", shape: "mat", types: null, outline: "#B3262B" },
    ] });
    expect(told.cards).toMatchObject([{ shape: "full-art", textShadow: true, textPlace: "bottom" }, { shape: "pile-marker" }, { shape: "mat", outline: "#b3262b" }]);
    expect((await cards()).map((x) => x.doc.doc.shape)).toEqual(["full-art", "pile-marker", "mat"]);
    await claude("edit_cards", { set: "one", cards: [{ id: "a", shape: null, textShadow: null, textPlace: null }] });
    const [a] = await cards();
    expect([a!.doc.doc.shape, a!.doc.doc.textShadow, a!.doc.doc.textAt]).toEqual([undefined, undefined, undefined]);
    for (const wrong of [{ shape: "poster" }, { textPlace: "left" }, { outline: "red" }]) expect(JSON.stringify(await claude("edit_cards", { set: "one", cards: [{ id: "a", ...wrong }] }))).toMatch(/There is no shape|is one of top|is a color such as/);
  });

  it("the Randomizer of a split pile, written from its cards", async () => {
    const { claude, cards } = await start();
    await claude("edit_cards", { set: "one", cards: [{ id: "a", title: "Tent", types: "Action", cost: "{coin:2}", art: { zoom: 2 } }, { id: "b", title: "Fort", types: "Victory", cost: "{coin:5}" }] });
    const add = (card: object) => claude("add_cards", { set: "one", cards: [card] });
    expect(await add({ randomizer: "c" })).toHaveProperty("failed"); // not in a pile
    expect(await add({ randomizer: "nope" })).toHaveProperty("failed");
    const { added } = await claude("add_cards", { set: "one", cards: [{ title: "New" }, { randomizer: "b", copyright: "Mine" }], after: "c" }), id = added[1].id;
    const said = await claude("read_set", { set: "one" });
    expect(said.linked).toEqual([["a", "b", id]]);
    expect(said.cards.map((x: { id: string }) => x.id)).toEqual(["a", "b", id, "c", added[0].id]);
    expect(said.cards[2]).toEqual({ id, title: "Tent/Fort", types: "Action", cost: "{coin:2}", randomizer: true });
    const [full] = (await claude("read_cards", { set: "one", cards: [id] })).cards;
    expect(full).toMatchObject({ randomizer: true, copyright: "Mine", text: ["This pile starts the game with 5 copies each of Tent and Fort, in that order. Only the top card can be gained or bought."] });
    expect(await add({ randomizer: "a" })).toHaveProperty("failed"); // it has one
    expect(await claude("edit_cards", { set: "one", cards: [{ id, randomizer: "a" }] })).toHaveProperty("failed");
    await claude("edit_cards", { set: "one", cards: [{ id, title: "Camp" }] });
    expect((await cards()).find((x) => x.id === id)!.doc.doc.randomizer).toBe(true);
    await claude("edit_cards", { set: "one", cards: [{ id, randomizer: null }] });
    expect((await cards()).find((x) => x.id === id)!.doc.doc.randomizer).toBeUndefined();
  });

  it("all of what they ask for or nothing, and only what they have", async () => {
    const { ada, bob, claude, cards, kept } = await start(), before = await cards();
    await bob.call("POST", "sets/bobs", { create: true, set: { base: 1e9, doc: { name: "Bob's", created: 1, order: [] } }, cards: [] });
    for (const [tool, args] of [
      ["edit_cards", { set: "one", cards: [{ id: "a", title: "x" }, { id: "nope", title: "x" }] }], ["edit_cards", { set: "one", cards: [{ id: "a", title: "x" }, { id: "b", art: { file: "f".repeat(64) } }] }],
      ["edit_cards", { set: "one", cards: [] }], ["edit_cards", { set: "one", cards: Array.from({ length: EDIT_LIMITS.cards + 1 }, (_, i) => ({ id: `${i}` })) }], ["edit_cards", { set: "one", cards: [{ id: "a" }, { id: "a" }] }],
      ["edit_cards", { set: "bobs", cards: [{ id: "a", title: "x" }] }], ["delete_cards", { set: "one", cards: ["a", "nope"] }], ["move_cards", { set: "one", cards: ["a"], after: "a" }], ["add_cards", { set: "one", cards: [{ title: "x" }, { size: 3 }] }],
      ["edit_set", { set: "one", owner: "bob" }], ["restore_version", { set: "one", version: 1 }],
    ] as const) expect(await claude(tool, args), `${tool} ${JSON.stringify(args).slice(0, 80)}`).toHaveProperty("failed");
    expect([await cards(), kept()]).toEqual([before, []]);
    await ada.call("DELETE", "sets/one/agents");
    expect(await claude("edit_cards", { set: "one", cards: [{ id: "a", title: "x" }] })).toHaveProperty("failed");
  });

  it("one text on many cards, and tell each line", async () => {
    const { claude, cards } = await start(), MASK = "d".repeat(64), all = ["a", "b", "c"];
    await claude("edit_cards", { set: "one", cards: [
      { id: "a", text: ["+1 Card", { text: "You can't take a \\{mask}. Take a Mask.", above: 9 }], rules: ["- A mask is a token."] },
      { id: "b", text: ["Mask", "mask up"] }, { id: "c", text: ["Nothing."], art: { zoom: 2 } }] });
    const before = await cards(), ask = (more: object) => claude("replace_text", { set: "one", ...more });
    const dry = await ask({ find: "can't take a {mask}", replace: "can't have a mask", dry_run: true });
    expect(dry).toMatchObject({ wouldChange: 1, cards: [{ id: "a", title: "Card a", changes: [{ field: "text", was: "You can’t take a \\{mask}. Take a Mask.", now: "You can’t have a mask. Take a Mask." }] }] });
    expect(await cards()).toEqual(before);
    expect(await ask({ find: "+1 Card", replace: "+2 Cards" })).toMatchObject({ changed: 1, cards: [{ changes: [{ was: "**+1 Card**", now: "**+2 Cards**" }] }] });
    // a line that is empty then goes, and the case counts
    expect((await ask({ find: "Mask", replace: "" })).cards.map((x: { id: string; changes: unknown[] }) => [x.id, x.changes])).toEqual([["a", [{ field: "text", was: expect.any(String), now: expect.stringMatching(/Take a \.$/) }]], ["b", [{ field: "text", was: ["Mask", "mask up"], now: ["mask up"] }]]]);
    expect(await ask({ find: "mask", replace: "veil", cards: ["a"], fields: ["rules"] })).toMatchObject({ changed: 1, cards: [{ changes: [{ field: "rules", was: "- A mask is a token.", now: "- A veil is a token." }] }] });
    const now = (await claude("read_cards", { set: "one" })).cards;
    expect(now.map((x: { id: string }) => x.id)).toEqual(all);
    expect(now[0].text[1]).toMatchObject({ above: 9 });
    expect(now[2]).toMatchObject({ art: { zoom: 2 }, text: ["Nothing."] });
    // $& and the like are only letters
    expect((await ask({ find: "Nothing", replace: "$& $1" })).cards[0].changes[0].now).toBe("$& $1.");
    const last = await cards();
    expect(await ask({ find: "nowhere", replace: "x" })).toMatchObject({ changed: 0, note: expect.stringContaining("Nothing in text, rules") });
    for (const wrong of [{ find: "", replace: "x" }, { find: "x" }, { find: "mask", replace: `{${MASK}}` }, { find: "mask", replace: "{star}", dry_run: true }, { find: "a", replace: "b", fields: ["art"] }, { find: "a", replace: "b", cards: ["nope"] }]) expect(await ask(wrong), JSON.stringify(wrong)).toHaveProperty("failed");
    expect(await cards()).toEqual(last);
  });

  it("and read the texts of a whole set at once", async () => {
    const { claude } = await start();
    await claude("edit_cards", { set: "one", cards: [{ id: "a", text: ["+1 Card", "---", { text: "Discard it.", above: 5 }] }] });
    const { cards } = await claude("read_set", { set: "one", texts: true });
    expect([cards[0].text, "text" in cards[1]]).toEqual(["**+1 Card** / --- / Discard it.", false]);
    expect((await claude("read_set", { set: "one" })).cards[0]).not.toHaveProperty("text");
  });

  it("see how each symbol of the set is written, and can give that back", async () => {
    const { s, claude, cards } = await start();
    await cards();
    s.db.sql.prepare("UPDATE sets SET doc = json_set(doc, '$.symbols', json(?))").run(JSON.stringify([{ id: ART, name: "Mask", number: true }]));
    const { symbols } = await claude("read_set", { set: "one" });
    expect(symbols).toEqual([{ file: ART, name: "Mask", holdsNumber: true, use: "{symbol:mask 3}" }]);
    expect((await claude("edit_cards", { set: "one", cards: [{ id: "a", text: ["Take {mask 2}."] }] })).cards[0].text).toEqual(["Take {symbol:mask 2}."]);
    expect((await claude("edit_set", { set: "one", symbols: symbols.map((x: object) => ({ ...x, size: 1.2 })) })).symbols[0]).toMatchObject({ size: 1.2, use: "{symbol:mask 3}" });
  });

  it("the rules of the set, with its symbols", async () => {
    const { s, claude, cards } = await start();
    await cards();
    s.db.sql.prepare("UPDATE sets SET doc = json_set(doc, '$.symbols', json(?))").run(JSON.stringify([{ id: ART, name: "Mask", number: true }]));
    expect(await claude("read_set", { set: "one" })).not.toHaveProperty("rules");
    const said = ["**Masks** are tokens.", "- You start with {symbol:mask 2}.", "- \"+1 Card\" isn't one."];
    const { rules } = await claude("edit_set", { set: "one", rules: said });
    expect(rules).toEqual(["**Masks** are tokens.", "- You start with {symbol:mask 2}.", "- “**+1 Card**” isn’t one."]);
    // as it was read, it goes back unchanged; {mask} is enough
    expect((await claude("edit_set", { set: "one", rules })).rules).toEqual(rules);
    expect((await claude("edit_set", { set: "one", rules: ["Take {mask 1}."] })).rules).toEqual(["Take {symbol:mask 1}."]);
    for (const wrong of [{ rules: ["{star}"] }, { rules: [3] }, { rules: ["{symbol:star}"] }, { symbols: [] }, { rules: ["x".repeat(30_001)] }]) expect(await claude("edit_set", { set: "one", ...wrong }), JSON.stringify(wrong).slice(0, 60)).toHaveProperty("failed");
    expect((await claude("read_set", { set: "one" })).rules).toEqual(["Take {symbol:mask 1}."]);
    expect(await claude("edit_set", { set: "one", rules: null, symbols: [] })).not.toHaveProperty("rules");
  });

  it("the set: new cards, their places, and what belongs to it", async () => {
    const { claude, cards } = await start();
    await claude("edit_set", { set: "one", name: "First", newCards: { icon: "empires" }, colors: [{ name: "Moss", banner: "#4a6b3c" }] });
    const { added } = await claude("add_cards", { set: "one", after: "a", cards: [{ title: "New", color1: "Moss" }, { title: "Newer" }] });
    // not between the linked ones
    expect(titles(await claude("read_set", { set: "one" }))).toBe("Card a, Card b, New, Newer, Card c");
    expect((await claude("read_cards", { set: "one", cards: [added[0].id] })).cards[0]).toMatchObject({ icon: "empires", color1: { name: "Moss" } });
    expect((await claude("move_cards", { set: "one", cards: ["c"], after: null })).order[0]).toBe("c");
    expect((await claude("move_cards", { set: "one", cards: ["a"], after: added[1].id })).order).toEqual(["c", added[0].id, added[1].id, "a", "b"]);
    await claude("delete_cards", { set: "one", cards: [added[0].id, "c"] });
    const { colors, ...set } = await claude("read_set", { set: "one" });
    expect([titles(set), set.name, colors]).toEqual(["Newer, Card a, Card b", "First", [{ id: expect.any(String), name: "Moss", texture: "action", banner: "#4a6b3c" }]]);
    expect((await cards()).filter((x) => !x.doc)).toHaveLength(2);
  });

  it("so many cards in a time", async () => {
    const { s, claude } = await start(), lots = Array.from({ length: EDIT_LIMITS.cards }, () => ({}));
    for (let i = 0; i < EDIT_LIMITS.hour / EDIT_LIMITS.cards; i++) expect(await claude("add_cards", { set: "one", cards: lots })).toHaveProperty("added");
    expect((await claude("add_cards", { set: "one", cards: [{}] })).failed).toMatch(/600 cards an hour/);
    s.now += 3_600_001;
    expect(await claude("add_cards", { set: "one", cards: [{}] })).toHaveProperty("added");
    s.db.sql.exec(`UPDATE limits SET count = ${EDIT_LIMITS.changes} WHERE key LIKE 'agent edits:%'`);
    expect((await claude("edit_cards", { set: "one", cards: [{ id: "a", title: "x" }] })).failed).toMatch(/Go on tomorrow/);
  });

  it("nothing where there are no rooms", async () => {
    const { s, claude } = await start();
    delete s.env.ROOMS;
    expect((await claude("edit_cards", { set: "one", cards: [{ id: "a", title: "x" }] })).failed).toMatch(/can't be changed/);
    expect(await claude("read_set", { set: "one" })).toHaveProperty("cards");
  });
});

describe("kept versions", () => {
  it("are of what somebody else than an agent wrote last", async () => {
    const { claude, kept, type } = await start(), edit = (title: string, id = "a") => claude("edit_cards", { set: "one", cards: [{ id, title }] });
    await edit("x");
    await edit("y");
    expect(kept()).toEqual([{ n: 1, card: "a", name: "Before Claude’s change" }]);
    await type("a", "By hand");
    await edit("z");
    expect(kept().map((k) => k.card)).toEqual(["a", "a"]);
    const { versions } = await claude("list_versions", { set: "one", card: "a" });
    expect(versions.map((v: { says: { title: string } }) => v.says.title)).toEqual(["By hand", "Card a"]);
    // their own cards need none
    const { added } = await claude("add_cards", { set: "one", cards: [{ title: "New" }] });
    await edit("Newer", added[0].id);
    expect(kept()).toHaveLength(2);
  });

  it("bring back cards, deleted ones too with their links and places, and the set", async () => {
    const { claude, kept, cards } = await start();
    const before = await claude("read_set", { set: "one" });
    await claude("edit_cards", { set: "one", cards: [{ id: "b", title: "x", art: null }] });
    await claude("edit_set", { set: "one", name: "Other", linked: [] });
    await claude("delete_cards", { set: "one", cards: ["b"] });
    const { versions } = await claude("list_versions", { set: "one" }), of = (v: { card?: string }) => v.card ?? "";
    expect(versions.map(of).sort()).toEqual(["", "a", "b", "b"]); // without b, a isn't linked
    const oldest = (card: string) => versions.filter((v: { card?: string }) => of(v) === card).at(-1).version;
    expect((await claude("restore_version", { set: "one", version: oldest("b") })).card).toMatchObject({ id: "b", title: "Card b", art: { zoom: 1.5 } });
    expect((await claude("restore_version", { set: "one", version: oldest("") })).set).toMatchObject({ name: "One" });
    const after = await claude("read_set", { set: "one" });
    expect([titles(after), after.name]).toEqual([titles(before), before.name]);
    expect(kept().length).toBeGreaterThan(2);
    expect((await cards()).every((x) => x.doc)).toBe(true);
  });

  it("go when the room refuses the change", async () => {
    const { s, rooms, claude, kept } = await start();
    await claude("edit_set", { set: "one", name: "Other" });
    const held = [...rooms.rooms.values()][0]!.room as unknown as { held: Map<string, unknown> };
    held.held.set("a title", { client: "x", who: "Ada", until: s.now + 1000 });
    expect((await claude("edit_cards", { set: "one", cards: [{ id: "a", title: "x" }] })).failed).toMatch(/Ada is typing in the card a/);
    expect(kept().map((k) => k.card)).toEqual([""]);
    // another field of the card is free
    expect(await claude("edit_cards", { set: "one", cards: [{ id: "a", cost: "3" }] })).toHaveProperty("cards");
  });

  it("are for the owner's browser, keep their pictures, and end with the set or after a time", async () => {
    const { s, ada, bob, claude, kept, rooms } = await start();
    await claude("edit_cards", { set: "one", cards: [{ id: "a", art: null }] });
    expect(await ada.call("GET", "sets/one/kept")).toMatchObject({ more: false, kept: [{ n: 1, card: "a", name: "Before Claude’s change", doc: { doc: { art: { id: ART } } } }] });
    expect(await ada.call("GET", "sets/one/kept?after=1")).toMatchObject({ kept: [] });
    expect(await bob.call("GET", "sets/one/kept")).toMatchObject({ kept: [] });
    expect((await ada.call<{ sets: { live: boolean; kept: number }[] }>("GET", "sets")).sets[0]).toMatchObject({ live: true, kept: 1 });
    await rooms.ring();
    s.now += 2 * DAY;
    s.db.sql.exec(`UPDATE kept SET time = ${s.now - 91 * DAY}`);
    await ada.call("GET", "sets");
    expect(kept()).toEqual([]);
    await claude("edit_cards", { set: "one", cards: [{ id: "b", title: "x" }] });
    s.db.sql.exec("DELETE FROM sets");
    expect(kept()).toEqual([]);
  });

  it("get their table in a database that is older", async () => {
    const { s, claude } = await start();
    s.db.sql.exec(BEFORE_KEPT);
    await prepareTables({ ...s.db });
    await claude("edit_cards", { set: "one", cards: [{ id: "a", title: "x" }] });
    expect(s.db.sql.prepare("SELECT card FROM kept").all()).toHaveLength(1);
  });
});

describe("pictures of cards", () => {
  it("come from a browser that opens our page with a pass for these cards", async () => {
    const { s, claude } = await start(), opened: Record<string, any>[] = [];
    s.env = { ...s.env, BROWSER: { quickAction: async (what, options) => {
      opened.push({ what, ...options });
      return Response.json({ success: true, result: { screenshot: "cGlj", content: `<body><canvas></canvas><script type="application/json" id="told">{"issues":{"a":["The text doesn't fit its box"]}}</script></body>` } });
    } } };
    s.live(); // its rooms have the browser
    expect(await claude("see_cards", { set: "one", cards: ["c", "a"] })).toEqual({ cards: [{ id: "c", title: "Card c", looksWrong: [] }, { id: "a", title: "Card a", looksWrong: ["The text doesn't fit its box"] }], image: { type: "image", data: "cGlj", mimeType: "image/jpeg" } });
    const url = new URL(opened[0]!.url), pass = url.hash.slice(1), web = s.browser(), get = async (path: string, p = pass) => web.fetch(`/api/drawing${path}`, { headers: { "x-drawing": p } });
    expect(url.pathname).toBe("/drawing");
    expect(await (await get("")).json()).toMatchObject({ order: ["c", "a"], set: { name: "One" }, cards: [{ id: "a" }, { id: "c" }] });
    s.db.sql.prepare("INSERT INTO pictures SELECT id, ?, 'image/png', 3, 1 FROM users").run(ART);
    s.files.set(`${s.db.sql.prepare("SELECT id FROM users WHERE name = 'Ada'").get()!.id as string}/${ART}`, new TextEncoder().encode("art").buffer as ArrayBuffer);
    expect(await (await get(`/${ART}`)).text()).toBe("art");
    expect((await get(`/${"e".repeat(64)}`)).status).toBe(404);
    for (const wrong of ["", "x", `x${pass}`, `${pass.split(".")[0]!}.00`]) expect((await get("", wrong)).status).toBe(403);
    s.now += SEE.pass + 1;
    expect((await get("")).status).toBe(403);
  });

  it("are small when they are many, and count for more then", async () => {
    const { s, claude, cards } = await start(), { added } = await claude("add_cards", { set: "one", cards: Array.from({ length: SEE.small }, () => ({})) }), ids = added.map((x: { id: string }) => x.id);
    await cards();
    s.env = { ...s.env, BROWSER: { quickAction: async () => Response.json({ success: true, result: { screenshot: "cGlj", content: `<script type="application/json" id="told">{"issues":{}}</script>` } }) } };
    s.live();
    expect((await claude("see_cards", { set: "one", cards: ids })).cards).toHaveLength(SEE.small);
    expect(s.db.sql.prepare("SELECT count FROM limits WHERE key = 'agents see'").get()).toEqual({ count: Math.ceil(SEE.small / SEE.cards) });
    expect(await claude("see_cards", { set: "one", cards: [...ids, "a"] })).toHaveProperty("failed");
  });

  it("are few, and missed when there is no browser", async () => {
    const { s, claude } = await start();
    expect((await claude("see_cards", { set: "one", cards: ["a"] })).failed).toMatch(/can't be drawn/);
    expect(await claude("see_cards", { set: "one", cards: ["nope"] })).toHaveProperty("failed");
    s.db.sql.exec(`UPDATE limits SET count = ${SEE.all} WHERE key = 'agents see'`);
    expect((await claude("see_cards", { set: "one", cards: ["a"] })).failed).toMatch(/today/);
    s.db.sql.exec(`UPDATE limits SET count = ${SEE.hour} WHERE key LIKE 'agent sees:%'`);
    expect((await claude("see_cards", { set: "one", cards: ["a"] })).failed).toMatch(/in an hour/);
  });
});
