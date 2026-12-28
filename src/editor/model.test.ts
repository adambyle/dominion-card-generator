import { describe, expect, it } from "vitest";
import plates from "../../assets/portrait/plates.json";
import { artAt, lineSize, placeArt, withBox } from "../render/tweak";
import { DEFAULT_TEXT_STYLE } from "../text/layout";
import { bigParts, chars, colorsOf, cornersMatch, elementsFromMarkup, fillCorners, hasArrow, keepScroll, mirrorCorner, newDoc, plain, scrollOf, setScrollKind, setTimes, settleCorners, setArrow, setArtPlace, setShape, setTextBox, setTweak, shapeOf, tintOf, toCardDoc, tweakOf, type EditorDoc } from "./model";

describe("toCardDoc", () => {
  it("doesn't take a set's printed sizes from the chosen icon", () => {
    const doc = { ...newDoc(), icon: "seaside" };
    expect(toCardDoc(doc)).toMatchObject({ icon: "seaside", printing: undefined });
    expect(toCardDoc({ ...doc, printing: "seaside" }).printing).toBe("seaside");
  });

  it("has the symbols of a cost level, but for real printings and where the user wants them as printed", () => {
    const doc = newDoc();
    expect([doc, { ...doc, level: true }, { ...doc, level: false }, { ...doc, printing: "empires" }].map((d) => toCardDoc(d).level)).toEqual([true, true, false, false]);
  });

  describe("Treasure corners", () => {
    const card = (text: string, types = "Treasure"): EditorDoc => ({ ...newDoc(), types: chars(types), elements: elementsFromMarkup(text) });
    const shown = (d: EditorDoc) => [toCardDoc(d).corners!.left, toCardDoc(d).corners!.right].map((l) => l!.map((p) => `${p.sym}:${p.value}`).join(" "));

    it("follow the large value in the text", () => {
      expect(shown(card("**+1 Buy**\n{cost:2}"))).toEqual(["coin:2", "coin:2"]);
      expect(shown(card("{cost:2}", "Action"))).toEqual(["", ""]);
      expect(shown(card("Gain a card costing {cost:2}."))).toEqual(["", ""]);
      expect(shown(card("{vp:2}\n{cost:1}", "Treasure - Victory"))).toEqual(["coin:1", "coin:1"]);
    });

    it("stay as set by hand, and go back when they say the same", () => {
      const d = card("{cost:2}");
      fillCorners(d);
      expect(cornersMatch(d)).toBe(true);
      d.cornerLeft[0] = { t: "s", s: "coin", v: "3" };
      mirrorCorner(d, "cornerLeft");
      settleCorners(d);
      expect(shown(d)).toEqual(["coin:3", "coin:3"]);
      for (const k of ["cornerLeft", "cornerRight"] as const) d[k] = [{ t: "s", s: "coin", v: "2" }];
      settleCorners(d);
      expect([d.cornerLeft, d.cornerRight]).toEqual([[], []]);
    });

    it("can be left empty", () => {
      const d = card("{cost:2}");
      fillCorners(d);
      d.cornerLeft = [];
      d.cornerRight = [];
      settleCorners(d);
      expect(shown(d)).toEqual(["", ""]);
    });

    it("turn into multipliers and back", () => {
      const d = card("{cost:3}");
      setTimes(d, "cornerRight", true);
      expect(shown(d)).toEqual(["coin:×3", "coin:×3"]);
      setTimes(d, "cornerRight", false);
      expect(shown(d)).toEqual(["coin:3", "coin:3"]);
      const none = card("Double your money.");
      setTimes(none, "cornerLeft", true);
      expect(shown(none)).toEqual(["coin:×2", "coin:×2"]);
    });
  });

  it("gives Learning cards the Study banner until it is changed by hand", () => {
    const d: EditorDoc = { ...newDoc(), types: chars("Action - Learning") };
    expect(scrollOf(d)).toBe("study");
    expect(toCardDoc(d)).toMatchObject({ heirloom: "", scroll: "study" });
    setScrollKind(d, null);
    expect(d.scroll).toBe(false);
    setScrollKind(d, "study");
    expect(d.scroll).toBeUndefined(); // as it would be anyway
    d.heirloom = chars("Study: Hunting");
    setScrollKind(d, "heirloom");
    expect([scrollOf(d), plain(d.heirloom)]).toEqual(["heirloom", "Heirloom: Hunting"]);

    const plainCard: EditorDoc = { ...newDoc(), types: chars("Action") };
    expect(scrollOf(plainCard)).toBeNull();
    setScrollKind(plainCard, "study");
    expect([scrollOf(plainCard), plain(plainCard.heirloom)]).toEqual(["study", "Study: "]);
    expect(scrollOf({ ...newDoc(), scroll: true })).toBe("heirloom"); // older documents
  });

  it("keeps the scroll's kind when its text changes", () => {
    const byHand: EditorDoc = { ...newDoc(), types: chars("Action") };
    setScrollKind(byHand, "study");
    for (const text of ["Stud: Hunting", "Heirloom: Goat", ""]) expect(scrollOf({ ...byHand, heirloom: chars(text) })).toBe("study");

    const edit = (types: string, from: string, to: string) => {
      const d: EditorDoc = { ...newDoc(), types: chars(types), heirloom: chars(from) };
      const was = scrollOf(d);
      d.heirloom = chars(to);
      keepScroll(d, was);
      return [scrollOf(d), d.scroll];
    };
    expect(edit("Action", "Study: Hunting", "Stud: Hunting")).toEqual(["study", "study"]);
    expect(edit("Action", "Heirloom: Goat", "Study: Goat")).toEqual(["heirloom", true]);
    expect(edit("Action", "Heirloom: Goat", "")).toEqual(["heirloom", true]);
    expect(edit("Action - Learning", "Study: Hunting", "Hunting")).toEqual(["study", undefined]);
    expect(edit("Action - Learning", "Study: Hunting", "Heirloom: Goat")).toEqual(["study", "study"]);
  });

  it("knows Studies and the Book", () => {
    expect(shapeOf({ ...newDoc(), types: chars("Study") })).toBe("landscape");
    const [el] = elementsFromMarkup("If you did, {book}.");
    expect(el!.nodes.filter((n) => n.t === "s")).toMatchObject([{ s: "book" }]);
    const b = elementsFromMarkup("{book}")[0]!;
    expect(bigParts(b.nodes)).toMatchObject([{ sym: "book" }]);
  });

  it("shows the Traveller arrow by the types, unless set by hand", () => {
    const page: EditorDoc = { ...newDoc(), types: chars("Action - Traveller") }, other: EditorDoc = { ...newDoc(), types: chars("Action") };
    expect([hasArrow(page), hasArrow(other)]).toEqual([true, false]);
    setArrow(page, false);
    setArrow(other, true);
    expect([toCardDoc(page).arrow, toCardDoc(other).arrow]).toEqual([false, true]);
    setArrow(page, true);
    expect("arrow" in page).toBe(false);
  });

  it("shows the Heirloom scroll by its option, else when it has text", () => {
    const doc = newDoc();
    expect(toCardDoc(doc).heirloom).toBeUndefined();
    expect(toCardDoc({ ...doc, scroll: true }).heirloom).toBe("");
    const goat = { ...doc, heirloom: chars("Heirloom: Goat") };
    expect(toCardDoc(goat).heirloom).toBe("Heirloom: Goat");
    expect(toCardDoc({ ...goat, scroll: false }).heirloom).toBeUndefined();
  });
});

