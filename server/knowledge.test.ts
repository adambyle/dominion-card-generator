import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { newDoc } from "../src/editor/model";
import { readText } from "../src/library/cardtext";
import { flat, nameSays, ROLES } from "./names";
import { CARD_RULINGS, FOUND, PAGE, RULED, RULE_PAGES, RULES_FOUND, SECTIONS } from "./knowledge";
import { testAgent, testServer, testUser } from "./testing";

const names = (r: Record<string, any>) => r.cards.map((c: { title: string }) => c.title);
async function agent() {
  const s = testServer(), ada = await testUser(s, "Ada", "1.1.1.1");
  s.live();
  return { s, ada, claude: testAgent(s, "Ada") };
}

describe("the server's code", () => {
  it("starts without Vite, whose variables it doesn't have", () => {
    const seen = new Set<string>(), wrong: string[] = [];
    const walk = (file: string) => {
      if (seen.has(file)) return;
      seen.add(file);
      const code = readFileSync(file, "utf8");
      if (/import\.meta\.env\./.test(code)) wrong.push(file);
      for (const [, type, from] of code.matchAll(/^(?:import|export)\s+(type\s)?[^;]*?from "(\.[^"]+)"/gm)) {
        const to = [from!, `${from}.ts`].map((f) => resolve(dirname(file), f)).find((f) => existsSync(f) && f.endsWith(".ts"));
        if (to && !type) walk(to);
      }
    };
    for (const f of ["functions/api/[[path]].ts", "rooms/index.ts"]) walk(resolve(f));
    expect(seen.size).toBeGreaterThan(30);
    expect(wrong).toEqual([]);
  });
});

describe("real cards", () => {
  it("are found by name, words, types, set and cost", async () => {
    const { claude } = await agent(), find = (args: Record<string, unknown>) => claude("find_real_cards", args);
    expect(await find({ names: ["militia", "Philosopher’s Stone", "Nonsense"] })).toMatchObject({ found: 2, missing: ["nonsense"], cards: [{ title: "Militia", set: "Dominion", types: "Action - Attack", cost: "{coin:4}", text: ["**+{coin:2}**", "Each other player discards down to 3 cards in hand."] }, { cost: expect.stringContaining("{potion}") }] });
    expect(names(await find({ words: ["each other player gains a curse", "+2 Cards"], types: ["Attack"], cost: 5 }))).toContain("Witch");
    expect(names(await find({ words: ["+$2", "+1 buy"], sets: ["dominion"] }))).toContain("Festival");
    expect(names(await find({ words: ["costing up to $4"], cost: 3 }))).toContain("Workshop");
    const events = await find({ types: ["Event"], sets: ["Adventures", "empires"] });
    expect(events.found).toBeGreaterThan(20);
    const all = await find({ types: ["Action"] });
    expect([all.cards.length, all.note]).toEqual([FOUND, expect.stringContaining("narrower")]);
    for (const wrong of [{}, { sets: ["Nowhere"] }, { words: [""] }]) expect(await find(wrong)).toHaveProperty("failed");
  });

  it("can all be told, in a text that can be given back", async () => {
    const { ada, claude } = await agent();
    await ada.call("POST", "sets/one", { create: true, set: { base: 1e9, doc: { name: "One", created: 1, order: [] } }, cards: [] });
    await ada.call("POST", "sets/one/agents");
    const { cards } = await claude("find_real_cards", { names: ["Fortune", "Pixie", "Ironworks", "Gardens", "Way of the Ox", "Mandarin"] });
    const { added } = await claude("add_cards", { set: "one", cards: cards.map(({ set: _, role: _r, ...c }: Record<string, unknown>) => c) });
    const back = await claude("read_cards", { set: "one", cards: added.map((x: { id: string }) => x.id) });
    expect(back.cards).toMatchObject(cards.map(({ set: _, role: _r, ...c }: Record<string, unknown>) => c));
  });
});

