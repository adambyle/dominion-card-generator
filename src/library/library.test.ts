import { describe, expect, it } from "vitest";
import { ownColorKey } from "../render/recolor";
import { chars, colorsOf, costNodes, newDoc, newElement, ownIconKey, plain, type EditorDoc } from "../editor/model";
import { cleanColors, cleanDoc } from "./clean";
import { memoryStore } from "./db";
import { byFolder, cardName, Library, symbolKey, withoutNew } from "./library";
import { arrange, sortCards, statsOf } from "./stats";
import { importSet, readSetFile, writeSetFile } from "./setfile";

const card = (title: string): EditorDoc => ({ ...newDoc(), title: chars(title), elements: [newElement("para", chars("+1 Card"))] });
const names = (lib: Library, set: string) => lib.cardsOf(set).map((c) => cardName(c.doc));

async function sample() {
  const lib = new Library(memoryStore());
  await lib.load();
  const set = await lib.addSet("Moonlit Court");
  const a = await lib.addCard(set.id, card("A"));
  const b = await lib.addCard(set.id, card("B"));
  return { lib, set, a, b };
}

describe("library", () => {
  it("keeps cards after a reload, in order", async () => {
    const { lib, set, a, b } = await sample();
    await lib.addCard(set.id, card("A2"), a.id);
    expect(names(lib, set.id)).toEqual(["A", "A2", "B"]);
    await lib.moveCards([b.id], set.id, 0);
    const again = new Library(lib.store);
    await again.load();
    expect(names(again, set.id)).toEqual(["B", "A", "A2"]);
  });

  it("only writes a document that changed", async () => {
    const { lib, a } = await sample();
    expect(await lib.saveDoc(a.id, card("A"))).toBe(true); // new element id
    expect(await lib.saveDoc(a.id, lib.card(a.id)!.doc)).toBe(false);
  });

  it("brings back a deleted set with its cards and versions", async () => {
    const { lib, set, a } = await sample();
    await lib.addVersion(a.id, "First", a.doc);
    const gone = await lib.deleteSet(set.id);
    expect(lib.sets).toEqual([]);
    expect(await lib.versions(a.id)).toEqual([]);
    await lib.addBundle(gone);
    expect(names(lib, set.id)).toEqual(["A", "B"]);
    expect((await lib.versions(a.id)).map((v) => v.name)).toEqual(["First"]);
  });

  it("restores a deleted set, beside one that has its id by now", async () => {
    const { lib, set, a, b } = await sample();
    await lib.link(b.id, a.id);
    await lib.addVersion(a.id, "First", a.doc);
    const t = await lib.trashSet(set.id);
    expect([lib.sets.length, (await lib.trash()).length]).toEqual([0, 1]);
    const other = await lib.addSet("Other");
    expect((await lib.restore(t.id, other.id))!.setId).toBe(set.id);
    expect([names(lib, set.id), (await lib.trash()).length]).toEqual([["A", "B"], 0]);

    const again = await lib.trashSet(set.id);
    await lib.addBundle(again.bundle); // opened from a file meanwhile
    const back = (await lib.restore(again.id, other.id))!;
    expect(back.setId).not.toBe(set.id);
    expect([names(lib, set.id), names(lib, back.setId)]).toEqual([["A", "B"], ["A", "B"]]);
    expect(lib.linked(back.cards[0]!).map((c) => c.id)).toEqual(back.cards);
    expect((await lib.versions(back.cards[0]!)).map((v) => v.name)).toEqual(["First"]);
  });

  it("restores cards to their set, or to another with their colors when it is gone", async () => {
    const { lib, set, a, b } = await sample();
    await lib.putColor(set.id, { id: "rose", name: "Rose", look: { banner: "#aa3355" } as never });
    await lib.putColor(set.id, { id: "sky", name: "Sky", look: { banner: "#88aadd" } as never });
    await lib.saveDoc(a.id, { ...lib.card(a.id)!.doc, color1: ownColorKey("rose"), boxColor: ownColorKey("sky") });
    const other = await lib.addSet("Other");
    const one = await lib.trashCards([a.id]);
    expect(names(lib, set.id)).toEqual(["B"]);
    await lib.restore(one.id, other.id);
    expect(names(lib, set.id)).toEqual(["A", "B"]);
    const two = await lib.trashCards([a.id, b.id]);
    await lib.trashSet(set.id);
    await lib.restore(two.id, other.id);
    expect(names(lib, other.id)).toEqual(["A", "B"]);
    expect(lib.set(other.id)!.colors!.map((c) => c.name)).toEqual(["Rose", "Sky"]);
    expect(await lib.restore("nothing", other.id)).toBeNull();
  });

  it("keeps the art of deleted cards until they are gone for good", async () => {
    const { lib, a } = await sample();
    const id = await lib.addArt(new Blob(["x"], { type: "image/png" }));
    await lib.saveDoc(a.id, { ...lib.card(a.id)!.doc, art: { id } });
    await lib.trashCards([a.id]);
    expect(await lib.collectArt(Infinity)).toBe(0);
    await lib.collectTrash(); // not old enough
    expect((await lib.trash()).length).toBe(1);
    await lib.collectTrash(Infinity);
    expect(await lib.collectArt(Infinity)).toBe(1);
  });

  it("duplicates a set", async () => {
    const { lib, set, a, b } = await sample();
    await lib.link(b.id, a.id);
    const two = await lib.duplicateSet(set.id);
    expect([two.name, names(lib, two.id)]).toEqual(["Moonlit Court (copy)", ["A", "B"]]);
    expect((await lib.duplicateSet(set.id)).name).toBe("Moonlit Court (copy 2)");
    expect(lib.linked(a.id).map((c) => c.id)).toEqual([a.id, b.id]); // not with the copies
  });

  it("files sets in folders", async () => {
    const { lib, set } = await sample();
    const [ten, two] = [await lib.addSet("Set 10"), await lib.addSet("Set 2")];
    for (const s of [ten, two]) await lib.updateSet(s.id, { folder: "Old" });
    const shown = () => byFolder(lib.sets).map((g) => [g.folder, ...g.sets.map((s) => s.name)]);
    expect(shown()).toEqual([["Old", "Set 2", "Set 10"], ["", "Moonlit Court"]]);
    await lib.renameFolder("Old", "Done");
    expect(shown()[0]![0]).toBe("Done");
    await lib.renameFolder("Done", "");
    expect(shown()).toEqual([["", "Moonlit Court", "Set 2", "Set 10"]]);
    expect(set.folder).toBeUndefined();
  });

  it("moves and deletes several cards at once", async () => {
    const { lib, set, a, b } = await sample();
    const c = await lib.addCard(set.id, card("C"));
    await lib.moveCards([b.id, c.id], set.id, 0);
    expect(names(lib, set.id)).toEqual(["B", "C", "A"]);
    const other = await lib.addSet("Other");
    await lib.moveCards([a.id, b.id], other.id);
    expect([names(lib, set.id), names(lib, other.id)]).toEqual([["C"], ["A", "B"]]);
    const gone = await lib.deleteCards([a.id, b.id]);
    expect(names(lib, other.id)).toEqual([]);
    await lib.addBundle(gone);
    expect(names(lib, other.id)).toEqual(["A", "B"]);
  });

  it("starts new cards with the set's defaults", async () => {
    const { lib, set, a } = await sample();
    const icon = await lib.addArt(new Blob(["i"], { type: "image/png" }));
    await lib.updateSet(set.id, { defaults: { icon: ownIconKey(icon), creditRight: chars("© 2026") } });
    const doc = (await lib.addCard(set.id)).doc;
    expect([doc.icon, plain(doc.creditRight), plain(doc.creditLeft)]).toEqual([ownIconKey(icon), "© 2026", ""]);
    expect(lib.card(a.id)!.doc.icon).toBe("");
    // kept in the file, picture included, though the icon isn't in the set's list
    const other = new Library(memoryStore());
    await importSet(other, await readSetFile(await (await writeSetFile(lib, set.id)).text()));
    expect(other.set(set.id)!.defaults).toEqual(lib.set(set.id)!.defaults);
    expect(await other.collectArt(Infinity)).toBe(0);
  });

  it("sorts and counts cards", async () => {
    const lib = new Library(memoryStore());
    const set = await lib.addSet("S");
    const add = (name: string, types: string, cost: Parameters<typeof costNodes>[0]) => lib.addCard(set.id, { ...card(name), types: chars(types), cost: costNodes(cost) });
    await add("Zed", "Action - Attack", { coin: 10, debt: 0, potion: false });
    await add("Feast", "Event", { coin: 1, debt: 0, potion: false });
    await add("Vial", "Action", { coin: 3, debt: 0, potion: true });
    await add("Bank", "Treasure", { coin: 3, debt: 0, potion: false });
    await add("Loan", "Action", { coin: null, debt: 8, potion: false });
    const by = (s: Parameters<typeof sortCards>[1]) => sortCards(lib.cardsOf(set.id), s).map((c) => cardName(c.doc));
    expect(by("name")).toEqual(["Bank", "Loan", "Vial", "Zed", "Feast"]); // landscapes apart
    expect(sortCards(lib.cardsOf(set.id), "name", false).map((c) => cardName(c.doc))).toEqual(["Bank", "Feast", "Loan", "Vial", "Zed"]);
    expect(by("set")).toEqual(["Zed", "Feast", "Vial", "Bank", "Loan"]);
    expect(by("cost")).toEqual(["Loan", "Bank", "Vial", "Zed", "Feast"]);
    expect(by("type")).toEqual(["Loan", "Vial", "Zed", "Bank", "Feast"]);
    const st = statsOf(lib.cardsOf(set.id).map((c) => c.doc));
    expect(st).toMatchObject({ portrait: 4, landscape: 1, costs: [["8D", 1], ["3", 1], ["3P", 1], ["10", 1]] });
    expect(st.types[0]).toEqual(["Action", 3]);
  });

  it("takes back what cards from a file brought along, unless it is used", async () => {
    const { lib, set } = await sample(), look = { texture: "action" as const, banner: "#112233" };
    const color = (id: string) => ({ id, name: id, look }), sym = (id: string) => ({ id, name: id });
    await lib.updateSet(set.id, { colors: [color("old")], symbols: [sym("old")] });
    const was = structuredClone(lib.set(set.id)!);
    await lib.updateSet(set.id, {
      colors: [color("old"), color("used"), color("new")], symbols: [sym("old"), sym("used"), sym("new")], icons: [{ id: "new", name: "" }], typeColors: [{ type: "Dream", color: ownColorKey("new") }],
    });
    const doc: EditorDoc = { ...card("C"), color1: ownColorKey("used"), elements: [newElement("para", [{ t: "s", s: symbolKey("used"), v: "" }])] };
    const back = withoutNew(was, lib.set(set.id)!, [doc]);
    expect([back.colors, back.symbols, back.icons, back.typeColors].map((l) => (l ?? []).map((x) => ("id" in x ? x.id : x.type)))).toEqual([["old", "used"], ["old", "used"], [], []]);
  });

  it("drops unused art only", async () => {
    const { lib, a, b } = await sample();
    const [used, inVersion, unused] = [await lib.addArt(new Blob(["1"])), await lib.addArt(new Blob(["2"])), await lib.addArt(new Blob(["3"]))];
    await lib.saveDoc(a.id, { ...a.doc, art: { id: used } });
    await lib.addVersion(b.id, "Old", { ...b.doc, art: { id: inVersion } });
    expect(await lib.collectArt()).toBe(0); // all recent
    expect(await lib.collectArt(Infinity)).toBe(1);
    expect(await lib.art(unused)).toBeUndefined();
    expect(await lib.art(used)).toBeDefined();
    expect(await lib.art(inVersion)).toBeDefined();
  });
});

