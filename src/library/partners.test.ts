import { describe, expect, it } from "vitest";
import { cardTypes, chars, newDoc, plain, scrollOf, type EditorDoc } from "../editor/model";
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

  it("puts an Heirloom's name on the scroll, and keeps the one there", () => {
    const from = card("Action");
    mention(from, "heirloom", "Goat");
    expect([scrollOf(from), scrollName(from, "heirloom"), scrollName(from, "study")]).toEqual(["heirloom", "Goat", ""]);
    mention(from, "heirloom", "Other");
    expect(scrollName(from, "heirloom")).toBe("Goat");
  });
});
