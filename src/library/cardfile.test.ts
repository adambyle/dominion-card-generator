import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { unzip, Zip } from "../app/zip";
import { autoBold, bigParts, chars, elementsFromMarkup, isEmpty, newDoc, newElement, ownIconKey, plain, scrollOf, toCardDoc, type EditorDoc, type Node } from "../editor/model";
import { LANDSCAPE_TYPES } from "../render/landscape";
import { ownColorKey } from "../render/recolor";
import { cardsIn, readCardFile, readCards, readSetFiles, takeIn, takeVersions, writeCards, writeSetFiles } from "./cardfile";
import { readText, writeText } from "./cardtext";
import { memoryStore } from "./db";
import { Library } from "./library";
import { importSet, readCardsFile, readSetFile, writeCardsFile, writeSetFile } from "./setfile";
import { cleanText, docFor, type RealCard } from "./realcards";

const PARTS = ["title", "types", "cost", "cornerLeft", "cornerRight", "creditLeft", "creditRight", "heirloom"] as const;
/** What a card shows, without how it got there: a style that is automatic anyway, ids, how a symbol was typed. */
function shown(doc: EditorDoc): unknown {
  const d = structuredClone(doc);
  const node = (n: Node, b?: boolean) => {
    const { auto: _, ...m } = n as Node & { auto?: boolean };
    delete m.b;
    if (!m.i || (m.t === "c" && m.c === "\n")) delete m.i;
    return b === undefined || (n.t === "c" && n.c === "\n") ? m : { ...m, b };
  };
  for (const k of PARTS) d[k] = d[k].map((n) => node(n) as Node);
  const elements = d.elements.filter((e) => !isEmpty(e)).map(({ id: _, ...e }) => {
    const auto = autoBold(e.nodes);
    if (e.kind === "para" && bigParts(e.nodes)) e.small = true;
    return { ...e, nodes: e.nodes.map((n, i) => node(n, n.b ?? auto[i])) };
  });
  return { ...d, elements };
}

async function library() {
  const lib = new Library(memoryStore());
  await lib.load();
  return { lib, set: await lib.addSet("Set") };
}
/** A card out to files and into another library. */
async function around(lib: Library, id: string): Promise<EditorDoc> {
  const other = await library();
  const [read] = await readCards(await writeCards(lib, [lib.card(id)!]));
  const { doc, missing } = await takeIn(other.lib, other.set.id, read!);
  expect(missing).toEqual([]);
  return doc;
}
const jsonOf = async (lib: Library, id: string) => (await writeCards(lib, [lib.card(id)!]))[0]!.blob.text();

const real = (JSON.parse(readFileSync("assets/cards.json", "utf8")) as { cards: RealCard[] }).cards;