describe("set files", () => {
  it("carries cards, versions and art to another library", async () => {
    const { lib, set, a, b } = await sample();
    const art = await lib.addArt(new Blob([new Uint8Array([0, 255, 128])], { type: "image/png" }));
    await lib.saveDoc(a.id, { ...a.doc, art: { id: art } });
    await lib.addVersion(a.id, "Costs 3", a.doc);
    const icon = await lib.addArt(new Blob(["i"], { type: "image/png" }));
    await lib.addIcon(set.id, { id: icon, name: "Moon" });
    await lib.saveDoc(b.id, { ...b.doc, icon: ownIconKey(icon) });
    const text = await (await writeSetFile(lib, set.id)).text();

    const other = new Library(memoryStore());
    await importSet(other, await readSetFile(text));
    expect(names(other, set.id)).toEqual(["A", "B"]);
    expect(other.card(a.id)!.doc).toEqual(lib.card(a.id)!.doc);
    expect((await other.versions(a.id)).map((v) => v.name)).toEqual(["Costs 3"]);
    expect([...new Uint8Array(await (await other.art(art))!.arrayBuffer())]).toEqual([0, 255, 128]);

    expect(other.iconsFor(set.id, "")).toEqual([[ownIconKey(icon), "Moon"]]);
    expect(await other.art(icon)).toBeDefined();
    expect(await other.collectArt(Infinity)).toBe(0);

    // a copy sits beside the original
    const copy = await readSetFile(text, true);
    await importSet(lib, copy);
    expect(lib.sets.length).toBe(2);
    expect(names(lib, copy.bundle.sets[0]!.id)).toEqual(["A", "B"]);
    expect(names(lib, set.id)).toEqual(["A", "B"]);
  });

  it("leaves a card in the set it was moved to when an older file is opened", async () => {
    const { lib, set, a } = await sample();
    await lib.addVersion(a.id, "First", a.doc);
    const text = await (await writeSetFile(lib, set.id)).text();
    const other = await lib.addSet("Other");
    await lib.moveCards([a.id], other.id);
    await lib.saveDoc(a.id, card("A, improved"));
    await importSet(lib, await readSetFile(text), () => lib.deleteSet(set.id));
    expect(names(lib, other.id)).toEqual(["A, improved"]);
    expect(names(lib, set.id)).toEqual(["A", "B"]);
    expect((await lib.versions(a.id)).length).toBe(1);
    expect((await lib.versions(lib.cardsOf(set.id)[0]!.id)).map((v) => v.name)).toEqual(["First"]);
  });

  it("keeps the old set when a file's art can't be stored", async () => {
    const { lib, set, a } = await sample();
    await lib.saveDoc(a.id, { ...a.doc, art: { id: await lib.addArt(new Blob(["x"], { type: "image/png" })) } });
    const read = await readSetFile(await (await writeSetFile(lib, set.id)).text());
    lib.addArt = () => Promise.reject(new Error("full"));
    await expect(importSet(lib, read, () => lib.deleteSet(set.id))).rejects.toThrow("full");
    expect(names(lib, set.id)).toEqual(["A", "B"]);
  });

  it("carries the set's own colors", async () => {
    const { lib, set, a } = await sample();
    const sky = { id: "c1", name: "Sky", look: { texture: "action" as const, banner: "#80b0e0", grain: 1.5 } };
    await lib.putColor(set.id, sky);
    await lib.putColor(set.id, { ...sky, name: "Sky blue" });
    await lib.saveDoc(a.id, { ...a.doc, color1: ownColorKey("c1") });
    const other = new Library(memoryStore());
    await importSet(other, await readSetFile(await (await writeSetFile(lib, set.id)).text(), true));
    const copy = other.sets[0]!;
    expect(copy.colors).toEqual([{ ...sky, name: "Sky blue" }]);
    const doc = other.cardsOf(copy.id)[0]!.doc;
    expect(colorsOf(doc, ["Action"], other.styleOf(copy.id)).banner1).toBe("own:c1");
    // a color that is gone counts as automatic
    expect(colorsOf(doc, ["Victory"], { looks: {} }).banner1).toBe("victory");
  });

  it("cleans damaged colors", () => {
    const ok = { id: "a", name: "", look: { texture: "plaid", banner: "#123456", grain: 99, edge: "red", ink: "white" } };
    expect(cleanColors([ok, ok, { id: "b", look: { banner: "blue" } }, { id: "<x>", look: { banner: "#123456" } }, null])).toEqual([
      { id: "a", name: "Own color", look: { texture: "action", banner: "#123456", grain: 2.5, ink: "white" } },
    ]);
  });

  it("refuses other files", async () => {
    await expect(readSetFile("{}")).rejects.toThrow("isn't a card set");
    await expect(readSetFile("nope")).rejects.toThrow("isn't a card set");
  });

  it("cleans damaged documents", () => {
    expect(cleanDoc({ v: 2 })).toBeNull();
    const d = cleanDoc({
      v: 1, title: [{ t: "c", c: "Hi" }, null, { t: "s", s: "evil" }], color1: "pink", text: { body: "big" },
      elements: [{ id: 1, kind: "odd", nodes: 5 }, { id: 1, nodes: [] }, 7],
    })!;
    expect(d.title).toEqual(chars("Hi"));
    expect(d.color1).toBe("auto");
    expect(d.text).toBeUndefined();
    expect(d.elements.map((e) => [e.id, e.kind])).toEqual([[1, "para"], [2, "para"]]);
  });

  it("keeps a full document unchanged", () => {
    const d: EditorDoc = { ...card("Pixie"), text: { pitch: 1.2 }, art: { id: "x" }, color2: "none", boxStyle: "half", icon: "nocturne", scroll: "study", arrow: true, level: true, noCorners: true, cornersApart: true };
    d.cost = [{ t: "s", s: "coin", v: "8" }, { t: "s", s: "debt", v: "8", dx: 3, dy: -4.5 }];
    d.elements[0]!.k = 0.8;
    Object.assign(d, {
      art: { id: "x", zoom: 1.5, x: 0.2 }, shape: "landscape", plate: "way",
      layout: { portrait: { parts: { title: { size: 80, dy: -4 } }, box: { x0: 100, y0: 1100, x1: 900, y1: 1700 } } },
    } satisfies Partial<EditorDoc>);
    expect(cleanDoc(JSON.parse(JSON.stringify(d)))).toEqual(d);
  });
});

