import { afterEach, describe, expect, it } from "vitest";
import { deleteBack, insertSymbol, insertText, moveH, normalizeTypes, textOf, toggleStyle, type EditState, type Rules } from "./edit";
import { keyProblem, readPrefs, resetPrefs, setPref, setSymbolKeys, symbolKeys, writePrefs } from "./prefs";
import { readText, writeText } from "../library/cardtext";
import { autoBold, bigParts, chars, plain, toBlock, toRuns, valuePieces, newElement, settleKind, type Node } from "./model";

const state = (nodes: Node[] = []): EditState => ({ nodes, caret: { i: nodes.length }, anchor: null, pending: null });
const typed = (text: string, rules: Rules, nodes: Node[] = []) => {
  const st = state(nodes);
  insertText(st, text, rules);
  return st;
};

describe("typing rules", () => {
  it("makes smart quotes", () => {
    expect(plain(typed(`It's "big"`, "plain").nodes)).toBe("It’s “big”");
  });

  it("leaves quotes and symbols as typed when that is turned off", () => {
    readPrefs('["quotes","symbols"]');
    const { nodes } = typed(`It's $2 VP`, "para");
    expect(nodes.every((n) => n.t === "c")).toBe(true);
    expect(plain(nodes)).toBe("It's $2 VP");
    expect(typed("4", "cost").nodes).toHaveLength(1); // a cost is always a coin
    readPrefs(null);
  });

  it("separates types with ' - ' and capitalizes them", () => {
    const st = typed("action treasure-victory", "types");
    expect(plain(st.nodes)).toBe("Action - Treasure - Victory");
    // a second space / dash right after a separator does nothing
    insertText(st, " -", "types");
    expect(plain(st.nodes)).toBe("Action - Treasure - Victory - ");
    normalizeTypes(st.nodes);
    expect(plain(st.nodes)).toBe("Action - Treasure - Victory");
  });

  it("deletes a whole separator with one backspace", () => {
    const st = typed("Action Victory", "types");
    st.caret = { i: 9 }; // after "Action - "
    deleteBack(st, "types");
    expect(plain(st.nodes)).toBe("ActionVictory");
  });

  it("turns a plain number into a coin in value fields, with a cost mark", () => {
    const st = typed("8*", "cost");
    expect(st.nodes).toEqual([{ t: "s", s: "coin", v: "8*", auto: true }]);
    expect(valuePieces(st.nodes)).toEqual([{ sym: "coin", value: "8*", src: 0 }]);
  });

  it("switches the symbol under the caret from the palette", () => {
    const st = typed("4", "cost");
    insertSymbol(st, "debt", "cost");
    expect(st.nodes).toEqual([{ t: "s", s: "debt", v: "4", auto: false }]);
  });

  it("keeps VP out of costs and Treasure corner values", () => {
    for (const rules of ["value", "cost"] as const) {
      const st = typed("2VP", rules);
      expect(st.nodes).toEqual([{ t: "s", s: "coin", v: "2", auto: true }]);
      insertSymbol(st, "vp", rules);
      expect(st.nodes.some((n) => n.t === "s" && n.s === "vp")).toBe(false);
    }
  });

  it("has $ and VP shortcuts in paragraphs", () => {
    const st = typed("+$2 and 1VP", "para");
    expect(st.nodes.filter((n) => n.t === "s").map((n) => n.t === "s" && `${n.s}:${n.v}`)).toEqual(["coin:2", "vp:"]);
  });

  it("takes vp in lowercase, but not inside a word", () => {
    for (const vp of ["vp", "Vp", "vP"]) expect(typed(`2 ${vp}`, "para").nodes).toEqual(typed("2 VP", "para").nodes);
    expect(plain(typed("mvp", "para").nodes)).toBe("mvp");
    expect(plain(typed("vp", "plain").nodes)).toBe("vp");
  });

  it("takes the first generator's symbols", () => {
    const syms = (st: EditState) => st.nodes.filter((n) => n.t === "s").map((n) => n.t === "s" && `${n.s}:${n.v}`);
    expect(syms(typed("+@8, 2% or ^", "para"))).toEqual(["debt:8", "vp:", "potion:"]);
    expect(syms(typed("$4@8^", "cost"))).toEqual(["coin:4", "debt:8", "potion:"]);
    expect(syms(typed("4%", "cost"))).toEqual(["coin:4"]); // no VP in costs
    expect(plain(typed("100% @ ^", "plain").nodes)).toBe("100% @ ^");
  });

  it("copies symbols as what makes them", () => {
    const { nodes } = typed("$4 @8 ^ 2VP", "para");
    expect(textOf(nodes)).toBe("$4 @8 ^ 2VP");
    expect(typed(textOf(nodes), "para").nodes).toEqual(nodes);
  });

  it("enters and leaves a coin with the arrow keys", () => {
    const st = typed("a$12b", "para");
    st.caret = { i: 1 };
    moveH(st, 1, false, false, "para");
    expect(st.caret).toEqual({ i: 1, inner: 0 });
    moveH(st, 1, false, false, "para");
    moveH(st, 1, false, false, "para");
    moveH(st, 1, false, false, "para");
    expect(st.caret).toEqual({ i: 2 });
  });

  it("backspaces through a coin's number, then the coin", () => {
    const st = typed("$12", "para");
    expect(st.caret).toEqual({ i: 0, inner: 2 });
    st.caret = { i: 1 };
    deleteBack(st, "para");
    expect(st.caret).toEqual({ i: 0, inner: 1 });
    deleteBack(st, "para");
    deleteBack(st, "para");
    expect(st.nodes).toEqual([]);
  });

  it("makes multipliers for Treasure corners", () => {
    const value = (text: string, rules: Rules) => typed(text, rules).nodes.map((n) => (n.t === "s" ? `${n.s}:${n.v}` : n.c)).join("");
    for (const text of ["x2", "X2", "×2", "2x", "$x2"]) expect(value(text, "value")).toBe("coin:×2");
    expect(value("x10", "value")).toBe("coin:×10");
    expect(value("$x2", "para")).toBe("coin:×2");
    expect(value("$x", "para")).toBe("coin:x"); // an unknown number
    expect(value("x2", "cost")).toBe("coin:2");
  });

  it("marks costs in the text", () => {
    const say = (nodes: Node[]) => nodes.map((n) => (n.t === "c" ? n.c : `[${n.s}${n.v}]`)).join("");
    const { nodes } = typed("It costs $4*, or $10+.", "para");
    expect(say(nodes)).toBe("It costs [coin4*], or [coin10+].");
    expect(typed(textOf(nodes), "para").nodes).toEqual(nodes);
    expect(writeText(nodes, true)).toBe("It costs {coin:4*}, or {coin:10+}.");
    expect(readText(writeText(nodes, true), true)).toEqual(nodes);
    expect(bigParts(typed("$4+", "para").nodes)).toMatchObject([{ sym: "coin", value: "4+" }]);
    // only one, only behind a number, and not in debt
    expect(say(typed("$4** $+ @4*", "para").nodes)).toBe("[coin4*]* [coin]+ [debt4]*");
    const own = typed("", "para", [{ t: "s", s: "own:leaf", v: "3" }]);
    own.caret = { i: 0, inner: 1 };
    insertText(own, "*", "para");
    expect(say(own.nodes)).toBe("[own:leaf3*]");
    // outside the coin it is text
    const after = typed("$4", "para");
    after.caret = { i: 1 };
    insertText(after, "+", "para");
    expect(say(after.nodes)).toBe("[coin4]+");
  });

  it("toggles bold off a keyword", () => {
    const st = typed("+1 Card", "para");
    expect(autoBold(st.nodes).every(Boolean)).toBe(true);
    st.anchor = 0;
    toggleStyle(st, "b");
    expect(st.nodes.every((n) => n.b === false)).toBe(true);
  });
});

