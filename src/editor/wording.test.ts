import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkCard } from "../library/check";
import { cleanText, docFor, type RealCard } from "../library/realcards";
import { chars, elementsFromMarkup, newDoc, plain } from "./model";
import { applyHints, wordingHints } from "./wording";

const text = (t: string) => ({ ...newDoc(), elements: elementsFromMarkup(t) });
/** The text with every suggestion taken; symbols as "{coin2}". */
function fixed(t: string): string {
  const doc = text(t);
  applyHints(doc, wordingHints(doc));
  return doc.elements.map((e) => e.nodes.map((n) => (n.t === "c" ? n.c : `{${n.s}${n.v}}`)).join("")).join("|");
}

const real = (JSON.parse(readFileSync("assets/cards.json", "utf8")) as { cards: RealCard[] }).cards;
const realDocs = real.map((c) => docFor({ ...c, text: cleanText(c.text ?? ""), text2: c.text2 && cleanText(c.text2) }));

describe("wording", () => {
  it("leaves the real cards alone", () => {
    expect(realDocs.length).toBeGreaterThan(700);
    const found = realDocs.flatMap((d) => wordingHints(d).map((h) => `${plain(d.title)}: ${h.was} → ${h.now}`));
    expect(found).toEqual([]);
  });

  it("suggests today's terms", () => {
    expect(fixed("Each opponent puts a copper card from the trash pile into the graveyard.")).toBe("Each other player puts a Copper from the trash into the trash.");
    expect(fixed("Gain a card that costs up to {cost:4} to your hand.")).toBe("Gain a card costing up to {coin4} to your hand.");
    expect(fixed("At the beginning of your clean up phase, discard  a card .")).toBe("At the start of your Clean-up phase, discard a card.");
    expect(fixed("When you gain this card, trash a action card.")).toBe("When you gain this, trash an Action card.");
  });

  it("puts bonuses in their form", () => {
    expect(fixed("+2 card\n+1 actions\nDraw 3 cards.")).toBe("+2 Cards|+1 Action|+3 Cards.");
    expect(fixed("+2 coins and 3 VP.")).toBe("+{coin2} and 3 {vp}.");
  });

  it("asks for a period, but not where one is typing", () => {
    const doc = text("You may trash a card from your hand");
    expect(wordingHints(doc).map((h) => h.now)).toEqual(["hand."]);
    expect(wordingHints(doc, doc.elements[0]!.id)).toEqual([]);
  });

  it("keeps styles and forgets what was ignored", () => {
    const doc = text("*Discard it to the graveyard.*");
    const [h] = wordingHints(doc);
    applyHints(doc, [h!]);
    expect(doc.elements[0]!.nodes.every((n) => n.i === true)).toBe(true);
    const other = { ...text("From the graveyard."), ignore: ["trash:graveyard"] };
    expect(wordingHints(other)).toEqual([]);
  });
});

describe("card check", () => {
  it("finds nothing about the types of real cards", () => {
    const found = realDocs.flatMap((d) => checkCard(d).filter((i) => i.at === "types").map((i) => `${plain(d.title)}: ${i.text}`));
    expect(found).toEqual([]);
  });

  it("names what is missing", () => {
    expect(checkCard({ ...newDoc(), title: chars("Mill"), types: chars("Event") })[0]!.text).toBe("Missing: cost, text, art");
    expect(checkCard({ ...newDoc(), title: chars("X"), types: chars("Way") })[0]!.text).toBe("Missing: text, art");
  });
});
