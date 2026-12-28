// Card color rules (docs/colors.md). tools/extract/common.py has the same
// rules for sorting the scans by color.

import { isOwnColor, type OwnColorKey } from "./recolor";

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
  /** Night's box in another color ("#rrggbb"), and the lettering on it. */
  box?: { color: string; ink: "black" | "white" };
}

/** Colors a set gives to types, by the type in lower case. */
export type TypeColors = Record<string, ColorKey>;

/** The colors of a card by its types. `own`: what the set says about types. A type of the user's own with a color
 *  works like Duration or Reaction: beside Action only its color shows, beside others both do, its own second. */
export function resolveColors(types: readonly string[], own: TypeColors = {}): CardColors {
  const given = (t: string): ColorKey | undefined => (Object.hasOwn(own, t.toLowerCase()) ? own[t.toLowerCase()] : undefined);
  const night = types.some((t) => (given(t) ?? (t === "Night" ? "night" : "")) === "night");
  // `as`: the color whose rules it follows; an own color in place of a built-in one takes over its rules
  let cols = types.flatMap((t) => {
    const std = Object.hasOwn(COLOR_OF, t) ? COLOR_OF[t] : undefined, color = given(t) ?? std;
    return color && color !== "night" ? [{ color, as: isOwnColor(color) && std ? std : color }] : [];
  });
  // Ruins are brown all over; Shelters keep their other color on top
  if (cols.some((c) => c.as === "ruins")) cols = cols.filter((c) => c.as === "ruins");
  if (cols.some((c) => isOwnColor(c.as) || MODIFIERS.has(c.as))) cols = cols.filter((c) => c.as !== "action");
  const rank = (c: ColorKey) => (isOwnColor(c) ? PRIORITY.indexOf("curse") - 0.5 : PRIORITY.indexOf(c));
  cols.sort((a, b) => rank(a.as) - rank(b.as));
  const [first, second] = cols.filter((c, i) => cols.findIndex((x) => x.color === c.color) === i);
  const banner1: ColorKey = first?.color ?? (night ? "night" : "action");
  const banner2 = second?.color ?? null;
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