describe("conversion", () => {
  it("bolds +X keywords and Setup:", () => {
    const n = chars("Setup: +2 Cards, +1 Action. Each Buys.");
    const b = autoBold(n);
    const bold = n.filter((_, i) => b[i]).map((x) => (x.t === "c" ? x.c : "")).join("");
    expect(bold).toBe("Setup:+2 Cards+1 Action");
  });

  it("bolds what real cards print bold", () => {
    const bold = (text: string) => {
      const n = chars(text), b = autoBold(n);
      return n.filter((_, i) => b[i]).map((x) => (x.t === "c" ? x.c : "")).join("");
    };
    expect(bold("Overpay: Per coin overpaid, gain a card.")).toBe("Overpay:");
    expect(bold("You may spend a Favor, or 5 Favors.")).toBe("Favor5 Favors");
    expect(bold("Ignore any further +Actions you get.")).toBe("+Actions");
    expect(bold("Each player gets +1 (+3) Cards.")).toBe("+1 (+3) Cards");
    expect(bold("Move your +1 Card token.")).toBe("");
    expect(bold("your favorite, per Coffers you have")).toBe("");
  });

  it("bolds a plus before any symbol", () => {
    for (const sym of ["sun", "potion", "debt", "vp"] as const) {
      const st = typed("Then + ", "para");
      insertSymbol(st, sym, "para");
      const plus = st.nodes.findIndex((n) => n.t === "c" && n.c === "+");
      expect(autoBold(st.nodes)[plus]).toBe(true);
    }
  });

  it("folds the sign into a coin and the number into a VP", () => {
    const st = typed("+$2 or 3VP", "para");
    const runs = toRuns(st.nodes).filter((r) => r.kind === "sym");
    expect(runs).toMatchObject([
      { sym: "coin", sign: "+", value: "2", signSrc: 0, src: 1 },
      // "+", coin, " ", "o", "r", " ", "3", VP
      { sym: "vp", sign: "", value: "3", valueSrc: 6, src: 7 },
    ]);
  });

  it("recognizes big values", () => {
    expect(bigParts(typed("$1", "para").nodes)).toMatchObject([{ sym: "coin", value: "1" }]);
    expect(bigParts(typed("2VP", "para").nodes)).toMatchObject([{ sym: "vp", value: "2" }]);
    expect(bigParts(typed("2 VP", "para").nodes)).toMatchObject([{ sym: "vp", value: "2", valueSrc: 0, src: 2 }]);
    // the space is drawn as part of the VP, not as its own text
    expect(toRuns(typed("+1 VP", "para").nodes)).toMatchObject([{ kind: "sym", sym: "vp", sign: "+", value: "1" }]);
    expect(bigParts(typed("+$1", "para").nodes)).toBeNull();
    expect(bigParts(typed("12", "para").nodes)).toBeNull();
    expect(bigParts(typed("$2 or", "para").nodes)).toBeNull();
  });

  it("takes any numbers and symbols as a big value", () => {
    const parts = (text: string) => bigParts(typed(text, "para").nodes)?.map((p) => `${p.sym}:${p.value}`);
    expect(parts("$")).toEqual(["coin:"]);
    expect(parts("vp")).toEqual(["vp:"]);
    expect(parts("12 ^")).toEqual(["num:12", "potion:"]);
    expect(parts("@8 ^ 3 vp")).toEqual(["debt:8", "potion:", "vp:3"]);
    const sun = typed("2 ", "para");
    insertSymbol(sun, "sun", "para");
    expect(bigParts(sun.nodes)).toMatchObject([{ sym: "num", value: "2", src: 0 }, { sym: "sun", src: 2 }]);
  });

  it("shows symbols large, unless they were made text", () => {
    const el = newElement("para", typed("1 vp", "para").nodes);
    settleKind(el);
    expect(el.kind).toBe("value");
    el.nodes.push(...chars(" more"));
    settleKind(el);
    expect(el.kind).toBe("para");
    const text = { ...newElement("para", typed("1 vp", "para").nodes), small: true };
    settleKind(text);
    expect(text.kind).toBe("para");
  });

  it("makes vanilla lines from all-bold paragraphs", () => {
    const el = newElement("para", typed("+1 Card", "para").nodes);
    expect(toBlock(el)).toMatchObject({ kind: "para", vanilla: true });
    const el2 = newElement("para", typed("Gain a Gold.", "para").nodes);
    expect(toBlock(el2)).toMatchObject({ kind: "para", vanilla: false });
  });
});

