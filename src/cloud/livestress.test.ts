// As stress.test.ts, with sets that are edited live: Ada and Bob, each with two computers, change, move and delete cards of two sets
// that both edit and of an ordinary cloud set that each has alone. The connections are slow, lose requests and answers, break off,
// or go silent; windows are closed in the middle of it, and the rooms are stopped. When it is quiet again, all have the same, and
// nothing that was written is gone. Every text is a paragraph of its own, as one that others type in is held or typed over (live.md).
// More rounds: STRESS=300 npx vitest run src/cloud/livestress.test.ts, and FROM=300 for others.

import { afterEach, describe, expect, it, vi } from "vitest";
import { testServer, testUser, type TestSocket } from "../../server/testing";
import { chars, newDoc, newElement, plain, type EditorDoc } from "../editor/model";
import { memoryStore, type Store } from "../library/db";
import { Library, type CardRecord, type TrashRecord, type VersionRecord } from "../library/library";
import { CloudError, makeApi } from "./api";
import type { LiveSocket, LiveTools } from "./live";
import { clock, dice, pause, run, sameEachTime, simulateTimers } from "./simulated";
import { Cloud } from "./sync";

const ROUNDS = Number(process.env.STRESS ?? 10), FROM = Number(process.env.FROM ?? 0), STEPS = 40;

/** How likely each step is, added up; what is left over syncs. `shuffle`: few cards, moved all the time, and none deleted.
 *  `turns`: as that, and Ada's own set is edited live at times. */
const MIX = {
  usual: { cards: 3, write: 0.4, title: 0.45, add: 0.52, del: 0.57, order: 0.62, move: 0.72, name: 0.75, cut: 0.82, close: 0.85, stop: 0.87, turn: 0 },
  shuffle: { cards: 1, write: 0.25, title: 0.28, add: 0.29, del: 0, order: 0.32, move: 0.62, name: 0.63, cut: 0.75, close: 0.79, stop: 0.82, turn: 0 },
  turns: { cards: 1, write: 0.25, title: 0.28, add: 0.29, del: 0, order: 0.32, move: 0.62, name: 0.63, cut: 0.7, close: 0.73, stop: 0.75, turn: 0.82 },
};
type Mix = (typeof MIX)["usual"];

