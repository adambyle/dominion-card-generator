import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testAgent, testServer, testUser, type TestServer, type TestSocket } from "../../server/testing";
import { chars, newDoc, newElement, plain, type EditorDoc } from "../editor/model";
import { memoryStore, type Store } from "../library/db";
import { cardName, Library } from "../library/library";
import { makeApi } from "./api";
import type { LiveChannel, LiveSocket, LiveTools } from "./live";
import { cleanPlace } from "./ops";
import { Cloud } from "./sync";

// Sets that are edited live: two users, each with a computer, and the room between them.

const para = (id: number, text: string) => ({ ...newElement("para", chars(text)), id });
const doc = (title: string, more: Partial<EditorDoc> = {}): EditorDoc => ({ ...newDoc(), title: chars(title), elements: [para(1, "one"), para(2, "two")], ...more });
const png = (n: number) => new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, n])], { type: "image/png" });
type Browser = Awaited<ReturnType<typeof testUser>>;
/** `down`: computers without a connection; `deaf`: those that get no messages from rooms, though theirs arrive. */
let s: TestServer, rooms: ReturnType<TestServer["live"]>, down: Set<string>, deaf: Set<string>, stop: (() => void)[];

/** The store gives copies, as IndexedDB does. */
const storeOf = (): Store => {
  const inner = memoryStore();
  return { ...inner, all: async (n) => structuredClone(await inner.all(n)) as never, get: async (n, id) => (n === "blobs" ? inner.get(n, id) : structuredClone(await inner.get(n, id))) as never, write: async (w) => inner.write({ ...w, put: w.put?.map(([n, r]) => [n, n === "blobs" ? r : structuredClone(r)]) }) };
};

/** What the tabs of one browser share. */
const tabs = () => ({ held: new Map<string, Promise<unknown>>(), channels: new Set<LiveChannel & { name: string }>() });

async function computer(b: Browser, name: string, store = storeOf(), { held, channels } = tabs()) {
  let cloud: Cloud;
  const lib = new Library(store, () => cloud.noticed()), told = { ended: [] as string[], held: [] as string[], conflicts: 0, removed: [] as string[] };
  await lib.load();
  const tools: LiveTools = {
    channel: (key) => {
      const o: LiveChannel & { name: string } = { name: key, onmessage: null, close: () => void channels.delete(o), postMessage: (v) => {
        const data = structuredClone(v);
        for (const c of channels) if (c !== o && c.name === key) setTimeout(() => c.onmessage?.({ data }));
      } };
      channels.add(o);
      return o;
    },
    hold: (key, signal, f) => {
      const p = (held.get(key) ?? Promise.resolve()).then(() => (signal.aborted ? undefined : f()));
      held.set(key, p);
      return p;
    },
    connect: (path) => {
      let inner: TestSocket | null = null, closed = false;
      const o: LiveSocket = { onopen: null, onmessage: null, onclose: null, send: (d) => inner!.send(d), close: () => {
        closed = true;
        inner?.close();
      } };
      void (down.has(name) ? Promise.reject(new Error("no network")) : b.fetch(`/api/${path}`, { headers: { upgrade: "websocket" } })).then((r) => {
        if (r.status !== 101) throw new Error(String(r.status));
        inner = (r as unknown as { webSocket: TestSocket }).webSocket;
        if (closed) return inner.close();
        inner.onmessage = (e) => void (deaf.has(name) || o.onmessage?.(e));
        inner.onclose = (e) => o.onclose?.(e);
        o.onopen?.();
      }).catch(() => o.onclose?.({ code: 1006 }));
      return o;
    },
  };
  let last: Promise<unknown> = Promise.resolve();
  const lock = <T>(f: () => Promise<T>): Promise<T> => {
    const p = last.then(f);
    last = p.catch(() => {});
    return p;
  };
  cloud = new Cloud(lib, makeApi((p, i) => (down.has(name) ? Promise.reject(new TypeError("no network")) : b.fetch(p, i))), {
    fresh: async () => {}, applied: async () => {}, came: (w) => lib.receive(w), held: (w) => told.held.push(w), changed: () => {}, conflicts: () => told.conflicts++, removed: (n) => told.removed.push(n), versions: () => {}, pictures: () => {}, shrink: async () => null,
    ended: (n, by, copy) => told.ended.push(`${n} by ${by}${copy ? `, kept as ${copy.name}` : ""}`),
  }, lock, tools);
  // without copies in the hooks, the library is read again after what the cloud writes past it
  Object.assign((cloud as unknown as { hooks: object }).hooks, { applied: () => lib.load() });
  await cloud.start();
  const quit = () => (cloud as unknown as { forget(): void }).forget();
  stop.push(quit);
  const find = (id: string, title: string) => lib.cardsOf(id).find((c) => cardName(c.doc) === title)!;
  const change = (id: string, f: (d: EditorDoc) => void) => {
    const d = structuredClone(lib.card(id)!.doc);
    f(d);
    return lib.saveDoc(id, d);
  };
  return { lib, cloud, told, store, quit, change, find, names: (id: string) => lib.cardsOf(id).map((c) => cardName(c.doc)).join(" "), text: (id: string) => lib.card(id)!.doc.elements.map((e) => plain(e.nodes)).join(" ") };
}
type Computer = Awaited<ReturnType<typeof computer>>;

