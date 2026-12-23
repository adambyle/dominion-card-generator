import { describe, expect, it } from "vitest";
import { chars, costNodes, elementsFromMarkup, newDoc, plain, type EditorDoc } from "./model";
import { readPrefs } from "./prefs";
import { additions, wordsIn } from "./shortcuts";

const card = (types: string, text: string, coin: number | null = 4, debt = 0): EditorDoc => ({
  ...newDoc(), types: chars(types), elements: elementsFromMarkup(text), cost: costNodes({ coin, debt, potion: false }),
});
/** Edits a card and makes the additions; gives their number. */
const edit = (doc: EditorDoc, change: (d: EditorDoc) => void) => {
  const before = wordsIn(doc);
  change(doc);
  const add = additions(doc, before);
  for (const s of add) s.add(doc);
  return add.length;
};
const setText = (text: string) => (d: EditorDoc) => void (d.elements = elementsFromMarkup(text));
const setTypes = (types: string) => (d: EditorDoc) => void (d.types = chars(types));
const cost = (d: EditorDoc) => d.cost.map((n) => (n.t === "s" ? n.s + n.v : n.c)).join(" ");
const text = (d: EditorDoc) => d.elements.map((e) => (e.kind === "rule" ? "---" : plain(e.nodes)));

describe("Overpay", () => {
  it("marks a cost of only coins", () => {
    const d = card("Action", "Overpa");
    expect(edit(d, setText("Overpay"))).toBe(1);
    expect(cost(d)).toBe("coin4+");
  });
  it("can be turned off", () => {
    readPrefs('["overpay"]');
    expect(edit(card("Action", ""), setText("Overpay"))).toBe(0);
    expect(edit(card("Action", ""), setTypes("Shadow"))).toBe(1);
    readPrefs(null);
  });
  it("leaves other costs alone", () => {
    for (const d of [card("Action", "", null), card("Action", "", 4, 2), card("Action", "", null, 4)]) {
      const was = cost(d);
      expect(edit(d, setText("Overpay: +1 Card"))).toBe(0);
      expect(cost(d)).toBe(was);
    }
    const marked = card("Action", "");
    marked.cost = [{ t: "s", s: "coin", v: "4*" }];
    expect(edit(marked, setText("Overpay"))).toBe(0);
  });
  it("does it only when the word is added", () => {
    const d = card("Action", "Overpay:");
    expect(edit(d, setText("Overpay: +1 Card"))).toBe(0);
    expect(edit(card("Action", ""), setText("per $1 overpaid"))).toBe(0);
  });
});

describe("Shadow", () => {
  it("adds the line and the text", () => {
    const d = card("Action - Shado", "+1 Card");
    expect(edit(d, setTypes("Action - Shadow"))).toBe(1);
    expect(text(d)).toEqual(["+1 Card", "---", "You can play this from your deck as if in your hand."]);
    expect(edit(d, setTypes("Action - Shadow - Attack"))).toBe(0);
  });
  it("leaves a card alone that has a dividing line or the text", () => {
    expect(edit(card("Action", "+1 Card\n---\n+1 Buy"), setTypes("Action - Shadow"))).toBe(0);
    expect(edit(card("Action", "You can play this from your deck as if in your hand."), setTypes("Action - Shadow"))).toBe(0);
  });
  it("is for English", () => {
    expect(edit(card("Aktion", "+1 Karte"), setTypes("Aktion - Schatten"))).toBe(0);
  });
});
