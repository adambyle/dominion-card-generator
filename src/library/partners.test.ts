import { describe, expect, it } from "vitest";
import { cardTypes, chars, elementsFromMarkup, newDoc, plain, scrollOf, type EditorDoc } from "../editor/model";
import { mention, partnerOf, scrollName } from "./partners";

const card = (types: string, more: Partial<EditorDoc> = {}): EditorDoc => ({ ...newDoc(), types: chars(types), ...more });

describe("linked cards", () => {
  it("makes the Study of a Learning card", () => {
    const from = card("Action");
    const study = partnerOf(from, "study", "Hunting", newDoc());
    expect([plain(study.title), cardTypes(study), study.cost]).toEqual(["Hunting", ["Study"], []]);
    mention(from, "study", "Hunting");
    expect([cardTypes(from), scrollOf(from), plain(from.heirloom)]).toEqual([["Action", "Learning"], "study", "Study: Hunting"]);
    expect(from.scroll).toBeUndefined(); // the types give it
    const again = structuredClone(from);
    mention(again, "study", "Hunting");
    expect(again).toEqual(from);
  });

  it("puts an Heirloom's name on the banner, and keeps the one there", () => {
    const from = card("Action");
    mention(from, "heirloom", "Goat");
    expect([scrollOf(from), scrollName(from, "heirloom"), scrollName(from, "study")]).toEqual(["heirloom", "Goat", ""]);
    mention(from, "heirloom", "Other");
    expect(scrollName(from, "heirloom")).toBe("Goat");
  });

  it("makes the landscapes that a card brings", () => {
    const lines = (d: EditorDoc) => d.elements.map((e) => (e.kind === "rule" ? "---" : plain(e.nodes)));
    const liaison = card("Action", { elements: elementsFromMarkup("+1 Card\n\n+2 Actions\n\nDiscard a card.") });
    const ally = partnerOf(liaison, "ally", "League of Millers", newDoc());
    expect([plain(ally.title), cardTypes(ally), ally.cost]).toEqual(["League of Millers", ["Ally"], []]);
    mention(liaison, "ally", "League of Millers");
    expect([cardTypes(liaison), lines(liaison).filter((l) => /Favor/.test(l)), lines(liaison).at(-1)]).toEqual([["Action", "Liaison"], ["+1 Favor"], "Discard a card."]);
    const omen = card("Action", { elements: elementsFromMarkup("+1 Card") });
    mention(omen, "prophecy", "Rain");
    expect(cardTypes(omen)).toEqual(["Action", "Omen"]);
    expect(omen.elements[0]!.nodes.some((n) => n.t === "s" && n.s === "sun")).toBe(true);
    const bearer = card("Action", { elements: elementsFromMarkup("+1 Card\n---\nWhen you gain this, +1 Buy.") });
    mention(bearer, "artifact", "Crown Jewel");
    expect(lines(bearer)).toEqual(["+1 Card", "Take the Crown Jewel.", "---", "When you gain this, +1 Buy."]);
    const empty = card("Hex", { elements: elementsFromMarkup("") });
    mention(empty, "state", "Weary");
    expect([lines(empty), cardTypes(empty)]).toEqual([["Take Weary."], ["Hex"]]);
    for (const [d, kind, name] of [[liaison, "ally", "League of Millers"], [omen, "prophecy", "Rain"], [bearer, "artifact", "Crown Jewel"], [empty, "state", "Weary"]] as const) {
      const again = structuredClone(d);
      mention(again, kind, name);
      expect(again).toEqual(d);
    }
  });

  it("makes a line of Travellers, of which only the first is in the Supply", () => {
    const from = card("Action", { cost: [{ t: "s", s: "coin", v: "2" }], elements: elementsFromMarkup("+1 Card") });
    const second = partnerOf(from, "traveller", "Squire", newDoc());
    expect([second.cost, second.elements.map((e) => plain(e.nodes))]).toEqual([[{ t: "s", s: "coin", v: "3*" }], ["(This is not in the Supply.)"]]);
    const third = partnerOf(second, "traveller", "Captain", newDoc());
    expect(third.cost).toEqual([{ t: "s", s: "coin", v: "4*" }]);
    mention(from, "traveller", "Squire");
    expect(from.elements.map((e) => (e.kind === "rule" ? "---" : plain(e.nodes)))).toEqual(["+1 Card", "---", "When you discard this from play, you may exchange it for a Squire."]);
    mention(second, "traveller", "Captain");
    expect(second.elements.map((e) => plain(e.nodes))).toEqual(["When you discard this from play, you may exchange it for a Captain.", "(This is not in the Supply.)"]);
  });
});
