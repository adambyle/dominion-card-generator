// What a set decides beyond its cards: colors of types, own symbols, counts, backs, double-sided cards.

import { describe, expect, it } from "vitest";
import { autoBold, bigParts, cardTypes, chars, colorsOf, newDoc, newElement, ownSymbolsOf, tintOf, toBlock, valuePieces, type EditorDoc, type Node } from "../editor/model";
import { resolveColors } from "../render/colors";
import { ownColorKey } from "../render/recolor";
import { cardsIn, readCards, readSetFiles, takeIn, writeCards, writeSetFiles } from "./cardfile";
import { readText, writeText } from "./cardtext";
import { cleanCounts, cleanDoc, cleanSymbols, cleanTypeColors } from "./clean";
import { memoryStore } from "./db";
import { Library, symbolKey } from "./library";
import { importSet, readCardsFile, readSetFile, writeCardsFile, writeSetFile } from "./setfile";
import { copiesOf } from "./sheet";
import { costOf } from "./stats";

const card = (title: string, types = "Action", more: Partial<EditorDoc> = {}): EditorDoc => ({ ...newDoc(), title: chars(title), types: chars(types), ...more });
const picture = (n: number) => new Blob([new Uint8Array([n, 1, 2, 3])], { type: "image/png" });
const empty = async () => {
  const lib = new Library(memoryStore());
  await lib.load();
  return lib;
};

/** A set that uses everything. */
async function full() {
  const lib = await empty(), { id } = await lib.addSet("Set");
  const [leaf, back, own, feather] = [await lib.addArt(picture(1)), await lib.addArt(picture(2)), await lib.addArt(picture(3)), await lib.addArt(picture(4))];
  await lib.putColor(id, { id: "mist", name: "Mist", look: { texture: "action", banner: "#88aacc" } });
  await lib.updateSet(id, {
    typeColors: [{ type: "Spirit", color: ownColorKey("mist") }, { type: "Relic", color: "treasure" }],
    symbols: [{ id: leaf, name: "Gold leaf", number: true, size: 1.2 }, { id: feather, name: "Feather" }], counts: { standard: 8, types: { Spirit: 6 } }, backs: { portrait: back },
  });
  // a symbol only the rules have, lines that look like lists, an empty one, styles
  const rules: Node[] = [...chars("*It’s\" - so\n•Pay "), { t: "s", s: symbolKey(feather), v: "" }, { t: "c", c: "!", b: true, i: true }, ...chars("\n- no list\n\n•+1 Card"), { t: "c", c: "s", b: false }];
  const sym = (v: string): Node => ({ t: "s", s: symbolKey(leaf), v });
  const a = await lib.addCard(id, card("A", "Action - Spirit", { cost: [sym("3")], elements: [newElement("para", [...chars("+1 "), sym("")]), newElement("para", [...chars("Pay "), sym("2"), ...chars(" now.")])], copies: 4, back: own }));
  const b = await lib.addCard(id, card("B", "State", { rules })), c = await lib.addCard(id, card("C", "State"));
  await lib.setReverse(b.id, c.id);
  return { lib, id, leaf, back, own, a, b, c };
}

describe("colors of types", () => {
  const own = { spirit: "own:s", relic: "treasure", action: "own:a", gloom: "night" } as const;
  const top = (types: string, map = {}) => {
    const c = resolveColors(types.split(" - "), map);
    return [c.banner1, c.banner2, c.night];
  };
  it("work like a Duration's beside Action, and share with others", () => {
    const { spirit, relic, gloom } = own, map = { spirit, relic, gloom };
    expect(top("Action - Spirit", map)).toEqual(["own:s", null, false]);
    expect(top("SPIRIT - Treasure", map)).toEqual(["treasure", "own:s", false]);
    expect(top("Relic", map)).toEqual(["treasure", null, false]);
    expect(top("Action - Gloom", map)).toEqual(["action", null, true]);
    expect(top("Night - Spirit", map)).toEqual(["own:s", null, true]);
  });
  it("an own color for a built-in type keeps that type's rules", () => {
    expect(top("Action", own)).toEqual(["own:a", null, false]);
    expect(top("Action - Victory", { action: "own:a" })).toEqual(["own:a", "victory", false]);
    expect(top("Action - Duration", { action: "own:a" })).toEqual(["duration", null, false]);
    expect(top("Action - constructor", own)).toEqual(["own:a", null, false]);
  });
  it("color landscapes too, unless a color was chosen", () => {
    const style = { looks: { "own:s": { texture: "action" as const, banner: "#102030" } }, types: { quest: "own:s" as const } };
    expect(tintOf(card("X", "Quest", { shape: "landscape" }), style)).toMatchObject({ banner: "#102030" });
    expect(tintOf(card("X", "Quest", { shape: "landscape", color1: "way" }), style)).toBe("way");
  });
  it("leave out a color that is gone", async () => {
    const { lib, id, a } = await full();
    const shown = () => colorsOf(a.doc, cardTypes(a.doc), lib.styleOf(id)).banner1;
    expect(shown()).toBe("own:mist");
    await lib.updateSet(id, { colors: [] });
    expect(shown()).toBe("action");
  });
});

