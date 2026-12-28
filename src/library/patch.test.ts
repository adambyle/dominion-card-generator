import { describe, expect, it } from "vitest";
import { chars, newDoc, newElement, plain, type EditorDoc } from "../editor/model";
import { cardJson } from "./cardfile";
import { readText } from "./cardtext";
import { memoryStore } from "./db";
import { Library } from "./library";
import { ById, patchDoc, patchSet, picturesOfSet, symbolName } from "./patch";

const ART = "a".repeat(64), LEAF = "b".repeat(64), MARK = "c".repeat(64);

async function start(more: Partial<EditorDoc> = {}) {
  const lib = new Library(memoryStore()), { id: set } = await lib.addSet("Moonlit");
  await lib.updateSet(set, { symbols: [{ id: LEAF, name: "Leaf" }], icons: [{ id: MARK, name: "Mark" }], colors: [{ id: "moss", name: "Moss", look: { texture: "action", banner: "#4a6b3c" } }] });
  const doc: EditorDoc = { ...newDoc(), title: readText("Pixie"), types: readText("Action"), cost: readText("{coin:3}"), art: { id: ART, zoom: 1.5, x: 0.2 }, elements: [{ ...newElement("para", readText("+1 Card", true)), id: 11 }, { ...newElement("para", readText("Discard it.", true)), id: 12, mt: 9 }, { ...newElement("para", []), id: 13 }], ...more };
  const cards = [];
  for (const title of ["Pixie", "Goat", "Imp", "Owl"]) cards.push((await lib.addCard(set, { ...doc, title: chars(title) })).id);
  const card = lib.card(cards[0]!)!, pictures = picturesOfSet(lib, set);
  const patch = async (p: Record<string, unknown>) => {
    await lib.saveDoc(card.id, await patchDoc(lib, card, p, pictures));
    return card.doc;
  };
  return { lib, set, cards, card, patch, pictures, json: () => cardJson(new ById(lib), lib, card, true), edit: (p: Record<string, unknown>) => patchSet(lib, set, p, pictures) };
}