describe("preferences of typing", () => {
  afterEach(resetPrefs);
  const say = (nodes: Node[]) => nodes.map((n) => (n.t === "c" ? n.c : `[${n.s}${n.v}]`)).join("");

  it("makes symbols from the user's own characters", () => {
    setSymbolKeys([{ text: "pot", to: "potion" }, { text: "#", to: "coin" }, { text: ">>", to: "sun" }, { text: "\"b", to: "book" }]);
    expect(say(typed('#3 $3 POT spot +1 >> "b', "para").nodes)).toBe("[coin3] $3 [potion] spot +1 [sun] [book]");
    expect(say(typed("3pot", "cost").nodes)).toBe("[coin3][potion]");
    expect(say(typed("$3@2", "cost").nodes)).toBe("[coin3][debt2]"); // always there
  });
  it("refuses shortcuts that can't work", () => {
    const keys = symbolKeys();
    for (const t of ["", "a b", "vp", "$$", "--", "--->"]) expect(keyProblem(t, keys), t).not.toBeNull();
    for (const t of ["#", "coin", "AVPX", "d$"]) expect(keyProblem(t, keys), t).toBeNull();
  });
  it("makes no coin of a number when that is off", () => {
    setPref("coin-cost", false);
    expect(say(typed("4", "cost").nodes)).toBe("");
    expect(say(typed("@4", "cost").nodes)).toBe("[debt4]");
  });
  it("puts numbers in all symbols only when that is on, and keeps those that are there", () => {
    expect(say(typed("VP3", "para").nodes)).toBe("[vp]3");
    setPref("numerals", true);
    const { nodes } = typed("2 VP3 ^1", "para");
    expect(say(nodes)).toBe("2 [vp3] [potion1]");
    resetPrefs();
    expect(toRuns(nodes)[0]).toMatchObject({ sym: "vp", value: "2", inside: "3" });
    expect(writeText(nodes, true)).toBe("2 {vp:in 3} {potion:in 1}");
    expect(readText(writeText(nodes, true), true)).toEqual(nodes);
    expect(say(readText("{vp:3}"))).toBe("3[vp]");
    expect(bigParts(nodes.slice(0, 3))).toMatchObject([{ sym: "vp", value: "2", inside: "3" }]);
  });
  it("are kept as what differs, and read from the older list", () => {
    expect(writePrefs()).toBe("{}");
    setPref("numerals", true);
    setPref("quotes", false);
    setSymbolKeys([{ text: "#", to: "coin" }]);
    const saved = writePrefs();
    resetPrefs();
    readPrefs(saved);
    expect(writePrefs()).toBe(saved);
    readPrefs('["symbols","shadow"]');
    expect(symbolKeys()).toEqual([{ text: "---", to: "rule" }]);
    expect(writePrefs()).toContain('"shadow":false');
    readPrefs('{"set":{"nope":true},"keys":[["$","coin"],["$","debt"],["x","gold"],4]}');
    expect(symbolKeys()).toEqual([{ text: "$", to: "coin" }]);
  });
});
