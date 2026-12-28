import { describe, expect, it } from "vitest";
import { cornerNodes, hasArrow, plain, scrollOf, shapeOf, toCardDoc, type EditorDoc } from "../editor/model";
import { writeText } from "./cardtext";
import { oldPlace, readOldCards, type OldCard } from "./oldcards";

/** An address as the old generator writes it, with all of its fields. */
function address(o: Record<string, string>): string {
  const all = {
    title: "", description: "", type: "", credit: "", creator: "", price: "", preview: "", type2: "", color2split: "1", boldkeys: "",
    "picture-x": "0", "picture-y": "0", "picture-zoom": "1", traveller: "false", trait: "false", study: "false", picture: "", expansion: "", "custom-icon": "",
    ...(Object.keys(o).some((k) => k.startsWith("c0")) ? {} : { color0: "0" }), color1: "0", size: "0", ...o,
  };
  return `?${Object.entries(all).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&")}`;
}
const read = (...cards: Record<string, string>[]) => readOldCards(JSON.stringify(cards.map(address)))!;
const one = (o: Record<string, string>): OldCard => read(o).cards[0]!;
const texts = (d: EditorDoc) => d.elements.map((e) => (e.kind === "rule" ? "---" : writeText(e.nodes, true)));
const colors = (o: Record<string, string>) => {
  const { doc, colors: own } = one(o).read;
  return [doc.color1, doc.color2, ...own.map((c) => `${c.slot} ${c.name}`)];
};

