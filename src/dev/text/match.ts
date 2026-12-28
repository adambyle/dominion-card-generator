// Tells which text of the source files something on the screen comes from, by its words.

import { wordsOf, type Entry, type Part } from "./shared";

export interface Match {
  entry: Entry;
  /** What the values were on the screen. */
  values: string[];
}

const letters = (s: string) => s.replace(/[^\p{L}]/gu, "").length;
const quote = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
const flat = (s: string) => s.replace(/\s+/g, " ");

function pattern(parts: readonly Part[]): RegExp {
  return new RegExp(`^${parts.map((p) => (typeof p === "string" ? quote(p) : "([\\s\\S]*?)")).join("")}$`, "u");
}

export class Matcher {
  private readonly exact = new Map<string, Entry[]>();
  private readonly open: { entry: Entry; re: RegExp; fixed: number; hint: string }[] = [];
  private readonly known = new Map<string, Match[]>();

  constructor(readonly entries: readonly Entry[]) {
    for (const entry of entries) {
      if (entry.parts.every((p) => typeof p === "string")) {
        const key = flat(entry.parts.join(""));
        this.exact.set(key, [...(this.exact.get(key) ?? []), entry]);
        continue;
      }
      const words = entry.parts.filter((p): p is string => typeof p === "string"), fixed = letters(words.join(""));
      // with hardly any words of its own it would fit everything
      if (fixed > 1) this.open.push({ entry, re: pattern(entry.parts), fixed, hint: flat(words.reduce((a, b) => (b.length > a.length ? b : a))).trim() });
    }
    this.open.sort((a, b) => b.fixed - a.fixed);
  }

  /** The texts that this can be: more than one when the same words are written in several places. Empty for what users wrote. */
  find(text: string): Match[] {
    const key = flat(text);
    if (!letters(key)) return [];
    const old = this.known.get(key);
    if (old) return old;
    const same = this.exact.get(key) ?? this.exact.get(key.trim());
    const out = same ? same.map((entry) => ({ entry, values: [] })) : this.pattern(text, key);
    if (this.known.size > 20_000) this.known.clear();
    this.known.set(key, out);
    return out;
  }

  private pattern(text: string, key: string): Match[] {
    const out: Match[] = [];
    let words = "";
    for (const { entry, re, hint } of this.open) {
      if (!key.includes(hint) || (words && wordsOf(entry.parts) !== words)) continue;
      const m = re.exec(text);
      if (!m) continue;
      words ||= wordsOf(entry.parts);
      out.push({ entry, values: m.slice(1) });
    }
    return out;
  }
}

/** What a text says with its values, after its words were changed: `now` is the text as it is written today, `then` as this page was
 *  loaded. Texts within the values may have changed too. */
export function sayAgain(m: Match, then: readonly Entry[], today: (then: Entry) => Entry | null): string | null {
  const now = today(m.entry);
  if (!now) return null;
  const old = m.entry.parts.filter((p) => typeof p !== "string"), left = m.values.map((v, i) => ({ code: old[i]!.code, v, at: old[i]!.at, used: false }));
  let out = "", i = 0;
  for (const p of now.parts) {
    if (typeof p === "string") {
      out += p;
      continue;
    }
    // the same value, wherever it now stands; one whose own texts changed is found by its place
    const x = left.find((l) => !l.used && l.code === p.code) ?? (left[i]?.used ? left.find((l) => !l.used) : left[i]);
    i++;
    if (!x) return null;
    x.used = true;
    const within = new Matcher(then.filter((e) => e.file === m.entry.file && e.start >= x.at[0] && e.end <= x.at[1])).find(x.v)[0];
    out += within ? (sayAgain(within, then, today) ?? x.v) : x.v;
  }
  return out;
}
