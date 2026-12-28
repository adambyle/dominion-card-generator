// Full art, pile markers and mats: in the files, between people, in the checks and in print.

import { describe, expect, it } from "vitest";
import type { PdfPage } from "../app/pdf";
import { layOut, pictureFiles, type Job } from "../app/print";
import { backKind, printScope, setScopes } from "../app/sides";
import { cleanCloudCard } from "../cloud/records";
import { applyChanges, changesOf } from "../editor/changes";
import { chars, elementsFromMarkup, layoutFor, newDoc, SHAPES, shapeOf, toCardDoc, type EditorDoc, type Shape } from "../editor/model";
import { checkCard, missing } from "./check";
import { readCardFile, readCards, writeCards } from "./cardfile";
import { cleanDoc } from "./clean";
import { memoryStore } from "./db";
import { Library, type CardRecord } from "./library";
import { relationOf } from "./partners";
import { copiesInGame, gridFor, inKingdom, MAT_MM, perPage } from "./sheet";
import { arrange, sortCards, statsOf } from "./stats";

const make = (shape: Shape, title = "", types = "", text = "", more: Partial<EditorDoc> = {}): EditorDoc => ({ ...newDoc(), shape, title: chars(title), types: chars(types), elements: elementsFromMarkup(text), ...more });
const place = { parts: { title: { size: 90, dx: 4 } }, box: { x0: 100, y0: 200, x1: 900, y1: 700 } };
const FULL = make("full-art", "Feast", "Action", "+2 Cards", { textInk: "white", textShadow: true, textAt: "middle", layout: { "full-art": place } });
const MARKER = make("pile-marker", "Bane", "", "", { color1: "reaction", layout: { "pile-marker": { parts: { title: { dx: 5 } } } } });
const MAT = make("mat", "Tavern", "", "Reserve cards go here.", { outline: "#b3262b", layout: { mat: place } });

async function library(...docs: EditorDoc[]) {
  const lib = new Library(memoryStore());
  await lib.load();
  const { id } = await lib.addSet("Set"), cards: CardRecord[] = [];
  for (const d of docs) cards.push(await lib.addCard(id, structuredClone(d)));
  return { lib, id, cards };
}

describe("the other shapes", () => {
  it("are kept in the library, in the cloud and in files", async () => {
    for (const doc of [FULL, MARKER, MAT]) {
      expect(cleanDoc(structuredClone(doc))).toEqual(doc);
      expect(cleanCloudCard({ doc: structuredClone(doc), created: 1, modified: 1 })!.doc).toEqual(doc);
      const { lib, cards } = await library(doc), files = await writeCards(lib, [cards[0]!]);
      const { doc: back } = (await readCards(files))[0]!;
      const plain = (d: EditorDoc) => ({ ...d, elements: d.elements.map(({ id: _, ...e }) => ({ ...e, nodes: e.nodes.map(({ b: _b, ...n }) => n) })) });
      expect(plain(back)).toEqual(plain(doc));
    }
  });

  it("lose only what isn't right", () => {
    expect(cleanDoc({ ...newDoc(), shape: "poster", textAt: "left", outline: "red", textShadow: 1 })).toEqual(newDoc());
    const { doc } = readCardFile('{"format":"dominion-card","v":1,"title":"A","shape":"mat","outline":"#B3262B","textPlace":"up"}', () => undefined);
    expect([doc.shape, doc.outline, doc.textAt]).toEqual(["mat", "#b3262b", undefined]);
  });

  it("can all be drawn, whatever they have", () => {
    for (const s of SHAPES) for (const d of [make(s), make(s, "A", "Treasure - Victory - Attack - Duration", "{coin:2}\n---\ntext")]) expect(toCardDoc(d)).toMatchObject({ shape: s });
  });

  it("take changes by two people, also to places", () => {
    for (const doc of [FULL, MARKER, MAT]) {
      const s = shapeOf(doc), [one, two] = [structuredClone(doc), structuredClone(doc)];
      layoutFor(one)!.parts!.title!.dx = 77;
      layoutFor(two)!.parts!.title!.size = 55;
      two.textShadow = !doc.textShadow || undefined;
      applyChanges(one, changesOf(doc, two));
      expect(one.layout![s]!.parts!.title).toMatchObject({ dx: 77, size: 55 });
      expect(!!one.textShadow).toBe(!doc.textShadow);
    }
  });

  it("are asked only for what they have", () => {
    const names = (d: EditorDoc) => missing(d).map((m) => m.name);
    expect(names(make("mat"))).toEqual(["art"]);
    expect(names(make("pile-marker"))).toEqual(["title", "art"]);
    expect(names(make("full-art", "A"))).toEqual(["types", "cost", "text", "art"]);
    expect(checkCard(make("mat", "A", "", "At the start of your next turn, +1 Card."))).toHaveLength(1); // no questions about types
  });

  it("have the numbers of the game", () => {
    const n = (title: string, types: string, text = "") => copiesInGame(make("full-art", title, types, text));
    expect([n("Copper", "Treasure"), n("Silver", "Treasure"), n("Gold", "Treasure", "{coin:3}"), n("Estate", "Victory"), n("Province", "Victory"), n("Curse", "Curse")]).toEqual([60, 40, 30, 24, 12, 30]);
    expect([n("Feast", "Action", "+1 Card"), copiesInGame(MARKER), copiesInGame(MAT)]).toEqual([10, 1, 6]);
    expect([inKingdom(FULL), inKingdom(MARKER), inKingdom(MAT), inKingdom(make("full-art", "Gold", "Treasure", "{coin:3}"))]).toEqual([true, false, false, false]);
  });

  it("have their place in a set", async () => {
    const { cards } = await library(MAT, MARKER, FULL, { ...make("portrait", "B", "Action"), shape: undefined } as EditorDoc);
    expect(sortCards(cards, "name").map((c) => shapeOf(c.doc))).toEqual(["portrait", "full-art", "pile-marker", "mat"]);
    expect(arrange(cards, "name")).toHaveLength(4);
    expect(statsOf(cards.map((c) => c.doc))).toMatchObject({ portrait: 2, landscape: 0 });
    expect([relationOf(cards[2]!, cards[0]!, cards), relationOf(cards[2]!, cards[1]!, cards)]).toEqual(["Mat", "Pile marker"]);
  });
});

