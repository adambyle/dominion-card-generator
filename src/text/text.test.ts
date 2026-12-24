import { describe, expect, it } from "vitest";
import { cardMarkup, parseMarkup, parseRuns } from "./markup";
import { DEFAULT_TEXT_STYLE as S, layoutText, words, type Measurer } from "./layout";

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
    expect((l.top + l.bottom) / 2).toBeCloseTo(S.centerY);
  });

  const wordTexts = (markup: string) =>
    words(parseRuns(markup), 80, false, S, fake).map((w) => w.atoms.map((a) => (a.kind === "text" ? a.text : `{${a.run.sym}}`)).join(""));

  it("keeps a plus with its number", () => {
    expect(wordTexts("a + 1 Karte b + c")).toEqual(["a", "+ 1", "Karte", "b", "+", "c"]);
  });

  it("keeps a bold bonus together", () => {
    expect(wordTexts("get **+2 Actions**.")).toEqual(["get", "+2 Actions."]);
    expect(wordTexts("**+1 Card +1 Action** now")).toEqual(["+1 Card", "+1 Action", "now"]);
    expect(wordTexts("**+1 (+3) Cards**")).toEqual(["+1 (+3) Cards"]);
    expect(wordTexts("a **+ 1 Karte** b")).toEqual(["a", "+ 1 Karte", "b"]);
    expect(wordTexts("**+카드 1장** **+동전 토큰 2개**")).toEqual(["+카드 1장", "+동전 토큰 2개"]);
    expect(wordTexts("**+1 {sun}**")).toEqual(["+1 {sun}"]);
    // only bold ones, and no more than the bonus
    expect(wordTexts("your +1 Card token")).toEqual(["your", "+1", "Card", "token"]);
    expect(wordTexts("**+1 Card per Curse**")).toEqual(["+1 Card", "per", "Curse"]);
  });

  it("never breaks a line inside a bold bonus", () => {
    for (let n = 1; n < 40; n++) {
      const l = layoutText(parseMarkup("x".repeat(n) + " **+2 Actions** and then some more words"), fake);
      const y = (t: string) => l.items.flatMap((i) => (i.kind === "text" && i.text.includes(t) ? [i.y] : []))[0];
      expect(y("+2")).toBeDefined();
      expect(y("+2")).toBe(y("Actions"));
    }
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
    expect(l.lines[1]!.baseline - l.lines[0]!.baseline).toBeCloseTo(S.vanillaSize * S.vanillaPitch);
    const p = layoutText(parseMarkup("word ".repeat(25)), fake);
    expect(p.lines[1]!.baseline - p.lines[0]!.baseline).toBeCloseTo(S.bodySize * S.bodyPitch);
  });

  it("forces line breaks with {br} without a paragraph gap", () => {
    const l = layoutText(parseMarkup("Gain a card.{br}Trash it."), fake);
    expect(l.lines).toHaveLength(2);
    expect(l.lines[1]!.baseline - l.lines[0]!.baseline).toBeCloseTo(S.bodySize * S.bodyPitch);
  });

  it("places a divider between sections", () => {
    const l = layoutText(parseMarkup("**+2 Cards**\n---\nWhen another player plays an Attack card, you may reveal this."), fake);
    const rule = l.items.find((i) => i.kind === "rule")!;
    expect(rule.kind === "rule" && rule.x1 - rule.x0).toBe(684);
    if (rule.kind !== "rule") return;
    expect(rule.y - l.lines[0]!.bottom).toBeCloseTo(S.dividerAbove);
    expect(l.lines[1]!.top - rule.y).toBeCloseTo(S.dividerBelow);
  });

  it("shrinks text that doesn't fit", () => {
    const l = layoutText(parseMarkup("word ".repeat(80)), fake);
    expect(l.scale).toBeLessThan(1);
    expect(l.squeeze).toBe(1);
    expect(l.bottom - l.top).toBeLessThanOrEqual(630 + 1e-6);
    expect(l.top).toBeGreaterThanOrEqual(1100);
  });

  it("lines a list up on the left, centered by its widest line", () => {
    const l = layoutText(parseMarkup("Lead-in:\n> Action card, a\n> Treasure card, bb"), fake);
    const [head, a, b] = l.lines as [typeof l.lines[0] & {}, typeof l.lines[0] & {}, typeof l.lines[0] & {}];
    expect(a.x0).toBeCloseTo(b.x0);
    expect((b.x0 + b.x1) / 2).toBeCloseTo(S.centerX);
    expect((head.x0 + head.x1) / 2).toBeCloseTo(S.centerX);
    expect(b.baseline - a.baseline).toBeCloseTo(S.bodySize * S.bodyPitch);
  });

  it("tries fixed sizes in order before shrinking (Empires)", () => {
    const steps = [{ bodySize: 82 }, { bodySize: 66 }];
    const size = (n: number, extra = {}) => {
      const l = layoutText(parseMarkup("word ".repeat(n)), fake, { steps, ...extra });
      const it = l.items.find((i) => i.kind === "text")!;
      return it.kind === "text" ? it.font.size : 0;
    };
    expect(size(10)).toBe(82);
    expect(size(42)).toBe(66);
    expect(size(200)).toBeLessThan(66);
    expect(size(200, { fixed: true, bodySize: 70 })).toBe(70);
  });

  it("sets a list smaller rather than wrapping an item (Sacrifice)", () => {
    const l = layoutText(parseMarkup("> Action card, a\n> " + "word ".repeat(6).trim()), fake);
    expect(l.lines).toHaveLength(2);
    expect(l.scale).toBeLessThan(1);
  });

  it("reads a lone negative VP as a big value (Miserable)", () => {
    expect(parseMarkup("{vp:-2}")).toEqual([{ kind: "big", parts: [{ sym: "vp", value: "-2" }] }]);
    expect(parseMarkup("{vp:+2}")[0]!.kind).toBe("para");
  });

  it("shrinks symbols less than the text, and keeps punctuation clear of them", () => {
    const at = (bodySize: number) => {
      const l = layoutText(parseMarkup("Costs {cost:3}."), fake, { ...S, bodySize });
      const i = l.items.findIndex((x) => x.kind === "sym"), sym = l.items[i]!, dot = l.items[i + 1]!;
      if (sym.kind !== "sym" || dot.kind !== "text") throw new Error("no symbol");
      return { h: sym.h, gap: dot.x - (sym.cx + sym.w / 2) };
    };
    expect(at(82.4).h).toBeCloseTo(S.coin.inline, 1);
    expect(at(66).h / at(82.4).h).toBeCloseTo(Math.sqrt(66 / 82.4), 3);
    expect(at(82.4).gap).toBeCloseTo(S.punctGap * 82.4, 1);
  });
});

describe("big rows", () => {
  const row = (n: number) => layoutText([{ kind: "big", parts: Array.from({ length: n }, (_, k) => [{ sym: "num" as const, value: "3", src: 2 * k }, { sym: "potion" as const, value: "", src: 2 * k + 1 }]).flat() }], fake);

  it("draws a number in front of a symbol", () => {
    const [num, sym] = row(1).items;
    expect(num).toMatchObject({ kind: "text", text: "3", src: 0 });
    expect(sym).toMatchObject({ kind: "sym", sym: "potion", src: 1 });
  });

  it("shrinks to the width of the text", () => {
    const { x0, x1 } = row(8).lines[0]!;
    expect(x1 - x0).toBeCloseTo(S.maxWidth, 0);
  });
});
