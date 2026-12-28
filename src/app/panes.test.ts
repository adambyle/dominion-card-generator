import { describe, expect, it } from "vitest";
import { Panes, readPanes, writePanes } from "./panes";

const start = (saved: string | null, narrow = false) => {
  const kept: string[] = [], panes = new Panes(saved, narrow, (s) => kept.push(s), () => {});
  return { panes, kept, shown: () => [panes.shows("left"), panes.shows("right")] };
};

describe("the panes", () => {
  it("are kept, also as older versions did", () => {
    for (const s of ["on", "off", "left", "right"]) expect(writePanes(readPanes(s))).toBe(s);
    expect([readPanes(null), readPanes("?")]).toEqual([{ left: true, right: true }, { left: true, right: true }]);
  });
  it("hide one by one, or together", () => {
    const { panes, kept, shown } = start(null);
    panes.toggle("left");
    expect(shown()).toEqual([false, true]);
    panes.toggleAll(); // something is shown, so it hides
    expect(shown()).toEqual([false, false]);
    panes.toggleAll();
    expect(shown()).toEqual([true, true]);
    expect(kept).toEqual(["right", "off", "on"]);
  });
  it("show one at a time in a narrow window, which leaves the choice for wide ones alone", () => {
    const { panes, kept, shown } = start("on", true);
    expect(shown()).toEqual([false, false]);
    panes.toggle("left");
    panes.toggle("right");
    expect(shown()).toEqual([false, true]);
    panes.toggleAll();
    expect(shown()).toEqual([false, false]);
    panes.resized(false);
    expect(shown()).toEqual([true, true]);
    panes.resized(true);
    expect(shown()).toEqual([false, false]);
    expect(kept).toEqual([]);
  });
});
