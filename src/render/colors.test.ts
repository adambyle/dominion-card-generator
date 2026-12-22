import { describe, expect, it } from "vitest";
import { resolveColors } from "./colors";

// Examples from research/NOTES.md §5 (checked against real cards).
describe("resolveColors", () => {
  const banners = (types: string[]) => {
    const c = resolveColors(types);
    return [c.banner1, c.banner2];
  };

  it("drops Action next to a modifier color", () => {
    expect(banners(["Action", "Reaction"])).toEqual(["reaction", null]); // Moat
    expect(banners(["Action", "Duration"])).toEqual(["duration", null]);
    expect(banners(["Action", "Reserve"])).toEqual(["reserve", null]);
  });

  it("keeps Action next to Treasure or Victory", () => {
    expect(banners(["Action", "Treasure"])).toEqual(["action", "treasure"]); // Crown
    expect(banners(["Action", "Victory"])).toEqual(["action", "victory"]); // Mill
  });

  it("orders colors by priority", () => {
    expect(banners(["Treasure", "Duration"])).toEqual(["treasure", "duration"]); // Astrolabe
    expect(banners(["Treasure", "Reaction"])).toEqual(["treasure", "reaction"]); // Fool's Gold
    expect(banners(["Treasure", "Reserve"])).toEqual(["treasure", "reserve"]); // Coin of the Realm
    expect(banners(["Action", "Victory", "Duration", "Fort"])).toEqual(["duration", "victory"]); // Stronghold
    expect(banners(["Action", "Reserve", "Victory"])).toEqual(["reserve", "victory"]); // Distant Lands
    expect(banners(["Victory", "Reaction"])).toEqual(["victory", "reaction"]); // Tunnel
  });

  it("prints Ruins brown all over and Shelters red below their other color", () => {
    expect(banners(["Action", "Ruins"])).toEqual(["ruins", null]);
    expect(banners(["Action", "Shelter"])).toEqual(["action", "shelter"]); // Necropolis
    expect(banners(["Reaction", "Shelter"])).toEqual(["reaction", "shelter"]); // Hovel
  });

  it("ignores uncolored types", () => {
    expect(banners(["Action", "Attack"])).toEqual(["action", null]);
    expect(banners(["Action", "Command"])).toEqual(["action", null]);
  });

  it("treats Night as a box treatment", () => {
    expect(resolveColors(["Night"])).toMatchObject({ banner1: "night", banner2: null, night: true }); // Bat
    expect(resolveColors(["Night", "Duration"])).toMatchObject({ banner1: "duration", night: true }); // Ghost Town
    expect(resolveColors(["Action", "Night"])).toMatchObject({ banner1: "action", night: true }); // Werewolf
  });

  it("uses an Action-to-Reaction box on Action-Duration-Reaction cards", () => {
    expect(resolveColors(["Action", "Duration", "Reaction"])).toMatchObject({
      banner1: "duration", banner2: "reaction", box1: "action", box2: "reaction", // Caravan Guard
    });
  });
});
