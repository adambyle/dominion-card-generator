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