describe("linked cards", () => {
  async function five() {
    const { lib, set, a, b } = await sample();
    const [c, d, e] = [await lib.addCard(set.id, card("C")), await lib.addCard(set.id, card("D")), await lib.addCard(set.id, card("E"))];
    return { lib, set, a, b, c, d, e, now: () => names(lib, set.id).join("") };
  }

  it("come together, move together and stay together", async () => {
    const { lib, set, a, b, c, d, e, now } = await five();
    await lib.link(d.id, b.id);
    expect(now()).toBe("ABDCE");
    await lib.link(e.id, d.id);
    expect(now()).toBe("ABDEC");
    expect(lib.linked(b.id).map((x) => cardName(x.doc)).join("")).toBe("BDE");
    await lib.moveCards([d.id], set.id, 0); // from anywhere in the group, all of it
    expect(now()).toBe("BDEAC");
    await lib.moveCards([e.id], set.id, 0); // next to its partners: only within the group
    expect(now()).toBe("EBDAC");
    await lib.moveCards([c.id], set.id, 1); // not in between
    expect(now()).toBe("EBDCA");
    await lib.addCard(set.id, card("N"), e.id);
    expect(now()).toBe("EBDNCA");
    await lib.unlink(e.id);
    expect(now()).toBe("BDENCA");
    expect(lib.linked(e.id)).toEqual([]);
    expect(lib.linked(a.id)).toEqual([]);
  });

  it("stay together when the set is sorted", async () => {
    const { lib, set, a, b } = await sample();
    const put = async (title: string, cost: number) => lib.addCard(set.id, { ...card(title), cost: costNodes({ coin: cost, debt: 0, potion: false }) });
    const [z, d, c] = [await put("Z", 2), await put("D", 5), await put("C", 4)];
    await lib.link(b.id, z.id); // Z B
    const sort = async (by: Parameters<typeof arrange>[1]) => {
      await lib.moveCards(arrange(lib.cardsOf(set.id), by).map((x) => x.id), set.id, 0);
      return names(lib, set.id).join("");
    };
    expect(await sort("name")).toBe("ACDZB");
    expect(await sort("cost")).toBe("ZBCDA");
    [d, z, a, c, b].forEach((x, i) => (lib.card(x.id)!.created = i));
    expect(await sort("added")).toBe("DZBAC");
  });

  it("go to another set together, and back in order", async () => {
    const { lib, set, a, b, d, now } = await five();
    await lib.link(d.id, a.id);
    const order = lib.cardsOf(set.id).map((x) => x.id);
    const other = await lib.addSet("Other");
    await lib.moveCards([a.id, b.id], other.id);
    expect(names(lib, other.id).join("")).toBe("ADB");
    await lib.moveCards(order, set.id, 0);
    expect(now()).toBe("ADBCE");
  });

  it("come back as they were when unlinking or linking is undone, double-sided ones too", async () => {
    const { lib, set, a, b } = await five(), [x, y] = [await lib.addCard(set.id, card("X")), await lib.addCard(set.id, card("Y"))];
    await lib.setReverse(a.id, b.id);
    await lib.setReverse(x.id, y.id);
    const now = () => lib.cardsOf(set.id).map((c) => [c.id, lib.reverseOf(c.id)?.id, lib.linked(c.id).map((l) => l.id)]);
    const before = now();
    for (const change of [() => lib.unlink(a.id), () => lib.unlink(b.id), () => lib.link(x.id, a.id)]) {
      const was = lib.linksOf([a.id, x.id]);
      await change();
      expect(now()).not.toEqual(before);
      await lib.putLinks(was);
      expect(now()).toEqual(before);
    }
    expect(lib.reverseOf(a.id)?.id).toBe(b.id);
  });

  it("a pair with one deleted is no longer linked, until it comes back", async () => {
    const { lib, a, b } = await five();
    await lib.link(b.id, a.id);
    const gone = await lib.deleteCards([b.id]);
    expect(lib.linked(a.id)).toEqual([]);
    await lib.addBundle(gone);
    expect(lib.linked(a.id)).toHaveLength(2);
  });

  it("survive a set file, and a copy links among itself", async () => {
    const { lib, set, a, b } = await five();
    await lib.link(b.id, a.id);
    const text = await (await writeSetFile(lib, set.id)).text();
    const same = (await readSetFile(text)).bundle.cards, copied = (await readSetFile(text, true)).bundle.cards;
    expect(same[0]!.link).toBe(lib.card(a.id)!.link);
    expect(copied[0]!.link).toBeTruthy();
    expect(copied[0]!.link).toBe(copied[1]!.link);
    expect(copied[0]!.link).not.toBe(same[0]!.link);
  });
});