describe("checks", () => {
  it("say what the app says, and can be answered", async () => {
    const { ada, claude } = await agent(), doc = { ...newDoc(), types: readText("Action"), cost: readText("{coin:4}") };
    const card = (id: string, title: string, text: string) => ({ id, base: 1e9, doc: { created: 1, modified: 1, doc: { ...doc, title: readText(title), elements: [{ id: 1, kind: "para", nodes: readText(text, true) }] } } });
    await ada.call("POST", "sets/one", { create: true, set: { base: 1e9, doc: { name: "One", created: 1, order: ["a", "b", "c"] } }, cards: [card("a", "Pixie Lord", "Each opponent gains a Curse."), card("b", "Village", "Each other player gains a Curse."), card("c", "Pixie lord", "+1 Card")] });
    await ada.call("POST", "sets/one/agents");
    const all = await claude("check_cards", { set: "one" }), of = (r: Record<string, any>, id: string) => r.cards.find((x: { id: string }) => x.id === id)?.says as { says: string; key?: string }[];
    expect(all.checked).toBe(3);
    expect(all.stillNeed).toEqual({ art: "all of them" });
    expect(of(all, "a").map((x) => x.says)).toEqual(expect.arrayContaining([expect.stringMatching(/^Wording: "Each opponent" is "Each other player"/), "Another card has this name."]));
    expect(of(all, "b").map((x) => x.says)).toEqual(expect.arrayContaining([expect.stringMatching(/Is it an Attack/), expect.stringContaining("A real card has this name")]));
    const key = of(all, "b").find((x) => x.key)!.key!;
    await claude("edit_cards", { set: "one", cards: [{ id: "b", ignoreHints: [key] }] });
    const again = await claude("check_cards", { set: "one", cards: ["b", "nope"] });
    expect([again.checked, again.missing, of(again, "b").some((x) => x.key === key)]).toEqual([1, ["nope"], false]);
    // what is only missing is no question
    await claude("edit_cards", { set: "one", cards: [{ id: "c", title: "Pixie Queen", cost: null }] });
    const quiet = await claude("check_cards", { set: "one", cards: ["c"] });
    expect(quiet).toMatchObject({ cards: [], stillNeed: { cost: ["c"], art: ["c"] }, note: expect.stringContaining("no card raised a question") });
    expect(await claude("check_cards", { set: "two" })).toHaveProperty("failed");
  });
});

describe("an edit", () => {
  it("tells what the card asks for now", async () => {
    const { ada, claude } = await agent();
    await ada.call("POST", "sets/one", { create: true, set: { base: 1e9, doc: { name: "One", created: 1, order: [] } }, cards: [] });
    await ada.call("POST", "sets/one/agents");
    const made = await claude("add_cards", { set: "one", cards: [{ title: "Grand Library", types: "Action", cost: 7, text: ["Draw until you have 10 cards in hand. Discard 2 cards."] }] }), id = made.added[0].id;
    expect(made).not.toHaveProperty("check");
    const edited = await claude("edit_cards", { set: "one", cards: [{ id, text: ["Draw until you have 10 cards in hand. Discard 2 cards.", "---", "You can't buy this if you have any Coppers in play."] }] });
    expect(edited.check).toEqual([{ id, says: [{ says: expect.stringContaining("Should the cost have a *?"), key: "cost:*" }] }]);
    expect(await claude("edit_cards", { set: "one", cards: [{ id, cost: "{coin:7*}" }] })).toEqual({ cards: [{ id, cost: "{coin:7*}" }] });
    const coins = await claude("edit_cards", { set: "one", cards: [{ id, types: "Treasure", text: ["+{coin:1} per Action card you have in play."] }] });
    expect(coins.check).toEqual([{ id, says: [{ says: expect.stringContaining("Should its corners show a ?"), key: "corners:?" }] }]);
    expect(await claude("edit_cards", { set: "one", cards: [{ id, corners: "{coin:?}" }] })).toEqual({ cards: [{ id, corners: "{coin:?}" }] });
    await claude("edit_cards", { set: "one", cards: [{ id, types: "Action", corners: null }] });
    const cases = ["Gain a card costing up to {coin:4}. If it's an…", "Action card, +1 Action{br}Treasure card, +{coin:1}{br}Victory card, +1 Card"];
    expect((await claude("edit_cards", { set: "one", cards: [{ id, text: cases }] })).check).toEqual([{ id, says: [{ says: expect.stringContaining("Should the options be a left-aligned list"), key: "text:list" }] }]);
    const listed = await claude("edit_cards", { set: "one", cards: [{ id, text: [cases[0], `> ${cases[1]}`] }] });
    expect([listed.check, listed.cards[0].text[1]]).toEqual([undefined, "> Action card, **+1 Action**{br}Treasure card, **+{coin:1}**{br}Victory card, **+1 Card**"]);
    const reminder = "*(This is not in the Supply.)*", lined = await claude("edit_cards", { set: "one", cards: [{ id, text: ["+2 Cards", "---", reminder] }] });
    expect(lined.check).toEqual([{ id, says: [{ says: expect.stringContaining("Should the dividing line go?"), key: "line:needless" }] }]);
    expect(await claude("edit_cards", { set: "one", cards: [{ id, text: ["+2 Cards", reminder] }] })).not.toHaveProperty("check");
  });
});

