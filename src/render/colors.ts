// Card color rules (docs/colors.md). tools/extract/common.py has the same
// rules for sorting the scans by color.

import type { OwnColorKey } from "./recolor";

export type ColorName =
  | "action" | "treasure" | "victory" | "curse" | "reaction" | "duration" | "reserve"
  | "ruins" | "shelter" | "night";

const COLOR_OF: Record<string, ColorName> = {
  Action: "action", Treasure: "treasure", Victory: "victory", Curse: "curse",
  Reaction: "reaction", Duration: "duration", Reserve: "reserve",
  Ruins: "ruins", Shelter: "shelter",
};
const MODIFIERS = new Set<ColorName>(["duration", "reaction", "reserve"]);
const PRIORITY: ColorName[] = [
  "action", "treasure", "duration", "reserve", "victory", "reaction", "curse", "ruins", "shelter",
];

/** A built-in color or one of the user's own (recolor.ts). */
export type ColorKey = ColorName | OwnColorKey;

export interface CardColors {
  /** Banners and ribbons: color 1 on top, color 2 below the split line. */
  banner1: ColorKey;
  banner2: ColorKey | null;
  /** Text box: color 1 at the top, color 2 lower down. Usually the banner colors. */
  box1: ColorKey;
  box2: ColorKey | null;
  /** Night turns the text box black (white text) without coloring the banners. */
  night: boolean;
}

export function resolveColors(types: readonly string[]): CardColors {
  let cols = types.map((t) => COLOR_OF[t]).filter((c): c is ColorName => !!c);
  const night = types.includes("Night");
  // Ruins are brown all over; Shelters keep their other color on top
  if (cols.includes("ruins")) cols = ["ruins"];
  if (cols.some((c) => MODIFIERS.has(c))) cols = cols.filter((c) => c !== "action");
  cols = [...new Set(cols)].sort((a, b) => PRIORITY.indexOf(a) - PRIORITY.indexOf(b));
  const banner1: ColorName = cols[0] ?? (night ? "night" : "action");
  const banner2 = cols[1] ?? null;
  let box1 = banner1;
  let box2 = banner2;
  // Seaside 2nd-edition Duration-Reaction cards (Caravan Guard, Pirate, Stowaway) have
  // orange/blue banners but fade from the Action box to Reaction.
  if (banner1 === "duration" && banner2 === "reaction" && types.includes("Action")) {
    box1 = "action";
    box2 = "reaction";
  }
  return { banner1, banner2, box1, box2, night };
}
