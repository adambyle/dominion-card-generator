// Several computers work on the same sets at once, over a connection that is slow and loses requests and answers. When it is quiet
// again, all have the same, and nothing that was typed is gone: it is on a card, in a version, or was changed or deleted by
// somebody who had seen it. More rounds: STRESS=300 npx vitest run src/cloud/stress.test.ts,
// and FROM=300 for others.

import { describe, expect, it } from "vitest";
import { testServer, testUser } from "../../server/testing";
import { chars, newDoc } from "../editor/model";
import { memoryStore } from "../library/db";
import { cardName, Library, type VersionRecord } from "../library/library";
import { makeApi } from "./api";
import { Cloud, twinOf } from "./sync";

const ROUNDS = Number(process.env.STRESS ?? 24), FROM = Number(process.env.FROM ?? 0), COMPUTERS = 3, STEPS = 40;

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
const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

async function play(seed: number): Promise<void> {
  const s = testServer(), b = await testUser(s, "Ada"), roll = dice(seed), pick = <T>(list: readonly T[]): T => list[Math.floor(roll() * list.length)]!;
  const net = { bad: false };
  /** What each text was typed over; and the texts that somebody deleted. */
  const over = new Map<string, string>(), deleted = new Set<string>(), cardOf = new Map<string, string>(), hit = new Set<string>();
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
    for (let i = 0; i < 4; i++) await first.lib.addCard(id, { ...newDoc(), title: chars(type("")) });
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
      if (what < 0.4 && card) {
        const t = type(cardName(card.doc));
        cardOf.set(t, card.id);
        await lib.saveDoc(card.id, { ...card.doc, title: chars(t) });
      }
      else if (what < 0.5) await lib.addCard(set, { ...newDoc(), title: chars(type("")) });
      else if (what < 0.56 && card) {
        deleted.add(cardName(card.doc));
        hit.add(card.id);
        await lib.deleteCards([card.id]);
      } else if (what < 0.62 && card) await lib.moveCards([card.id], set, Math.floor(roll() * cards.length));
      else if (what < 0.66 && card) await lib.moveCards([card.id], pick(sets));
      else if (what < 0.7) await lib.updateSet(set, { name: `Set ${++n}` });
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
  const kept = new Set<string>(), keep = (t: string | undefined) => {
    for (; t && !kept.has(t); t = over.get(t)) kept.add(t);
  };
  deleted.forEach(keep);
  for (const { lib } of computers) {
    for (const id of sets) for (const c of lib.cardsOf(id)) keep(cardName(c.doc));
    for (const v of await lib.store.all<VersionRecord>("versions")) keep(cardName(v.doc));
  }
  // the versions of a card go with it, also when somebody else's change brings it back, and when it became two cards
  const gone = [...cardOf].filter(([t, id]) => !kept.has(t) && ![id, ...sets.map((set) => twinOf(id, set))].some((x) => hit.has(x))).map(([t]) => t);
  expect(gone, `lost, seed ${seed}`).toEqual([]);
}

describe("several computers at once over a bad connection", () => {
  it(`agree in the end, and nothing typed is lost (${ROUNDS} rounds)`, async () => {
    // not all at once: they would only wait for each other
    for (let i = 0; i < ROUNDS; i += 8) await Promise.all(Array.from({ length: Math.min(8, ROUNDS - i) }, (_, k) => play(FROM + i + k + 1)));
  }, 120_000);
});
