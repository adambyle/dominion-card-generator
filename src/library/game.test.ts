// Holds the app to what is known about the game: research/game.json, from the wiki (docs/dominion.md).

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cardTypes, SET_ICONS } from "../editor/model";
import { SYMBOLS } from "../editor/symbols";
import { LANDSCAPE_TYPES } from "../render/landscape";
import type { CardRecord } from "./library";
import { cleanText, docFor, KNOWN_TYPES, type RealCard } from "./realcards";
import { COUNTS, copiesInGame, usualCopies } from "./sheet";

const read = (f: string) => JSON.parse(readFileSync(f, "utf8")) as unknown;
const game = read("research/game.json") as {
  sets: { id: string }[];
  types: { name: string; set: string; kind: string; pile?: number }[];
  symbols: Record<string, "*" | string[]>;
  piles: { copies: Record<string, number> };
};
const cards = (read("assets/cards.json") as { cards: RealCard[] }).cards;
const docs = new Map(cards.map((c) => [c.name, docFor({ ...c, text: cleanText(c.text ?? ""), text2: c.text2 && cleanText(c.text2) })]));

describe("what the app knows about the game", () => {
  it("has every type and set", () => {
    const names = game.types.map((t) => t.name).sort();
    expect([...KNOWN_TYPES].sort()).toEqual(names);
    expect(cards.flatMap((c) => c.types).filter((t) => !names.includes(t))).toEqual([]);
    expect(game.types.filter((t) => t.kind === "landscape").map((t) => t.name.toLowerCase()).sort()).toEqual([...LANDSCAPE_TYPES].sort());
    const icons = SET_ICONS.map(([k]) => k);
    expect(game.sets.map((s) => s.id).filter((s) => !icons.includes(s))).toEqual([]);
  });

  it("names the set of the symbols that only one has, and of no others", () => {
    const names = new Map(SET_ICONS);
    for (const { sym, set } of SYMBOLS) {
      const sets = game.symbols[sym]!;
      expect(set, sym).toBe(sets !== "*" && sets.length === 1 ? names.get(sets[0]!) : undefined);
      if (!set) continue;
      const cost = (c: RealCard) => sym === "potion" && !!c.cost?.potion;
      const found = cards.filter((c) => cost(c) || `${c.text} ${c.text2 ?? ""}`.includes(`{${sym}`)).map((c) => names.get(c.set));
      expect([...new Set(found)], sym).toEqual([set]);
    }
  });

  it("gives cards the copies of real games", () => {
    const pile = new Map(game.types.map((t) => [t.name, t.pile]));
    // two cards share these; the other split piles are the ones with a type of their own
    const pairs = ["Encampment", "Plunder", "Patrician", "Emporium", "Settlers", "Bustling Village", "Catapult", "Rocks", "Gladiator", "Fortune", "Sauna", "Avanto"];
    const wrong: string[] = [];
    for (const [name, doc] of docs) {
      const types = cardTypes(doc), four = types.some((t) => pile.get(t) === 4);
      if (name in game.piles.copies || types.includes("Traveller") || name === "Champion" || name === "Teacher") continue;
      // of its types, the one with the most special pile
      const special = types.map((t) => pile.get(t)).filter((n) => n !== undefined && n !== COUNTS.victory)[0];
      const land = types.some((t) => LANDSCAPE_TYPES.includes(t.toLowerCase() as never));
      const want = pairs.includes(name) ? 5 : special ?? (land ? 1 : types.includes("Victory") ? 12 : 10);
      const got = copiesInGame(doc, pairs.includes(name) ? 2 : four ? 4 : 1);
      if (got !== want) wrong.push(`${name}: ${got}, not ${want}`);
    }
    expect(wrong).toEqual([]);
  });

  it("gives a whole line of Travellers its copies, to the last", () => {
    const line = ["Page", "Treasure Hunter", "Warrior", "Hero", "Champion"].map((id, pos): CardRecord => ({ id, setId: "s", pos, doc: docs.get(id)!, created: 0, modified: 0, link: "line" }));
    expect(line.map((c) => usualCopies(c, line))).toEqual([10, 5, 5, 5, 5]);
  });
});
