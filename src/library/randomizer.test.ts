import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cellsOf, rowsOf } from "../app/collage";
import { RANDOMIZER_BACK } from "../app/print";
import { backKind, printScope } from "../app/sides";
import { applyChanges, changesOf } from "../editor/changes";
import { cardTypes, chars, costNodes, newDoc, plain, type EditorDoc } from "../editor/model";
import { checkCard } from "./check";
import { memoryStore } from "./db";
import { Library, type CardRecord } from "./library";
import { relations } from "./partners";
import { allCredits, autoRandomizer, pileIn, plural, randomizerFor, sayPile, unnamed } from "./randomizer";
import { cleanText, docFor, type RealCard } from "./realcards";
import { copiesOf, kingdomPiles, splitPile } from "./sheet";
import { statsOf } from "./stats";
import { cleanDoc } from "./clean";
import { readCardFile, cardJson, Folder } from "./cardfile";

const real = (JSON.parse(readFileSync("assets/cards.json", "utf8")) as { cards: RealCard[] }).cards;
const docs = new Map(real.map((c) => [c.name, docFor({ ...c, text: cleanText(c.text ?? ""), text2: c.text2 && cleanText(c.text2) })]));
const rec = (doc: EditorDoc, link?: string): CardRecord => ({ id: plain(doc.title), setId: "s", pos: 1, doc, created: 0, modified: 0, ...(link ? { link } : {}) });
const pile = (...names: string[]) => names.map((n) => rec(docs.get(n)!, "p"));
const make = (title: string, types: string, coin: number, more: Partial<EditorDoc> = {}): EditorDoc => ({ ...newDoc(), title: chars(title), types: chars(types), cost: costNodes({ coin, debt: 0, potion: false }), ...more });
const words = (d: Pick<EditorDoc, "title" | "types" | "elements" | "cost">) => [plain(d.title), plain(d.types), d.cost.map((n) => (n.t === "s" ? n.v : n.c)).join(""), d.elements.map((e) => plain(e.nodes)).join("\n")];

const REAL: Record<string, string[]> = {
  Augurs: ["Herb Gatherer", "Acolyte", "Sorceress", "Sibyl"], Clashes: ["Battle Plan", "Archer", "Warlord", "Territory"], Forts: ["Tent", "Garrison", "Hill Fort", "Stronghold"],
  Odysseys: ["Old Map", "Voyage", "Sunken Treasure", "Distant Shore"], Townsfolk: ["Town Crier", "Blacksmith", "Miller", "Elder"], Wizards: ["Student", "Conjurer", "Sorcerer", "Lich"],
  Knights: ["Dame Anna", "Dame Josephine", "Dame Molly", "Dame Natalie", "Dame Sylvia", "Sir Bailey", "Sir Destry", "Sir Martin", "Sir Michael", "Sir Vander"],
};
const CASTLES = ["Humble Castle", "Crumbling Castle", "Small Castle", "Haunted Castle", "Opulent Castle", "Sprawling Castle", "Grand Castle", "King's Castle"];

