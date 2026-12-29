// For the stress tests: a clock that is simulated, and chance that is the same for the same seed. So a round that fails always
// fails the same way.

import { createHash } from "node:crypto";
import { vi } from "vitest";

/** The same numbers for the same seed (mulberry32). */
export function dice(seed: number): () => number {
  let a = seed * 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A clock that moves on only when everything that can go on has. */
let waiting: { at: number; go: () => void }[] = [], now = 0;
export const pause = (ms: number) => new Promise<void>((go) => void waiting.push({ at: now + ms, go }));
export async function run(p: Promise<void>): Promise<void> {
  let over = false;
  const end = () => void (over = true);
  p.then(end, end);
  for (let idle = 0; !over; ) {
    for (let i = 0; i < 3; i++) await new Promise((ok) => setImmediate(ok));
    const next = waiting.reduce<(typeof waiting)[number] | null>((a, b) => (a && a.at <= b.at ? a : b), null);
    if (next) {
      idle = 0;
      waiting.splice(waiting.indexOf(next), 1);
      now = next.at;
      next.go();
    } else if (++idle > 1000) throw new Error("It hangs.");
  }
  return p;
}
export const START = 1.8e12, clock = () => START + Math.floor(now);

/** Takes out what else differs from run to run: ids, the time, and sums that are made on other threads. */
export function sameEachTime(seed: number): void {
  const roll = dice(seed + 1e6), hash = (...parts: Uint8Array[]) => {
    const h = createHash("sha256");
    for (const x of parts) h.update(x);
    return new Uint8Array(h.digest()).buffer;
  };
  [waiting, now] = [[], 0];
  vi.spyOn(crypto, "randomUUID").mockImplementation(() => Array.from({ length: 5 }, () => Math.floor(roll() * 2 ** 32).toString(16).padStart(8, "0")).join("-") as ReturnType<typeof crypto.randomUUID>);
  vi.spyOn(Date, "now").mockImplementation(clock);
  vi.spyOn(crypto.subtle, "digest").mockImplementation(async (_, d) => hash(ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(d as ArrayBuffer)));
  vi.spyOn(crypto.subtle, "importKey").mockImplementation((async (_: string, key: Uint8Array) => key) as never);
  vi.spyOn(crypto.subtle, "sign").mockImplementation((async (_: string, key: Uint8Array, d: Uint8Array) => hash(key, d)) as never);
}

/** Timers go by the simulated clock too, and what else is left to chance by the seed: for sets that are edited live. */
export function simulateTimers(seed: number): void {
  const roll = dice(seed + 2e6);
  vi.spyOn(Math, "random").mockImplementation(roll);
  vi.spyOn(crypto, "getRandomValues").mockImplementation(((a: Uint8Array) => a.map(() => Math.floor(roll() * 256)).forEach((x, i) => void (a[i] = x)) ?? a) as never);
  vi.stubGlobal("setTimeout", (go: () => void, ms = 0) => {
    const timer = { at: now + ms, go };
    waiting.push(timer);
    return timer;
  });
  vi.stubGlobal("clearTimeout", (timer: (typeof waiting)[number] | undefined) => {
    const i = timer ? waiting.indexOf(timer) : -1;
    if (i >= 0) waiting.splice(i, 1);
  });
}
