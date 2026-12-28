// Names and roles of the real cards (skill/roles.txt), and which of them a new name would be mixed up with.

import data from "../assets/cards.json";
import type { RealCards } from "../src/library/realcards";
import TEXT from "./skill/roles.txt";

export const REAL = data as unknown as RealCards;
/** For comparing: without accents, case and curly quotes. */
export const flat = (s: string): string => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/’/g, "'").toLowerCase();

const LINES = TEXT.split(/\r?\n/).filter((l) => l && !l.startsWith("#")).map((l) => l.split(": ") as [string, string?]);
/** What each real card is for, in a few words, by its flat name. */
export const ROLES: ReadonlyMap<string, string> = new Map(LINES.flatMap(([n, role]) => (role ? [[flat(n), role]] : [])));
/** Cards that only first editions have: their names are taken as well. */
export const FORMER: readonly string[] = LINES.filter(([, role]) => !role).map(([n]) => n);

/** Only what is heard: no "the", spaces, hyphens or plural. */
const words = (s: string) => flat(s).replace(/^the /, "").replace(/'s?\b/g, "").split(/[^a-z0-9]+/).filter(Boolean).map((w) => (w.length > 3 ? w.replace(/s$/, "") : w));
const KNOWN = [...REAL.cards.map((c) => c.name), ...FORMER].map((name) => ({ name, flat: flat(name), sound: words(name).join(""), sorted: words(name).sort().join(" ") }));

/** Letters to change, add or take out; more than `most` is as good as any number. */
function apart(a: string, b: string, most: number): number {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next.push(Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)));
    row = next;
  }
  return row[b.length]!;
}

/** One word that begins like another and only ends differently: Smithery and Smithy. */
function stem(a: string, b: string): boolean {
  let n = 0;
  while (n < a.length && a[n] === b[n]) n++;
  return n >= 5 && a.length - n <= 3 && b.length - n <= 3;
}

/** What to say about a name that a real card has, or nearly has. A name that has another one in it is fine: there are many Villages. */
export function nameSays(title: string): string | undefined {
  const f = flat(title).trim(), w = words(title), sound = w.join(""), sorted = [...w].sort().join(" ");
  if (!sound) return;
  const about = (name: string) => `"${name}" (${ROLES.get(flat(name)) ?? "a first edition"})`;
  const same = KNOWN.find((k) => k.flat === f);
  if (same) return `A real card has this name: ${about(same.name)}.`;
  const most = sound.length >= 9 ? 2 : sound.length >= 5 ? 1 : 0;
  const near = KNOWN.filter((k) => k.sound === sound || k.sorted === sorted || apart(k.sound, sound, most) <= most || (w.length === 1 && !k.sorted.includes(" ") && stem(k.sound, sound))).slice(0, 3);
  if (near.length) return `The name is very close to the real ${near.length > 1 ? "cards" : "card"} ${near.map((k) => about(k.name)).join(", ")}.`;
}
