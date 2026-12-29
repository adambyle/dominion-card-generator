import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkCard } from "../library/check";
import { cleanText, docFor, type RealCard } from "../library/realcards";
import { cardTypes, chars, elementsFromMarkup, newDoc, plain, type EditorDoc } from "./model";
import { readPrefs, writePrefs } from "./prefs";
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
    expect(fixed("When you purchase this, each player who purchased a Copper may buy it.")).toBe("When you buy this, each player who bought a Copper may buy it.");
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
  it("has no questions about the types and costs of real cards", () => {
    const found = realDocs.flatMap((d) => checkCard(d).filter((i) => i.key).map((i) => `${plain(d.title)}: ${i.text}`));
    expect(found).toEqual([]);
  });

  const asked = (types: string, t: string, coin = "4", ignore?: string[]) =>
    checkCard({ ...text(t), types: chars(types), cost: [{ t: "s", s: "coin", v: coin }], ignore }).flatMap((i) => i.key ?? []);

  it("asks about types the text goes with", () => {
    const of: [string, string][] = [
      ["+1 Card\n+2 Favors", "Liaison"], ["Receive a Boon.", "Fate"], ["Each other player receives the next Hex.", "Doom"], ["Each other player gains a Ruins.", "Looter"],
      ["Put this on your Tavern mat.", "Reserve"], ["+1 {sun}", "Omen"], ["Discard a card. If you did, {book}.", "Learning"], ["{cost:2}", "Treasure"], ["{vp:3}", "Victory"],
      ["Worth 1 {vp} per Silver you have.", "Victory"], ["You can play this from your deck as if in your hand.", "Shadow"],
    ];
    for (const [t, type] of of) {
      expect(asked("Action", t), t).toEqual([`type:${type}`]);
      expect(asked(`Action - ${type}`, t), t).toEqual([]);
    }
    expect(asked("Curse", "{vp:-1}")).toEqual([]);
    expect(asked("Action", "+2 Favors", "4", ["type:Liaison"])).toEqual([]);
  });

  it("asks about marks on the cost", () => {
    expect(asked("Action", "Overpay: +1 Card per {cost:1} overpaid.")).toEqual(["cost:+"]);
    expect(asked("Action", "Overpay: +1 Card per {cost:1} overpaid.", "4+")).toEqual([]);
    expect(asked("Action", "(This is not in the Supply.)")).toEqual(["cost:*"]);
    expect(asked("Action", "(This is not in the Supply.)", "4*")).toEqual([]);
    for (const t of ["You can’t buy this if you have any Coppers in play.", "You can't buy this if you have any Coppers in play.", "During your turns, this costs {cost:1} less.", "Instead of paying this card's cost, you may trash a card."]) {
      expect(asked("Action", t, "7"), t).toEqual(["cost:*"]);
      expect(asked("Action", t, "7*"), t).toEqual([]);
    }
  });

  it("asks about the order of types and bonuses", () => {
    expect(asked("Attack - Action", "Text.")).toEqual(["types:order"]);
    expect(asked("Night - Attack", "Text.")).toEqual([]);
    expect(asked("Action", "+1 Action\n+1 Card")).toEqual(["bonuses:order"]);
    expect(asked("Action", "+1 Card\n+1 Action\n+1 Buy\n+{coin:1}")).toEqual([]);
    expect(asked("Action", "+1 Action\nDiscard a card. If you did:\n+1 Card")).toEqual([]);
  });

  it("asks about dividing lines that set nothing apart", () => {
    const line = ["line:needless"], end = "*(This is not in the Supply.)*";
    expect(asked("Action", `+2 Cards\n---\n${end}`, "4*")).toEqual(line);
    expect(asked("Action", `+2 Cards\n---\nWhen you gain this, +1 Buy.\n---\n${end}`, "4*")).toEqual(line);
    expect(asked("Action - Duration", "+1 Card\n---\nAt the start of your next turn, +1 Card.")).toEqual(line);
    expect(asked("Action", "Trash a card from your hand.\n---\n+1 Card")).toEqual(line);
    expect(asked("Action", `+2 Cards\n---\nWhen you gain this, +1 Buy.\n${end}`, "4*")).toEqual([]);
    expect(asked("Action", `+2 Cards\n${end}`, "4*")).toEqual([]);
    expect(asked("Action - Victory", "+2 Cards\n---\n{vp:2}")).toEqual([]);
    expect(asked("Action", "+2 Cards\n---\n")).toEqual([]);
  });

  it("asks for a ? in the corners of Treasures whose coins vary, as real ones have", () => {
    const bare = realDocs.filter((d) => cardTypes(d).includes("Treasure")).map((d) => ({ ...d, cornerLeft: [], cornerRight: [] })), name = (d: EditorDoc) => plain(d.title);
    const printed = realDocs.filter((d) => d.cornerLeft.some((n) => n.t === "s" && n.v === "?")).map(name);
    expect(printed).toHaveLength(15);
    expect(bare.filter((d) => checkCard(d).some((i) => i.key === "corners:?")).map(name)).toEqual(printed);
    const q = ["corners:?"];
    expect(asked("Treasure", "{cost:1}\n{coin:+1} per Action you have in play.")).toEqual(q); // a fixed part, and more
    expect(asked("Treasure", "You may discard a card for {coin:+2}.")).toEqual(q);
    for (const t of ["{cost:2}", "**+1 Buy**\n{coin:+2}", "+1 Buy and {coin:+2}.", "{cost:1}\n---\nWhen you gain this, {coin:+1} per card you have in play.", "Gain a card costing up to {cost:4}."]) expect(asked("Treasure", t), t).toEqual([]);
    expect(asked("Treasure - Duration", "At the start of your next turn, {coin:+3}.")).toEqual([]);
    expect(asked("Action", "{coin:+1} per Action you have in play.")).toEqual([]);
    expect(asked("Treasure", "You may discard a card for {coin:+2}.", "4", q)).toEqual([]);
  });

  it("asks for a list where options stand on their own lines", () => {
    // the real lists, without what makes them lists
    const lists = realDocs.filter((d) => d.elements.some((e) => e.align)), flat = lists.map((d) => ({ ...d, elements: d.elements.map(({ align: _, ...e }) => e) }));
    expect(lists.map((d) => plain(d.title)).sort()).toEqual(["Aristocrat", "Ironmonger", "Ironworks", "Sacrifice", "Transmute"]);
    for (const d of flat) expect(checkCard(d).map((i) => i.key), plain(d.title)).toContain("text:list");
    const q = ["text:list"];
    for (const t of ["Choose one:\n+2 Cards\n+2 Actions\nGain a Silver.", "Choose one:{br}+2 Cards;{br}+2 Actions", "Count your Coppers. 1 or 2: +1 Card; 3 or 4: +2 Cards; 5 or more: +3 Cards.",
      "Reveal a card. If it's an Action, +1 Card. If it's a Treasure, +1 Buy. If it's a Victory, gain a Silver."]) expect(asked("Action", t), t).toEqual(q);
    for (const t of ["Choose one:\n> +2 Cards;{br}+2 Actions", "Choose one: +2 Cards; or +2 Actions; or gain a Silver.", "Now and at the start of your next turn, if you like:\n+1 Card", "Trash a card. If it's an Action, +1 Card."]) expect(asked("Action", t), t).toEqual([]);
  });

  it("asks only what is turned on", () => {
    readPrefs('["types","missing","wording","nonsense"]');
    expect(checkCard({ ...text("+2 Favors, graveyard"), types: chars("Action") })).toEqual([]);
    expect(wordingHints(text("Trash it to the graveyard."))).toEqual([]);
    expect(JSON.parse(writePrefs())).toMatchObject({ set: { "check-types": false, "missing-art": false, "wording-terms": false } });
    readPrefs('{"set":{"wording-terms":false,"missing-art":false}}');
    expect(wordingHints(text("Trash it to the graveyard. +2 card")).map((h) => h.now)).toEqual(["+2 Cards"]);
    expect(checkCard({ ...newDoc(), title: chars("X"), types: chars("Way") })[0]!.text).toBe("Missing: text");
    readPrefs("broken");
    expect(asked("Action", "+2 Favors")).toEqual(["type:Liaison"]);
  });

  it("names what is missing", () => {
    expect(checkCard({ ...newDoc(), title: chars("Mill"), types: chars("Event") })[0]!.text).toBe("Missing: cost, text, art");
    expect(checkCard({ ...newDoc(), title: chars("X"), types: chars("Way") })[0]!.text).toBe("Missing: text, art");
    // a landscape of the user's own type may have no cost
    expect(checkCard({ ...newDoc(), title: chars("X"), types: chars("Mummer"), shape: "landscape" })[0]!.text).toBe("Missing: text, art");
    expect(checkCard({ ...newDoc(), title: chars("X"), types: chars("Mummer") })[0]!.text).toBe("Missing: cost, text, art");
  });
});
