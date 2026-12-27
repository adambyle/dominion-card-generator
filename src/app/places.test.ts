import { describe, expect, it } from "vitest";
import { Places, type Place } from "./places";

const card = (id: string): Place => ({ view: "card", card: id, set: "s" });

/** A browser's history, and an editor that only knows where it is. */
function setup() {
  const entries: unknown[] = [null], gone = new Set<string>();
  let i = 0, here = card("a"), blocked = false, last: Promise<void> = Promise.resolve();
  const history = {
    get state() { return entries[i]; },
    pushState(s: unknown) { entries.splice(++i, Infinity, s); },
    replaceState(s: unknown) { entries[i] = s; },
    go(by = 0) {
      if (!entries[i + by]) return;
      i += by;
      last = places.follow(entries[i]);
    },
  };
  const places: Places = new Places({
    now: () => here, blocked: () => blocked, exists: (p) => !gone.has(p.card),
    go: async (p) => !gone.has(p.card) && ((here = p), true),
  }, history);
  places.start();
  return {
    places, gone, entries, block: (on: boolean) => (blocked = on),
    visit(p: Place) { here = p; places.look(); },
    async go(by: number) {
      history.go(by);
      for (let was; was !== last; ) await (was = last);
      return here;
    },
    at: () => i,
  };
}

describe("going back and forward", () => {
  it("visits the places again", async () => {
    const t = setup();
    t.visit(card("b"));
    t.visit({ view: "cards", card: "b", set: "s" });
    expect(t.entries).toHaveLength(3);
    expect(await t.go(-1)).toEqual(card("b"));
    expect(await t.go(-1)).toEqual(card("a"));
    expect(await t.go(2)).toMatchObject({ view: "cards" });
  });

  it("notes a view of the set once, whichever card is open", () => {
    const t = setup();
    t.visit({ view: "cards", card: "a", set: "s" });
    t.visit({ view: "cards", card: "b", set: "s" });
    expect(t.entries).toHaveLength(2);
  });

  it("passes over what was deleted", async () => {
    const t = setup();
    t.visit(card("b"));
    t.visit(card("c"));
    t.gone.add("b");
    expect(await t.go(-1)).toEqual(card("a"));
    expect(await t.go(1)).toEqual(card("c"));
    t.gone.add("c");
    t.visit(card("d")); // opened in place of c
    expect(t.entries).toHaveLength(3);
  });

  it("stays while a window is open", async () => {
    const t = setup();
    t.visit(card("b"));
    t.block(true);
    expect(await t.go(-1)).toEqual(card("b"));
    expect(t.at()).toBe(1);
    t.block(false);
    expect(await t.go(-1)).toEqual(card("a"));
  });
});