describe("cards of shardofhonor's generator", () => {
  it("knows its files", () => {
    expect(readOldCards("[]")).toBeNull();
    expect(readOldCards("null")).toBeNull();
    expect(readOldCards("{")).toBeNull();
    expect(readOldCards('{"format":"dominion-card","v":1}')).toBeNull();
    expect(readOldCards('["a", 1]')).toBeNull();
    // short and damaged addresses, and + for a space
    expect(readOldCards('["?title=Old+Card%20100%", "?", 3]')!.cards.map((c) => c.name)).toEqual(["Old Card 100%"]);
  });

  it("reads a card", () => {
    const { read: { doc }, ...c } = one({
      title: "Witch's Hut", type: "Action - Attack", price: "$4*", credit: "Illustration: Jane & Joe", creator: "v0.1 {me}",
      description: "+1 Card\n+2 Actions\n\nEach other player loses $2, ($1).\n-\n[i]In games using this, +1% & +$2.", picture: "https://example.com/a.png?b=1&c=2", expansion: "[local image]",
    });
    expect([plain(doc.title), plain(doc.types), writeText(doc.cost), plain(doc.creditLeft), plain(doc.creditRight)])
      .toEqual(["Witch’s Hut", "Action - Attack", "{coin:4*}", "Illustration: Jane & Joe", "v0.1 {me}"]);
    expect(texts(doc)).toEqual(["**+1 Card**", "**+2 Actions**", "Each other player loses {coin:2}, ($1).", "---", "*In games using this, **+1{vp}** {book} **+{coin:2}**.*"]);
    expect(doc.elements[0]!.nodes.every((n) => n.b === undefined)).toBe(true); // bold by itself
    expect([shapeOf(doc), doc.shape, doc.color1, doc.color2, doc.noCorners]).toEqual(["portrait", undefined, "auto", "auto", undefined]);
    expect([c.name, c.art, c.icon, c.customSymbol]).toEqual(["Witch’s Hut", "https://example.com/a.png?b=1&c=2", "[local image]", false]);
  });

  it("reads symbols and bold as they were drawn", () => {
    const line = (description: string, boldkeys = "") => texts(one({ description, boldkeys }).read.doc);
    expect(line("+1 card, +1 Horse; a *favor* or favorite")).toEqual(["**+1 card**, +1 Horse; a **\\*favor\\*** or favorite"]);
    expect(line("+1 card, +1 Horse; a favor.", "horse; ;Potion")).toEqual(["**+1 card**, **+1 Horse**; a **favor**."]);
    expect(line("5% 3# @ ^ @8 $2$3 ° 50% §1 $? $+")).toEqual(["5{vp} 3{vp} {debt} {potion} {debt:8} {coin:2}{coin:3} {sun} 50{vp} §1 {coin:?} {coin:\\+}"]);
    expect(line("(This is not in the Supply.)\n> x\nHeirloom: Goat")).toEqual(["*(This is not in the Supply.)*", "> x", "*Heirloom: Goat*"]);
    expect(one({ description: "§ x" }).customSymbol).toBe(true);
    // a symbol alone is large, a bonus isn't
    expect(one({ description: "$3\n+$3\n%\n$1^" }).read.doc.elements.map((e) => e.kind)).toEqual(["value", "para", "value", "value"]);
    expect(writeText(one({ price: "$3 @4 ^" }).read.doc.cost)).toBe("{coin:3}{debt:4}{potion}");
    expect(writeText(one({ price: "5" }).read.doc.cost)).toBe("{coin:5}");
    expect(writeText(one({ price: "4$" }).read.doc.cost)).toBe("{coin:4}");
  });

  it("reads corners, scrolls and the arrow", () => {
    const treasure = { type: "Treasure", description: "$2", color0: "1" };
    const same = one({ ...treasure, preview: "$2" }).read.doc, none = one(treasure).read.doc, other = one({ ...treasure, preview: "$?" }).read.doc;
    expect([same.cornerLeft, writeText(cornerNodes(same, "cornerLeft"))]).toEqual([[], "{coin:2}"]);
    expect([none.noCorners, writeText(other.cornerLeft), writeText(other.cornerRight)]).toEqual([true, "{coin:?}", "{coin:?}"]);
    const scroll = (o: Record<string, string>) => {
      const { doc } = one(o).read;
      return [scrollOf(doc), plain(doc.heirloom)];
    };
    expect(scroll({ type2: "Heirloom: Goat" })).toEqual(["heirloom", "Heirloom: Goat"]);
    expect(scroll({ type2: "Bargaining", study: "true" })).toEqual(["study", "Bargaining"]);
    expect(scroll({ type: "Action - Learning" })).toEqual([null, ""]);
    expect([hasArrow(one({ traveller: "true" }).read.doc), one({ traveller: "true", type: "Action - Traveller" }).read.doc.arrow]).toEqual([true, undefined]);
  });

  it("reads colors", () => {
    expect(colors({ type: "Treasure", color0: "1" })).toEqual(["auto", "auto"]);
    expect(colors({ type: "Action - Duration", color0: "4" })).toEqual(["auto", "auto"]);
    expect(colors({ type: "Night", color0: "10" })).toEqual(["auto", "auto"]);
    // Night - Duration: the black box is its first color
    expect(colors({ type: "Night - Duration", color0: "10", color1: "5" })).toEqual(["auto", "auto"]);
    // its second color is on top: Treasure over Victory, as printed, and the other way around
    expect(colors({ type: "Treasure - Victory", color0: "2", color1: "2" })).toEqual(["auto", "auto"]);
    expect(colors({ type: "Treasure - Victory", color0: "1", color1: "3" })).toEqual(["victory", "treasure"]);
    expect(colors({ type: "Treasure", color0: "3" })).toEqual(["reaction", "none"]);
    expect(colors({ type: "Action", color0: "9" })).toEqual(["auto", "none", "color1 Landmark"]);
    expect(colors({ type: "Action", "c0.0": "0", "c0.1": "0.5", "c0.2": "9", color1: "2" })).toEqual(["treasure", "auto", "color2 Custom #0073ff"]);
    expect(one({ "c0.0.0": "1", "c0.0.1": "1", "c0.0.2": "1", "c0.1.0": "1", "c0.1.1": "0", "c0.1.2": "0" }).read.colors[0]!.look.banner).toBe("#ffe6da");
  });

  it("reads landscapes", () => {
    const land = (o: Record<string, string>) => one({ size: "1", ...o }).read.doc;
    const show = (d: EditorDoc) => [shapeOf(d), d.shape, d.plate, d.color1];
    expect(show(land({ type: "Event" }))).toEqual(["landscape", undefined, undefined, "auto"]);
    expect(show(land({ type: "Way", color0: "16" }))).toEqual(["landscape", undefined, undefined, "auto"]);
    expect(show(land({ type: "Edict", color0: "9" }))).toEqual(["landscape", "landscape", "landmark", "auto"]);
    expect(show(land({ type: "Event", color0: "1" }))).toEqual(["landscape", undefined, undefined, "treasure"]);
    expect(show(land({ trait: "true", color0: "18" }))).toEqual(["landscape", "landscape", "trait", "auto"]);
    expect(texts(land({ type: "Event", type2: "Heirloom: Goat" }))).toEqual(["*Heirloom: Goat*"]);
    expect(show(one({ type: "Event" }).read.doc).slice(0, 2)).toEqual(["portrait", "portrait"]);
  });

  it("leaves out what isn't a card here", () => {
    const { cards, left } = read({ title: "A" }, { title: "B", size: "2" }, { title: "C" });
    expect(cards.map((c) => c.name)).toEqual(["A", "C"]);
    expect(left).toEqual([{ name: "B", kind: "double card" }]);
  });

  it("reads base cards, pile markers and mats", () => {
    const [base, marker, mat] = read({ title: "Gold", type: "Treasure", description: "3$", size: "3", preview: "3$", color0: "1" }, { title: "Bane", size: "4", color0: "4" }, { title: "Tavern", size: "5", description: "Hello" }).cards.map((c) => c.read.doc);
    expect([base, marker, mat].map((d) => shapeOf(d!))).toEqual(["full-art", "pile-marker", "mat"]);
    expect([base!.color1, base!.textAt, base!.elements[0]!.kind]).toEqual(["auto", "middle", "value"]);
    expect([marker!.color1, texts(mat!)]).toEqual(["duration", ["Hello"]]);
  });

  it("puts the art where it was", () => {
    const place = (x: number, y: number, zoom: number) => ({ shape: "portrait" as const, place: { x, y, zoom } });
    expect(oldPlace({ width: 1150, height: 835 }, place(1, 1, 1))).toEqual({ zoom: 1, x: 0.5, y: 0.5 }); // nowhere to go
    expect(oldPlace({ width: 1150, height: 835 }, place(1, -1, 2))).toEqual({ zoom: 2, x: 0.25, y: 0.75 }); // its left and lower edge
    expect(oldPlace({ width: 2300, height: 835 }, place(-0.5, 0.5, 0.4))).toEqual({ zoom: 1, x: 0.625, y: 0.5 });
  });

  it("makes cards that can be drawn", () => {
    for (const c of read({ title: "A", description: "-\n\n$\n^\n§", price: "abc $" }, { size: "1", color0: "99", color1: "x" }).cards) expect(() => toCardDoc(c.read.doc)).not.toThrow();
  });
});