const quietly = (go: () => void) => { // the server closed it a moment ago
  try {
    go();
  } catch {}
};
async function play(seed: number, mix: Mix): Promise<void> {
  sameEachTime(seed);
  simulateTimers(seed);
  const errors: unknown[] = [];
  vi.spyOn(console, "error").mockImplementation((e: unknown) => void (e instanceof CloudError || (e as Error).message === "the room was stopped" || errors.push(e)));
  const s = testServer(), rooms = s.live(), roll = dice(seed), pick = <T>(list: readonly T[]): T => list[Math.floor(roll() * list.length)]!;
  Object.defineProperty(s, "now", { get: clock });
  const net = { bad: false }, batch = s.db.batch, slow = (most: number) => (net.bad ? pause(roll() * most) : Promise.resolve());
  s.db.batch = async (list) => { // requests overlap on the server too
    await slow(50);
    return batch(list);
  };
  let over = false;
  void (async () => {
    for (; !over; await pause(200)) for (const o of rooms.rooms.values()) if (o.alarm !== null && o.alarm <= clock()) await o.ring();
  })();

  const users = { ada: await testUser(s, "Ada", "1.1.1.1"), bob: await testUser(s, "Bob", "2.2.2.2") };
  /** The card that each text was written on, by the first text of the card; and the cards that somebody deleted. */
  const cardOf = new Map<string, string>(), deleted = new Set<string>();
  let n = 0;
  const textsOf = (d: EditorDoc) => d.elements.map((e) => plain(e.nodes));
  const paragraph = (card?: string) => {
    const t = `t${++n}`;
    cardOf.set(t, card ?? t);
    return { ...newElement("para", chars(t)), id: n };
  };
  const newCard = (): EditorDoc => ({ ...newDoc(), elements: [paragraph()] });

  const computer = async (user: keyof typeof users) => {
    const b = users[user], data = memoryStore(), sockets = new Set<(silent: boolean) => void>();
    let close = () => {};
    const open = async () => {
      // what runs in a window that is closed never goes on
      let closed = false;
      const still = <T>(p: () => Promise<T>): Promise<T> => (closed ? new Promise(() => {}) : p().then((x) => (closed ? new Promise<T>(() => {}) : x)));
      const store: Store = {
        all: (x) => still(async () => structuredClone(await data.all(x)) as never), get: (x, id) => still(async () => structuredClone(await data.get(x, id)) as never), has: (x, id) => still(() => data.has(x, id)),
        write: (w) => still(() => data.write({ ...w, put: w.put?.map(([x, r]) => [x, structuredClone(r)]) })),
      };
      let cloud: Cloud | undefined;
      const lib = new Library(store, () => cloud?.noticed());
      await lib.load();
      const tools: LiveTools = {
        hold: (_, signal, f) => (signal.aborted ? Promise.resolve() : f()),
        connect: (path) => {
          let inner: TestSocket | null = null, state = "open" as "open" | "silent" | "closed";
          const line = () => { // in order, however long each takes
            let last = 0;
            return (go: () => void) => {
              last = Math.max(last, clock() + (net.bad ? roll() * 200 : 1));
              setTimeout(() => state === "open" && !closed && go(), last - clock());
            };
          };
          const up = line(), down = line();
          const ends = () => {
            sockets.delete(cut);
            state = "closed";
          };
          const o: LiveSocket = { onopen: null, onmessage: null, onclose: null, send: (d) => {
            if (state === "closed") throw new Error("closed");
            up(() => quietly(() => inner!.send(d)));
          }, close: () => {
            ends();
            inner?.close();
          } };
          const cut = (silent: boolean) => {
            if (silent) return void (state = "silent"); // the server doesn't notice, nor does the browser for a while
            ends();
            inner?.close();
            setTimeout(() => !closed && o.onclose?.({ code: 1006 }), roll() * 500);
          };
          sockets.add(cut);
          void (async () => {
            await slow(200);
            if (closed) return;
            const r = await b.fetch(`/api/${path}`, { headers: { upgrade: "websocket" } });
            if (r.status !== 101) throw new Error(String(r.status));
            inner = (r as unknown as { webSocket: TestSocket }).webSocket;
            if (state === "closed" || closed) return inner.close();
            inner.onmessage = (e) => down(() => o.onmessage?.(e));
            inner.onclose = (e) => down(() => {
              ends();
              o.onclose?.(e);
            });
            down(() => o.onopen?.());
          })().catch(() => {
            ends();
            if (!closed) o.onclose?.({ code: 1006 });
          });
          return o;
        },
      };
      const api = makeApi((p, i) => still(async () => {
        await slow(400);
        if (net.bad && roll() < 0.1) throw new TypeError("lost on the way");
        if (closed) return new Promise(() => {});
        const r = await b.fetch(p, i);
        await slow(400);
        if (net.bad && roll() < 0.1) throw new TypeError("the answer is lost");
        return r;
      }));
      let last: Promise<unknown> = Promise.resolve();
      const lock = <T>(f: () => Promise<T>): Promise<T> => {
        const p = last.then(f);
        last = p.catch(() => {});
        return p;
      };
      cloud = new Cloud(lib, api, { came: (w) => lib.receive(w), held: () => {}, fresh: () => lib.load(), applied: () => lib.load(), changed: () => {}, conflicts: () => {}, removed: () => {}, ended: () => {}, versions: () => {}, pictures: () => {}, shrink: async () => null }, lock, tools);
      const mine = cloud;
      close = () => {
        closed = true;
        for (const cut of [...sockets]) cut(false);
        (mine as unknown as { forget(): void }).forget();
      };
      return { lib, cloud };
    };
    const c = { user, data, sets: [] as string[], cut: (silent: boolean) => [...sockets].forEach((f) => f(silent)), ...(await open()), reopen: async () => {
      close();
      Object.assign(c, await open());
      void c.cloud.start();
    } };
    await c.cloud.start();
    return c;
  };
  const ada = await computer("ada"), bob = await computer("bob"), ada2 = await computer("ada"), bob2 = await computer("bob"), all = [ada, bob, ada2, bob2];

  const both: string[] = [];
  for (const [c, name] of [[ada, "One"], [ada, "Two"], [ada, "Ada's"], [bob, "Bob's"]] as const) {
    const { id } = await c.lib.addSet(name);
    for (let i = 0; i < mix.cards; i++) await c.lib.addCard(id, newCard());
    await c.cloud.keep(id);
    if (!name.includes("'")) {
      await users.ada.call("POST", `sets/${id}/people`, { who: "bob", edit: true });
      both.push(id);
    }
    for (const x of all) if (both.includes(id) || x.user === c.user) x.sets.push(id);
  }
  const own = ada.sets.at(-1)!;
  for (const c of all) {
    await c.cloud.sync();
    for (const e of c.cloud.elsewhere) await c.cloud.download(e.via ?? e.id);
  }
  const state = (c: typeof ada, id: string) => ({ name: c.lib.set(id)?.name, cards: c.lib.cardsOf(id).map((x) => `${x.id} ${plain(x.doc.title)}: ${textsOf(x.doc).join(" ")}`) });
  const inDatabase = (id: string) => (s.db.sql.prepare("SELECT id FROM cards WHERE set_id = ? AND doc IS NOT NULL ORDER BY id").all(id) as { id: string }[]).map((r) => r.id);
  /** What isn't even yet. */
  const uneven = () => all.flatMap((c) => c.sets.flatMap((id) => {
    const first = all.find((x) => x.sets.includes(id))!, a = state(first, id), b = state(c, id), out = [];
    if (c.cloud.stateOf(id) !== "saved") out.push(`${c.cloud.stateOf(id)} on ${all.indexOf(c)}: ${b.name}, ${c.cloud.problem?.message}`);
    if (JSON.stringify(a) !== JSON.stringify(b)) out.push({ on: all.indexOf(c), a, b });
    if (JSON.stringify(inDatabase(id)) !== JSON.stringify(c.lib.cardsOf(id).map((x) => x.id).sort())) out.push({ database: inDatabase(id), on: all.indexOf(c), b });
    return out;
  }));
  const quiet = async () => {
    for (let i = 0; i < 12; i++) {
      for (const c of all) await c.cloud.sync();
      await pause(10_000);
      if (!uneven().length) return;
    }
    expect(uneven(), `seed ${seed}`).toEqual([]);
  };
  await quiet();

  net.bad = true;
  await Promise.all(all.map(async (c) => {
    for (let i = 0; i < STEPS; i++) {
      const { lib, cloud } = c, set = pick(c.sets), cards = lib.cardsOf(set), card = cards.length ? pick(cards) : undefined, what = roll();
      const born = card && cardOf.get(textsOf(card.doc)[0]!)!, save = (more: Partial<EditorDoc>) => lib.saveDoc(card!.id, { ...card!.doc, ...more });
      if (what < mix.write && card) await save({ elements: [...card.doc.elements, paragraph(born)] });
      else if (what < mix.title && card) await save({ title: chars(`T${++n}`) });
      else if (what < mix.add) await lib.addCard(set, newCard());
      else if (what < mix.del && card) {
        deleted.add(born!);
        await lib.deleteCards([card.id]);
      } else if (what < mix.order && card) await lib.moveCards([card.id], set, Math.floor(roll() * cards.length));
      else if (what < mix.move && card) await lib.moveCards([card.id], pick(c.sets));
      else if (what < mix.name) await lib.updateSet(set, { name: `Set ${++n}` });
      else if (what < mix.cut) c.cut(roll() < 0.3);
      else if (what < mix.close) await c.reopen();
      else if (what < mix.stop) rooms.restart();
      else if (what < mix.turn) void users.ada.call(roll() < 0.5 ? "POST" : "DELETE", `sets/${own}/agents`);
      else void cloud.sync(roll() < 0.6);
      await pause(roll() < 0.15 ? roll() * 8000 : roll() * 300);
    }
  }));

  net.bad = false;
  await quiet();
  over = true;
  expect(errors, `seed ${seed}`).toEqual([]);
  const live = new Set<string>(), kept = new Set<string>();
  for (const { lib, data, sets } of all) {
    for (const id of sets) for (const c of lib.cardsOf(id)) for (const t of textsOf(c.doc)) live.add(t);
    for (const v of await data.all<VersionRecord>("versions")) textsOf(v.doc).forEach((t) => kept.add(t));
    for (const t of await data.all<TrashRecord>("trash")) for (const x of [...t.bundle.cards, ...t.bundle.versions] as Pick<CardRecord, "doc">[]) textsOf(x.doc).forEach((y) => kept.add(y));
  }
  const cards = [...new Set(cardOf.values())].filter((x) => !deleted.has(x));
  expect(cards.filter((x) => !live.has(x)), `cards gone, seed ${seed}`).toEqual([]);
  expect([...cardOf].filter(([t, card]) => !deleted.has(card) && !live.has(t) && !kept.has(t)).map(([t]) => t), `lost, seed ${seed}`).toEqual([]);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("several people and computers at once, in sets that are edited live and others", () => {
  it.each(["usual", "shuffle", "turns"] as const)(`agree in the end, and nothing written is lost (${ROUNDS} rounds, %s)`, async (mix) => {
    const failed: string[] = [];
    for (let i = 1; i <= ROUNDS; i++) {
      await run(play(FROM + i, MIX[mix])).catch((e: Error) => {
        if (!process.env.ALL) throw e;
        failed.push(e.message.slice(0, 1500));
      });
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
    expect(failed).toEqual([]);
  }, 600_000);

  // cards disappeared for all, texts were lost, or the computers never agreed (92 and 3099: only without one of the rules against that)
  it.each([
    ["usual", 21], ["usual", 1016], ["shuffle", 71], ["shuffle", 92], ["shuffle", 94], ["shuffle", 1003], ["shuffle", 1072], ["shuffle", 3099], ["shuffle", 5037],
    ["turns", 4], ["turns", 5], ["turns", 70], ["turns", 96], ["turns", 1084], ["turns", 3008],
  ] as const)("also in what once went wrong (%s %i)", (mix, seed) => run(play(seed, MIX[mix])), 60_000);
});
