import { describe, expect, it } from "vitest";
import { toggleStyle, type EditState } from "./edit";
import { chars, type Node } from "./model";
import { erase, isList, joinLines, newLine, ruleLines, step, tidy, toggleList, type } from "./rules";

/** "|" is the caret, "[" the other end of a selection. */
function state(text: string): EditState {
  const nodes: Node[] = [], st: EditState = { nodes, caret: { i: 0 }, anchor: null, pending: null };
  for (const c of text) {
    if (c === "|") st.caret = { i: nodes.length };
    else if (c === "[") st.anchor = nodes.length;
    else nodes.push({ t: "c", c });
  }
  return st;
}
function shown({ nodes, caret, anchor }: EditState): string {
  const at = (i: number) => (i === anchor ? "[" : "") + (i === caret.i && caret.inner === undefined ? "|" : "");
  return nodes.map((n, i) => at(i) + (n.t === "c" ? n.c : `{${n.s}${n.v}}`)).join("") + at(nodes.length);
}
const after = (text: string, ...acts: ((st: EditState) => void)[]) => {
  const st = state(text);
  for (const f of acts) f(st);
  return shown(st);
};
const typed = (s: string) => (st: EditState) => [...s].forEach((c) => type(st, c));

describe("rules about a card", () => {
  it("start a list with - or *, and go on with it", () => {
    expect(after("|", typed("- One"), newLine, typed("Two"))).toBe("•One\n•Two|");
    expect(after("Intro\n|", typed("* x"))).toBe("Intro\n•x|");
    expect(after("a|", typed(" - b"))).toBe("a - b|");
    expect(after("•|", typed(" x"))).toBe("•x|");
  });
  it("take the marks of costs", () => {
    expect(after("|", typed("* Costs $4*, $10+ or $2"))).toBe("•Costs {coin4*}, {coin10+} or {coin2}");
  });
  it("end the list on an empty bullet, or with Backspace", () => {
    expect(after("•One\n•|", newLine)).toBe("•One\n|");
    expect(after("•One\n•|Two", erase)).toBe("•One\n|Two");
    expect(after("•One\n|Two", erase)).toBe("•One|Two");
    expect(after("•[One\n•Two|", erase)).toBe("|");
    expect(after("•On|e", newLine)).toBe("•On\n•|e");
  });
  it("have no bullet inside a line", () => {
    expect(after("a[b\n•c|d", erase)).toBe("a|d");
    expect(after("a|\n•b", (st) => (st.nodes.splice(1, 1), tidy(st)))).toBe("a|b");
  });
  it("turn the selected lines into a list and back", () => {
    expect(after("One\nT[wo\nThr|ee\nFour", toggleList)).toBe("One\n•T[wo\n•Thr|ee\nFour");
    expect(after("One\n•T[wo\n•Thr|ee\nFour", toggleList)).toBe("One\nT[wo\nThr|ee\nFour");
    expect(after("•One\nTw[o\n•|", toggleList)).toBe("•One\n•Tw[o\n•|");
    expect(after("|", toggleList, typed("x"))).toBe("•x|");
    expect([isList(state("•a[b\n•c|")), isList(state("•a[b\nc|"))]).toEqual([true, false]);
  });
  it("take symbols as they are typed on a card", () => {
    expect(after("|", typed("It costs $3 or @4 more, 2 VP."))).toBe("It costs {coin3} or {debt4} more, 2 {vp}.|");
  });
  it("read pasted lists", () => {
    expect(after("|", (st) => type(st, "Notes:\r\n- One\r\n  * Two\r\n• Three"))).toBe("Notes:\n•One\n•Two\n•Three|");
    expect(after("•a|", (st) => type(st, "- b\n- c"))).toBe("•ab\n•c|");
  });
  it("move past bullets with the arrow keys", () => {
    expect(after("a|\n•b", (st) => step(st, 1))).toBe("a\n•|b");
    expect(after("a\n•|b", (st) => step(st, -1))).toBe("a|\n•b");
    expect(after("•|b", (st) => step(st, -1))).toBe("•|b");
  });
  it("give no style to bullets and line ends", () => {
    const st = state("[•a\n•b|");
    toggleStyle(st, "i");
    tidy(st);
    expect(st.nodes.map((n) => !!n.i)).toEqual([false, true, false, false, true]);
  });
  it("split into lines and back", () => {
    for (const s of ["", "a", "•", "•a\n\n•b\n", "\n"]) expect(joinLines(ruleLines(chars(s)))).toEqual(chars(s));
  });
});
