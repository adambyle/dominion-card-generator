// Font families registered by the loader (src/assets/browser.ts) and canvas font strings.
import type { FontSpec } from "../text/layout";

export const FONTS = {
  trajan: "DCG Trajan",
  times: "DCG Times",
  minion: "DCG Minion Black",
} as const;

/** The files in fonts/ the app loads; the build copies exactly these (vite.config.ts). */
export const FONT_FILES: [family: string, file: string, desc: FontFaceDescriptors][] = [
  [FONTS.trajan, "Trajan Pro Bold.ttf", { weight: "700" }],
  [FONTS.times, "times.ttf", { weight: "400", style: "normal" }],
  [FONTS.times, "timesbd.ttf", { weight: "700", style: "normal" }],
  [FONTS.times, "timesi.ttf", { weight: "400", style: "italic" }],
  [FONTS.times, "timesbi.ttf", { weight: "700", style: "italic" }],
  [FONTS.minion, "MinionStd-Black.otf", { weight: "900" }],
];

export function timesFont(f: FontSpec): string {
  return `${f.italic ? "italic " : ""}${f.bold ? 700 : 400} ${f.size}px "${FONTS.times}"`;
}

export function minionFont(size: number): string {
  return `900 ${size}px "${FONTS.minion}"`;
}