describe("sizes and places set by hand", () => {
  it("leaves no trace once everything is automatic again", () => {
    const doc = newDoc();
    setTweak(doc, "title", { size: 80, dx: 5 });
    setTweak(doc, "title", { dy: 3, dx: 0 });
    expect(tweakOf(doc, "title")).toEqual({ size: 80, dy: 3 });
    setTweak(doc, "title", { size: undefined, dy: 0 });
    expect(doc).toEqual(newDoc());
    const auto = { x0: 95, y0: 1100, x1: 1165, y1: 1735 };
    setTextBox(doc, { ...auto, x0: 200 }, auto);
    expect(toCardDoc(doc).layout?.box?.x0).toBe(200);
    setTextBox(doc, auto, auto);
    expect(doc).toEqual(newDoc());
  });

  it("keeps portrait and landscape apart", () => {
    const doc = { ...newDoc(), types: chars("Action") };
    setTweak(doc, "cost", { dx: 9 });
    setShape(doc, "landscape");
    expect(tweakOf(doc, "cost")).toEqual({});
    setShape(doc, "portrait");
    expect(doc.shape).toBeUndefined();
    expect(shapeOf(doc)).toBe("portrait");
    expect(tweakOf(doc, "cost")).toEqual({ dx: 9 });
  });

  it("uses an own size as it is, and shrinks to an own width", () => {
    expect(lineSize(100, 900, 1800)).toEqual({ size: 50, auto: 50, room: 900, autoRoom: 900 });
    expect(lineSize(100, 900, 1800, { size: 70 }).size).toBe(70);
    expect(lineSize(100, 900, 1800, { w: 1200 }).size).toBeCloseTo(66.7, 1);
    expect(lineSize(100, 900, 1800, { size: 70, w: 900 }).size).toBe(50);
  });

  it("keeps the art over its window", () => {
    const win = { x0: 60, y0: 200, x1: 1060, y1: 1000 }, art = { width: 500, height: 800 };
    expect(placeArt(art, win)).toEqual({ x0: 60, y0: -200, x1: 1060, y1: 1400 });
    expect(placeArt(art, win, { y: 0 }).y0).toBe(200);
    const p = placeArt(art, win, { zoom: 2, x: 0.3, y: 0.6 });
    expect(artAt(p, win)).toEqual({ x: 0.3, y: 0.6 });
    const doc = { ...newDoc(), art: { id: "a" } };
    setArtPlace(doc, { zoom: 2, x: 0.3 });
    setArtPlace(doc, { zoom: 1, x: 0.5 });
    expect(doc.art).toEqual({ id: "a" });
  });

  it("moves the text with its box", () => {
    const st = withBox(DEFAULT_TEXT_STYLE, { x0: 200, y0: 1200, x1: 700, y1: 1500 });
    expect(st).toMatchObject({ centerX: 450, maxWidth: 500, top: 1200, bottom: 1500, dividerWidth: 450 });
    expect(st.centerY).toBeCloseTo(1350 + 7.5);
  });
});

