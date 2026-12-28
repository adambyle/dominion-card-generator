import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyEdits, findInCode, findInHtml, findInText } from "./catalog";
import { findIn, textFiles } from "./files";
import { Matcher, sayAgain } from "./match";
import { asSource, pair, wordsOf, type Entry } from "./shared";

const code = (src: string) => findInCode("a.ts", src).entries;
const said = (src: string) => code(src).filter((e) => e.prose).map((e) => asSource(e.parts));
/** `parts` for one text of a file, found by its words. */
const reword = (src: string, words: string, parts: (string | number)[]) => {
  const es = code(src), e = es.find((x) => wordsOf(x.parts).replaceAll("\0", "…") === words)!;
  return applyEdits(src, es, [{ id: e.id, was: asSource(e.parts), parts }]);
};

describe("finding texts in code", () => {
  it("tells what people read from what is code", () => {
    expect(said('import x from "./Some file"; const a: "Some type" = b as any; toast("Saved the card"); el.className = "Big box"; if (k === "Some key") f(); el.querySelector("Some thing");')).toEqual(["Saved the card"]);
    expect(said('db.prepare("SELECT name FROM users"); b.setAttribute("aria-label", "Close the window"); b.setAttribute("Data thing", "Not shown");')).toEqual(["Close the window"]);
    expect(said('throw new Fail(400, "Some code", "That is wrong.")')).toEqual(["That is wrong."]);
  });
  it("finds texts with values, added strings, and texts within the values", () => {
    expect(said('toast(`Moved ${n === 1 ? "one card" : `${n} cards here`} to ${name}`)')).toEqual(['Moved ${n === 1 ? "one card" : `${n} cards here`} to ${name}', "one card", "${n} cards here"]);
    expect(said('f("Moved " + n + " cards" + (x ? " and more things" : ""))')).toEqual(['Moved ${n} cards${(x ? " and more things" : "")}', " and more things"]);
  });
  it("keeps the pieces of a paragraph together, and cases of the same text", () => {
    const [a, , b, c, d] = code('h("p", {}, "Use ", key("Enter"), " to go on"); h("p", {}, x ? "One way" : "Other way")');
    expect(a!.block).toBe(b!.block);
    expect(b!.block).not.toBe(c!.block);
    expect(c!.root).toBe(d!.root);
  });
});

