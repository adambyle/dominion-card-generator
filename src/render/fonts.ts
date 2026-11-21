// Font families registered by the loader (src/assets/browser.ts) and canvas font strings.
import type { FontSpec } from "../text/layout";

export const FONTS = {
  trajan: "DCG Trajan",
  times: "DCG Times",
  minion: "DCG Minion Black",
} as const;

export function timesFont(f: FontSpec): string {
  return `${f.italic ? "italic " : ""}${f.bold ? 700 : 400} ${f.size}px "${FONTS.times}"`;
}

export function minionFont(size: number): string {
  return `900 ${size}px "${FONTS.minion}"`;
}
