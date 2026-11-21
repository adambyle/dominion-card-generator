import { describe, expect, it } from "vitest";
import { cardMarkup, parseMarkup, parseRuns } from "./markup";
import { layoutText, type Measurer } from "./layout";

describe("parseRuns", () => {
  it("handles bold, italic and symbols", () => {
    expect(parseRuns("Otherwise, **+3 Cards**.")).toEqual([
      { kind: "text", text: "Otherwise, ", bold: false, italic: false },
      { kind: "text", text: "+3 Cards", bold: true, italic: false },
      { kind: "text", text: ".", bold: false, italic: false },
    ]);
    expect(parseRuns("*(This is not in the Supply.)*")).toEqual([
      { kind: "text", text: "(This is not in the Supply.)", bold: false, italic: true },
    ]);
    expect(parseRuns("If you do, {coin:+2}.")[1]).toEqual({ kind: "sym", sym: "coin", sign: "+", value: "2", bold: false, italic: false });
    expect(parseRuns("Double your {cost:}")[1]).toMatchObject({ sym: "coin", sign: "", value: "" });
    expect(parseRuns("{vp:-1}")[0]).toMatchObject({ sym: "vp", sign: "-", value: "1" });
    expect(parseRuns("{potion}")[0]).toMatchObject({ sym: "potion", value: "" });
  });

  it("uses typographic quotes", () => {
    expect(parseRuns("During a player's turn, \"Copper\" isn't 'it'.")[0]).toMatchObject({
      text: "During a player’s turn, “Copper” isn’t ‘it’.",
    });
  });

  it("turns card references into plain text", () => {
    expect(parseRuns("Gain a {card:Rocks}.")).toEqual([{ kind: "text", text: "Gain a Rocks.", bold: false, italic: false }]);
  });
});

describe("parseMarkup", () => {
  it("classifies lines", () => {
    const b = parseMarkup(cardMarkup("**+1 Card**\n**+1 Action**\n{coin:+1}", "During a player's Buy phase, this costs {cost:2} less."));
    expect(b.map((x) => (x.kind === "para" ? (x.vanilla ? "vanilla" : "text") : x.kind))).toEqual([
      "vanilla", "vanilla", "vanilla", "divider", "text",
    ]);
    expect(parseMarkup("{cost:1}\nPut this on your Tavern mat.")[0]).toEqual({ kind: "big", parts: [{ sym: "coin", value: "1" }] });
    expect(parseMarkup("{vp:2}")[0]).toEqual({ kind: "big", parts: [{ sym: "vp", value: "2" }] });
    // a bold keyword inside a sentence doesn't make the line vanilla
    expect(parseMarkup("Discard a card. **+1 Card**.")[0]).toMatchObject({ vanilla: false });
  });
});

/** Every character is 0.5 em wide; numbers 0.5 em. */
const fake: Measurer = {
  text: (t, f) => t.length * f.size * 0.5,
  number: (t, s) => t.length * s * 0.5,
};

describe("layoutText", () => {
  it("centers a single line horizontally and vertically", () => {
    const l = layoutText(parseMarkup("Trash a card."), fake);
    expect(l.scale).toBe(1);
    expect(l.lines).toHaveLength(1);
    const line = l.lines[0]!;
    expect((line.x0 + line.x1) / 2).toBeCloseTo(630);
    expect((l.top + l.bottom) / 2).toBeCloseTo(1420);
  });

  it("breaks long paragraphs into balanced lines within the width", () => {
    const text = "Trash up to 4 cards from your hand.";
    const l = layoutText(parseMarkup(text), fake);
    expect(l.lines.length).toBe(2);
    for (const line of l.lines) expect(line.x1 - line.x0).toBeLessThanOrEqual(1070);
    const [a, b] = l.lines.map((x) => x.x1 - x.x0) as [number, number];
    expect(Math.abs(a - b)).toBeLessThan(250);
  });

  it("stacks vanilla lines without paragraph gaps and uses the body pitch inside paragraphs", () => {
    const l = layoutText(parseMarkup("**+1 Card**\n**+2 Actions**"), fake);
    expect(l.lines[1]!.baseline - l.lines[0]!.baseline).toBeCloseTo(90 * 1.2);
    const p = layoutText(parseMarkup("word ".repeat(25)), fake);
    expect(p.lines[1]!.baseline - p.lines[0]!.baseline).toBeCloseTo(85 * 1.082);
  });

  it("forces line breaks with {br} without a paragraph gap", () => {
    const l = layoutText(parseMarkup("Gain a card.{br}Trash it."), fake);
    expect(l.lines).toHaveLength(2);
    expect(l.lines[1]!.baseline - l.lines[0]!.baseline).toBeCloseTo(85 * 1.082);
  });

  it("places a divider between sections", () => {
    const l = layoutText(parseMarkup("**+2 Cards**\n---\nWhen another player plays an Attack card, you may reveal this."), fake);
    const rule = l.items.find((i) => i.kind === "rule")!;
    expect(rule.kind === "rule" && rule.x1 - rule.x0).toBe(684);
    if (rule.kind !== "rule") return;
    expect(rule.y - l.lines[0]!.bottom).toBeCloseTo(54);
    expect(l.lines[1]!.top - rule.y).toBeCloseTo(50);
  });

  it("shrinks text that doesn't fit", () => {
    const l = layoutText(parseMarkup("word ".repeat(80)), fake);
    expect(l.scale).toBeLessThan(1);
    expect(l.squeeze).toBe(1);
    expect(l.bottom - l.top).toBeLessThanOrEqual(630 + 1e-6);
    expect(l.top).toBeGreaterThanOrEqual(1100);
  });
});