const until = (f: () => boolean) => vi.waitFor(() => {
  if (!f()) throw new Error("not yet");
}, { timeout: 5000, interval: 5 });
/** Until everybody has everything. */
const calm = (id: string, ...all: Computer[]) => until(() => all.every((c) => c.cloud.stateOf(id) === "saved") && new Set(all.map((c) => state(c, id))).size === 1);
const sorted = (v: unknown): unknown => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sorted(x)])) : v);
const state = (c: Computer, id: string): string => {
  const { created: _, modified: __, ...set } = c.lib.set(id)!;
  return JSON.stringify(sorted([set, c.lib.cardsOf(id).map((x) => [x.id, x.doc, x.link, x.reverse])]));
};

/** Ada's set with the cards A, B and C, which Bob has open too. */
async function start() {
  const a = await testUser(s, "Ada", "1.1.1.1"), b = await testUser(s, "Bob", "2.2.2.2"), ada = await computer(a, "ada"), bob = await computer(b, "bob");
  const { id } = await ada.lib.addSet("Court");
  for (const t of ["A", "B", "C"]) await ada.lib.addCard(id, doc(t));
  await ada.cloud.keep(id);
  const via = (await a.call<{ people: { id: string }[] }>("POST", `sets/${id}/people`, { who: "bob", edit: true })).people[0]!.id;
  await ada.cloud.look();
  await bob.cloud.sync();
  await bob.cloud.download(via);
  await calm(id, ada, bob);
  await until(() => rooms.rooms.size === 1 && [...rooms.rooms.values()][0]!.sockets.size === 2);
  return { a, b, ada, bob, id, via, card: (t: string) => ada.find(id, t).id };
}
const inDatabase = (id: string) => (s.db.sql.prepare("SELECT doc FROM cards WHERE set_id = ? AND doc IS NOT NULL").all(id) as { doc: string }[]).map((r) => cardName((JSON.parse(r.doc) as { doc: EditorDoc }).doc)).sort().join(" ");

beforeEach(() => {
  s = testServer();
  rooms = s.live();
  down = new Set();
  deaf = new Set();
  stop = [];
});
afterEach(() => stop.forEach((f) => f()));

