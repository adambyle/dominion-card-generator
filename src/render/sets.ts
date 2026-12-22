// What differs between the sets' printings, measured on their scans (src/dev/fit.ts,
// src/dev/symbols.ts). Keyed by set icon, but only used to reproduce real cards
// (`CardDoc.printing`): choosing a set icon in the editor doesn't change the text.

import { DEFAULT_TEXT_STYLE, type TextBoxStyle } from "../text/layout";

export interface SetStyle {
  portrait?: Partial<TextBoxStyle>;
  /** Symbols in the text, where the set differs from the usual sizes (px; see TextBoxStyle). */
  symbols?: { [K in "coin" | "vp" | "bigVp"]?: Partial<TextBoxStyle[K]> };
  landscape?: Partial<TextBoxStyle>;
  /** Landscape title size and vertical center. */
  landscapeTitle?: { size: number; cy: number };
  /** Center of a single-type type line ("Action"). */
  typeX?: number;
}

/** Empires came between the first- and second-edition formatting: looser lines, and two fixed text
 *  sizes (long texts drop straight from 82 to 66) where other sets shrink by degrees. */
const EMPIRES: SetStyle = {
  symbols: { coin: { inline: 98.5, vanilla: 101 }, vp: { gap: 0.29 }, bigVp: { shield: 214 } },
  landscapeTitle: { size: 100, cy: 84.5 },
  portrait: {
    steps: [
      { bodySize: 82.2, bodyPitch: 100 / 82.2, vanillaSize: 84.5, vanillaPitch: 100 / 84.5 },
      { bodySize: 66, bodyPitch: 92 / 66, vanillaSize: 77, vanillaPitch: 98 / 77 },
      { bodySize: 66, bodyPitch: 83 / 66, vanillaSize: 77, vanillaPitch: 91 / 77 },
    ],
  },
  landscape: {
    centerY: 1048,
    steps: [
      { bodySize: 83, bodyPitch: 100 / 83, vanillaSize: 94.5, vanillaPitch: 1.2 },
      { bodySize: 67, bodyPitch: 83 / 67, vanillaSize: 84, vanillaPitch: 1.2 },
    ],
  },
};

export const SET_STYLE: Record<string, SetStyle> = {
  empires: EMPIRES,
  // coins come in three print sizes (93, 98.5 and 103 px); these two sets' are a little wide
  dominion: { typeX: 660, symbols: { coin: { aspect: 1.03, vanilla: 99 } } },
  intrigue: { typeX: 660, symbols: { coin: { aspect: 1.03, vanilla: 99 } } },
  adventures: { symbols: { coin: { inline: 98.5, big: 256 } } },
  alchemy: { symbols: { coin: { inline: 93 } } },
  hinterlands: { symbols: { coin: { inline: 98.5 } } },
  prosperity: { symbols: { coin: { inline: 98.5 } } },
  seaside: { symbols: { coin: { inline: 98.5 }, bigVp: { shield: 213 } } },
  "dark-ages": { typeX: 675 },
  menagerie: { typeX: 675, symbols: { coin: { big: 277 } } },
  // (its Projects and Artifacts have the usual coin)
  renaissance: { typeX: 675, landscape: { coin: DEFAULT_TEXT_STYLE.coin }, symbols: { coin: { inline: 93, big: 226 } }, landscapeTitle: { size: 83, cy: 87.6 } },
  nocturne: { symbols: { coin: { inline: 98.5 } }, landscapeTitle: { size: 83, cy: 84.6 } },
  arcana: { typeX: 675, landscapeTitle: { size: 83, cy: 88 } },
  allies: { symbols: { bigVp: { shield: 213 } }, landscapeTitle: { size: 91, cy: 86.5 } },
};

/** A text style with the set's symbol sizes. */
export function withSetSymbols(st: TextBoxStyle, set: SetStyle | undefined): TextBoxStyle {
  const s = set?.symbols;
  return s ? { ...st, coin: { ...st.coin, ...s.coin }, vp: { ...st.vp, ...s.vp }, bigVp: { ...st.bigVp, ...s.bigVp } } : st;
}

/** Adds a card's own text settings. They also win over a set's size steps (Empires). */
export function withCardText(st: TextBoxStyle, own: Partial<TextBoxStyle> | undefined): TextBoxStyle {
  if (!own) return st;
  return { ...st, ...own, ...(st.steps ? { steps: st.steps.map((x) => ({ ...x, ...own })) } : {}) };
}
