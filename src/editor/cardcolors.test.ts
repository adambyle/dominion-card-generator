import { describe, expect, it } from "vitest";
import { colorsLeftAlone, keepColors, putColors, setActionColor, setColor, setColorMode, setInk, setTextBackground, shownColors } from "./cardcolors";
import { boxColorOf, cardTypes, chars, colorsOf, colorsShown, newDoc, newElement, setShape, tintOf, toCardDoc, type EditorDoc, type SetStyle } from "./model";

const style: SetStyle = { looks: { "own:moss": { texture: "action", banner: "#223311" }, "own:sand": { texture: "action", banner: "#eeddaa", textInk: "white" } } };
const card = (types: string, more: Partial<EditorDoc> = {}): EditorDoc => ({ ...newDoc(), types: chars(types), ...more });
const drawn = (d: EditorDoc) => colorsOf(d, cardTypes(d), style);

describe("the colors of a card", () => {
  it("goes from automatic to one and two colors and back, starting with what is shown", () => {
    const d = card("Treasure - Victory");
    expect(shownColors(d, style)).toEqual({ mode: "auto", top: "treasure", bottom: "victory", background: "auto" });
    const before = drawn(d);
    setColorMode(d, "split", style);
    expect(shownColors(d, style).mode).toBe("split");
    expect(drawn(d)).toEqual(before);
    setColor(d, "color2", "own:moss", style);
    expect([d.color1, d.color2]).toEqual(["treasure", "own:moss"]);
    setColorMode(d, "single", style);
    expect(shownColors(d, style)).toMatchObject({ mode: "single", top: "treasure", bottom: null });
    setColorMode(d, "auto", style);
    expect(d).toEqual(card("Treasure - Victory"));
  });

  it("finds a second color for a card of one", () => {
    for (const types of ["Action", "Treasure", "Night"]) {
      const d = card(types);
      setColorMode(d, "split", style);
      expect(shownColors(d, style), types).toMatchObject({ mode: "split" });
      expect(drawn(d).night, types).toBe(types === "Night");
    }
  });

  it("tells what older cards say as what they show, and keeps it when something else changes", () => {
    for (const more of [{ color1: "victory", color2: "auto" }, { color2: "curse" }, { color2: "none" }, { night: true }, { night: false }, { color1: "duration", color2: "night" }, { color1: "night", color2: "none" }] as Partial<EditorDoc>[]) for (const types of ["Action", "Treasure - Duration", "Night - Duration"]) {
      const d = card(types, more), before = drawn(d), now = shownColors(d, style);
      expect(now.mode, JSON.stringify([types, more])).not.toBe("auto");
      setColor(d, "color1", now.top, style);
      expect(drawn(d), JSON.stringify([types, more])).toEqual(before);
    }
    expect(shownColors(card("Night", { night: false }), style).background).toBe("light");
    expect(shownColors(card("Action", { color1: "own:gone" }), style).mode).toBe("auto");
  });

  it("has a dark or colored area behind the text", () => {
    const d = card("Action", { color1: "victory", color2: "none" });
    setTextBackground(d, "dark", style);
    expect([shownColors(d, style).background, drawn(d).night, drawn(d).box]).toEqual(["dark", true, undefined]);
    setTextBackground(d, "custom", style);
    setColor(d, "boxColor", "own:sand", style);
    expect(shownColors(d, style)).toMatchObject({ mode: "single", top: "victory", background: "custom", box: "own:sand" });
    expect(drawn(d)).toMatchObject({ night: true, box: { color: "#eeddaa", ink: "white" } });
    expect(colorsShown(d, style)).toContain("own:sand");
    expect(boxColorOf({ ...d, boxColor: "own:moss" }, style)?.ink).toBe("white");
    expect(boxColorOf({ ...d, boxColor: "treasure" }, style)?.ink).toBe("black");
    expect(drawn({ ...d, boxColor: "own:gone" }).night).toBe(false);
    setTextBackground(d, "auto", style);
    expect(d).toEqual(card("Action", { color1: "victory", color2: "none" }));
  });

  it("does the same on landscapes, where Night by hand never counted", () => {
    const d = card("Event", { night: true });
    expect([shownColors(d, style).mode, tintOf(d, style)]).toEqual(["auto", undefined]);
    setColorMode(d, "single", style);
    expect(d.color1).toBe("event");
    setTextBackground(d, "dark", style);
    expect(shownColors(d, style).background).toBe("dark");
    expect(tintOf(d, style)).toMatchObject({ banner: "#b9bdbd", textInk: "white" });
    setTextBackground(d, "custom", style);
    setColor(d, "boxColor", "own:moss", style);
    expect(tintOf(d, style)).toMatchObject({ wide: "#223311" });
    expect(colorsShown(d, style)).toEqual(["own:moss"]);
  });

  it("colors only the frame of full art and pile markers", () => {
    const d = card("Treasure");
    setShape(d, "full-art");
    setColorMode(d, "split", style);
    expect(shownColors(d, style)).toEqual({ mode: "split", top: "treasure", bottom: "victory", background: "auto" });
    setShape(d, "pile-marker");
    setColorMode(d, "auto", style);
    expect(shownColors(d, style).mode).toBe("auto");
  });

  it("puts colors back", () => {
    const d = card("Action"), was = keepColors(d);
    setTextBackground(d, "custom", style);
    putColors(d, was);
    expect(d).toEqual(card("Action"));
    expect(d).not.toHaveProperty("boxColor");
  });
});

describe("the color of text", () => {
  it("belongs to a paragraph; what an older card says of all goes to each once one is changed", () => {
    const a = newElement("para", chars("One")), b = newElement("rule"), d = card("Action", { elements: [a, b], textInk: "white" });
    const inks = () => toCardDoc(d).blocks!.map((x) => x.ink);
    expect(inks()).toEqual(["white", "white"]);
    setInk(d, a.id, "black");
    expect([d.textInk, inks()]).toEqual([undefined, ["black", "white"]]);
    setInk(d, b.id, undefined);
    expect([inks(), "ink" in b]).toEqual([["black", undefined], false]);
  });
});

describe("colors that don't follow the types", () => {
  const change = (from: EditorDoc, types: string) => {
    const d = { ...structuredClone(from), types: chars(types) };
    colorsLeftAlone(from, d, style);
    return d;
  };
  it("stay as they were when the types change", () => {
    expect(shownColors(change(card("Treasure - Victory"), "Action"), style)).toMatchObject({ mode: "split", top: "treasure", bottom: "victory" });
    expect(shownColors(change(card("Night"), "Treasure"), style)).toMatchObject({ mode: "single", top: "night" });
    expect(change(card("Action"), "Action").color1).toBe("auto");
    expect(shownColors(change(card("Event"), "Treasure"), style)).toMatchObject({ mode: "single", top: "action" });
  });
  it("are Action's on new cards", () => {
    const d = card("");
    setActionColor(d, style);
    expect(shownColors(change(d, "Treasure"), style)).toMatchObject({ mode: "single", top: "action" });
  });
});