describe("who is there", () => {
  const seen = (c: Computer, id: string) => c.cloud.peopleIn(id).map((p) => [p.name, p.at]);

  it("tells the others who has the set open, and where the caret is", async () => {
    const { ada, bob, id, card } = await start();
    expect([seen(ada, id), seen(bob, id)]).toEqual([[], []]); // connected, but the set isn't open
    ada.cloud.here(id, { card: card("A"), part: 1, caret: { i: 3 }, anchor: 1 }, true);
    bob.cloud.here(id, {}, true);
    await until(() => seen(ada, id).length === 1 && seen(bob, id).length === 1);
    expect(seen(bob, id)).toEqual([["Ada", { card: card("A"), part: 1, caret: { i: 3 }, anchor: 1 }]]);
    expect(seen(ada, id)).toEqual([["Bob", {}]]);
    expect(ada.cloud.peopleIn(id)[0]!.color).not.toBe(bob.cloud.peopleIn(id)[0]!.color);
    ada.cloud.here(id, { card: card("B"), part: "art" }, true);
    await until(() => seen(bob, id)[0]?.[1] !== undefined && (seen(bob, id)[0]![1] as { part?: unknown }).part === "art");
    ada.cloud.here("another set", {}, true);
    await until(() => !seen(bob, id).length);
    // it is no change of the set
    expect([ada.cloud.stateOf(id), bob.cloud.stateOf(id)]).toEqual(["saved", "saved"]);
  });

  it("forgets who leaves, loses the connection or the right to edit, and finds who comes back", async () => {
    const { a, ada, bob, id, via, card } = await start();
    ada.cloud.here(id, { card: card("A") }, true);
    bob.cloud.here(id, { card: card("B") }, true);
    await until(() => seen(ada, id).length === 1 && seen(bob, id).length === 1);
    const room = [...rooms.rooms.values()][0]!, color = ada.cloud.peopleIn(id)[0]!.color;
    for (const ws of [...room.sockets]) ws.close(1006);
    await until(() => !seen(ada, id).length && !seen(bob, id).length);
    await until(() => seen(ada, id).length === 1 && seen(bob, id).length === 1);
    expect(seen(ada, id)).toEqual([["Bob", { card: card("B") }]]);
    expect(typeof color).toBe("number");
    await a.call("DELETE", `people/${via}`);
    await until(() => !seen(ada, id).length);
  });

  it("gives one color to a user with two computers", async () => {
    const { b, ada, bob, id, card, via } = await start(), other = await computer(b, "bob2");
    await other.cloud.download(via);
    ada.cloud.here(id, {}, true);
    bob.cloud.here(id, { card: card("A") }, true);
    other.cloud.here(id, { card: card("B") }, true);
    await until(() => seen(ada, id).length === 2 && seen(bob, id).length === 2);
    const [x, y] = ada.cloud.peopleIn(id);
    expect([x!.name, x!.color, x!.client === y!.client]).toEqual([y!.name, y!.color, false]);
  });

  it("follows the user from tab to tab, and tells every tab", async () => {
    const { a, bob, ada: _, id, card } = await start();
    _.quit();
    const store = storeOf(), both = tabs(), one = await computer(a, "ada", store, both);
    await one.cloud.download(id);
    await until(() => one.cloud.stateOf(id) === "saved");
    one.cloud.here(id, { card: card("A") }, true);
    bob.cloud.here(id, { card: card("C") }, true);
    await until(() => seen(bob, id).length === 1 && seen(one, id).length === 1);
    const two = await computer(a, "ada", store, both); // only the first is connected
    await until(() => seen(two, id).length === 1);
    two.cloud.here(id, { card: card("B") }, true);
    await until(() => (seen(bob, id)[0]![1] as { card?: string }).card === card("B"));
    one.cloud.here(id, { card: card("C") }, false); // moved, but the user isn't there
    await new Promise((ok) => setTimeout(ok, 250));
    expect(seen(bob, id)).toEqual([["Ada", { card: card("B") }]]);
    await bob.change(card("A"), (d) => (d.elements[0]!.nodes = chars("bob types")));
    await until(() => two.cloud.typist(card("A"), 1) === "Bob");
  });

  it("takes only what a place can be", () => {
    expect([null, "x", {}, { card: 5 }, { card: "c", part: { a: 1 } }, { card: "c", part: "x".repeat(21) }, { card: "c", part: 2, caret: { i: -1 }, anchor: 2 }, { card: "c", part: "title", caret: { i: 2, inner: 1, x: 1 }, anchor: 0.5, more: "…" }].map(cleanPlace))
      .toEqual([null, null, {}, {}, { card: "c" }, { card: "c" }, { card: "c", part: 2 }, { card: "c", part: "title", caret: { i: 2, inner: 1 } }]);
  });
});

