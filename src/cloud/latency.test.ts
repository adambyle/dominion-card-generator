// What a slow connection and lost answers do to syncing: the server has saved something and the browser doesn't know, or the user has gone on meanwhile.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { testServer, testUser, type TestServer } from "../../server/testing";
import { chars, newDoc, type EditorDoc } from "../editor/model";
import { memoryStore } from "../library/db";
import { cardName, Library, type CardRecord } from "../library/library";
import { makeApi } from "./api";
import { Cloud } from "./sync";

const doc = (title: string, more: Partial<EditorDoc> = {}): EditorDoc => ({ ...newDoc(), title: chars(title), ...more });
const png = (n: number, size = 9) => {
  const data = new Uint8Array(size).fill(n);
  data.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return new Blob([data], { type: "image/png" });
};

let s: TestServer;
type Browser = Awaited<ReturnType<typeof testUser>>;
interface Net {
  /** Runs before a request reaches the server, and may refuse it. */
  before?: (method: string, path: string) => Promise<void> | void;
  /** The server did it, and the answer is lost. */
  lose?: (method: string, path: string) => boolean;
  /** Cloudflare stops the server for taking too long, and answers with a page of its own. */
  cut?: (method: string, path: string) => boolean;
}
async function computer(b: Pick<Browser, "fetch">, net: Net = {}) {
  const inner = memoryStore(), store: typeof inner = { all: async (n) => structuredClone(await inner.all(n)) as never, get: inner.get, has: inner.has, write: async (w) => inner.write({ ...w, put: w.put?.map(([n, r]) => [n, n === "blobs" ? r : structuredClone(r)]) }) };
  const lib = new Library(store), told = { conflicts: [] as string[] };
  await lib.load();
  const api = makeApi(async (p, i) => {
    const method = i?.method ?? "GET";
    await net.before?.(method, p);
    if (net.cut?.(method, p)) return new Response("<h1>Error 1102</h1>", { status: 503, headers: { "content-type": "text/html" } });
    const r = await b.fetch(p, i);
    if (net.lose?.(method, p)) throw new TypeError("the connection broke");
    return r;
  });
  const cloud = new Cloud(lib, api, { came: (w) => lib.receive(w), held: () => {}, fresh: () => lib.load(), applied: () => lib.load(), changed: () => {}, conflicts: (c) => told.conflicts.push(...c), removed: () => {}, ended: () => {}, versions: () => {}, pictures: () => {}, shrink: async () => null });
  await cloud.start();
  return { lib, cloud, told, net, names: (id: string) => lib.cardsOf(id).map((c) => cardName(c.doc)).join(" ") };
}
const saves = (method: string, path: string) => method === "POST" && /^\/api\/sets\/[^/]+$/.test(path);

beforeEach(() => void (s = testServer()));

