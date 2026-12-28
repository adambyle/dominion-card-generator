// The texts as they are now, and as they were where the branch began.
// `npm run text:review` prints what was reworded, and what may have to follow. That is for whoever merges it, not for who writes.

import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { findIn, groupOf, textFiles } from "./files.ts";
import { asSource, codes, pair, wordsOf, type Catalog, type Entry } from "./shared.ts";

const git = (...args: string[]): string => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1e8, stdio: ["ignore", "pipe", "pipe"] });

const kept = new Map<string, { src: string; found: ReturnType<typeof findIn> }>();
/** A file is only read anew when it changed. */
function read(key: string, file: string, src: string) {
  const old = kept.get(key);
  if (old?.src === src) return old.found;
  const found = findIn(file, src);
  kept.set(key, { src, found });
  return found;
}
export const entriesOf = (file: string) => read(file, file, readFileSync(file, "utf8")).entries;

const olds = new Map<string, string | null>();
const startOf = () => git("merge-base", "HEAD", "master").trim();
function before(file: string, start = startOf()): { src: string; entries: Entry[] } | null {
  const key = `${start}:${file}`;
  if (!olds.has(key)) {
    try {
      olds.set(key, git("show", key));
    } catch {
      olds.set(key, null); // a new file
    }
  }
  const src = olds.get(key);
  return src ? { src, entries: read(key, file, src).entries } : null;
}

function changes(): { now: Entry; old: Entry }[] {
  const start = startOf(), differ = new Set(git("diff", "--name-only", start).split("\n"));
  return textFiles().filter((f) => differ.has(f)).flatMap((file) => {
    const old = before(file, start), entries = entriesOf(file);
    return old ? pair(old.entries, entries).flatMap((o, i) => (o && wordsOf(o.parts) !== wordsOf(entries[i]!.parts) ? [{ now: entries[i]!, old: o }] : [])) : [];
  });
}

export const catalog = (): Catalog => ({
  files: textFiles().map((file) => ({ file, group: groupOf(file), entries: entriesOf(file) })).filter((f) => f.entries.length),
  changed: changes().map((c) => c.now.id),
});

/** Puts back how a text was written where the branch began, with everything in it. */
export function undone(id: string): [file: string, src: string] {
  const file = id.split("#")[0]!, src = readFileSync(file, "utf8"), entries = entriesOf(file), i = entries.findIndex((e) => e.id === id), old = before(file);
  const was = old && i >= 0 ? pair(old.entries, entries)[i] : null;
  if (!old || !was) throw new Error("This text wasn't there before.");
  const text = old.src.slice(was.start, was.end), now = entries[i]!;
  return [file, src.slice(0, now.start) + (src.includes("\r\n") ? text.replace(/\r?\n/g, "\r\n") : text) + src.slice(now.end)];
}

/** Every reworded text, with the places that still have the old words: other texts, tests, and code that compares with them. */
export function review(): string {
  const all = textFiles().flatMap(entriesOf), compared = textFiles().flatMap((f) => read(f, f, readFileSync(f, "utf8")).compared);
  const tests = ["src", "server"].flatMap((dir) => (readdirSync(dir, { recursive: true }) as string[]).map((f) => `${dir}/${f.replaceAll("\\", "/")}`)).filter((f) => f.endsWith(".test.ts") && !f.startsWith("src/dev/"))
    .map((file) => ({ file, lines: readFileSync(file, "utf8").split(/\r?\n/) }));
  return changes().map(({ now, old }) => {
    const words = wordsOf(old.parts), out = [`${now.file}:${now.line}`, `  - ${asSource(old.parts)}`, `  + ${asSource(now.parts)}`];
    const lost = codes(old.parts).map((p) => p.code).filter((c) => !codes(now.parts).some((p) => p.code === c));
    // one with reworded words in it is written differently, but there
    if (codes(now.parts).length < codes(old.parts).length) out.push(`  value left out: ${lost.join(", ")}`);
    const pieces = old.parts.filter((p): p is string => typeof p === "string").map((p) => p.trim()).filter((p) => /\p{L}{3}/u.test(p) && !wordsOf(now.parts).includes(p));
    const has = (s: string) => pieces.some((p) => s.includes(p));
    out.push(...compared.filter((c) => c.text === words).map((c) => `  the code compares with it: ${c.file}:${c.line}`));
    out.push(...all.filter((e) => e.id !== now.id && (wordsOf(e.parts) === words || has(wordsOf(e.parts)))).slice(0, 25).map((e) => `  still: ${e.file}:${e.line} ${asSource(e.parts).slice(0, 120)}`));
    out.push(...tests.flatMap(({ file, lines }) => lines.flatMap((l, i) => (has(l) ? [`  in a test: ${file}:${i + 1}`] : []))).slice(0, 10));
    return out.join("\n");
  }).join("\n\n") || "Nothing is reworded.";
}
