import { describe, expect, it } from "vitest";
import { chars, isShadow, newDoc, setShadowBack, shadowPlace, shadowText, type EditorDoc } from "../editor/model";
import { readCards, writeCards } from "../library/cardfile";
import { cleanDoc } from "../library/clean";
import { memoryStore } from "../library/db";
import { Library } from "../library/library";
import { wrap } from "./shadow";

const card = (types: string, more: Partial<EditorDoc> = {}): EditorDoc => ({ ...newDoc(), title: chars("Quiet Step"), types: chars(types), ...more });

describe("the back of a Shadow card", () => {
  it("is for portrait cards with that type, in any language", () => {
    expect(["Action - Shadow", "Action - Ombre", "Aktion - Schatten", "Action", "Event"].map((t) => isShadow(card(t)))).toEqual([true, true, true, false, false]);
    expect(isShadow(card("Action - Shadow", { shape: "landscape" }))).toBe(false);
  });
  it("follows the front until it is changed", () => {
    const doc = card("Action - Shadow", { art: { id: "a", zoom: 3, x: 0.2, y: 0.7 } });
    expect(shadowPlace(doc)).toEqual({ zoom: 1, x: 0.2, y: 0.7 });
    setShadowBack(doc, { x: 0.6, text: "Bottom" });
    expect([shadowPlace(doc), shadowText(doc)]).toEqual([{ zoom: 1, x: 0.6, y: 0.7 }, "Bottom"]);
    setShadowBack(doc, { x: undefined, text: "" });
    expect(doc.shadowBack).toBeUndefined();
    expect([shadowText(doc), shadowText(card("Action - Ombre"))].map((t) => t.slice(0, 7))).toEqual(["When sh", "Lorsque"]);
  });
  it("is kept in card files, and cleaned", async () => {
    const lib = new Library(memoryStore());
    await lib.load();
    const { id } = await lib.addSet("Set"), shadowBack = { zoom: 1.5, y: 0.3, text: "Bottom" };
    const c = await lib.addCard(id, card("Action - Shadow", { shadowBack }));
    expect((await readCards(await writeCards(lib, [c])))[0]!.doc.shadowBack).toEqual(shadowBack);
    expect(cleanDoc({ ...c.doc, shadowBack: { zoom: "big", x: 7, text: 3 } })!.shadowBack ?? {}).not.toHaveProperty("zoom");
  });
  it("breaks its text into lines", () => {
    const width = (s: string) => s.length;
    expect(wrap("When shuffling this, put it on the bottom of your deck.", 30, width)).toEqual(["When shuffling this, put it on", "the bottom of your deck."]);
    expect(wrap("この山札の一番下に置く", 6, width)).toEqual(["この山札の一", "番下に置く"]);
    expect(wrap("  ", 6, width)).toEqual([]);
  });
});