describe("an answer that is lost", () => {
  async function saved() {
    const b = await testUser(s, "Ada"), one = await computer(b), { id } = await one.lib.addSet("Court");
    const a = await one.lib.addCard(id, doc("A"));
    await one.cloud.keep(id);
    return { b, one, id, a };
  }
  const losing = async (c: Awaited<ReturnType<typeof computer>>) => {
    c.net.lose = saves;
    await c.cloud.sync(false);
    delete c.net.lose;
  };

  it("doesn't put what was typed before in place of what was typed after", async () => {
    const { b, one, id, a } = await saved();
    await one.lib.saveDoc(a.id, doc("First"));
    await losing(one);
    await one.lib.saveDoc(a.id, doc("Second"));
    await losing(one);
    await one.lib.saveDoc(a.id, doc("Third"));
    await one.cloud.sync(false);
    expect([one.names(id), one.told.conflicts, await one.lib.versions(a.id)]).toEqual(["Third", [], []]);
    const other = await computer(b);
    await other.cloud.download(id);
    expect(other.names(id)).toBe("Third");
  });

  it("nor the old name and lists of the set", async () => {
    const { b, one, id } = await saved();
    await one.lib.updateSet(id, { name: "First", typeColors: [{ type: "Dream", color: "action" }] });
    await losing(one);
    await one.lib.updateSet(id, { name: "Second", typeColors: undefined });
    await one.cloud.sync();
    expect(one.lib.set(id)).toMatchObject({ name: "Second" });
    expect(one.lib.set(id)!.typeColors ?? []).toEqual([]);
    const other = await computer(b);
    expect(other.cloud.elsewhere[0]!.name).toBe("Second");
  });

  it("doesn't bring back a new card that was deleted meanwhile", async () => {
    const { one, id } = await saved();
    const x = await one.lib.addCard(id, doc("X"));
    await losing(one);
    await one.lib.deleteCards([x.id]);
    await one.cloud.sync();
    expect(one.names(id)).toBe("A");
    expect(one.cloud.stateOf(id)).toBe("saved");
  });

  it("doesn't delete again what was brought back", async () => {
    const { b, one, id, a } = await saved();
    const was = await one.lib.deleteCards([a.id]);
    await losing(one);
    await one.lib.addBundle(was);
    await one.cloud.sync();
    expect(one.names(id)).toBe("A");
    const other = await computer(b);
    await other.cloud.download(id);
    expect(other.names(id)).toBe("A");
  });

  it("still tells of a change that was really made elsewhere", async () => {
    const { b, one, id, a } = await saved(), other = await computer(b);
    await other.cloud.download(id);
    await one.lib.saveDoc(a.id, doc("Mine"));
    await losing(one);
    await other.cloud.sync();
    await other.lib.saveDoc(a.id, doc("Theirs"));
    await other.cloud.sync();
    await one.lib.saveDoc(a.id, doc("Mine again"));
    await one.cloud.sync();
    expect(one.names(id)).toBe("Theirs");
    expect((await one.lib.versions(a.id)).map((v) => cardName(v.doc))).toEqual(["Mine again"]);
  });
});

describe("while a set is on its way", () => {
  it("a change from elsewhere between two parts of the first upload arrives", async () => {
    const b = await testUser(s, "Ada"), one = await computer(b), { id } = await one.lib.addSet("Big");
    const cards: CardRecord[] = [];
    for (let i = 0; i < 45; i++) cards.push(await one.lib.addCard(id, doc(`C${i}`)));
    const other = await computer(b);
    let n = 0;
    one.net.before = async (m, p) => {
      if (!saves(m, p) || ++n !== 2) return;
      await other.cloud.sync();
      await other.cloud.download(id);
      await other.lib.saveDoc(cards[0]!.id, doc("Changed"));
      await other.cloud.sync();
    };
    await one.cloud.keep(id);
    delete one.net.before;
    await one.cloud.sync();
    expect(cardName(one.lib.card(cards[0]!.id)!.doc)).toBe("Changed");
    await one.lib.saveDoc(cards[0]!.id, doc("And here"));
    expect(await one.cloud.sync()).toBe(true);
    await other.cloud.sync();
    expect(cardName(other.lib.card(cards[0]!.id)!.doc)).toBe("And here");
  });

  it("the same set from two computers at once becomes one", async () => {
    const b = await testUser(s, "Ada"), one = await computer(b), other = await computer(b), { id } = await one.lib.addSet("Twin");
    const a = await one.lib.addCard(id, doc("A"));
    await other.lib.addBundle(await one.lib.bundle(id));
    await other.lib.addCard(id, doc("B"));
    let first = true;
    one.net.before = async (m, p) => {
      if (!saves(m, p) || !first) return;
      first = false;
      await other.cloud.keep(id);
    };
    await one.cloud.keep(id);
    await one.cloud.sync();
    expect(one.names(id).split(" ").sort()).toEqual(["A", "B"]);
    await one.lib.saveDoc(a.id, doc("A2"));
    expect(await one.cloud.sync()).toBe(true);
  });

  it("a card that was moved elsewhere and changed here keeps both", async () => {
    const b = await testUser(s, "Ada"), one = await computer(b), other = await computer(b);
    const from = await one.lib.addSet("From"), to = await one.lib.addSet("To"), a = await one.lib.addCard(from.id, doc("A"));
    await one.lib.addCard(to.id, doc("Z"));
    for (const x of [from, to]) {
      await one.cloud.keep(x.id);
      await other.cloud.sync();
      await other.cloud.download(x.id);
    }
    await other.lib.moveCards([a.id], to.id);
    await other.cloud.sync();
    await one.lib.saveDoc(a.id, doc("Mine"));
    await one.cloud.sync();
    expect(one.lib.card(a.id)!.setId).toBe(to.id);
    expect([cardName(one.lib.card(a.id)!.doc), ...(await one.lib.versions(a.id)).map((v) => cardName(v.doc))]).toContain("Mine");
  });
});

