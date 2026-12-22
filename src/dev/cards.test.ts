import { describe, expect, it } from "vitest";
import { plain, toCardDoc } from "../editor/model";
import { cleanText, docFor, listMarkup, type CardRecord } from "./cards";

const rec = (o: Partial<CardRecord>): CardRecord => ({
  name: "X", set: "nocturne", types: ["Action"], cost: { coin: 2, debt: 0, potion: false }, text: "", wikiTitle: "X", ...o,
});

describe("cleanText", () => {
  it("repairs leftover wiki bold and mid-sentence line breaks", () => {
    expect(cleanText("'''+2 Cards\n+2 Actions'''\nDiscard 2 cards.")).toBe("**+2 Cards**\n**+2 Actions**\nDiscard 2 cards.");
    expect(cleanText("and put the\nrest into your hand.")).toBe("and put the rest into your hand.");
    expect(cleanText("**+1 Card**\nDiscard a card.")).toBe("**+1 Card**\nDiscard a card.");
  });
});

describe("listMarkup", () => {
  it("sets labelled outcomes flush left (Ironworks, Aristocrat)", () => {
    expect(listMarkup("If the gained card is an…\nAction card, a\nTreasure card, b\nVictory card, c")).toBe(
      "If the gained card is an…\n> Action card, a\n> Treasure card, b\n> Victory card, c",
    );
    expect(listMarkup("is:\n1 or 5: a;\n2 or 6: b;\n3 or 7: c")).toBe("is:\n> 1 or 5: a;\n> 2 or 6: b;\n> 3 or 7: c");
  });
  it("gives the lead-in sentence its own line (Ironworks, Sacrifice)", () => {
    const list = "\nAction card, a\nTreasure card, b\nVictory card, c", out = "\n> Action card, a\n> Treasure card, b\n> Victory card, c";
    expect(listMarkup("Gain a card.\nIf it's an…" + list)).toBe("Gain a card.{br}If it's an…" + out);
    expect(listMarkup("Trash a card. If it's an…" + list)).toBe("Trash a card.{br}If it's an…" + out);
    expect(listMarkup("**+1 Card**\nIf it's an…" + list)).toBe("**+1 Card**\nIf it's an…" + out);
  });
  it("keeps other lists centered without gaps", () => {
    expect(listMarkup("is:\n2+, a;\n1, b;\n0, c.")).toBe("is:\n2+, a;{br}1, b;{br}0, c.");
    expect(listMarkup("choose one:\na;\nor b;\nor c.")).toBe("choose one:{br}a;{br}or b;{br}or c.");
  });
  it("leaves values and ordinary text alone", () => {
    for (const t of ["Now and at the start of your next turn:\n{cost:1}\n**+1 Buy**", "a\nb\nc\nd"]) expect(listMarkup(t)).toBe(t);
  });
});

describe("docFor", () => {
  it("makes one left-aligned block from a list", () => {
    const blocks = toCardDoc(docFor(rec({ text: "If it is an…\nAction card, **+1 Action**\nTreasure card, {coin:+1}\nVictory card, **+1 Card**" }))).blocks!;
    expect(blocks).toHaveLength(2);
    expect(blocks[1]).toMatchObject({ kind: "para", align: "left", vanilla: false });
    expect(blocks[0]).not.toHaveProperty("align", "left");
  });
  it("moves the Heirloom line to the scroll", () => {
    const d = docFor(rec({ text: "**+1 Card**\n*Heirloom: Goat*" }));
    expect(plain(d.heirloom)).toBe("Heirloom: Goat");
    expect(d.elements).toHaveLength(1);
  });
  it("fills the corners of fixed-value Treasures and keeps cost marks", () => {
    const d = toCardDoc(docFor(rec({ types: ["Treasure"], text: "{cost:3}\nGain a Curse.", cost: { coin: 0, debt: 0, potion: false, extra: "*" } })));
    expect(d.corners!.left![0]).toMatchObject({ sym: "coin", value: "3" });
    expect(d.costRow![0]).toMatchObject({ value: "0*" });
  });
});
