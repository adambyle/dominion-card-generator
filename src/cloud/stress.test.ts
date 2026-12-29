// Several computers work on the same sets at once, over a connection that is slow and loses requests and answers. When it is quiet
// again, all have the same, and nothing that was typed is gone: it is on a card, in a version, or was changed or deleted by
// somebody who had seen it. Time is simulated: a seed gives the same round, in the same order, every time. More rounds:
// STRESS=300 npx vitest run src/cloud/stress.test.ts, and FROM=300 for others.

import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { testServer, testUser } from "../../server/testing";
import { chars, newDoc } from "../editor/model";
import { memoryStore } from "../library/db";
import { cardName, Library, type VersionRecord } from "../library/library";
import { makeApi } from "./api";
import { Cloud, twinOf } from "./sync";

const ROUNDS = Number(process.env.STRESS ?? 16), FROM = Number(process.env.FROM ?? 0), COMPUTERS = 3, STEPS = 40;

/** The same numbers for the same seed (mulberry32). */
function dice(seed: number): () => number {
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
const pause = (ms: number) => new Promise<void>((go) => void waiting.push({ at: now + ms, go }));
async function run(p: Promise<void>): Promise<void> {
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
/** Takes out what else differs from run to run: ids, the time, and sums that are made on other threads. */
function sameEachTime(seed: number): void {
  const roll = dice(seed + 1e6), hash = (...parts: Uint8Array[]) => {
    const h = createHash("sha256");
    for (const x of parts) h.update(x);
    return new Uint8Array(h.digest()).buffer;
  };
  [waiting, now] = [[], 0];
  vi.spyOn(crypto, "randomUUID").mockImplementation(() => Array.from({ length: 5 }, () => Math.floor(roll() * 2 ** 32).toString(16).padStart(8, "0")).join("-") as ReturnType<typeof crypto.randomUUID>);
  vi.spyOn(Date, "now").mockImplementation(() => 1.8e12 + Math.floor(now));
  vi.spyOn(crypto.subtle, "digest").mockImplementation(async (_, d) => hash(ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(d as ArrayBuffer)));
  vi.spyOn(crypto.subtle, "importKey").mockImplementation((async (_: string, key: Uint8Array) => key) as never);
  vi.spyOn(crypto.subtle, "sign").mockImplementation((async (_: string, key: Uint8Array, d: Uint8Array) => hash(key, d)) as never);
}

/** How likely each step is, added up; what is left over syncs. `shuffle`: few cards, moved all the time, and none deleted. */
const MIX = { usual: { cards: 4, type: 0.4, add: 0.5, del: 0.56, order: 0.62, move: 0.66, name: 0.7 }, shuffle: { cards: 1, type: 0.3, add: 0.31, del: 0, order: 0.34, move: 0.55, name: 0.56 } };

async function play(seed: number, mix: (typeof MIX)["usual"]): Promise<void> {
  sameEachTime(seed);
  const s = testServer(), b = await testUser(s, "Ada"), roll = dice(seed), pick = <T>(list: readonly T[]): T => list[Math.floor(roll() * list.length)]!;
  const net = { bad: false }, batch = s.db.batch;
  s.db.batch = async (list) => { // requests overlap on the server too
    if (net.bad) await pause(roll());
    return batch(list);
  };
  /** What each text was typed over; and the texts that somebody deleted. */
  const over = new Map<string, string>(), deleted = new Set<string>(), cardOf = new Map<string, string>(), hit = new Set<string>(), all = new Set<string>();
  let n = 0;
  const type = (from: string) => {
    const t = `t${++n}`;
    if (from) over.set(t, from);
    return t;
  };
  const computers = await Promise.all(Array.from({ length: COMPUTERS }, async () => {
    const inner = memoryStore();
    const store: typeof inner = { all: async (x) => structuredClone(await inner.all(x)) as never, get: inner.get, has: inner.has, write: async (w) => inner.write({ ...w, put: w.put?.map(([x, r]) => [x, structuredClone(r)]) }) };
    const lib = new Library(store);
    const api = makeApi(async (p, i) => {
      if (net.bad) await pause(roll() * 4);
      if (net.bad && roll() < 0.12) throw new TypeError("lost on the way");
      const r = await b.fetch(p, i);
      if (net.bad) await pause(roll() * 4);
      if (net.bad && roll() < 0.12) throw new TypeError("the answer is lost");
      return r;
    });
    const cloud = new Cloud(lib, api, { came: (w) => lib.receive(w), held: () => {}, fresh: () => lib.load(), applied: () => lib.load(), changed: () => {}, conflicts: () => {}, removed: () => {}, ended: () => {}, versions: () => {}, pictures: () => {}, shrink: async () => null });
    await cloud.start();
    return { lib, cloud };
  }));
  const first = computers[0]!, sets: string[] = [];
  for (const name of ["One", "Two"]) {
    const { id } = await first.lib.addSet(name);
    sets.push(id);
    for (let i = 0; i < mix.cards; i++) all.add((await first.lib.addCard(id, { ...newDoc(), title: chars(type("")) })).id);
    await first.cloud.keep(id);
  }
  for (const c of computers.slice(1)) {
    await c.cloud.sync();
    for (const id of sets) await c.cloud.download(id);
  }

  net.bad = true;
  await Promise.all(computers.map(async ({ lib, cloud }) => {
    const going: Promise<unknown>[] = [];
    for (let i = 0; i < STEPS; i++) {
      const set = pick(sets), cards = lib.cardsOf(set), card = cards.length ? pick(cards) : undefined, what = roll();
      if (what < mix.type && card) {
        const t = type(cardName(card.doc));
        cardOf.set(t, card.id);
        await lib.saveDoc(card.id, { ...card.doc, title: chars(t) });
      }
      else if (what < mix.add) all.add((await lib.addCard(set, { ...newDoc(), title: chars(type("")) })).id);
      else if (what < mix.del && card) {
        deleted.add(cardName(card.doc));
        hit.add(card.id);
        await lib.deleteCards([card.id]);
      } else if (what < mix.order && card) await lib.moveCards([card.id], set, Math.floor(roll() * cards.length));
      else if (what < mix.move && card) await lib.moveCards([card.id], pick(sets));
      else if (what < mix.name) await lib.updateSet(set, { name: `Set ${++n}` });
      else going.push(cloud.sync(roll() < 0.6));
      await pause(roll() * 3);
    }
    await Promise.all(going);
  }));

  net.bad = false;
  for (let i = 0; i < 3; i++) for (const { cloud } of computers) await cloud.sync();
  const state = ({ lib, cloud }: (typeof computers)[number]) => sets.map((id) => ({ state: cloud.stateOf(id), name: lib.set(id)!.name, cards: lib.cardsOf(id).map((c) => `${c.id} ${cardName(c.doc)}`) }));
  const [one, ...others] = computers.map(state);
  expect(one!.map((x) => x.state), `seed ${seed}`).toEqual(["saved", "saved"]);
  for (const o of others) expect(o, `seed ${seed}`).toEqual(one);
  // a card that nobody deleted is still there, or the one that it became when it was in both sets (`twinOf`)
  const there = new Set(sets.flatMap((id) => first.lib.cardsOf(id).map((c) => c.id))), names = (id: string) => [id, ...sets.map((set) => twinOf(id, set))];
  expect([...all].filter((id) => !names(id).some((x) => there.has(x) || hit.has(x))), `cards gone, seed ${seed}`).toEqual([]);
  const kept = new Set<string>(), keep = (t: string | undefined) => {
    for (; t && !kept.has(t); t = over.get(t)) kept.add(t);
  };
  deleted.forEach(keep);
  for (const { lib } of computers) {
    for (const id of sets) for (const c of lib.cardsOf(id)) keep(cardName(c.doc));
    for (const v of await lib.store.all<VersionRecord>("versions")) keep(cardName(v.doc));
  }
  // the versions of a card go with it, also when somebody else's change brings it back, and when it became two cards
  const gone = [...cardOf].filter(([t, id]) => !kept.has(t) && !names(id).some((x) => hit.has(x))).map(([t]) => t);
  expect(gone, `lost, seed ${seed}`).toEqual([]);
}

afterEach(() => void vi.restoreAllMocks());

describe("several computers at once over a bad connection", () => {
  it.each(["usual", "shuffle"] as const)(`agree in the end, and nothing typed is lost (${ROUNDS} rounds, %s)`, async (mix) => {
    for (let i = 1; i <= ROUNDS; i++) await run(play(FROM + i, MIX[mix]));
  }, 600_000);

  // each of these once lost a card or a text; any change to `play` makes other rounds of them
  it.each([101895, 102587, 103593, 201067, 201330, 202558, 202866])("shuffle, seed %i", (seed) => run(play(seed, MIX.shuffle)));
});
