import { beforeEach, describe, expect, it } from "vitest";
import { testServer, testUser, type TestServer } from "../../server/testing";
import { chars, newDoc, type EditorDoc } from "../editor/model";
import { memoryStore } from "../library/db";
import { cardName, Library } from "../library/library";
import { makeApi } from "./api";
import { Cloud } from "./sync";

// A set of one user that another may edit, each with a computer of their own.

const doc = (title: string, more: Partial<EditorDoc> = {}): EditorDoc => ({ ...newDoc(), title: chars(title), ...more });
const png = (n: number) => new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, n])], { type: "image/png" });
let s: TestServer, down = "";
type Browser = Awaited<ReturnType<typeof testUser>>;

async function computer(b: Browser, name: string) {
  const inner = memoryStore(), store: typeof inner = { ...inner, all: async (n) => structuredClone(await inner.all(n)) as never, get: inner.get, has: inner.has, write: async (w) => inner.write({ ...w, put: w.put?.map(([n, r]) => [n, n === "blobs" ? r : structuredClone(r)]) }) };
  const lib = new Library(store), told = { ended: [] as string[], removed: [] as string[] };
  await lib.load();
  const cloud = new Cloud(lib, makeApi((p, i) => (down === name ? Promise.reject(new TypeError("no network")) : b.fetch(p, i))), {
    came: (w) => lib.receive(w), held: () => {}, fresh: () => lib.load(), applied: () => lib.load(), changed: () => {}, conflicts: () => {}, removed: (n) => told.removed.push(n), versions: () => {}, pictures: () => {}, shrink: async () => null,
    ended: (n, by, copy) => told.ended.push(`${n} by ${by}${copy ? `, kept as ${copy.name}` : ""}`),
  });
  await cloud.start();
  const names = (id: string) => lib.cardsOf(id).map((c) => cardName(c.doc)).join(" "), find = (id: string, title: string) => lib.cardsOf(id).find((c) => cardName(c.doc) === title)!.id;
  return { lib, cloud, told, names, find };
}
/** Ada's set with cards A, B and C, which Bob has open too. */
async function start() {
  const a = await testUser(s, "Ada", "1.1.1.1"), b = await testUser(s, "Bob", "2.2.2.2"), ada = await computer(a, "ada"), bob = await computer(b, "bob");
  const { id } = await ada.lib.addSet("Court");
  for (const t of ["A", "B", "C"]) await ada.lib.addCard(id, doc(t));
  await ada.cloud.keep(id);
  const via = (await a.call<{ people: { id: string }[] }>("POST", `sets/${id}/people`, { who: "bob", edit: true })).people[0]!.id;
  await bob.cloud.sync();
  return { a, b, ada, bob, id, via };
}

beforeEach(() => {
  s = testServer();
  down = "";
});