describe("with the storage full", () => {
  /** A set in the cloud, and then a picture that has no room. */
  async function filled() {
    const b = await testUser(s, "Ada"), one = await computer(b), { id } = await one.lib.addSet("Court");
    const a = await one.lib.addCard(id, doc("A", { art: { id: await one.lib.addArt(png(1, 60_000)) } }));
    await one.cloud.keep(id);
    s.db.sql.exec("UPDATE users SET quota = 62000");
    await one.lib.addCard(id, doc("B", { art: { id: await one.lib.addArt(png(2, 60_000)) } }));
    expect(await one.cloud.sync()).toBe(false);
    expect(one.cloud.problem?.code).toBe("full");
    return { b, one, id, a };
  }

  it("texts are still saved, and the picture goes once there is room", async () => {
    const b = await testUser(s, "Ada"), one = await computer(b), two = await computer(b), { id } = await one.lib.addSet("Court");
    const a = await one.lib.addCard(id, doc("A"));
    await one.cloud.keep(id);
    await two.cloud.sync();
    await two.cloud.download(id);
    s.db.sql.exec("UPDATE users SET quota = 3000");
    const art = await one.lib.addArt(png(1, 5000));
    await one.lib.saveDoc(a.id, doc("With art", { art: { id: art } as never }));
    await one.cloud.sync(false);
    expect([one.cloud.problem?.code, one.cloud.stateOf(id)]).toEqual(["full", "waiting"]);
    expect(one.cloud.lacksPictures(id)).toBe(true);
    await two.cloud.sync();
    expect(two.names(id)).toBe("With art");
    s.db.sql.exec("UPDATE users SET quota = 100000");
    await one.cloud.sync();
    expect([one.cloud.problem, one.cloud.stateOf(id)]).toEqual([null, "saved"]);
    await two.cloud.sync();
    expect(await two.lib.hasArt(art)).toBe(true);
  });

  it("the pictures can be taken out of the cloud, which makes room", async () => {
    const { one, id } = await filled();
    await one.cloud.setPictures(id, false);
    expect(one.cloud.stateOf(id)).toBe("saved");
    expect(s.files.size).toBe(0);
  });

  it("also when not even a line of text has room", async () => {
    const { one, id } = await filled();
    s.db.sql.exec("UPDATE users SET quota = 60100");
    await one.cloud.setPictures(id, false);
    expect(one.cloud.stateOf(id)).toBe("saved");
  });

  it("the set can be taken out of the cloud, with all that is here", async () => {
    const { one, id } = await filled();
    await one.cloud.release(id);
    expect([one.cloud.stateOf(id), one.names(id)]).toEqual(["local", "A B"]);
  });

  it("logging out says which set is in the way", async () => {
    const { one } = await filled();
    await expect(one.cloud.leave()).rejects.toThrow(/Court/);
    expect(one.cloud.user?.name).toBe("Ada");
  });
});