describe("own symbols", () => {
  const leaf = (v = ""): Node => ({ t: "s", s: "own:leaf", v });
  it("are bonuses, large values and costs like other symbols", () => {
    expect(autoBold([...chars("+1 "), leaf()])).toEqual([true, true, true, true]);
    expect(toBlock(newElement("para", [...chars("+"), leaf("2")]))).toMatchObject({ kind: "para", vanilla: true, runs: [{ sym: "own:leaf", sign: "+", value: "2" }] });
    expect(bigParts([leaf("3")])).toMatchObject([{ sym: "own:leaf", value: "3" }]);
    expect(valuePieces([leaf("3")])).toMatchObject([{ sym: "own:leaf", value: "3" }]);
    expect(costOf(card("X", "Action", { cost: [{ t: "s", s: "coin", v: "4" }, leaf("2")] })).label).toBe("4 2★");
  });
  it("are written by name and read again", () => {
    const names = new Map([["own:leaf" as const, "gold"]]);
    const text = writeText([...chars("Pay "), leaf("2"), leaf()], true, names);
    expect(text).toBe("Pay {symbol:gold 2}{symbol:gold}");
    expect(readText(text, true).filter((n) => n.t === "s")).toEqual([{ t: "s", s: "own:gold", v: "2" }, { t: "s", s: "own:gold", v: "" }]);
  });
  it("keep their pictures from being cleaned up, and go along to another set", async () => {
    const { lib, id, a, leaf: picture } = await full();
    expect(await lib.collectArt(Infinity)).toBe(0);
    const to = await lib.addSet("Other");
    await lib.takeLooks([a.doc], lib.set(id)!, to.id);
    expect(lib.set(to.id)).toMatchObject({ symbols: [{ id: picture, name: "Gold leaf", number: true, size: 1.2 }], typeColors: [{ type: "Spirit" }], colors: [{ name: "Mist" }] });
  });
});

describe("double-sided cards", () => {
  it("are linked, and one card has one place", async () => {
    const { lib, id, a, b, c } = await full();
    expect([lib.reverseOf(b.id)?.id, lib.frontOf(c.id)?.id, lib.linked(b.id).length]).toEqual([c.id, b.id, 2]);
    await lib.setReverse(a.id, c.id);
    expect([lib.reverseOf(b.id), lib.reverseOf(a.id)?.id]).toEqual([undefined, c.id]);
    await lib.setReverse(c.id, a.id); // turned over
    expect([lib.reverseOf(a.id), lib.reverseOf(c.id)?.id]).toEqual([undefined, a.id]);
    await lib.unlink(a.id);
    expect(lib.reverseOf(c.id)).toBeUndefined();
    expect(lib.cardsOf(id)).toHaveLength(3);
  });
  it("lose their back when it is deleted, and get it again when it is restored", async () => {
    const { lib, id, b, c } = await full();
    const gone = await lib.trashCards([c.id]);
    expect(lib.reverseOf(b.id)).toBeUndefined();
    await lib.restore(gone.id, id);
    expect(lib.reverseOf(b.id)?.id).toBe(c.id);
  });
  it("stay double-sided in a copy of the set", async () => {
    const { lib, id, c } = await full();
    const [, front, back] = lib.cardsOf((await lib.duplicateSet(id)).id);
    expect(lib.reverseOf(front!.id)?.id).toBe(back!.id);
    expect(back!.id).not.toBe(c.id);
  });
});

describe("counts", () => {
  it("come from the types, the set and the card, and a back has none", async () => {
    const { lib, id } = await full(), all = () => lib.cardsOf(id);
    await lib.addCard(id, card("D", "Victory"));
    await lib.addCard(id, card("E"));
    expect(copiesOf(all(), all(), null)).toEqual([4, 6, 0, 12, 10]); // a State: one for each player
    expect(copiesOf(all(), all(), null, { standard: 8, victory: 6, landscape: 2 })).toEqual([4, 6, 0, 6, 8]);
  });
});