describe("changing a card by its text", () => {
  it("changes what is named, and nothing else", async () => {
    const { patch, card } = await start({ color1: "own:gone", text: { body: 60 } }), before = structuredClone(card.doc);
    const doc = await patch({ title: "Pixies", art: { zoom: 2 }, textSize: { lead: 90 } });
    expect(doc).toEqual({ ...before, title: chars("Pixies"), art: { id: ART, zoom: 2, x: 0.2 }, text: { body: 60, lead: 90 } });
    expect(await patch({ textSize: null, art: { x: null }, cost: null })).toEqual({ ...doc, text: undefined, cost: [], art: { id: ART, zoom: 2 } });
  });

  it("knows paragraphs again, so that others can go on typing in them", async () => {
    const { patch } = await start();
    const { elements } = await patch({ text: ["+2 Cards", { text: "Discard it.", above: 9 }, "---", "New."] });
    expect(elements.map((e) => [e.id, plain(e.nodes)]).slice(0, 2)).toEqual([[11, "+2 Cards"], [12, "Discard it."]]);
    expect(elements.filter((e) => e.id !== 13)).toMatchObject([{ kind: "para" }, { mt: 9 }, { kind: "rule" }, { kind: "para" }]);
    expect((await patch({ text: ["New.", { text: "Discard it.", above: 9 }] })).elements.filter((e) => e.id !== 13).map((e) => plain(e.nodes))).toEqual(["New.", "Discard it."]);
  });

  it("takes colors, icons and symbols of the set by name or id", async () => {
    const { lib, set, patch } = await start();
    expect(await patch({ color1: "moss", color2: "none", icon: { file: MARK }, cost: "{coin:2}{symbol:leaf}" })).toMatchObject({ color1: "own:moss", color2: "none", icon: `own:${MARK}`, cost: [{ s: "coin" }, { s: `own:${LEAF}` }] });
    expect((await patch({ color1: "auto", icon: "empires" })).color1).toBe("auto");
    await patch({ color1: { name: "Rust", banner: "#883311" } });
    expect(lib.set(set)!.colors!.map((c) => c.name)).toEqual(["Moss", "Rust"]);
    const rust = lib.set(set)!.colors![1]!.id;
    expect((await patch({ color1: null })).color1).toBe("auto");
    await patch({ color1: "Rust" });
    expect(await patch({ title: "Other" })).toMatchObject({ color1: `own:${rust}` });
  });

  it("colors the area behind the text and single paragraphs", async () => {
    const { patch, json } = await start({ textInk: "white" });
    expect(await patch({ boxColor: "Moss" })).toMatchObject({ boxColor: "own:moss", textInk: "white" });
    expect(await patch({ boxColor: "night", textInk: null, text: [{ text: "+1 Card", ink: "black" }, "Discard it."] })).toMatchObject({ boxColor: "night", elements: [{ id: 11, ink: "black" }, {}, {}] });
    expect(await json()).toMatchObject({ boxColor: "night", text: [{ text: "**+1 Card**", ink: "black" }, "Discard it."] });
    expect(await patch({ boxColor: null })).not.toHaveProperty("boxColor");
    await expect(patch({ boxColor: "blurple" })).rejects.toThrow(/no color/);
  });

  it("takes a symbol by its bare name, and refuses tags that don't exist", async () => {
    const { lib, set, patch, card } = await start(), leaf = [{ s: `own:${LEAF}` }];
    expect((await patch({ cost: "{leaf}" })).cost).toMatchObject(leaf);
    expect((await patch({ text: ["{Leaf}", { text: "Take {leaf 2}.", above: 4 }], rules: ["- One {leaf:3}"] })).elements[0]!.nodes).toMatchObject(leaf);
    expect((await patch({ text: ["Print \\{leaf} and {plain}+1 Card{/plain}.{br}{coin:2 dx=3}"] })).elements[0]!.nodes).toEqual(expect.arrayContaining([{ t: "c", c: "{" }, expect.objectContaining({ s: "coin", dx: 3 })]));
    const before = structuredClone(card.doc);
    for (const p of [{ text: ["{star}"] }, { text: [{ text: "a {coin 3}" }] }, { rules: ["{symbol:}"] }, { cost: "{coins:3}" }, { title: "Open {" }, { corners: { left: "{x}" } }]) await expect(patch(p), JSON.stringify(p)).rejects.toThrow(/no symbol or tag "\{.*\{symbol:leaf\}/);
    expect(card.doc).toEqual(before);
    // two of one name are told apart by their ids
    await lib.updateSet(set, { symbols: [{ id: LEAF, name: "Leaf" }, { id: MARK, name: "leaf" }] });
    expect(lib.set(set)!.symbols!.map((s) => symbolName(s, lib.set(set)!.symbols!))).toEqual([LEAF, MARK]);
    expect((await patch({ cost: `{symbol:${MARK}}` })).cost).toMatchObject([{ s: `own:${MARK}` }]);
  });

  it("keeps one corner when the other changes", async () => {
    const { patch } = await start({ cornerLeft: readText("{coin:2}"), cornerRight: readText("{coin:2}") });
    expect(await patch({ corners: { left: "{coin:4}" } })).toMatchObject({ cornerLeft: [{ v: "4" }], cornerRight: [{ v: "2" }] });
    expect(await patch({ corners: "{coin:1}" })).toMatchObject({ cornerLeft: [{ v: "1" }], cornerRight: [{ v: "1" }] });
  });

  it("says what it can't do, instead of leaving it out", async () => {
    const { patch, card } = await start(), before = structuredClone(card.doc);
    for (const [p, why] of [[{ titel: "x" }, /no "titel".*title/], [{ art: { file: "d".repeat(64) } }, /no picture/], [{ icon: "nowhere" }, /no icon/], [{ icon: { file: "nope" } }, /no picture/], [{ color1: "mauve" }, /no color "mauve"/],
      [{ color1: { name: "x" } }, /banner/], [{ cost: "{symbol:star}" }, /no symbol "star".*leaf/], [{ back: { file: "x" } }, /no picture/], [{ back: { card: "x" } }, /doubleSided/]] as const) await expect(patch(p), JSON.stringify(p)).rejects.toThrow(why);
    expect(card.doc).toEqual(before);
  });

  it("gives back what it reads", async () => {
    const { patch, json, card } = await start({ rules: readText("Two.{br}Lines."), heirloom: readText("Heirloom: Goat"), layout: { portrait: { parts: { title: { size: 70 } } } }, shadowBack: { text: "Eerie" } }), before = structuredClone(card.doc);
    const { format: _, v: __, ...all } = await json();
    expect(await patch(all)).toEqual(before);
    expect(await patch({ layout: { portrait: { parts: { title: { dx: 5 } } } } })).toMatchObject({ layout: { portrait: { parts: { title: { size: 70, dx: 5 } } } } });
  });
});

describe("changing a set by its text", () => {
  it("links cards and puts them back to back", async () => {
    const { lib, set, cards: [a, b, c, d], edit } = await start(), groups = () => [...new Set(lib.cardsOf(set).map((x) => lib.linked(x.id).map((l) => l.id).join()).filter(Boolean))];
    await edit({ linked: [[a, c], [b, d]] });
    expect(groups()).toEqual([`${a},${c}`, `${b},${d}`]);
    await edit({ linked: [[d, b]], doubleSided: [[d, b]] });
    expect(groups()).toEqual([`${d},${b}`]);
    expect(lib.reverseOf(d!)?.id).toBe(b);
    await edit({ doubleSided: null });
    expect([lib.reverseOf(d!), groups()]).toEqual([undefined, [`${d},${b}`]]);
    await edit({ linked: [] });
    expect(groups()).toEqual([]);
    for (const linked of [[[a]], [[a, b], [b, c]], [[a, "nope"]], "x"]) await expect(edit({ linked })).rejects.toThrow();
  });

  it("changes its name, colors, counts, backs and what new cards start with", async () => {
    const { lib, set, edit } = await start();
    await edit({ name: "Sunlit", colors: [{ name: "Moss", banner: "#00ff00" }, { id: "x", name: "Rust", banner: "#883311" }], typeColors: { Spell: "rust", Potion: "night" }, counts: { victory: 8 }, backs: { portrait: { file: ART } }, newCards: { icon: { file: MARK }, copyright: "© Ada" } });
    const s = lib.set(set)!;
    expect(s).toMatchObject({ name: "Sunlit", colors: [{ id: "moss", look: { banner: "#00ff00" } }, { name: "Rust" }], counts: { victory: 8 }, backs: { portrait: ART }, defaults: { icon: `own:${MARK}`, creditRight: chars("© Ada") } });
    expect(s.typeColors).toEqual([{ type: "Spell", color: `own:${s.colors![1]!.id}` }, { type: "Potion", color: "night" }]);
    await edit({ counts: { standard: 12 }, backs: null, newCards: { icon: null } });
    expect(lib.set(set)).toMatchObject({ counts: { victory: 8, standard: 12 }, backs: undefined, defaults: { creditRight: chars("© Ada") } });
    expect(lib.set(set)!.defaults).not.toHaveProperty("icon");
    for (const p of [{ name: " " }, { icons: [{ file: "nope" }] }, { colors: [{ name: "x" }] }, { typeColors: { Spell: "mauve" } }, { backs: { side: null } }, { cards: [] }]) await expect(edit(p), JSON.stringify(p)).rejects.toThrow();
  });

  it("doesn't take a symbol away from cards", async () => {
    const { patch, edit } = await start();
    await patch({ cost: "{symbol:leaf}" });
    await expect(edit({ symbols: [] })).rejects.toThrow(/still on the card/);
    await patch({ cost: "{coin:1}" });
    await edit({ symbols: [] });
  });
});