describe("how a set is made up", () => {
  it("is told of the expansions, and of a set beside them", async () => {
    const { ada, claude } = await agent(), { expansions, set: none } = await claude("set_stats");
    expect([none, Object.keys(expansions).length]).toEqual([undefined, 18]);
    // counted by hand: Chapel, Mine, Moneylender, Remodel, Sentry trash
    expect(expansions.Dominion).toMatchObject({ kingdomCards: 26, does: { villages: 2, buys: 3, draw: 6, trashers: 5, gainers: 6 }, types: { Attack: 4 }, landscapes: {} });
    expect(expansions["Rising Sun"]).toMatchObject({ types: { Omen: 6 }, landscapes: { Prophecy: 15, Event: 10 } });
    expect(expansions.Nocturne.does.trashers).toBeLessThan(8);
    await ada.call("POST", "sets/one", { create: true, set: { base: 1e9, doc: { name: "One", created: 1, order: [] } }, cards: [] });
    await ada.call("POST", "sets/one/agents");
    const { added } = await claude("add_cards", { set: "one", cards: [
      { title: "Moon Hamlet", types: "Action", cost: 3, text: ["+1 Card", "+2 Actions"] }, { title: "Moon Bath", types: "Action - Omen", cost: "{debt:8}", text: ["Trash a card from your hand. Gain a Silver."] },
      { title: "Moonbeam", types: "Action", cost: "{coin:0*}", text: ["+2 Cards", "*(This is not in the Supply.)*"] }, { title: "Dark Side", types: "Action", cost: 3, text: ["+1 Buy"] }, { title: "Full", types: "Mummer", shape: "landscape", text: ["+1 Buy"] }] });
    await claude("edit_set", { set: "one", doubleSided: [[added[0].id, added[3].id]] });
    const r = await claude("set_stats", { set: "one" });
    expect(r.set).toEqual({ kingdomCards: 2, costs: { $3: 1, "8D": 1 }, does: { villages: 1, buys: 0, draw: 0, trashers: 1, gainers: 1 }, types: { Action: 2, Omen: 1 }, landscapes: { Mummer: 1 } });
    expect(r.usual).toMatchObject({ kingdomCards: 2, types: { Action: 1.7 } });
  });
});