it("tints only the edges of an Action-Victory box, as the newest printings do", () => {
  expect(plates.box.fillPairs).not.toContainEqual(["action", "victory"]);
  expect(plates.box.fillPairs).toContainEqual(["treasure", "victory"]);
});

describe("landscape colors", () => {
  const event = (color1: EditorDoc["color1"]) => ({ ...newDoc(), types: chars("Event"), color1 });
  it("follow the type until one is chosen", () => {
    expect(tintOf(event("auto"))).toBeUndefined();
    expect(tintOf(event("landmark"))).toBe("landmark");
    expect(tintOf(event("victory"))).toMatchObject({ banner: "#accb96" });
  });
  it("an own color the set no longer has counts as automatic, and so does a landscape's on a portrait card", () => {
    const look = { texture: "action" as const, banner: "#123456" };
    expect(tintOf(event("own:x"), { looks: { "own:x": look } })).toBe(look);
    expect(tintOf(event("own:x"))).toBeUndefined();
    expect(colorsOf({ ...newDoc(), types: chars("Victory"), color1: "hex" }, ["Victory"], { looks: {} }).banner1).toBe("victory");
  });
});

describe("Night by hand", () => {
  const colors = (types: string, d: Partial<EditorDoc>) => colorsOf({ ...newDoc(), ...d }, types.split(" - "), { looks: {} });
  it("makes the box black and leaves the banners to the other color, in either order", () => {
    const real = colors("Night - Duration", {});
    expect(colors("X", { color1: "night", color2: "duration" })).toEqual(real);
    expect(colors("X", { color1: "duration", color2: "night" })).toEqual(real);
    expect(colors("X", { color1: "duration", night: true })).toEqual(real);
    expect(colors("X", { color1: "night" })).toMatchObject({ banner1: "night", banner2: null, night: true });
  });
  it("goes with two colors", () => {
    expect(colors("X", { color1: "action", color2: "treasure", night: true })).toEqual(colors("Action - Treasure - Night", {}));
  });
  it("can be turned off", () => {
    expect(colors("Night - Duration", { night: false })).toEqual(colors("Duration", {}));
    expect(colors("Night", { night: false })).toMatchObject({ banner1: "night", box1: "action", night: false });
  });
});
