import { describe, expect, it } from "vitest";
import { cleanDoc } from "../library/clean";
import { applyChanges, arrangeLike, changesOf, placeAfter } from "./changes";
import { addOutside, differs, docOf, newHistory, recordIn } from "./history";
import { chars, newDoc, newElement, newId, plain, type EditorDoc } from "./model";

const para = (id: number, text = `p${id}`) => ({ ...newElement("para", chars(text)), id });
const doc = (more: Partial<EditorDoc> = {}): EditorDoc => ({ ...newDoc(), title: chars("Village"), elements: [para(1), para(2), para(3)], ...more });
const text = (d: EditorDoc) => d.elements.map((e) => plain(e.nodes)).join(" ");
/** A copy that was changed. */
const and = (d: EditorDoc, f: (d: EditorDoc) => void) => {
  const c = structuredClone(d);
  f(c);
  return c;
};

describe("changes of a card", () => {
  it("make the one of the other, whatever was changed", () => {
    // many cards at random: the changes from one to the next lead there
    let seed = 5;
    const rnd = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
    let a = doc();
    for (let i = 0; i < 400; i++) {
      const b = and(a, (d) => {
        for (let k = rnd(4); k >= 0; k--) {
          const e = d.elements, at = rnd(e.length || 1);
          [
            () => e.splice(at, 0, para(1000 + i * 10 + k)), () => e.length > 1 && e.splice(at, 1), () => e.length && e.splice(rnd(e.length), 0, ...e.splice(at, 1)), () => e[at] && (e[at].k = 1 + rnd(3)), () => e[at] && delete e[at].k,
            () => (d.title = chars(`T${rnd(9)}`)), () => (d.art = { id: `a${rnd(4)}` }), () => delete d.art, () => (d.text = { body: rnd(5) + 1 }), () => delete d.text,
            () => (d.layout = { portrait: { parts: { title: { dx: rnd(9) + 1 }, cost: { size: 9 } } } }), () => delete d.layout, () => (d.icon = `i${rnd(3)}`), () => (d.night = rnd(2) === 1), () => (d.boxColor = rnd(2) ? "night" : "own:moss"), () => delete d.boxColor,
            () => e[at] && (e[at].ink = rnd(2) ? "black" : "white"), () => e[at] && delete e[at].ink,
          ][rnd(18)]!();
        }
      });
      const c = and(a, (d) => applyChanges(d, changesOf(a, b)));
      expect(changesOf(c, b)).toEqual([]);
      arrangeLike(c, b);
      expect(JSON.stringify(c)).toBe(JSON.stringify(b));
      a = b;
    }
  });

  it("are few: a moved paragraph is one, and so is a line", () => {
    const a = doc();
    expect(changesOf(a, and(a, (d) => d.elements.push(d.elements.shift()!)))).toEqual([{ do: "move", id: 1, after: 3 }]);
    expect(changesOf(a, and(a, (d) => d.title.push(...chars("s"))))).toMatchObject([{ do: "set", path: ["title"] }]);
    expect(changesOf(a, cleanDoc(a)!)).toEqual([]);
  });

  it("of two people both stay, unless they are about the same thing", () => {
    const a = doc({ layout: { portrait: { parts: { title: { dx: 5 } } } } });
    const mine = and(a, (d) => {
      d.elements[0]!.nodes = chars("mine");
      d.elements.splice(1, 0, para(8, "new"));
      d.layout!.portrait!.parts!.cost = { size: 50 };
    });
    const theirs = and(a, (d) => {
      d.elements[2]!.nodes = chars("theirs");
      d.elements.splice(1, 1);
      d.elements.push(para(9, "last"));
      d.layout!.portrait!.parts!.title!.dx = 7;
    });
    applyChanges(mine, changesOf(a, theirs));
    expect(text(mine)).toBe("mine new theirs last");
    expect(mine.layout).toEqual({ portrait: { parts: { title: { dx: 7 }, cost: { size: 50 } } } });
  });

  it("do nothing where the paragraph is gone", () => {
    const d = doc({ elements: [para(1)] });
    applyChanges(d, [{ do: "part", id: 2, key: "k", value: 2 }, { do: "move", id: 2, after: 1 }, { do: "remove", id: 2 }, { do: "add", element: para(4), after: 2 }]);
    expect(text(d)).toBe("p1 p4");
  });

  it("leave the caret at its letters", () => {
    const at = (a: string, b: string, i: number) => placeAfter(chars(a), chars(b), i);
    expect([at("hello", "oh hello", 3), at("hello", "hello there", 3), at("one two", "one and two", 6), at("abc", "", 2), at("abc", "abc", 3)]).toEqual([6, 3, 10, 0, 3]);
  });
});

describe("undo", () => {
  it("takes back what was done here and leaves what came from elsewhere", () => {
    const start = doc(), h = recordIn(newHistory(), "Edit title", start);
    const mine = and(start, (d) => (d.title = chars("Mine")));
    addOutside(h, changesOf(mine, and(mine, (d) => (d.elements[1]!.nodes = chars("theirs")))));
    const back = docOf(h, h.undo[0]!);
    expect([plain(back.title), text(back)]).toEqual(["Village", "p1 theirs p3"]);
  });

  it("does nothing where somebody else has changed the same thing since", () => {
    const start = doc(), h = recordIn(newHistory(), "Edit title", start), mine = and(start, (d) => (d.title = chars("Mine"))), theirs = and(mine, (d) => (d.title = chars("Theirs")));
    expect(differs(h, h.undo[0]!, mine)).toBe(true);
    addOutside(h, changesOf(mine, theirs));
    expect(differs(h, h.undo[0]!, theirs)).toBe(false);
  });

  it("puts each change from elsewhere into the steps before it only once, and keeps few", () => {
    const h = recordIn(newHistory(), "One", doc());
    const type = (s: string) => addOutside(h, [{ do: "part", id: 1, key: "nodes", value: chars(s) }]);
    ["a", "ab", "abc"].forEach(type);
    expect(h.outside).toHaveLength(1);
    expect(h.outside[0]).toHaveLength(1);
    recordIn(h, "Two", doc({ elements: [para(1, "own")] }));
    expect(text(docOf(h, h.undo[1]!))).toBe("own");
    type("abcd");
    expect(h.outside).toHaveLength(2);
    expect(h.undo.map((s) => plain(docOf(h, s).elements[0]!.nodes))).toEqual(["abcd", "abcd"]);
  });

  it("notes nothing while there are no steps", () => {
    const h = newHistory();
    addOutside(h, [{ do: "remove", id: 1 }]);
    expect(h.outside).toEqual([]);
  });
});

it("ids of paragraphs aren't counted: two people may make one at once", () => {
  const ids = Array.from({ length: 1000 }, newId);
  expect(new Set(ids).size).toBe(1000);
  expect(ids.every((i) => Number.isSafeInteger(i + 1))).toBe(true);
});