describe("files", () => {
  /** The same whatever the ids of the cards are. */
  const summary = (lib: Library, id: string) => {
    const s = lib.set(id)!, cards = lib.cardsOf(id), at = (x?: string) => cards.findIndex((c) => c.id === x);
    const color = (k: string) => (k.startsWith("own:") ? s.colors!.find((c) => ownColorKey(c.id) === k)!.name : k);
    return {
      typeColors: s.typeColors?.map((t) => [t.type, color(t.color)]), symbols: s.symbols, counts: s.counts, backs: s.backs,
      cards: cards.map((c) => ({ name: c.doc.title, cost: c.doc.cost, symbols: ownSymbolsOf(c.doc), copies: c.doc.copies, rules: c.doc.rules, back: c.doc.back, reverse: at(lib.reverseOf(c.id)?.id) })),
    };
  };
  it("keep all of it in a set file, also as a copy", async () => {
    const { lib, id } = await full(), text = await (await writeSetFile(lib, id)).text();
    for (const copy of [false, true]) {
      const other = await empty();
      await importSet(other, await readSetFile(text, copy));
      expect(summary(other, other.sets[0]!.id)).toEqual(summary(lib, id));
      expect(await other.collectArt(Infinity)).toBe(0);
    }
    await importSet(lib, await readSetFile(text, true)); // beside the original
    expect(summary(lib, lib.sets[1]!.id)).toEqual(summary(lib, id));
  });
  it("keep all of it in files to edit, also when they replace the set", async () => {
    const { lib, id } = await full(), files = await writeSetFiles(lib, id);
    const set = (await readSetFiles(files))!, other = await empty();
    await importSet(other, (await set.read({})).read);
    expect(summary(other, id)).toEqual(summary(lib, id));
    const { read, missing } = await set.read({ old: lib });
    await lib.deleteSet(id);
    await importSet(lib, read);
    expect([summary(lib, id), missing]).toEqual([summary(other, id), []]);
  });
  it("take a card's symbols, back and type colors along", async () => {
    const { lib, a, leaf, own } = await full();
    const reads = [(await readCards(await writeCards(lib, [a])))[0]!, cardsIn(await readCardsFile(await (await writeCardsFile(lib, [a.id])).text()))[0]!];
    for (const read of reads) {
      const other = await empty(), { id } = await other.addSet("Other");
      const { doc, missing } = await takeIn(other, id, read);
      expect(missing).toEqual([]);
      expect(doc).toMatchObject({ copies: 4, back: own, cost: a.doc.cost });
      expect(ownSymbolsOf(doc)).toEqual([symbolKey(leaf)]);
      expect(other.set(id)).toMatchObject({ typeColors: [{ type: "Spirit" }], symbols: [{ id: leaf, name: "Gold leaf", number: true, size: 1.2 }] });
      expect(other.set(id)!.counts ?? other.set(id)!.backs).toBeUndefined();
    }
  });
  it("keep a back that isn't a picture", async () => {
    for (const back of ["dominion", "self", "set"]) {
      const { lib, id, a } = await full();
      await lib.saveDoc(a.id, { ...a.doc, back });
      const one = await empty(), two = await empty(), set = (await readSetFiles(await writeSetFiles(lib, id)))!;
      await importSet(one, await readSetFile(await (await writeSetFile(lib, id)).text(), true));
      await importSet(two, (await set.read({})).read);
      const cards = [...(await readCards(await writeCards(lib, [lib.card(a.id)!]))), ...cardsIn(await readCardsFile(await (await writeCardsFile(lib, [a.id])).text()))];
      const taken = await Promise.all(cards.map(async (c) => takeIn(one, one.sets[0]!.id, c)));
      expect([one, two].map((x) => x.cardsOf(x.sets[0]!.id)[0]!.doc.back)).toEqual([back, back]);
      expect(taken.map((t) => [t.doc.back, t.missing])).toEqual([[back, []], [back, []]]);
    }
  });
  it("tell about a symbol without its picture", async () => {
    const { lib, a } = await full(), files = (await writeCards(lib, [a])).filter((f) => !f.name.includes(".symbol"));
    const other = await empty(), { id } = await other.addSet("Other");
    const { doc, missing } = await takeIn(other, id, (await readCards(files))[0]!);
    expect([ownSymbolsOf(doc), missing]).toEqual([[], ["gold-leaf.symbol.png"]]);
  });
  it("drop what is damaged", () => {
    expect(cleanTypeColors([{ type: " Fish ", color: "victory" }, { type: "fish", color: "action" }, { type: "X", color: "pink" }, 3])).toEqual([{ type: "Fish", color: "victory" }]);
    expect(cleanSymbols([{ id: "a", size: 99, number: 1 }, { id: "a" }, { id: "../b" }])).toEqual([{ id: "a", name: "Symbol", size: 2.5 }]);
    expect(cleanCounts({ types: { " Fish ": 6, Bird: "x", "": 2, Ox: 500 } })).toEqual({ types: { Fish: 6, Ox: 99 } });
    expect([cleanCounts({ standard: 7.4, victory: "x" }), cleanCounts({}), cleanCounts(null)]).toEqual([{ standard: 7 }, undefined, undefined]);
    expect(cleanDoc({ v: 1, copies: -3, back: "a b", cost: [{ t: "s", s: "own:a b" }] })).toMatchObject({ copies: 0, cost: [] });
  });
});

describe("cards exported without their set", () => {
  it("say which of them is on the back of another", async () => {
    const lib = await empty(), set = await lib.addSet("Set"), a = await lib.addCard(set.id, card("Front", "State")), b = await lib.addCard(set.id, card("Back", "State"));
    await lib.setReverse(a.id, b.id);
    const reads = await readCards(await writeCards(lib, [a, b]));
    expect(reads.map((r) => [r.id, r.reverse])).toEqual([[a.id, b.id], [b.id, undefined]]);
  });
});