describe("card files", () => {
  it("keeps every real card as it is", async () => {
    const { lib, set } = await library();
    expect(real.length).toBeGreaterThan(800);
    const { id } = await lib.addCard(set.id);
    for (const c of real) {
      const doc = docFor({ ...c, text: cleanText(c.text ?? ""), text2: c.text2 && cleanText(c.text2) });
      await lib.saveDoc(id, doc);
      const back = readCardFile(await jsonOf(lib, id), () => undefined).doc;
      expect(shown(back), c.name).toEqual(shown(doc));
      const kinds = (d: EditorDoc) => toCardDoc(d).blocks!.map((b) => (b.kind === "para" ? [b.vanilla, b.align] : b.kind));
      if (!doc.elements.some((e) => e.kind === "para" && bigParts(e.nodes))) expect(kinds(back), c.name).toEqual(kinds(doc));
    }
  }, 20_000);

  it("keeps everything that can be set by hand", async () => {
    const { lib, set } = await library();
    const art = await lib.addArt(new Blob(["art"], { type: "image/jpeg" })), seal = await lib.addArt(new Blob(["seal"], { type: "image/png" }));
    await lib.addIcon(set.id, { id: seal, name: "Seal" });
    const look = { texture: "action", banner: "#336655", grain: 0.5, ink: "white" } as const;
    await lib.putColor(set.id, { id: "moss", name: "Moss", look });
    const styled: Node[] = [...chars("Take 5 {coin} * \\ 'so' \"x\"\n"), { t: "c", c: "b", b: true }, { t: "c", c: "i", i: true }, { t: "c", c: "x", b: true, i: true }, { t: "c", c: "y", i: true },
      ...chars("+1 Card").map((n): Node => ({ ...n, b: false })), { t: "s", s: "coin", v: "2", b: true, i: true }, { t: "s", s: "book", v: "" }];
    const doc: EditorDoc = {
      ...newDoc(), title: chars("Devil's *Pact* {x}"), types: chars("Treasure - Learning"),
      cost: [{ t: "s", s: "coin", v: "8*", auto: true }, { t: "s", s: "debt", v: "4", dx: 12.5, dy: -3 }, { t: "s", s: "potion", v: "" }],
      cornerLeft: [{ t: "s", s: "coin", v: "×2" }], cornerRight: [{ t: "s", s: "coin", v: "?" }], cornersApart: true,
      creditLeft: chars("Illustration: Åsa “Ö”"), creditRight: chars("© 2026"), heirloom: chars("Study: Bargaining"), scroll: false, arrow: true, level: false,
      icon: ownIconKey(seal), art: { id: art, zoom: 1.5, x: 0.25 }, shape: "portrait", plate: "event",
      elements: [
        { ...newElement("para", styled), mt: 12, mb: -4.5, k: 1.2 }, { ...newElement("rule"), k: 0.5 }, newElement("para", chars("> not a list")), newElement("para", chars("---")),
        { ...newElement("para", chars("1 or 5: pick\n2: other")), align: "left", ink: "white" }, { ...newElement("para", [...chars("3 "), { t: "s", s: "vp", v: "" }]), small: true },
        newElement("value", [...chars("3 "), { t: "s", s: "vp", v: "" }]), newElement("para", [...chars("+"), { t: "s", s: "coin", v: "2" }]),
      ],
      text: { body: 70, pitch: 1.2 }, layout: { portrait: { parts: { title: { size: 80, dx: 3 } }, box: { x0: 100, y0: 1100, x1: 1100, y1: 1700 } } },
      boxStyle: "half", color1: ownColorKey("moss"), color2: "night", boxColor: ownColorKey("moss"), night: false, titleInk: "white", textInk: "black", ignore: ["trash:1"], printing: "empires", titleStyle: { size: 80, stretch: 1, x: 1000, cy: 88 },
    };
    const back = await around(lib, (await lib.addCard(set.id, doc)).id);
    expect(back.color1).toMatch(/^own:/);
    expect(back.boxColor).toBe(back.color1);
    expect(shown({ ...back, color1: doc.color1, boxColor: doc.boxColor })).toEqual(shown(doc));
    expect(writeText(styled, true)).toContain("{plain}+1 Card{/plain}");
    for (const scroll of [true, "study"] as const) {
      expect((await around(lib, (await lib.addCard(set.id, { ...newDoc(), scroll })).id)).scroll).toBe(scroll);
    }
    expect((await around(lib, (await lib.addCard(set.id, { ...newDoc(), noCorners: true })).id)).noCorners).toBe(true);
    for (const color1 of LANDSCAPE_TYPES) expect((await around(lib, (await lib.addCard(set.id, { ...newDoc(), color1 })).id)).color1).toBe(color1);
  });

  it("keeps any mix of styles and signs", () => {
    let seed = 7;
    const any = <T>(l: readonly T[]): T => l[(seed = (seed * 48271) % 2147483647) % l.length]!;
    for (let k = 0; k < 3000; k++) {
      const nodes = Array.from({ length: 1 + (k % 9) }, (): Node => {
        const style = { b: any([undefined, undefined, true, false]), i: any([undefined, true]) };
        return any([0, 0, 1]) ? { t: "s", s: any(["coin", "debt"] as const), v: any(["", "2", "+1", "-", "a}b\\", "3 dx=4"]), ...style } : { t: "c", c: any([..."+1 *{}\\'\"\n>-", "+1 Card", "{br}", "🙂"].flatMap((s) => [...s])), ...style };
      });
      const all = (n: Node[]) => (shown({ ...newDoc(), elements: [{ ...newElement("para", [{ t: "c", c: "x" }, ...n]), small: true }] }) as EditorDoc).elements;
      const full: Node[] = [{ t: "c", c: "x" }, ...nodes];
      expect(all(readText(writeText(full, true), true).slice(1)), writeText(full, true)).toEqual(all(nodes));
    }
  });

  it("reads what a person would write", async () => {
    const read = (o: object) => readCardFile(JSON.stringify({ format: "dominion-card", v: 1, ...o }), () => undefined).doc;
    const d = read({ title: "Player's Market", types: "Action - Learning", cost: 4, text: ["+1 Action", "If it's a \"Treasure\", {book}.", "", "{cost:2}", "> First{br}Second", "---", "Worth {vp:1}. {coin:+2}"], scroll: "Study: Bargaining", unknown: 1 });
    expect([plain(d.title), d.cost]).toEqual(["Player’s Market", [{ t: "s", s: "coin", v: "4" }]]);
    expect(d.elements.map((e) => e.kind)).toEqual(["para", "para", "value", "para", "rule", "para"]);
    expect(d.elements[0]!.nodes.every((n) => n.b === undefined)).toBe(true); // bold by itself
    expect(plain(d.elements[1]!.nodes)).toBe("If it’s a “Treasure”, .");
    expect([d.elements[3]!.align, plain(d.elements[3]!.nodes), plain(d.elements[5]!.nodes)]).toEqual(["left", "First\nSecond", "Worth 1. +"]);
    expect(scrollOf(d)).toBe("study");
    expect(writeText(read({ text: "+1 Card{br}Then *this*{br}that" }).elements[0]!.nodes, true)).toBe("**+1 Card**{br}Then *this*{br}that");
    // the markup of the card data gives the same text
    const markup = "**+1 Card**\n+{coin:2}, *then* {vp:3}{br}discard **2**";
    expect(shown(read({ text: markup }))).toEqual(shown({ ...newDoc(), elements: elementsFromMarkup(markup.replace("+{coin:2}", "{coin:+2}")) }));
    expect(() => readCardFile("{ \"format\": }", () => undefined, "moon.json")).toThrow(/moon\.json isn't valid JSON/);
    expect(() => readCardFile("[]", () => undefined)).toThrow(/isn't a card file/);
    expect(() => read({ v: 2 })).toThrow(/newer version/);
  });

  it("writes a short file for a simple card", async () => {
    const { lib, set } = await library();
    const card = await lib.addCard(set.id, { ...newDoc(), title: chars("Café Row"), types: chars("Action"), cost: [{ t: "s", s: "coin", v: "4" }], elements: [newElement("para", chars("+1 Card")), newElement("para", chars("Trash a card."))] });
    const [file, ...pictures] = await writeCards(lib, [card]);
    expect([file!.name, pictures]).toEqual(["cafe-row.json", []]);
    expect(JSON.parse(await file!.blob.text())).toEqual({ format: "dominion-card", v: 1, id: card.id, title: "Café Row", types: "Action", cost: "{coin:4}", text: ["**+1 Card**", "Trash a card."] });
  });

  it("goes through a ZIP, and keeps the old picture when none comes along", async () => {
    const { lib, set } = await library();
    const art = await lib.addArt(new Blob(["one"], { type: "image/jpeg" })), art2 = await lib.addArt(new Blob(["two"], { type: "image/png" }));
    const a = await lib.addCard(set.id, { ...newDoc(), title: chars("Moon"), art: { id: art } }), b = await lib.addCard(set.id, { ...newDoc(), title: chars("moon"), art: { id: art2, zoom: 2 } });
    const zip = new Zip();
    for (const f of await writeCards(lib, [a, b])) await zip.add(`cards/${f.name}`, f.blob);
    const files = await unzip(zip.finish());
    expect(files.map((f) => f.name)).toEqual(["cards/moon.json", "cards/moon.jpg", "cards/moon-2.json", "cards/moon-2.png"]);
    const reads = await readCards(files);
    expect(reads.map((r) => r.id)).toEqual([a.id, b.id]);
    expect((await takeIn(lib, set.id, reads[1]!)).doc.art).toEqual({ id: art2, zoom: 2 });

    const [alone] = await readCards(files.filter((f) => f.name.endsWith("moon-2.json")));
    expect(await takeIn(lib, set.id, alone!, b.doc)).toMatchObject({ doc: { art: { id: art2, zoom: 2 } }, missing: ["moon-2.png"] });
    const fresh = await takeIn(lib, set.id, alone!);
    expect([fresh.doc.art, fresh.missing]).toEqual([undefined, ["moon-2.png"]]);
  });

  it("uses a color the set has already", async () => {
    const { lib, set } = await library();
    await lib.putColor(set.id, { id: "moss", name: "Moss", look: { texture: "action", banner: "#336655" } });
    const card = await lib.addCard(set.id, { ...newDoc(), color1: ownColorKey("moss") });
    const read = readCardFile(await jsonOf(lib, card.id), () => undefined);
    expect((await takeIn(lib, set.id, read)).doc.color1).toBe("own:moss");
    read.colors[0]!.look = { texture: "action", banner: "#000000" };
    expect((await takeIn(lib, set.id, read)).doc.color1).not.toBe("own:moss"); // other cards keep theirs
    expect(lib.set(set.id)!.colors).toHaveLength(2);
  });
});

/** A set with one of everything. */
async function fullSet() {
  const { lib, set } = await library();
  const [art, seal, spare] = await Promise.all(["art", "seal", "spare"].map((t, i) => lib.addArt(new Blob([t], { type: i ? "image/png" : "image/jpeg" }))));
  await lib.addIcon(set.id, { id: seal!, name: "Seal" });
  await lib.addIcon(set.id, { id: spare!, name: "Spare" });
  for (const name of ["Moss", "Unused"]) await lib.putColor(set.id, { id: name, name, look: { texture: "action", banner: name === "Moss" ? "#336655" : "#112233" } });
  await lib.updateSet(set.id, { name: "Fairies", defaults: { icon: ownIconKey(seal!), creditRight: chars("© me"), level: true } });
  const a = await lib.addCard(set.id, { ...newDoc(), title: chars("Moon"), art: { id: art!, zoom: 2 }, icon: ownIconKey(seal!), color1: ownColorKey("Moss"), layout: { portrait: { parts: { title: { dx: 7 } } } } });
  const b = await lib.addCard(set.id, { ...newDoc(), title: chars("Set"), art: { id: art! } });
  const c = await lib.addCard(set.id, { ...newDoc(), title: chars("Alone") });
  await lib.link(b.id, a.id);
  await lib.addVersion(a.id, "Draft", { ...newDoc(), title: chars("Moo"), color1: ownColorKey("Moss"), art: { id: spare! } });
  return { lib, setId: set.id, a, b, c, art: art!, seal: seal!, spare: spare! };
}
const names = (lib: Library, setId: string) => lib.cardsOf(setId).map((c) => plain(c.doc.title));

describe("sets as editable files", () => {
  it("carry the set to another library", async () => {
    const { lib, setId, a, b, art, seal } = await fullSet();
    const files = await writeSetFiles(lib, setId);
    expect(files.map((f) => f.name)).toEqual(["set.json", "moon.json", "moon.jpg", "seal.icon.png", "set-2.json", "alone.json", "spare.icon.png"]);
    const other = new Library(memoryStore()), found = (await readSetFiles(files))!;
    const { read, missing } = await found.read({});
    await importSet(other, read);
    expect(missing).toEqual([]);
    const set = other.set(setId)!;
    expect(set).toMatchObject({ name: "Fairies", icons: [{ id: seal, name: "Seal" }, { name: "Spare" }], defaults: { icon: ownIconKey(seal), level: true } });
    expect(plain(set.defaults!.creditRight!)).toBe("© me");
    expect(set.colors!.map((c) => c.name)).toEqual(["Moss", "Unused"]);
    expect(names(other, setId)).toEqual(["Moon", "Set", "Alone"]);
    expect(other.linked(a.id).map((c) => c.id)).toEqual([a.id, b.id]);
    const back = other.card(a.id)!.doc;
    expect(back.color1).toBe(ownColorKey(set.colors![0]!.id));
    expect(shown({ ...back, color1: "own:Moss" })).toEqual(shown(lib.card(a.id)!.doc));
    expect(await (await other.art(art))!.text()).toBe("art");
    // and gives the same files again
    const text = (l: typeof files) => Promise.all(l.map(async (f) => [f.name, await f.blob.text()]));
    expect(await text(await writeSetFiles(other, setId))).toEqual(await text(files));
  });

  it("replace a set but keep saved versions and pictures that aren't there", async () => {
    const { lib, setId, a, c, art, spare } = await fullSet();
    const files = (await writeSetFiles(lib, setId)).filter((f) => f.name.endsWith(".json") && f.name !== "alone.json");
    const extra = { name: "moon copy.json", blob: files.find((f) => f.name === "moon.json")!.blob };
    const { read, missing } = await (await readSetFiles([...files, extra]))!.read({ old: lib });
    expect(missing.sort()).toEqual(["moon.jpg", "seal.icon.png", "spare.icon.png"]);
    await lib.deleteSet(setId);
    await importSet(lib, read);
    expect(names(lib, setId)).toEqual(["Moon", "Set", "Moon"]);
    expect(lib.card(c.id)).toBeUndefined();
    expect(lib.card(a.id)!.doc.art).toEqual({ id: art, zoom: 2 });
    const [version] = await lib.versions(a.id);
    expect(version).toMatchObject({ name: "Draft", doc: { art: { id: spare } } });
    expect(lib.set(setId)!.colors!.map((x) => ownColorKey(x.id))).toContain(version!.doc.color1);
    expect(lib.set(setId)!.icons).toHaveLength(2);
  });

  it("have the rules of the set, whose symbols find their pictures again", async () => {
    const { lib, setId, a } = await fullSet();
    const [one, two, off] = await Promise.all(["one", "two", "off"].map((t) => lib.addArt(new Blob([t], { type: "image/png" }))));
    const rules = `**Moons** cost {symbol:${one} 2}.\n- A {symbol:${two}} is no {symbol:${one}}.\n\\- Not a bullet, {symbol:${off}}`;
    await lib.updateSet(setId, { rules, symbols: [{ id: one!, name: "Moon", number: true }, { id: two!, name: "Moon" }] });
    const files = await writeSetFiles(lib, setId), json = JSON.parse(await files[0]!.blob.text());
    expect(json.rules).toEqual(["**Moons** cost {symbol:moon 2}.", "- A {symbol:moon-2} is no {symbol:moon}.", "\\- Not a bullet, {symbol:symbol}"]);
    const other = new Library(memoryStore());
    await importSet(other, (await (await readSetFiles(files))!.read({})).read);
    expect(other.set(setId)!.rules).toBe(rules);
    expect(await Promise.all([one, two, off].map((id) => other.hasArt(id!)))).toEqual([true, true, true]);
    // the single file too; a file of cards has none of it
    const third = new Library(memoryStore());
    await importSet(third, await readSetFile(await (await writeSetFile(lib, setId)).text()));
    expect([third.set(setId)!.rules, await third.hasArt(off!)]).toEqual([rules, true]);
    expect(await (await writeCardsFile(lib, [a.id])).text()).not.toContain("Not a bullet");
  });

  it("make a copy with ids of its own", async () => {
    const { lib, setId, a } = await fullSet();
    const { read } = await (await readSetFiles(await writeSetFiles(lib, setId)))!.read({ asCopy: true });
    await importSet(lib, read);
    const id = read.bundle.sets[0]!.id;
    expect([id === setId, names(lib, id), names(lib, setId)]).toEqual([false, ["Moon", "Set", "Alone"], ["Moon", "Set", "Alone"]]);
    expect(lib.linked(lib.cardsOf(id)[0]!.id)).toHaveLength(2);
    expect(lib.card(a.id)!.setId).toBe(setId);
  });

  it("are only sets with a set.json", async () => {
    const { lib, b } = await fullSet();
    const [file] = await writeCards(lib, [b]);
    expect([file!.name, await readSetFiles([file!])]).toEqual(["set.json", null]); // a card named Set
  });
});

it("single card files carry everything of a card, and only that", async () => {
  const { lib, a, b, art, seal, spare } = await fullSet();
  const text = await (await writeCardsFile(lib, [a.id, b.id])).text();
  const reads = cardsIn(await readCardsFile(text)), other = await library();
  expect(reads.map((r) => [r.id, r.link === reads[0]!.link && !!r.link, r.versions!.length])).toEqual([[a.id, true, 1], [b.id, true, 0]]);
  const { doc, missing } = await takeIn(other.lib, other.set.id, reads[0]!);
  const card = await other.lib.addCard(other.set.id, doc, undefined, a.id);
  for (let i = 0; i < 2; i++) await takeVersions(other.lib, card, reads[0]!); // the second time they are there
  expect(missing).toEqual([]);
  expect({ ...doc, color1: "own:Moss" }).toEqual(lib.card(a.id)!.doc);
  const versions = await other.lib.versions(a.id);
  expect([versions.length, versions[0]!.name, versions[0]!.doc.art, versions[0]!.doc.color1]).toEqual([1, "Draft", { id: spare }, doc.color1]);
  const set = other.lib.set(other.set.id)!;
  expect([set.icons, set.colors!.map((c) => c.name)]).toEqual([[{ id: seal, name: "Seal" }], ["Moss"]]);
  expect(await (await other.lib.art(art))!.text()).toBe("art");
  await expect(readSetFile(text)).rejects.toThrow(/isn't a card set file/);
  await expect(readCardsFile("{}")).rejects.toThrow(/isn't a .dcgcard file/);
});

it("every type has a color in the card list", () => {
  const css = readFileSync("src/style.css", "utf8");
  // Events are gray like Actions, the color without a rule
  expect(LANDSCAPE_TYPES.filter((t) => !css.includes(`.swatch [data-color="${t}"]`))).toEqual(["event"]);
});