describe("a set that is edited live", () => {
  it("brings every kind of change to the others, and to the database soon after", async () => {
    const { ada, bob, id, card } = await start();
    await bob.change(card("A"), (d) => (d.title = chars("Alpha")));
    await until(() => ada.names(id) === "Alpha B C");
    await ada.lib.addCard(id, doc("D"));
    await ada.lib.updateSet(id, { name: "High Court", counts: { standard: 12 }, colors: [{ id: "k1", name: "Red", look: { texture: "action", banner: "#ff0000" } }] });
    await ada.lib.moveCards([card("C")], id, 0);
    await calm(id, ada, bob);
    expect([bob.names(id), bob.lib.set(id)!.name, bob.lib.set(id)!.counts, bob.lib.set(id)!.colors?.length]).toEqual(["C Alpha B D", "High Court", { standard: 12 }, 1]);
    expect(inDatabase(id)).toBe("A B C");
    await rooms.ring();
    expect(inDatabase(id)).toBe("Alpha B C D");
    const row = s.db.sql.prepare("SELECT s.bytes, s.count, LENGTH(s.doc) + (SELECT SUM(bytes) FROM cards WHERE set_id = s.id) AS sum, (SELECT COUNT(DISTINCT seq) FROM cards WHERE set_id = s.id) AS seqs FROM sets s WHERE id = ?").get(id);
    expect(row).toMatchObject({ count: 4, seqs: 4, bytes: row!.sum });
  });

  it("keeps what both do to one card at once, and the last word for the same thing", async () => {
    const { ada, bob, id, card } = await start();
    await Promise.all([ada.change(card("A"), (d) => (d.elements[0]!.nodes = chars("ada"))), bob.change(card("A"), (d) => {
      d.elements[1]!.nodes = chars("bob");
      d.elements.push(para(3, "three"));
    }), ada.change(card("B"), (d) => (d.icon = "x")), bob.change(card("B"), (d) => (d.icon = "y"))]);
    await calm(id, ada, bob);
    expect(ada.text(card("A"))).toBe("ada bob three");
    expect(["x", "y"]).toContain(ada.lib.card(card("B"))!.doc.icon);
    expect([ada.told.conflicts, bob.told.conflicts]).toEqual([0, 0]);
  });

  it("holds a line for whoever types in it first", async () => {
    const { ada, bob, id, card } = await start();
    await ada.change(card("A"), (d) => (d.elements[0]!.nodes = chars("ada types")));
    await until(() => bob.text(card("A")) === "ada types two");
    expect([bob.cloud.typist(card("A"), 1), bob.cloud.typist(card("A"), 2), ada.cloud.typist(card("A"), 1)]).toEqual(["Ada", null, null]);
    // as if both had begun at the same moment
    await bob.change(card("A"), (d) => {
      d.elements[0]!.nodes = chars("bob types");
      d.elements[1]!.nodes = chars("deux");
    });
    await calm(id, ada, bob);
    expect([ada.text(card("A")), bob.told.held]).toEqual(["ada types deux", ["Ada"]]);
  });

  it("takes back what is typed in a held line, also right after connecting, without calling it another computer's", async () => {
    const { b, ada, bob, id, card } = await start();
    bob.quit();
    const again = await computer(b, "bob", bob.store);
    await until(() => again.cloud.isLive(id));
    await calm(id, ada, again);
    await ada.change(card("A"), (d) => (d.elements[0]!.nodes = chars("ada types")));
    await until(() => again.text(card("A")) === "ada types two");
    await again.change(card("A"), (d) => (d.elements[0]!.nodes = chars("bob types")));
    await until(() => again.told.held.length === 1);
    await calm(id, ada, again);
    expect([again.text(card("A")), again.told.held, again.told.conflicts]).toEqual(["ada types two", ["Ada"], 0]);
  });

  it("has the rules of the set, where one types at a time, and nothing written offline is lost", async () => {
    const { ada, bob, id } = await start(), rules = (c: typeof ada) => c.lib.set(id)!.rules;
    await ada.lib.updateSet(id, { rules: "Dreams\n- One" });
    await until(() => rules(bob) === "Dreams\n- One");
    expect([bob.cloud.rulesTypist(id), ada.cloud.rulesTypist(id)]).toEqual(["Ada", null]);
    // as if both had begun at the same moment
    await bob.lib.updateSet(id, { rules: "Bob's" });
    await until(() => bob.told.held.length === 1);
    await calm(id, ada, bob);
    expect([rules(ada), rules(bob), bob.told.held]).toEqual(["Dreams\n- One", "Dreams\n- One", ["Ada"]]);
    s.now += 5000;
    // both, while bob has no connection
    down.add("bob");
    rooms.cut();
    await until(() => !bob.cloud.isLive(id) || !!bob.cloud.problem);
    await bob.lib.updateSet(id, { rules: "Dreams\n- One\n- From Bob" });
    await until(() => ada.cloud.isLive(id));
    await ada.lib.updateSet(id, { rules: "Dreams\n- One\n- From Ada" });
    await calm(id, ada);
    down.delete("bob");
    await bob.cloud.sync();
    await until(() => bob.cloud.isLive(id) && !!rules(bob)?.includes("Ada"));
    s.now += 5000; // Ada has stopped
    await vi.waitFor(() => expect([rules(ada), rules(bob)].map((r) => r!.split("\n").sort())).toEqual(Array(2).fill(["- From Ada", "- From Bob", "- One", "Dreams"])), 12000);
    // and can be emptied
    await vi.waitFor(() => expect(ada.cloud.rulesTypist(id)).toBeNull(), 6000);
    s.now += 5000;
    await ada.lib.updateSet(id, { rules: undefined });
    await until(() => rules(bob) === undefined);
  }, 30000);

  it("says that nothing is saved while the room can't be reached, though the rest of the server answers", async () => {
    const { bob, id, card } = await start();
    const { ROOMS } = s.env;
    s.env.ROOMS = { ...ROOMS!, get: () => ({ fetch: () => Promise.reject(new Error("no room")) }) } as typeof ROOMS;
    rooms.cut();
    await bob.change(card("A"), (d) => (d.title = chars("Alpha")));
    await vi.waitFor(() => expect(bob.cloud.problem?.code).toBe("offline"), 8000);
    await bob.cloud.sync();
    expect([bob.cloud.stateOf(id), bob.cloud.problem?.code]).toEqual(["waiting", "offline"]);
    s.env.ROOMS = ROOMS;
    await bob.cloud.sync();
    await vi.waitFor(() => expect([bob.cloud.stateOf(id), bob.cloud.problem]).toEqual(["saved", null]), 8000);
  });

  it("goes on without a connection, and evens out when it is back", async () => {
    const { ada, bob, id, card } = await start();
    down.add("bob");
    rooms.cut();
    await bob.change(card("A"), (d) => (d.elements[0]!.nodes = chars("bob")));
    await bob.lib.addCard(id, doc("Bobs"));
    await ada.change(card("A"), (d) => (d.title = chars("Alpha")));
    await ada.lib.moveCards([card("C")], id, 0);
    await ada.lib.updateSet(id, { name: "New" });
    await bob.lib.updateSet(id, { counts: { victory: 8 } });
    await until(() => ada.cloud.stateOf(id) === "saved");
    expect([bob.cloud.stateOf(id), bob.names(id)]).toEqual(["waiting", "A B C Bobs"]);
    down.clear();
    await bob.cloud.sync();
    await calm(id, ada, bob);
    expect([ada.names(id), ada.text(card("Alpha")), ada.lib.set(id)]).toMatchObject(["C Bobs Alpha B", "bob two", { name: "New", counts: { victory: 8 } }]);
    expect(bob.told.conflicts).toBe(0);
  });

  it("goes on where it was after the window was closed without a connection", async () => {
    const { b, ada, bob, id, card } = await start();
    down.add("bob");
    rooms.cut();
    await bob.change(card("A"), (d) => (d.elements[0]!.nodes = chars("bob")));
    await until(() => bob.cloud.stateOf(id) === "waiting");
    bob.quit();
    await ada.change(card("A"), (d) => (d.title = chars("Alpha")));
    await until(() => ada.cloud.stateOf(id) === "saved");
    down.clear();
    const again = await computer(b, "bob", bob.store);
    await calm(id, ada, again);
    expect([ada.names(id), ada.text(card("Alpha")), again.lib.cardsOf(id).length]).toEqual(["Alpha B C", "bob two", 3]);
  });

  it("loses nothing when the room is stopped, or the database doesn't answer", async () => {
    const { ada, bob, id, card } = await start();
    await ada.change(card("A"), (d) => (d.title = chars("Alpha")));
    await calm(id, ada, bob);
    rooms.restart();
    await bob.change(card("B"), (d) => (d.title = chars("Beta")));
    await calm(id, ada, bob);
    const batch = s.db.batch;
    let lost = 0;
    s.db.batch = async (list) => { // it is written, but the answer is lost
      const r = await batch(list);
      if (lost++ < 1) throw new Error("no answer");
      return r;
    };
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    await rooms.ring();
    s.db.batch = batch;
    await ada.change(card("C"), (d) => (d.title = chars("Gamma")));
    await calm(id, ada, bob);
    await rooms.ring();
    expect(inDatabase(id)).toBe("Alpha Beta Gamma");
    const row = s.db.sql.prepare("SELECT s.bytes, s.count, LENGTH(s.doc) + (SELECT SUM(bytes) FROM cards WHERE set_id = s.id) AS sum FROM sets s WHERE id = ?").get(id);
    expect(row).toMatchObject({ count: 3, bytes: row!.sum });
  });

  it("empties the room when all have left, and begins from the database again", async () => {
    const { a, b, ada, bob, id, card } = await start();
    await ada.change(card("A"), (d) => (d.title = chars("Alpha")));
    await calm(id, ada, bob);
    ada.quit();
    bob.quit();
    await until(() => [...rooms.rooms.values()][0]!.sockets.size === 0);
    await rooms.ring();
    await rooms.ring();
    expect([...rooms.rooms.values()][0]!.storage.prepare("SELECT COUNT(*) AS n FROM sqlite_master").get()).toEqual({ n: 0 });
    const [ada2, bob2] = [await computer(a, "ada", ada.store), await computer(b, "bob", bob.store)];
    await bob2.change(card("B"), (d) => (d.title = chars("Beta")));
    await calm(id, ada2, bob2);
    expect(ada2.names(id)).toBe("Alpha Beta C");
  });

  it("puts a card that somebody else deletes among the owner's deleted ones, with the last change in it", async () => {
    const { ada, bob, id, card } = await start();
    await ada.change(card("B"), (d) => (d.title = chars("Beta")));
    await calm(id, ada, bob);
    await bob.lib.deleteCards([card("Beta")]);
    await until(() => ada.names(id) === "A C");
    expect((await ada.lib.trash()).map((t) => [t.by, cardName(t.bundle.cards[0]!.doc)])).toEqual([["Bob", "Beta"]]);
    await calm(id, ada, bob);
  });

  it("sends pictures after the card, both ways", async () => {
    const { ada, bob, id, card } = await start();
    const art = await bob.lib.addArt(png(1));
    await bob.change(card("A"), (d) => (d.art = { id: art }));
    await until(() => ada.lib.card(card("A"))!.doc.art?.id === art);
    await vi.waitFor(async () => expect(await ada.lib.hasArt(art)).toBe(true), { timeout: 5000 });
    await calm(id, ada, bob);
  });

  it("moves cards to another set of the cloud and back", async () => {
    const { ada, bob, id, card } = await start();
    const other = await ada.lib.addSet("Other"), a = card("A");
    await ada.cloud.keep(other.id);
    await ada.lib.moveCards([a], other.id);
    await until(() => bob.names(id) === "B C");
    await ada.cloud.sync(false);
    expect(inDatabase(other.id)).toBe("A");
    await ada.lib.moveCards([a], id);
    await ada.cloud.sync(false);
    await calm(id, ada, bob);
    expect([bob.names(id), inDatabase(other.id), ada.names(other.id)]).toEqual(["B C A", "", ""]);
  });

  describe("loses no card and no text", () => {
    /** As `start`, with an ordinary set of Ada's. */
    const two = async () => {
      const m = await start(), other = (await m.ada.lib.addSet("Other")).id;
      await m.ada.cloud.keep(other);
      const versions = async (c: Computer, card: string) => (await c.lib.versions(card)).map((v) => cardName(v.doc));
      /** Ada's computer hears of nothing that the room did meanwhile, until it connects again. */
      const unheard = async (f: () => Promise<unknown>, done: () => boolean) => {
        deaf.add("ada");
        await f();
        await until(done);
      };
      const again = async () => {
        rooms.cut();
        deaf.clear();
        await m.ada.cloud.sync();
        await calm(m.id, m.ada, m.bob);
      };
      return { ...m, other, a: m.card("A"), versions, unheard, again };
    };

    it("when a card is moved away and back, and the connection breaks before the answer", async () => {
      const { ada, bob, id, other, a, unheard, again } = await two();
      await unheard(() => ada.lib.moveCards([a], other), () => bob.names(id) === "B C");
      await ada.lib.moveCards([a], id);
      await again();
      expect([ada.names(id), bob.names(id), ada.names(other)].map((x) => x.split(" ").sort().join(" "))).toEqual(["A B C", "A B C", ""]);
    });

    it("when a card is deleted and brought back, and the connection breaks before the answer", async () => {
      const { ada, bob, id, a, unheard, again } = await two();
      let bundle!: Awaited<ReturnType<Library["deleteCards"]>>;
      await unheard(async () => (bundle = await ada.lib.deleteCards([a])), () => bob.names(id) === "B C");
      await ada.lib.addBundle(bundle); // Undo
      await again();
      expect([ada.names(id), bob.names(id)].map((x) => x.split(" ").sort().join(" "))).toEqual(["A B C", "A B C"]);
    });

    it("when somebody moves a card away that is being typed in", async () => {
      const { ada, bob, id, other, a, versions } = await two();
      await ada.lib.moveCards([a], other);
      // the move is with the room, and Bob types until he hears of it
      for (let i = 0; bob.lib.card(a); i++) {
        await bob.change(a, (d) => (d.title = chars(`Bob ${i}`)));
        await new Promise((ok) => setTimeout(ok));
      }
      await calm(id, ada, bob);
      await ada.cloud.sync();
      const last = (await versions(bob, a)).at(-1);
      expect(last).toMatch(/^Bob/);
    });

    it("when a deleted card is brought back by a computer that didn't have its last text", async () => {
      const { b, ada, id, via, a, versions } = await two(), old = { doc: ada.lib.card(a)!.doc };
      await ada.change(a, (d) => (d.title = chars("Alpha")));
      await until(() => ada.cloud.stateOf(id) === "saved");
      const ws = ((await b.fetch(`/api/sets/${via}/live`, { headers: { upgrade: "websocket" } })) as unknown as { webSocket: TestSocket }).webSocket;
      ws.send(JSON.stringify({ t: "hello", client: "x", after: 0, want: [] }));
      ws.send(JSON.stringify({ t: "op", n: 1, ops: [{ do: "gone", id: a }] }));
      await until(() => !ada.lib.card(a));
      ws.send(JSON.stringify({ t: "op", n: 2, ops: [{ do: "card", id: a, card: old }] }));
      await until(() => !!ada.lib.card(a));
      expect([cardName(ada.lib.card(a)!.doc), await versions(ada, a)]).toEqual(["A", ["Alpha"]]);
    });
  });

  it("is saved as all others again when nobody else may edit it, and leaves who may not", async () => {
    const { a, ada, bob, id, via, card } = await start();
    await bob.change(card("A"), (d) => (d.title = chars("Alpha")));
    await calm(id, ada, bob);
    await a.call("DELETE", `people/${via}`);
    expect(inDatabase(id)).toBe("Alpha B C"); // brought there first
    await until(() => bob.told.ended.length === 1 && !bob.lib.set(id) && !ada.cloud.isLive(id));
    expect(bob.told.ended).toEqual(["Court by Ada"]);
    await ada.change(card("B"), (d) => (d.title = chars("Beta")));
    await ada.cloud.sync(false);
    expect([ada.cloud.stateOf(id), inDatabase(id)]).toEqual(["saved", "Alpha Beta C"]);
  });

  it("takes in what was saved past the room", async () => {
    const { ada, bob, id, card } = await start();
    const seq = (s.db.sql.prepare("SELECT seq FROM sets WHERE id = ?").get(id) as { seq: number }).seq, b = ada.lib.card(card("B"))!;
    s.db.sql.prepare("UPDATE cards SET doc = ?, seq = ? WHERE id = ?").run(JSON.stringify({ doc: doc("Past"), created: 1, modified: 1 }), seq + 1, b.id);
    s.db.sql.prepare("UPDATE sets SET seq = ?, op = 'other' WHERE id = ?").run(seq + 1, id);
    await bob.change(card("A"), (d) => (d.title = chars("Alpha")));
    await calm(id, ada, bob);
    await rooms.ring();
    await until(() => ada.names(id) === "Alpha Past C");
    await calm(id, ada, bob);
    expect(inDatabase(id)).toBe("Alpha C Past");
  });

  it("brings what an agent does to its owner, who has versions from before and can bring back what it deleted", async () => {
    const adaBrowser = await testUser(s, "Ada", "1.1.1.1"), ada = await computer(adaBrowser, "ada"), { id } = await ada.lib.addSet("Court"), claude = testAgent(s, "Ada");
    for (const t of ["Pixie", "Goat"]) await ada.lib.addCard(id, doc(t));
    await ada.cloud.keep(id);
    await adaBrowser.call("POST", `sets/${id}/agents`);
    await ada.cloud.look();
    await until(() => ada.cloud.isLive(id) && ada.cloud.stateOf(id) === "saved");
    const pixie = ada.find(id, "Pixie").id, goat = ada.find(id, "Goat").id;
    await claude("edit_cards", { set: id, cards: [{ id: pixie, title: "Pixies" }] });
    await until(() => !!ada.find(id, "Pixies"));
    expect(ada.cloud.peopleIn(id)).toMatchObject([{ name: "Claude", at: { card: pixie } }]);
    await vi.waitFor(async () => expect(await ada.lib.versions(pixie)).toMatchObject([{ name: "Before Claude’s change", doc: { title: chars("Pixie") } }]));
    // both at once: each has their own
    await Promise.all([ada.change(pixie, (d) => void (d.cost = [{ t: "s", s: "coin", v: "4" }])), claude("edit_cards", { set: id, cards: [{ id: pixie, types: "Night" }] })]);
    await until(() => plain(ada.lib.card(pixie)!.doc.types) === "Night" && ada.cloud.stateOf(id) === "saved");
    expect(ada.lib.card(pixie)!.doc.cost).toHaveLength(1);
    expect((await claude("read_cards", { set: id, cards: [pixie] })).cards[0]).toMatchObject({ title: "Pixies", types: "Night", cost: "{coin:4}" });

    await claude("delete_cards", { set: id, cards: [goat] });
    await until(() => !ada.lib.card(goat));
    expect(await ada.lib.trash()).toMatchObject([{ by: "Claude", bundle: { cards: [{ id: goat }] } }]);
    await claude("restore_version", { set: id, version: (await claude("list_versions", { set: id, card: goat })).versions[0].version });
    await until(() => !!ada.lib.card(goat));
    expect(await ada.lib.trash()).toEqual([]);
    // it leaves after a while, and the set is saved as others when it is taken back
    s.now += 61_000;
    await rooms.ring();
    await until(() => !ada.cloud.peopleIn(id).length);
    await adaBrowser.call("DELETE", `sets/${id}/agents`);
    await until(() => !ada.cloud.isLive(id));
    expect((await claude("read_set", { set: id })).failed).toBeTruthy();
    // another computer gets the versions too
    const other = await computer(adaBrowser, "ada2");
    await other.cloud.download(id);
    await other.cloud.sync();
    expect((await other.lib.versions(pixie)).length).toBeGreaterThan(0);
  });

  it("takes no harm from messages that make no sense", async () => {
    const { b, id, via, ada, card } = await start();
    const ws = ((await b.fetch(`/api/sets/${via}/live`, { headers: { upgrade: "websocket" } })) as unknown as { webSocket: TestSocket }).webSocket, got: { t: string; code?: string }[] = [];
    ws.onmessage = (e) => got.push(JSON.parse(e.data) as { t: string });
    vi.spyOn(console, "error").mockImplementation(() => {});
    ws.send(JSON.stringify({ t: "hello", client: "x", after: 0, want: [] }));
    const op = (...ops: unknown[]) => ws.send(JSON.stringify({ t: "op", n: 1, ops }));
    op({ do: "prop", path: ["__proto__", "bad"], value: 1 });
    op({ do: "prop", path: ["noPictures"], value: true });
    op({ do: "set", doc: { name: "x", order: [] } });
    op({ do: "card", id: "x", card: { doc: 5 } });
    op({ do: "edit", id: card("A"), changes: [{ do: "add" }], modified: 1 });
    ws.send(`{"t":"op","n":1,"ops":[{"do":"edit","id":"${card("A")}","modified":1,"changes":[{"do":"set","path":["__proto__","bad"],"value":1}]}]}`);
    await until(() => got.length >= 7);
    expect(got.map((g) => g.code ?? g.t)).toEqual(["news", "bad", "bad", "bad", "bad", "bad", "op"]);
    expect([({} as { bad?: number }).bad, ada.names(id)]).toEqual([undefined, "A B C"]);
    vi.restoreAllMocks();
    // nor may somebody else come in, or another site
    const eve = await testUser(s, "Eve", "3.3.3.3"), up = { upgrade: "websocket" };
    expect((await eve.fetch(`/api/sets/${via}/live`, { headers: up })).status).toBe(410);
    expect((await b.fetch(`/api/sets/${via}/live`, { headers: { ...up, origin: "https://evil.test" } })).status).toBe(403);
  });

  it.each([11, 12, 13, 14])("ends the same for all, whatever happens in between (%i)", async (first) => {
    const { ada, bob, id } = await start();
    let seed = first;
    const rnd = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
    for (let i = 0; i < 120; i++) {
      const c = rnd(2) ? ada : bob, cards = c.lib.cardsOf(id), x = cards[rnd(cards.length || 1)];
      await [
        () => x && c.change(x.id, (d) => (d.title = chars(`T${i}`))), () => x && c.change(x.id, (d) => d.elements.splice(rnd(d.elements.length + 1), 0, para(100 + i, `p${i}`))),
        () => x && c.change(x.id, (d) => d.elements.splice(rnd(d.elements.length || 1), 1)), () => x && c.change(x.id, (d) => d.elements.reverse()),
        () => x && c.change(x.id, (d) => (d.layout = { portrait: { parts: { title: { dx: rnd(9) + 1 } } } })), () => c.lib.addCard(id, doc(`N${i}`)), () => cards.length > 2 && c.lib.deleteCards([x!.id]),
        () => x && c.lib.moveCards([x.id], id, rnd(cards.length)), () => c.lib.updateSet(id, { name: `S${i}`, counts: { standard: rnd(9), types: { [`X${rnd(3)}`]: rnd(5) } } }), () => cards.length > 1 && c.lib.link(cards[0]!.id, cards[1]!.id),
        () => rooms.restart(), () => rooms.cut(), () => rooms.ring(), () => new Promise((ok) => setTimeout(ok, rnd(40))),
      ][rnd(14)]!();
    }
    await ada.cloud.sync();
    await bob.cloud.sync();
    await calm(id, ada, bob);
    await rooms.ring();
    expect(inDatabase(id)).toBe(ada.names(id).split(" ").sort().join(" "));
  }, 30_000);
});
