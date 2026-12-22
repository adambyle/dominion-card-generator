import { describe, expect, it } from "vitest";
import { find, type Entry } from "./palette";

const e = (label: string, group = "Cards", also = ""): Entry => ({ label, group, also, on: () => {} });
const labels = (q: string, list: Entry[]) => find(q, list).map((x) => x.label);

describe("quick search", () => {
  const cards = [e("Walled Village"), e("Village"), e("King’s Court"), e("Séance")];
  it("puts exact names and beginnings first", () => {
    expect(labels("village", cards)).toEqual(["Village", "Walled Village"]);
    expect(labels("w vil", [...cards, e("Villa Way")])).toEqual(["Walled Village", "Villa Way"]);
  });
  it("ignores accents and apostrophes", () => {
    expect(labels("kings", cards)).toEqual(["King’s Court"]);
    expect(labels("seance", cards)).toEqual(["Séance"]);
  });
  it("lists the group with the best entry first, and finds commands by other words", () => {
    expect(labels("print", [e("Blueprint"), e("Print sheets", "Commands")])).toEqual(["Print sheets", "Blueprint"]);
    expect(labels("pdf", [e("Print sheets", "Commands", "pdf paper")])).toEqual(["Print sheets"]);
  });
});