describe("the Randomizer of a split pile", () => {
  it("says what the real ones say", () => {
    for (const [name, names] of Object.entries(REAL)) expect(words(sayPile(pile(...names), pile(...names))), name).toEqual(words(docs.get(name)!));
    const castles = pile(...CASTLES).map((c, i) => ({ ...c, doc: { ...c.doc, copies: [2, 1, 2, 1, 2, 1, 1, 2][i]! } }));
    expect(words(sayPile(castles, castles))).toEqual(words(docs.get("Castles")!));
  });

  it("has both names, and the types of the top card, for two different cards", () => {
    const say = (...names: string[]) => words(sayPile(pile(...names), pile(...names)));
    expect(say("Encampment", "Plunder")).toEqual(["Encampment/Plunder", "Action", "2", "This pile starts the game with 5 copies each of Encampment and Plunder, in that order. Only the top card can be gained or bought."]);
    expect(say("Catapult", "Rocks").slice(0, 3)).toEqual(["Catapult/Rocks", "Action - Attack", "3"]);
    expect(say("Gladiator", "Fortune").slice(0, 3)).toEqual(["Gladiator/Fortune", "Action", "3"]);
  });

  it("is named by a type of the user's own only if no other pile has it", () => {
    const two = [rec(make("A", "Action - Fairy", 2), "p"), rec(make("B", "Night - Fairy", 4, { copies: 1 }), "p")], other = rec(make("C", "Action - Fairy", 3));
    expect(words(sayPile(two, two))).toEqual(["Fairies", "Action - Fairy", "2", "This pile starts the game with 5 copies of A and 1 copy of B, in that order. Only the top card can be gained or bought."]);
    expect(plain(sayPile(two, [...two, other]).title)).toBe("A/B");
    expect(["Clash", "Wolf", "Townsfolk", "Ruins", "Fox", "Story", "Chief", "Boss", "Cactus", "Watchman"].map(plural)).toEqual(["Clashes", "Wolves", "Townsfolk", "Ruins", "Foxes", "Stories", "Chiefs", "Bosses", "Cactuses", "Watchmen"]);
  });

  it("starts with the top card's art, icon and credits", () => {
    const [a, b] = [rec(make("A", "Action", 2, { art: { id: "x", zoom: 2 }, icon: "allies", creditLeft: chars("Illustration: Ann"), creditRight: chars("© 2026"), color1: "night" }), "p"), rec(make("B", "Treasure", 4, { creditLeft: chars("Illustration: Bo") }), "p")];
    const doc = randomizerFor([a, b], [a, b], newDoc());
    expect(doc).toMatchObject({ randomizer: true, art: { id: "x", zoom: 2 }, icon: "allies", color1: "night" });
    expect([plain(doc.creditLeft), plain(doc.creditRight), plain(allCredits([a.doc, b.doc])), plain(allCredits([a.doc, a.doc]))]).toEqual(["Illustration: Ann", "© 2026", "Illustration: Ann, Bo", "Illustration: Ann"]);
    doc.art!.zoom = 3;
    expect(a.doc.art!.zoom).toBe(2);
    expect(checkCard(doc).map((i) => i.text)).toEqual([]);
    expect(unnamed(doc, [a, b, rec(make("Zed", "Action", 5), "p")])).toEqual(["Zed"]);
    expect(unnamed({ ...doc, elements: [] }, [a, b])).toEqual([]);
  });

  it("isn't one of the pile's cards", () => {
    // Wizards with their Ally: the Randomizer is an Action - Wizard - Liaison too
    const cards = [...pile(...REAL.Wizards!), rec(docs.get("Architects' Guild")!, "p")], r = rec(randomizerFor(cards.slice(0, 4), cards, newDoc()), "p"), all = [...cards, r];
    expect(cardTypes(r.doc)).toEqual(["Action", "Wizard", "Liaison"]);
    expect(copiesOf(all, all, null)).toEqual([4, 4, 4, 4, 1, 1]);
    expect([splitPile(r, all), splitPile(all[2]!, all), splitPile(all[4]!, all)].map((x) => x.length)).toEqual([4, 4, 0]);
    expect(kingdomPiles(all, all).map((c) => c.id)).toEqual(["Student"]);
    expect(relations(all[0]!, all).map((x) => x.what)).toEqual(["Split pile with", "Ally", "Randomizer"]);
    expect(relations(r, all).map((x) => x.what)).toEqual(["Randomizer of", "Ally"]);
    expect(statsOf(all.map((c) => c.doc)).portrait).toBe(4);
    const line = [rec(docs.get("Page")!, "t"), rec(docs.get("Treasure Hunter")!, "t")];
    expect(splitPile(line[0]!, line)).toEqual([]);
  });

  it("is printed for its pile, with the blue back, and made up for a pile without one", async () => {
    const lib = new Library(memoryStore()), { id } = await lib.addSet("S");
    const [a, b, c] = [await lib.addCard(id, make("A", "Action", 2)), await lib.addCard(id, make("B", "Treasure", 4)), await lib.addCard(id, make("C", "Action", 3))];
    await lib.link(b!.id, a!.id);
    const scope = () => printScope(lib, id, "", lib.cardsOf(id).map((x) => x.id));
    expect(scope().randomizers.map((j) => [j.name, j.front, j.back])).toEqual([["A/B (randomizer)", `pile:${a!.id}`, RANDOMIZER_BACK], ["C (randomizer)", `card:${c!.id}`, RANDOMIZER_BACK]]);
    const made = await lib.addCard(id, autoRandomizer(lib, b!.id), b!.id);
    await lib.link(made.id, b!.id);
    expect([pileIn(lib, made.id).map((x) => x.id), backKind(lib, made.id)]).toEqual([[a!.id, b!.id], "randomizer"]);
    expect(lib.cardsOf(id).map((x) => plain(x.doc.title))).toEqual(["A", "B", "A/B", "C"]);
    expect(scope().jobs).toHaveLength(3);
    expect(scope().randomizers.map((j) => [j.front, j.back, j.copies]).sort()).toEqual([[`card:${made.id}`, RANDOMIZER_BACK, 1], [`card:${c!.id}`, RANDOMIZER_BACK, 1]].sort());
    expect(printScope(lib, id, "", [b!.id]).randomizers.map((j) => j.front)).toEqual([`card:${made.id}`]);
    // chosen by itself it is a card to print
    expect(printScope(lib, id, "", [made.id])).toMatchObject({ jobs: [{ front: `card:${made.id}`, back: RANDOMIZER_BACK }], randomizers: [] });
    await lib.saveDoc(made.id, { ...lib.card(made.id)!.doc, back: "dominion" });
    expect(backKind(lib, made.id)).toBe("dominion");
    // files
    const json = await cardJson(new Folder(lib), lib, lib.card(made.id)!, true);
    expect(json.randomizer).toBe(true);
    expect(readCardFile(JSON.stringify(json), () => undefined).doc.randomizer).toBe(true);
    expect(cleanDoc({ ...newDoc(), randomizer: "yes" })).toEqual(newDoc());
  });

  it("takes changes by two people: one writes, one makes the collage, and undoing gives back both", () => {
    const two = pile("Encampment", "Plunder"), doc = randomizerFor(two, two, newDoc()), [one, other] = [structuredClone(doc), structuredClone(doc)];
    Object.assign(one, sayPile(pile("Encampment", "Plunder", "Rocks"), []));
    Object.assign(other, { art: { id: "collage" } });
    const back = changesOf(other, doc);
    applyChanges(one, changesOf(doc, other));
    expect([plain(one.title), one.art, one.randomizer]).toEqual(["Encampment/Plunder/Rocks", { id: "collage" }, true]);
    applyChanges(one, back);
    expect([plain(one.title), one.art]).toEqual(["Encampment/Plunder/Rocks", doc.art]);
    const plainCard = structuredClone(one);
    applyChanges(plainCard, changesOf(doc, { ...doc, randomizer: undefined }));
    expect(plainCard.randomizer).toBeUndefined();
  });

  it("can have the art of all cards", () => {
    expect([2, 3, 4, 5, 8, 10].map(rowsOf)).toEqual([[2], [3], [2, 2], [2, 3], [4, 4], [3, 3, 4]]);
    const cells = cellsOf(4, 1011, 811);
    expect(cells.map((c) => [c.x0, c.y0, c.x1, c.y1])).toEqual([[0, 0, 500, 400], [511, 0, 1011, 400], [0, 411, 500, 811], [511, 411, 1011, 811]]);
  });
});