describe("rewording", () => {
  it("changes only the words, and escapes what the quotes need", () => {
    expect(reword('f("Old words", 1); // "Old words"', "Old words", ['Say "hi" \\ now'])).toBe('f("Say \\"hi\\" \\\\ now", 1); // "Old words"');
    expect(reword("f(`Old ${a.b} words`)", "Old … words", ["New `", 0, "` ${x}"])).toBe("f(`New \\`${a.b}\\` \\${x}`)");
  });
  it("can move and leave out values, and makes one text of added strings", () => {
    expect(reword("f(`From ${a} to ${b} now`)", "From … to … now", ["To ", 1, " from ", 0])).toBe("f(`To ${b} from ${a}`)");
    expect(reword("f(`From ${a} to ${b} now`)", "From … to … now", ["Only ", 1])).toBe("f(`Only ${b}`)");
    expect(reword('f("Moved " + n + " cards")', "Moved … cards", [0, " cards moved"])).toBe("f(`${n} cards moved`)");
    expect(reword('f("One text " + "and more")', "One text and more", ["Just one"])).toBe("f(`Just one`)".replace(/`/g, '"'));
  });
  it("changes a text and one within its values at the same time", () => {
    const src = 'f(`Moved ${n === 1 ? "one card" : "all cards"} to ${name}`)', es = code(src), id = (w: string) => es.find((e) => asSource(e.parts).startsWith(w))!;
    const edit = (w: string, parts: (string | number)[]) => ({ id: id(w).id, was: asSource(id(w).parts), parts });
    expect(applyEdits(src, es, [edit("Moved", [1, " got ", 0]), edit("one card", ["a card"])])).toBe('f(`${name} got ${n === 1 ? "a card" : "all cards"}`)');
  });
  it("keeps the line endings of the file", () => {
    expect(reword("f(`Hello ${a}\r\n\r\nthere friend`);\r\n", "Hello …\n\nthere friend", ["Hi ", 0, "\n\nyou"])).toBe("f(`Hi ${a}\r\n\r\nyou`);\r\n");
  });
  it("refuses when the file has changed, a value is there twice, or nothing is left", () => {
    const src = "f(`Old ${a} words`)", es = code(src), was = asSource(es[0]!.parts);
    const go = (edit: object) => () => applyEdits(src, es, [{ id: es[0]!.id, was, parts: ["x"], ...edit }]);
    expect(go({ was: "Older" })).toThrow();
    expect(go({ parts: [0, " and ", 0] })).toThrow();
    expect(go({ parts: [" "] })).toThrow();
  });
  it("works in HTML, with the line breaks around a text", () => {
    const src = '<p class="x">\n  Some words <a href="/Not this" title="The tip">a &amp; b</a> after.\n</p>', { entries: es } = findInHtml("a.html", src);
    expect(es.map((e) => asSource(e.parts))).toEqual([" Some words ", "The tip", "a & b", " after. "]);
    const edit = (i: number, text: string) => ({ id: es[i]!.id, was: asSource(es[i]!.parts), parts: [text] });
    expect(applyEdits(src, es, [edit(0, " Other words "), edit(1, 'A "tip"'), edit(2, "a < b"), edit(3, ".")])).toBe('<p class="x">\n  Other words <a href="/Not this" title="A &quot;tip&quot;">a &lt; b</a>.</p>');
  });
  it("gives every file of the app back as it was when each text gets its own words again", () => {
    for (const file of textFiles()) {
      const src = readFileSync(file, "utf8"), { entries } = findIn(file, src);
      // escapes such as \u2019 are written out, and added strings become one, so it is the texts that must stay
      let n = 0;
      const out = applyEdits(src, entries, entries.map((e) => ((n = 0), { id: e.id, was: asSource(e.parts), parts: e.parts.map((p) => (typeof p === "string" ? p : n++)) })));
      expect(findIn(file, out).entries.map((e) => wordsOf(e.parts)), file).toEqual(entries.map((e) => wordsOf(e.parts)));
    }
  });
});

describe("plain text", () => {
  it("finds headings, paragraphs, items and cells, and puts them back in one line", () => {
    const src = "# A page\n\nSome words\nthat wrap.\n\n- one item\n  goes on\n- two item\n\n```\nnot this\n```\n| Name | What it is |\n|---|---|\n| a \\| b | A thing |\n", { entries: es } = findInText("a.md", src);
    expect(es.map((e) => wordsOf(e.parts))).toEqual(["A page", "Some words that wrap.", "one item goes on", "two item", "Name", "What it is", "A thing"]);
    expect(applyEdits(src, es, [{ id: es[1]!.id, was: "Some words that wrap.", parts: ["Other words"] }])).toBe(src.replace("Some words\nthat wrap.", "Other words"));
  });
  it("takes roles line by line, and leaves the name of a skill alone", () => {
    expect(findInText("roles.txt", "# base\nArtisan: gains to hand\nMoat: draws\n").entries.map((e) => wordsOf(e.parts))).toEqual(["base", "Artisan: gains to hand", "Moat: draws"]);
    expect(findInText("skill.txt", "---\nname: some-skill\ndescription: Makes cards.\n---\n\nText here.\n").entries.map((e) => wordsOf(e.parts))).toEqual(["Makes cards.", "Text here."]);
  });
});

describe("what is prose", () => {
  const prose = (src: string) => code(src).filter((e) => e.prose).map((e) => wordsOf(e.parts));
  it("counts pieces of sentences, and single words that go into the page", () => {
    expect(prose('f(". Print the mats by themselves."); f("bold, italic"); h("p", {}, "on ", b("greyboard"))')).toEqual([". Print the mats by themselves.", "bold, italic", "on ", "greyboard"]);
    expect(prose('f("greyboard"); f(".sides"); h("p", { className: "muted" })')).toEqual([]);
  });
});

describe("matching the screen", () => {
  const find = (src: string, text: string) => new Matcher(code(src)).find(text);
  it("finds a text by its words, and what its values were", () => {
    expect(find('f("Name"); f(`Moved ${n} cards to ${set}`); f(`${a} to ${b}`)', "Moved 3 cards to My set")[0]!.values).toEqual(["3", "My set"]);
    expect(find('a("Same words"); b("Same words")', "Same words")).toHaveLength(2);
    expect(find('f(`${a}: ${b}`); f("Other")', "Lantern: Keeper")).toEqual([]);
  });
  it("says a text again with new words, also within its values", () => {
    const src = 'f(`Moved ${n === 1 ? "one card" : "all cards"} to ${name}`)', then = code(src);
    let to = src.replace("one card", "a single card").replace("Moved", "Put").replace(" to ", " into ");
    let now = code(to);
    const m = new Matcher(then).find("Moved one card to Robin")[0]!;
    expect(sayAgain(m, then, (e) => now.find((x) => x.id === e.id) ?? null)).toBe("Put a single card into Robin");
    to = src.replace(/`.*`/, '`${name} has ${n === 1 ? "one card" : "all cards"}`');
    now = code(to);
    expect(sayAgain(m, then, (e) => now.find((x) => x.id === e.id) ?? null)).toBe("Robin has one card");
  });
  it("tells which text each was after some came and went", () => {
    const old = code('f("One text"); f("Two text"); f("Three text"); f("Four text")'), now = code('f("One text"); f("New text"); f("Two texts"); f("Three text")');
    const was = (e: Entry | null) => e && asSource(e.parts);
    expect(pair(old, now).map(was)).toEqual(["One text", "Two text", null, "Three text"]);
    expect(pair(old, code('f("One text"); f("2 text here"); f("Three text"); f("Four text")')).map(was)[1]).toBe("Two text");
  });
});