it("a picture that comes from a file goes to the cloud, though no card has changed", async () => {
  const b = await testUser(s, "Ada"), one = await computer(b), { id } = await one.lib.addSet("Court");
  const blob = png(1), other = await computer(b), art = await other.lib.addArt(blob);
  await one.lib.addCard(id, doc("A", { art: { id: art } })); // its picture isn't here
  await one.cloud.keep(id);
  expect(s.files.size).toBe(0);
  await one.lib.addArt(blob);
  await one.cloud.offer(id);
  expect(one.cloud.stateOf(id)).toBe("saved");
  expect(s.files.size).toBe(1);
});

it("gets going by itself when there was no connection at the start", async () => {
  const b = await testUser(s, "Ada");
  vi.useFakeTimers();
  try {
    let down = true;
    const one = await computer(b, { before: () => { if (down) throw new TypeError("no network"); } });
    expect(one.cloud.user).toBe(null);
    down = false;
    await vi.advanceTimersByTimeAsync(61_000);
    vi.useRealTimers();
    await vi.waitFor(() => expect(one.cloud.user?.name).toBe("Ada"));
  } finally {
    vi.useRealTimers();
  }
});

describe("a set that was taken out of the cloud and kept there again", () => {
  it("is saved, though nothing in it has changed", async () => {
    const b = await testUser(s, "Ada"), one = await computer(b), { id } = await one.lib.addSet("Court");
    await one.lib.addCard(id, doc("A"));
    await one.cloud.keep(id);
    await one.cloud.release(id);
    await one.cloud.keep(id);
    expect(one.cloud.stateOf(id)).toBe("saved");
    const two = await computer(b);
    await two.cloud.download(id);
    expect([two.lib.set(id)?.name, two.names(id)]).toEqual(["Court", "A"]);
  });
});

it("a picture that made room for another goes to the cloud again when its card gets it back", async () => {
  const b = await testUser(s, "Ada"), one = await computer(b), { id } = await one.lib.addSet("Court");
  const first = await one.lib.addArt(png(1, 2000)), second = await one.lib.addArt(png(2, 2000));
  const card = await one.lib.addCard(id, doc("A", { art: { id: first } }));
  await one.cloud.keep(id);
  s.db.sql.exec("UPDATE users SET quota = 3500");
  s.now += 2 * 3_600_000;
  for (const art of [second, first]) {
    await one.lib.saveDoc(card.id, doc("A", { art: { id: art } }));
    await one.cloud.sync(false); // the card is saved
    await one.cloud.sync(false); // now the old one makes room
    expect(one.cloud.stateOf(id)).toBe("saved");
    s.now += 2 * 3_600_000;
  }
  expect(s.db.sql.prepare("SELECT hash FROM pictures").all().map((x) => x.hash)).toContain(first);
});

it("a save that the server is stopped in is sent again a minute later, and seldom when that goes on", async () => {
  const b = await testUser(s, "Ada"), one = await computer(b), { id } = await one.lib.addSet("Court"), a = await one.lib.addCard(id, doc("A"));
  await one.cloud.keep(id);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const minutes = async (n: number) => {
    for (let i = 0; i < n; i++) {
      await vi.advanceTimersByTimeAsync(60_000);
      do await new Promise((r) => setImmediate(r)); while (one.cloud.stateOf(id) === "saving"); // a try that has begun takes real time
    }
  };
  try {
    await one.lib.saveDoc(a.id, doc("B"));
    let tries = 0;
    one.net.cut = (m, p) => saves(m, p) && ++tries === 1;
    await one.cloud.sync(false);
    expect([tries, one.cloud.stateOf(id)]).toEqual([1, "waiting"]);
    await minutes(1);
    expect([tries, one.cloud.stateOf(id)]).toEqual([2, "saved"]);
    await one.lib.saveDoc(a.id, doc("C"));
    tries = 0;
    one.net.cut = (m, p) => saves(m, p) && ++tries > 0;
    await one.cloud.sync(false);
    await minutes(5);
    expect(tries).toBe(6);
    await minutes(30);
    expect(tries).toBe(9); // every 10 minutes from here
  } finally {
    vi.useRealTimers();
  }
});