describe("all real cards", () => {
  it("have roles", () => {
    const { cards } = JSON.parse(readFileSync("assets/cards.json", "utf8")) as { cards: { name: string; text: string; text2?: string }[] };
    expect(cards.filter((c) => !ROLES.has(flat(c.name))).map((c) => c.name)).toEqual([]);
    expect(ROLES.size).toBe(cards.length);
    // what roles claim is in the texts
    const claims: [RegExp, RegExp][] = [[/\bvillage\b/, /\+[2-6] Action|\+1 Action|play an Action/], [/\+Buy/, /\+\d Buy|double your|buys?/i], [/\bVillagers?\b/, /Villager/], [/\bCoffers\b/, /Coffers/], [/\bdebt\b/, /debt/], [/^cantrip\b/, /\+1 Card|Enlight/], [/\bcursers?\b/, /Curse/], [/\bBoon\b/, /Boon|\+|discard|trash|gain|look/i]];
    for (const c of cards) for (const [role, text] of claims) if (role.test(ROLES.get(flat(c.name))!)) expect(`${c.text} ${c.text2 ?? ""}`.replace(/\*/g, ""), c.name).toMatch(text);
  });

  it("are listed with roles, or with texts in parts", async () => {
    const { claude } = await agent(), all = await claude("list_real_cards");
    expect(all).toMatchObject({ count: 828, part: 1, parts: 1 });
    expect(all.cards).toContain("Junk Dealer: cantrip trasher with coin");
    expect(all.alsoTaken).toContain("Woodcutter");
    const first = await claude("list_real_cards", { texts: true }), rest = [];
    for (let part = 2; part <= first.parts; part++) rest.push((await claude("list_real_cards", { texts: true, part })).cards);
    const lines = [first.cards, ...rest].join("\n").split("\n").filter((l) => !l.startsWith("## "));
    expect(lines).toHaveLength(828);
    expect(lines).toContain("Grand Market | Prosperity | $6* | +1 Card / +1 Action / +1 Buy / +$2 / --- / You can’t buy this if you have any Coppers in play.");
    expect([first.cards, ...rest].every((p) => p.length <= PAGE)).toBe(true);
    expect((await claude("list_real_cards", { types: ["Night", "Duration"], sets: ["Nocturne"] })).cards).toMatch(/^## Night - Duration\n[^]*Den of Sin: /);
    expect((await claude("list_real_cards", { part: 9 })).failed).toContain("only part 1");
  });

  it("keep their names to themselves", async () => {
    for (const n of ["Smithy", "smithy", "Smithys", "Smithey", "The Village", "Villages", "Room Throne", "Woodcutter", "Kings Court", "Smithery", "Fisher"]) expect(nameSays(n), n).toBeTruthy();
    for (const n of ["Grand Library", "Fishing Hamlet", "Mountain Witch", "Glassblower", "Untitled", ""]) expect(nameSays(n), n).toBeUndefined();
    const { ada, claude } = await agent();
    await ada.call("POST", "sets/one", { create: true, set: { base: 1e9, doc: { name: "One", created: 1, order: [] } }, cards: [] });
    await ada.call("POST", "sets/one/agents");
    const made = await claude("add_cards", { set: "one", cards: [{ title: "Labratory", types: "Action", cost: 5, text: ["+2 Cards", "+1 Action"] }] }), id = made.added[0].id;
    expect(made.check[0].says[0].says).toContain('"Laboratory" (non-terminal draw)');
    expect(await claude("edit_cards", { set: "one", cards: [{ id, cost: 4 }] })).not.toHaveProperty("check");
    expect((await claude("edit_cards", { set: "one", cards: [{ id, title: "Village" }] })).check[0].says[0].says).toContain("A real card has this name");
  });
});

describe("the rules", () => {
  it("have the tricky ones, by page and by words", async () => {
    const { claude } = await agent();
    const all = await claude("look_up_rules");
    for (const t of ["Gameplay", "Stop moving rule", "No visiting rule", "Blue dog rule", "Triggered effects", "Duration", "Reaction", "Throne Room variant", "Way", "2025 Errata"]) expect(all.pages).toContain(t);
    const page = await claude("look_up_rules", { pages: ["stop moving rule"] });
    expect(page.rules).toContain("An effect can move a card if it specifies where the card is coming from, or if the effect put the card where it is now.");
    expect(page.credit).toMatch(/NonCommercial-ShareAlike/);
    const found = await claude("look_up_rules", { words: ["stop moving", "discard pile"] });
    expect(found.rules[0].where).toMatch(/Stop moving rule/i);
    const both = await claude("look_up_rules", { words: ["throne room", "duration"] });
    expect(JSON.stringify(both.rules).length).toBeLessThan(RULES_FOUND * 1.3);
    expect(both.rules.some((r: Record<string, string>) => /stays? in play/.test(r.text!))).toBe(true);
    expect((await claude("look_up_rules", { words: ["blockchain"] })).found).toBe(0);
    expect((await claude("look_up_rules", { pages: ["Chess"] })).failed).toContain("Stop moving rule");
  });

  it("have the rulings on single cards", async () => {
    const { claude } = await agent();
    const { cards, credit } = await claude("find_real_cards", { names: ["Throne Room", "Way of the Mouse"], rulings: true });
    expect(cards[0].rulings).toContain("you do not play one Action card four times");
    expect(cards[1].rulings).toContain("Official FAQ");
    expect(credit).toMatch(/NonCommercial-ShareAlike/);
    expect((await claude("find_real_cards", { names: ["Throne Room"] })).cards[0]).not.toHaveProperty("rulings");
    expect((await claude("find_real_cards", { types: ["Attack"], rulings: true })).cards).toHaveLength(RULED);
    const found = await claude("look_up_rules", { words: ["throne room a throne room"] });
    expect(found.rules.map((r: Record<string, string>) => r.where)).toContain("Rulings on Throne Room");
    const names = new Set((JSON.parse(readFileSync("assets/cards.json", "utf8")) as { cards: { name: string }[] }).cards.map((c) => c.name.toLowerCase().replace(/’/g, "'")));
    expect(CARD_RULINGS.size).toBeGreaterThan(770);
    for (const [name, text] of CARD_RULINGS) {
      expect(names.has(name), name).toBe(true);
      expect(text, name).not.toMatch(/https?:|dominionstrategy\.com|<\/?[a-z]+>|\{\{/);
    }
  });

  it("fit in answers, and link nowhere", () => {
    expect(RULE_PAGES.size).toBeGreaterThan(110);
    for (const [name, text] of RULE_PAGES) {
      expect(text.length, name).toBeLessThan(PAGE);
      expect(text, name).not.toMatch(/https?:|dominionstrategy\.com|<\/?[a-z]+>/);
    }
  });
});

describe("the skill", () => {
  it("names tools and sections that exist, and links nowhere", async () => {
    const { claude } = await agent(), { skill, guide } = await claude("read_skill"), mcp = readFileSync("server/mcp.ts", "utf8");
    expect(skill).toMatch(/^---\nname: dominion-cards\ndescription: .+\n---\n/);
    for (const [tool] of (skill as string).matchAll(/\b[a-z]+_[a-z_]+\b/g)) expect(mcp, tool).toContain(`name: "${tool}"`);
    for (const t of ["Costs", "Research: Existing Card Types", "Playtesting", "Situation", "Design Brief"]) expect(guide.sections).toContain(t);
    for (const text of [skill, ...SECTIONS.values(), mcp]) expect(text).not.toMatch(/https?:|dominionstrategy\.com/);
  });

  it("names real cards with the costs and texts they have", async () => {
    const { claude } = await agent(), { cards } = await claude("find_real_cards", { names: ["Village", "Smithy", "Laboratory", "Festival", "Militia", "Witch", "Workshop"] });
    expect(Object.fromEntries(cards.map((c: Record<string, any>) => [c.title, c.cost]))).toEqual({ Village: "{coin:3}", Smithy: "{coin:4}", Laboratory: "{coin:5}", Festival: "{coin:5}", Militia: "{coin:4}", Witch: "{coin:5}", Workshop: "{coin:3}" });
  });

  it("has all of the guide, in parts", async () => {
    const { claude } = await agent(), { guide } = await claude("read_skill"), whole = readFileSync("server/skill/guide.txt", "utf8");
    expect([...SECTIONS.values()].join("").replace(/\s/g, "").length).toBeGreaterThan(whole.replace(/\s/g, "").length - 60);
    const costs = await claude("read_skill", { sections: ["costs", "Wording"] });
    expect(costs.credit).toMatch(/rinkworks.*NonCommercial-ShareAlike/);
    expect(costs.guide).toMatch(/^### Costs[^]*### Wording/);
    const much = await claude("read_skill", { sections: guide.sections });
    expect(much.guide.length).toBeLessThanOrEqual(PAGE + 1000);
    expect(much.later.length).toBeGreaterThan(0);
    expect((await claude("read_skill", { sections: ["Nothing"] })).failed).toContain("Costs");
  });
});