const pictures = (p: PdfPage) => p.ops.filter((op) => / Do Q$/.test(op)).length;

describe("mats in print", () => {
  it("fit four on a sheet, inside the paper", () => {
    for (const paper of ["a4", "letter"] as const) for (const bleed of [0, 1]) {
      const g = gridFor({ paper, bleed }, MAT_MM);
      expect(perPage(g)).toBe(4);
      expect(Math.min(g.xs[0]!, g.ys[0]!) - bleed - 4).toBeGreaterThanOrEqual(5);
      expect(g.xs.at(-1)! + g.card.w + bleed).toBeLessThanOrEqual(g.w - 9);
      expect(g.ys.at(-1)! + g.card.h + bleed).toBeLessThanOrEqual(g.h - 9);
    }
  });

  const card: Job = { name: "A", front: "card:a", back: "dominion:portrait", cut: "portrait", copies: 9 }, mat: Job = { name: "M", front: "card:m", back: "", cut: "mat", copies: 6 };
  const pages = (jobs: Job[], backs: "both" | "after" | "none") => layOut(jobs, { paper: "a4", bleed: false, marks: true, backs }, () => 0).map(pictures);
  it("have sheets of their own after the cards, and no back unless they are given one", () => {
    expect(pages([mat, card], "none")).toEqual([9, 4, 2]);
    expect(pages([mat, card], "after")).toEqual([9, 9, 4, 2]);
    // an empty page behind each, or a printer would print a mat on the back of another
    expect(pages([mat, card], "both")).toEqual([9, 9, 4, 0, 2, 0]);
    expect(pages([{ ...mat, copies: 4 }], "both")).toEqual([4]);
    expect(pages([{ ...mat, back: "card:m" }], "after")).toEqual([4, 2, 4, 2]);
  });

  it("have a folder of their own for a service, as they are held", () => {
    expect(pictureFiles([mat, card], false)).toEqual([
      { name: "fronts/1 A, 9 copies.jpg", side: "card:a", turn: 0 }, { name: "back.jpg", side: "dominion:portrait", turn: 0 }, { name: "mats/fronts/1 M, 6 copies.jpg", side: "card:m", turn: 0 },
    ]);
  });

  it("can be printed without the cards, and the other way round", async () => {
    const { lib, id, cards } = await library(MAT, MARKER, FULL, make("full-art", "Gold", "Treasure"));
    const scopes = setScopes(lib, id, "All");
    expect(scopes.map((s) => s.jobs.map((j) => j.cut))).toEqual([["mat", "landscape", "portrait", "portrait"], ["landscape", "portrait", "portrait"], ["mat"]]);
    expect(scopes.map((s) => s.randomizers.length)).toEqual([1, 1, 0]);
    expect(scopes[0]!.jobs.map((j) => j.back)).toEqual(["", "dominion:landscape", "dominion:portrait", "dominion:portrait"]);
    expect(setScopes(lib, id, "All")).toHaveLength(3);
    // what a card's back was before it became a mat doesn't count
    await lib.saveDoc(cards[0]!.id, { ...cards[0]!.doc, back: "dominion" });
    expect(backKind(lib, cards[0]!.id)).toBe("none");
    await lib.saveDoc(cards[0]!.id, { ...cards[0]!.doc, back: "f".repeat(64) });
    expect(printScope(lib, id, "", [cards[0]!.id]).jobs[0]!.back).toBe(`mat:${"f".repeat(64)}`);
  });
});