describe("a set that others may edit", () => {
  it("is offered to them with its owner, and changes go both ways", async () => {
    const { ada, bob, id, via } = await start();
    expect(bob.cloud.elsewhere).toMatchObject([{ id, via, by: "Ada", name: "Court" }]);
    expect(await bob.cloud.download(via)).toBe(id);
    expect([bob.cloud.elsewhere, bob.cloud.ownerOf(id), bob.names(id)]).toEqual([[], "Ada", "A B C"]);
    const art = await bob.lib.addArt(png(1));
    await bob.lib.addCard(id, doc("D", { art: { id: art } }));
    await bob.lib.updateSet(id, { name: "High Court" });
    await bob.cloud.sync(false);
    expect(bob.cloud.stateOf(id)).toBe("saved");
    await ada.cloud.look();
    expect([ada.names(id), ada.lib.set(id)!.name, await ada.lib.hasArt(art), ada.cloud.together(id)]).toEqual(["A B C D", "High Court", true, true]);
    await ada.lib.addCard(id, doc("E", { art: { id: await ada.lib.addArt(png(2)) } }));
    await ada.cloud.sync(false);
    await bob.cloud.look();
    expect(bob.names(id)).toBe("A B C D E");
    expect(await bob.lib.lacking(id)).toEqual([]);
    expect(bob.cloud.sets).toEqual([]);
  });

  it("puts cards that others delete among the owner's recently deleted, with their versions", async () => {
    const { ada, bob, id, via } = await start();
    await bob.cloud.download(via);
    const b = ada.find(id, "B");
    await ada.lib.addVersion(b, "Before", doc("B0"));
    await bob.lib.trashCards([b]);
    await bob.cloud.sync(false);
    await ada.cloud.look();
    expect(ada.names(id)).toBe("A C");
    const [t] = await ada.lib.trash();
    expect(t).toMatchObject({ by: "Bob", from: { id }, bundle: { versions: [{ name: "Before" }] } });
    await ada.lib.restore(t!.id, id);
    expect(ada.names(id)).toBe("A B C");
    await ada.cloud.sync(false);
    await bob.cloud.look();
    expect(bob.names(id)).toBe("A B C");
  });

  it("doesn't count a card as deleted that others moved to another set of the owner", async () => {
    const { a, ada, bob, id, via } = await start();
    const { id: night } = await ada.lib.addSet("Night");
    await ada.lib.addCard(night, doc("N"));
    await ada.cloud.keep(night);
    await a.call("POST", `sets/${night}/people`, { who: "bob", edit: true });
    await bob.cloud.sync();
    await bob.cloud.download(via);
    await bob.cloud.download(bob.cloud.elsewhere[0]!.via!);
    await bob.lib.moveCards([bob.find(id, "B")], night);
    await bob.cloud.sync(false);
    await ada.cloud.look();
    expect([ada.names(id), ada.names(night), await ada.lib.trash()]).toEqual(["A C", "N B", []]);
  });

  it("leaves when the owner ends it, and only what wasn't saved stays, as a set of their own", async () => {
    const { a, ada, bob, id, via } = await start();
    await bob.cloud.download(via);
    await a.call("DELETE", `people/${via}`);
    await bob.cloud.look();
    expect([bob.lib.sets, bob.told.ended]).toEqual([[], ["Court by Ada"]]);
    const again = (await a.call<{ people: { id: string }[] }>("POST", `sets/${id}/people`, { who: "bob", edit: true })).people[0]!.id;
    await bob.cloud.sync();
    await bob.cloud.download(again);
    await bob.lib.addCard(id, doc("Mine"));
    await ada.lib.trashSet(id);
    await ada.cloud.sync();
    await bob.cloud.sync(false); // the save finds out
    expect(bob.told.ended.at(-1)).toBe("Court by Ada, kept as Court (my copy)");
    const copy = bob.lib.sets[0]!;
    expect([bob.lib.sets.length, copy.id === id, bob.names(copy.id), bob.cloud.stateOf(copy.id)]).toEqual([1, false, "A B C Mine", "local"]);
    expect(await bob.lib.trash()).toEqual([]);
  });

  it("follows a grant that was made anew, and stays while the server can't tell", async () => {
    const { a, bob, id, via } = await start();
    await bob.cloud.download(via);
    s.db.sql.exec("UPDATE settings SET value = 0 WHERE key = 'shares'");
    await bob.lib.addCard(id, doc("D"));
    expect(await bob.cloud.sync()).toBe(false);
    expect([bob.names(id), bob.told.ended]).toEqual(["A B C D", []]);
    s.db.sql.exec("UPDATE settings SET value = 1 WHERE key = 'shares'");
    await a.call("DELETE", `people/${via}`);
    await a.call("POST", `sets/${id}/people`, { who: "bob", edit: true });
    expect(await bob.cloud.sync()).toBe(true);
    expect([bob.told.ended, bob.cloud.stateOf(id)]).toEqual([[], "saved"]);
  });

  it("can be left: the last changes go there first", async () => {
    const { ada, bob, id, via } = await start();
    await bob.cloud.download(via);
    await bob.lib.addCard(id, doc("Last"));
    down = "bob";
    await expect(bob.cloud.quit(id)).rejects.toThrow();
    expect(bob.names(id)).toBe("A B C Last");
    down = "";
    await bob.cloud.quit(id);
    expect([bob.lib.sets, bob.cloud.elsewhere, bob.told.ended]).toEqual([[], [], []]);
    await ada.cloud.sync();
    expect([ada.names(id), ada.cloud.together(id)]).toEqual(["A B C Last", false]);
  });

  it("makes room for itself where the same file was opened before", async () => {
    const { ada, bob, id, via } = await start();
    await bob.lib.addBundle(await ada.lib.bundle(id));
    await bob.cloud.download(via);
    expect(bob.lib.sets.map((x) => x.name).sort()).toEqual(["Court", "Court (copy)"]);
    expect(bob.names(id)).toBe("A B C");
    await bob.cloud.quit(id);
    await bob.lib.addBundle(await ada.lib.bundle(id));
    await bob.cloud.keep(id);
    const { people } = await ada.cloud.api.call<{ people: { id: string }[] }>("POST", `sets/${id}/people`, { who: "bob", edit: true });
    await expect(bob.cloud.download(people[0]!.id)).rejects.toThrow(/Duplicate/);
    expect(bob.cloud.stateOf(id)).toBe("saved");
  });

  it("goes with a logout, and with the account", async () => {
    const { bob, id, via } = await start();
    await bob.cloud.download(via);
    const { id: own } = await bob.lib.addSet("Own");
    await bob.lib.addCard(own, doc("O"));
    await bob.cloud.keep(own);
    await bob.cloud.orphan();
    expect(bob.lib.sets.map((x) => x.name)).toEqual(["Own"]);
    expect(bob.lib.set(id)).toBeUndefined();
  });
});
