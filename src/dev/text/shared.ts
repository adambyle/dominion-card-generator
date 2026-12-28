// What the text editor's page and the dev server both know about texts (docs/dev-tools.md).

/** A piece of a text: words, or a value that the code fills in. */
export type Part = string | { code: string; at: [start: number, end: number] };

export interface Entry {
  /** The file and the number of the text in it. */
  id: string;
  file: string;
  line: number;
  start: number;
  end: number;
  parts: Part[];
  /** How it is written: a quote, "+" for strings that are added up, a piece of HTML, or an attribute in HTML. */
  how: '"' | "'" | "`" | "+" | "html" | "attr";
  /** What it is, such as "Tooltip" or "Message". */
  what: string;
  /** Texts with the same number belong to one paragraph, button or the like. */
  block: number;
  /** Texts with the same number are written for different cases of the same thing. */
  root: number;
  /** Surely written for people. The others are only shown when they are seen on the screen. */
  prose: boolean;
}

/** Where the code compares something with a text: rewording that text needs a look at the code. */
export interface Compared {
  file: string;
  line: number;
  text: string;
}

export interface Found {
  entries: Entry[];
  compared: Compared[];
}

/** New words for a text. Numbers stand for the values the code fills in, by their place in `parts`' values. */
export interface Edit {
  id: string;
  /** What the text was, to notice when the file has changed since. */
  was: string;
  parts: (string | number)[];
}

export const codes = (parts: readonly Part[]) => parts.filter((p) => typeof p !== "string");
export const asSource = (parts: readonly Part[]): string => parts.map((p) => (typeof p === "string" ? p : `\${${p.code}}`)).join("");

/** Only the words, to tell whether somebody changed them. */
export const wordsOf = (parts: readonly Part[]): string => parts.map((p) => (typeof p === "string" ? p : "\0")).join("");

/** Which text of an older version of a file each text is now, or null for a new one. Words that are the same are matched first, and what
 *  is between them in order. */
export function pair(old: readonly Entry[], now: readonly Entry[]): (Entry | null)[] {
  const out: (Entry | null)[] = now.map(() => null);
  const go = (a: number, b: number, c: number, d: number): void => {
    while (a < b && c < d && wordsOf(old[a]!.parts) === wordsOf(now[c]!.parts)) out[c++] = old[a++]!;
    while (a < b && c < d && wordsOf(old[b - 1]!.parts) === wordsOf(now[d - 1]!.parts)) out[--d] = old[--b]!;
    if (a >= b || c >= d) return;
    // split at a text that is there once on both sides
    const once = (list: readonly Entry[], from: number, to: number) => {
      const seen = new Map<string, number>();
      for (let i = from; i < to; i++) {
        const w = wordsOf(list[i]!.parts);
        seen.set(w, seen.has(w) ? -1 : i);
      }
      return seen;
    };
    const left = once(old, a, b), right = once(now, c, d);
    for (const [w, i] of left) {
      const j = right.get(w) ?? -1;
      if (i < 0 || j < 0) continue;
      out[j] = old[i]!;
      go(a, i, c, j);
      return go(i + 1, b, j + 1, d);
    }
    for (let i = 0; i < Math.min(b - a, d - c); i++) out[c + i] = old[a + i]!;
  };
  go(0, old.length, 0, now.length);
  return out;
}

/** A text that isn't what it was where the branch began. */
export interface Change {
  id: string;
  before: Part[];
  /** Places that still have the old words: tests, pages of docs/, and code that compares with them. */
  mentions: string[];
}
/** Everything the page needs. */
export interface Catalog {
  branch: string;
  files: { file: string; group: string; entries: Entry[] }[];
  changes: Change[];
  /** Files with changes that aren't committed. */
  open: string[];
}
