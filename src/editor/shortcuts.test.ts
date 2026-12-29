import { afterEach, describe, expect, it } from "vitest";
import { chars, costNodes, elementsFromMarkup, newDoc, plain, type EditorDoc } from "./model";
import { readPrefs, resetPrefs, setPref, type Pref } from "./prefs";
import { lateAddition, nextAddition, wordsIn } from "./shortcuts";

const card = (types: string, text: string, coin: number | null = 4, debt = 0): EditorDoc => ({
  ...newDoc(), types: chars(types), elements: elementsFromMarkup(text), cost: costNodes({ coin, debt, potion: false }),
});
/** Edits a card and makes the additions; gives their number. */
const edit = (doc: EditorDoc, change: (d: EditorDoc) => void) => {
  const before = wordsIn(doc);
  change(doc);
  let n = 0;
  for (let s = nextAddition(doc, before); s; s = nextAddition(doc, before)) s.add(doc), n++;
  return n;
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

describe("what is off at first", () => {
  afterEach(resetPrefs);
  const on = (...ids: Pref[]) => ids.forEach((id) => setPref(id, true));

  it("does nothing until it is turned on", () => {
    for (const t of ["+1 Favor", "+1 {sun}", "Each other player gains a Ruins.", "Receive a Boon.", "(This is not in the Supply.)"]) expect(edit(card("Action", ""), setText(t))).toBe(0);
  });
  it("marks a cost with one sign", () => {
    on("asterisk");
    const d = card("Action", "");
    edit(d, setText("(This is not in the Supply.)"));
    expect(cost(d)).toBe("coin4*");
    const both = card("Action", "");
    edit(both, setText("Overpay: +1 Card. You can't buy this if you have any Copper in play."));
    expect(cost(both)).toBe("coin4+");
  });
  it("adds types behind the others", () => {
    on("type-liaison", "type-omen", "type-looter", "type-fate", "type-doom", "type-reserve", "type-traveller", "type-duration", "type-learning");
    for (const [t, type] of [["+2 Favors", "Liaison"], ["+1 {sun}", "Omen"], ["Each other player gains a Ruins.", "Looter"], ["Receive a Boon.", "Fate"], ["Receive the next Hex.", "Doom"], ["Put this on your Tavern mat.", "Reserve"], ["At the start of your next turn, +1 Card.", "Duration"], ["{book}", "Learning"]] as const) {
      const d = card("Action", "");
      expect(edit(d, setText(t)), t).toBe(1);
      expect(plain(d.types)).toBe(`Action - ${type}`);
      expect(edit(d, setText(`${t} `)), t).toBe(0);
    }
    expect(edit(card("Action", ""), setText("While {sun} is up"))).toBe(0);
    for (const types of ["Event", "Ruins", "Boon", ""]) expect(edit(card(types, ""), setText("Ruins and a Boon")), types).toBe(types === "Ruins" ? 1 : 0);
  });
  it("makes up for it once an empty part is filled in", () => {
    on("type-liaison");
    const d = card("", "Overpay for a Favor: +1 Favor", null);
    expect(lateAddition(d, "cost")).toBeUndefined();
    d.cost = costNodes({ coin: 5, debt: 0, potion: false });
    expect(lateAddition(d, "cost")?.id).toBe("overpay");
    d.types = chars("Action");
    expect(lateAddition(d, "types")?.id).toBe("type-liaison");
  });
});
