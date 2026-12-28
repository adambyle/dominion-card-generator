import { beforeEach, describe, expect, it } from "vitest";
import { testServer, testUser, type TestServer } from "../../server/testing";
import { chars, newDoc, ownIconKey, type EditorDoc } from "../editor/model";
import { memoryStore } from "../library/db";
import { cardName, Library } from "../library/library";
import { importSet, readSetFile, writeSetFile } from "../library/setfile";
import { makeApi, type Api } from "./api";
import { passwordKey, passwordProblem } from "./password";
import { arrangeBy, Cloud, CONFLICT_NAME, sumOf } from "./sync";

const doc = (title: string, more: Partial<EditorDoc> = {}): EditorDoc => ({ ...newDoc(), title: chars(title), ...more });
const png = (n: number, type = "image/png") => new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, n])], { type });

let s: TestServer, down: boolean;
type Browser = Awaited<ReturnType<typeof testUser>>;

/** A computer: a library of its own, and the app's part in syncing. */
async function computer(b: Pick<Browser, "fetch">, shrink: (b: Blob) => Promise<Blob | null> = async () => null) {
  // structured clones, as IndexedDB gives
  const inner = memoryStore(), store: typeof inner = { all: async (n) => structuredClone(await inner.all(n)) as never, get: inner.get, has: inner.has, write: async (w) => inner.write({ ...w, put: w.put?.map(([n, r]) => [n, n === "blobs" ? r : structuredClone(r)]) }) };
  const lib = new Library(store);
  await lib.load();
  const told = { conflicts: [] as string[], removed: [] as string[], ended: [] as string[], calls: 0, pictures: 0 };
  const real = makeApi((p, i) => {
    told.calls++;
    return down ? Promise.reject(new TypeError("no network")) : b.fetch(p, i);
  });
  const api: Api = { ...real };
  const cloud = new Cloud(lib, api, { came: (w) => lib.receive(w), held: () => {}, fresh: () => lib.load(), applied: () => lib.load(), changed: () => {}, conflicts: (c) => told.conflicts.push(...c), removed: (n) => told.removed.push(n), ended: (n, by, copy) => told.ended.push(`${n} by ${by}${copy ? `, kept as ${copy.name}` : ""}`), versions: () => {}, pictures: () => told.pictures++, shrink });
  await cloud.start();
  const names = (id: string) => lib.cardsOf(id).map((c) => cardName(c.doc)).join(" ");
  const find = (id: string, title: string) => lib.cardsOf(id).find((c) => cardName(c.doc) === title)!.id;
  return { lib, cloud, told, names, find, api };
}

/** A set with cards A, B and C on two computers. */
async function two() {
  const b = await testUser(s, "Ada"), one = await computer(b), other = await computer(b);
  const { id } = await one.lib.addSet("Court");
  for (const t of ["A", "B", "C"]) await one.lib.addCard(id, doc(t));
  await one.cloud.keep(id);
  await other.cloud.sync();
  await other.cloud.download(id);
  return { b, id, one, other };
}

beforeEach(() => {
  s = testServer();
  down = false;
});

describe("sets in the cloud", () => {
  it("stay on this computer until the user says otherwise", async () => {
    const one = await computer(await testUser(s, "Ada"));
    const { id } = await one.lib.addSet("Mine");
    await one.cloud.sync();
    expect(one.cloud.stateOf(id)).toBe("local");
    expect(s.db.sql.prepare("SELECT * FROM sets").all()).toEqual([]);
  });

  it("are listed on another computer and come when asked for", async () => {
    const b = await testUser(s, "Ada"), one = await computer(b);
    const { id } = await one.lib.addSet("Court");
    const art = await one.lib.addArt(png(1)), icon = await one.lib.addArt(png(2));
    await one.lib.addIcon(id, { id: icon, name: "Crown" });
    const a = await one.lib.addCard(id, doc("A", { art: { id: art }, icon: ownIconKey(icon) })), c = await one.lib.addCard(id, doc("B"));
    await one.lib.setReverse(a.id, c.id);
    await one.cloud.keep(id);
    expect(one.cloud.stateOf(id)).toBe("saved");
    const other = await computer(b);
    expect(other.cloud.elsewhere).toMatchObject([{ id, name: "Court", count: 2 }]);
    expect(other.lib.sets).toEqual([]);
    await other.cloud.download(id);
    expect(other.cloud.elsewhere).toEqual([]);
    expect(other.names(id)).toBe("A B");
    expect(other.lib.set(id)!.icons).toEqual([{ id: icon, name: "Crown" }]);
    expect(other.lib.reverseOf(a.id)!.id).toBe(c.id);
    expect((await other.lib.art(art))!.size).toBe(9);
    expect(other.cloud.stateOf(id)).toBe("saved");
  });

  it("go back and forth: edits, new cards, deleted cards, order and names", async () => {
    const { id, one, other } = await two();
    await one.lib.saveDoc(one.find(id, "A"), doc("A2"));
    expect(one.cloud.stateOf(id)).toBe("waiting");
    await one.lib.addCard(id, doc("N"), one.find(id, "A2"));
    await one.lib.deleteCards([one.find(id, "C")]);
    await one.lib.updateSet(id, { name: "Court 2", counts: { victory: 8 } });
    await one.cloud.sync(false);
    await other.cloud.sync();
    expect(other.names(id)).toBe("A2 N B");
    expect(other.lib.set(id)).toMatchObject({ name: "Court 2", counts: { victory: 8 } });
    await other.lib.moveCards([other.find(id, "B")], id, 0);
    await other.lib.updateSet(id, { counts: undefined, folder: "Mine only" });
    await other.cloud.sync(false);
    await one.cloud.sync();
    expect(one.names(id)).toBe("B A2 N");
    expect(one.lib.set(id)!.counts).toBeUndefined();
    expect(one.lib.set(id)!.folder).toBeUndefined();
    expect([one.told, other.told].flatMap((t) => [...t.conflicts, ...t.removed])).toEqual([]);
  });

  it("don't send anything when nothing changed", async () => {
    const { one, other } = await two();
    for (const c of [one, other]) {
      await c.cloud.sync();
      c.told.calls = 0;
      await c.cloud.sync();
      expect(c.told.calls).toBe(1); // the list
      await c.cloud.sync(false);
      expect(c.told.calls).toBe(1);
    }
  });

  it("changes to different cards at once are both kept", async () => {
    const { id, one, other } = await two();
    await one.lib.saveDoc(one.find(id, "A"), doc("A1"));
    await one.lib.addCard(id, doc("X"), one.find(id, "A1"));
    await other.lib.saveDoc(other.find(id, "B"), doc("B2"));
    await other.lib.addCard(id, doc("Y"), other.find(id, "C"));
    await one.cloud.sync(false);
    await other.cloud.sync(false); // hears of it by itself
    await other.cloud.sync();
    await one.cloud.sync();
    expect(one.names(id)).toBe("A1 X B2 C Y");
    expect(other.names(id)).toBe("A1 X B2 C Y");
    expect(other.told.conflicts).toEqual([]);
  });

  it("the same card changed twice: the later one becomes a version", async () => {
    const { id, one, other } = await two(), card = one.find(id, "A");
    await one.lib.saveDoc(card, doc("First"));
    await other.lib.saveDoc(card, doc("Second"));
    await one.cloud.sync(false);
    await other.cloud.sync(false);
    expect(other.names(id)).toBe("First B C");
    expect(other.told.conflicts).toEqual([card]);
    expect((await other.lib.versions(card)).map((v) => [v.name, cardName(v.doc)])).toEqual([[CONFLICT_NAME, "Second"]]);
    await one.cloud.sync();
    expect(one.names(id)).toBe("First B C");
  });

  it("a card deleted here and changed there stays, either way round", async () => {
    const { id, one, other } = await two(), [a, b] = [one.find(id, "A"), one.find(id, "B")];
    await one.lib.deleteCards([a]);
    await one.lib.saveDoc(b, doc("B1"));
    await other.lib.saveDoc(a, doc("A2"));
    await other.lib.deleteCards([b]);
    await one.cloud.sync(false);
    await other.cloud.sync(false);
    await other.cloud.sync();
    await one.cloud.sync();
    for (const c of [one, other]) expect(c.names(id).split(" ").sort()).toEqual(["A2", "B1", "C"]);
    expect(one.names(id)).toBe(other.names(id));
  });

  it("both add a color to the set: it has both", async () => {
    const { id, one, other } = await two(), symbol = async (c: typeof one, n: number) => c.lib.addSymbol(id, { id: await c.lib.addArt(png(n)), name: `S${n}` });
    await symbol(one, 1);
    await symbol(other, 2);
    await one.cloud.sync(false);
    await other.cloud.sync(false);
    await one.cloud.sync();
    for (const c of [one, other]) expect(c.lib.set(id)!.symbols!.map((x) => x.name).sort()).toEqual(["S1", "S2"]);
  });

  it("nothing is lost without a connection", async () => {
    const { id, one, other } = await two();
    down = true;
    await one.lib.saveDoc(one.find(id, "A"), doc("Offline"));
    expect(await one.cloud.sync(false)).toBe(false);
    expect([one.cloud.problem?.code, one.cloud.stateOf(id)]).toEqual(["offline", "waiting"]);
    await expect(one.cloud.leave()).rejects.toThrow();
    expect(one.lib.set(id)).toBeDefined();
    down = false;
    expect(await one.cloud.sync(false)).toBe(true);
    expect(one.cloud.problem).toBeNull();
    await other.cloud.sync();
    expect(other.names(id)).toBe("Offline B C");
  });

  it("many cards go in parts, and an upload that broke off goes on", async () => {
    const b = await testUser(s, "Ada"), one = await computer(b), { id } = await one.lib.addSet("Big");
    for (let i = 0; i < 65; i++) await one.lib.addCard(id, doc(`c${i}`));
    const { call } = one.api;
    let n = 0;
    one.api.call = ((m: "POST", p: string, x: unknown) => (p.startsWith("sets/") && ++n === 3 ? Promise.reject(new Error("broke off")) : call(m, p, x))) as Api["call"];
    const quiet = console.error;
    console.error = () => {};
    await expect(one.cloud.keep(id)).rejects.toThrow("broke off");
    console.error = quiet;
    expect(one.cloud.stateOf(id)).toBe("waiting");
    await one.cloud.sync();
    const other = await computer(b);
    await other.cloud.download(id);
    expect(other.names(id)).toBe(one.names(id));
    expect(other.lib.cardsOf(id)).toHaveLength(65);
  });

  it("a set deleted on one computer goes to the recently deleted on the other", async () => {
    const { id, one, other } = await two();
    await one.lib.trashSet(id);
    await one.cloud.sync(false);
    await other.cloud.sync();
    expect(other.lib.sets).toEqual([]);
    expect(other.told.removed).toEqual(["Court"]);
    expect(await other.lib.trash()).toHaveLength(1);
    await other.cloud.restore(id);
    expect(other.names(id)).toBe("A B C");
    expect(other.cloud.stateOf(id)).toBe("saved");
  });

  it("can be taken out of the cloud and put back", async () => {
    const { id, one, other } = await two();
    await other.lib.saveDoc(other.find(id, "A"), doc("A2"));
    await other.cloud.sync(false);
    await one.cloud.release(id);
    expect(one.names(id)).toBe("A2 B C"); // it got the last changes first
    expect(one.cloud.stateOf(id)).toBe("local");
    await one.lib.deleteCards([one.find(id, "B")]);
    await one.cloud.keep(id);
    const third = await computer({ fetch: (await login()).fetch });
    await third.cloud.download(id);
    expect(third.names(id)).toBe("A2 C");
    // the other one never looked in between
    await other.cloud.sync();
    expect(other.names(id)).toBe("A2 C");
  });

  it("the same set from a file on both: they become one", async () => {
    const { id, one, b } = await two(), third = await computer(b);
    await third.lib.addBundle(await one.lib.bundle(id));
    await third.lib.saveDoc(third.find(id, "A"), doc("Mine"));
    expect(third.cloud.stateOf(id)).toBe("local");
    await third.cloud.keep(id);
    expect(third.names(id)).toBe("A B C");
    expect(third.told.conflicts).toHaveLength(1);
  });

  it("a card moved from one set in the cloud to another moves everywhere", async () => {
    const { id, one, other } = await two(), { id: to } = await one.lib.addSet("Second");
    await one.cloud.keep(to);
    await other.cloud.sync();
    await other.cloud.download(to);
    await one.lib.moveCards([one.find(id, "B")], to);
    await one.cloud.sync(false);
    await other.cloud.sync();
    expect([other.names(id), other.names(to)]).toEqual(["A C", "B"]);
    await other.lib.moveCards([other.find(to, "B")], id, 0);
    await other.cloud.sync(false);
    await one.cloud.sync();
    expect([one.names(id), one.names(to)]).toEqual(["B A C", ""]);
  });

  it("large pictures are drawn anew, wherever the set shows them", async () => {
    const b = await testUser(s, "Ada"), one = await computer(b, async (x) => (x.type === "image/svg+xml" ? png(9) : null)), { id } = await one.lib.addSet("Art");
    const big = await one.lib.addArt(png(1, "image/svg+xml")), card = await one.lib.addCard(id, doc("A", { art: { id: big, zoom: 2 } }));
    await one.lib.updateSet(id, { backs: { portrait: big } });
    await one.cloud.keep(id);
    const small = await one.lib.addArt(png(9));
    expect(one.lib.card(card.id)!.doc.art).toEqual({ id: small, zoom: 2 });
    expect(one.lib.set(id)!.backs).toEqual({ portrait: small });
    expect([...s.files.keys()].map((k) => k.split("/")[1])).toEqual([small]);
  });

  describe("without their pictures", () => {
    const files = () => [...s.files.keys()].map((k) => k.split("/")[1]);
    /** A set with art on one computer, in the cloud with or without pictures, and on another. */
    async function withArt(on: boolean) {
      const b = await testUser(s, "Ada"), one = await computer(b), other = await computer(b), { id } = await one.lib.addSet("Court");
      const art = await one.lib.addArt(png(1)), icon = await one.lib.addArt(png(2));
      await one.lib.addIcon(id, { id: icon, name: "Crown" });
      const card = (await one.lib.addCard(id, doc("A", { art: { id: art, zoom: 2 }, icon: ownIconKey(icon) }))).id;
      if (!on) await one.lib.updateSet(id, { noPictures: true });
      await one.cloud.keep(id);
      await other.cloud.sync();
      await other.cloud.download(id);
      return { b, one, other, id, card, art, icon };
    }

    it("the cards come, the pictures stay, and edits elsewhere keep them", async () => {
      const { one, other, id, card, art, icon } = await withArt(false);
      expect(files()).toEqual([]);
      expect(other.lib.set(id)!.noPictures).toBe(true);
      expect((await other.lib.lacking(id)).sort()).toEqual([art, icon].sort());
      await other.lib.saveDoc(card, { ...other.lib.card(card)!.doc, title: chars("B") });
      await other.cloud.sync(false);
      await one.cloud.sync();
      expect(one.lib.card(card)!.doc).toMatchObject({ title: chars("B"), art: { id: art, zoom: 2 }, icon: ownIconKey(icon) });
      expect(await one.lib.lacking(id)).toEqual([]);
      expect(files()).toEqual([]);
      one.told.calls = other.told.calls = 0;
      await Promise.all([one.cloud.sync(), other.cloud.sync()]);
      expect([one.told.calls, other.told.calls]).toEqual([1, 1]);
    });

    it("turned off: they leave the cloud at once, but not what another set shows", async () => {
      const { one, other, id, card, art, icon } = await withArt(true), { id: second } = await one.lib.addSet("Second");
      await one.lib.addCard(second, doc("X", { art: { id: icon } }));
      await one.cloud.keep(second);
      expect(files().sort()).toEqual([art, icon].sort());
      await other.cloud.setPictures(id, false);
      expect(files()).toEqual([icon]);
      expect(await other.cloud.storage(id)).toMatchObject({ pictures: [{ id: icon, bytes: 9 }], quota: 300e6 });
      await one.cloud.sync();
      expect(one.lib.set(id)!.noPictures).toBe(true);
      for (const c of [one, other]) expect(await c.lib.lacking(id)).toEqual([]);
      // a new picture stays where it was made
      const more = await one.lib.addArt(png(3));
      await one.lib.saveDoc(card, doc("A", { art: { id: more } }));
      await one.cloud.sync(false);
      await other.cloud.sync();
      expect(files()).toEqual([icon]);
      expect(await other.lib.lacking(id)).toEqual([more]);
    });

    it("turning off first gets what this computer lacks", async () => {
      const { other, id, art } = await withArt(true);
      await other.lib.store.write({ del: [["blobs", art]] });
      expect(await other.lib.lacking(id)).toEqual([art]);
      await other.cloud.setPictures(id, false);
      expect(await other.lib.lacking(id)).toEqual([]);
      expect(files()).toEqual([]);
    });

    it("turned on, by a computer without them: the one that has them sends them, and the other gets them", async () => {
      const { one, other, id, art, icon } = await withArt(false);
      await other.cloud.setPictures(id, true);
      expect(files()).toEqual([]);
      await one.cloud.sync();
      expect(files().sort()).toEqual([art, icon].sort());
      expect(one.cloud.stateOf(id)).toBe("saved");
      await other.cloud.sync();
      expect(await other.lib.lacking(id)).toEqual([]);
      expect(other.told.pictures).toBe(1);
      // off and on again where they are
      await one.cloud.setPictures(id, false);
      expect(files()).toEqual([]);
      await one.cloud.setPictures(id, true);
      expect(files().sort()).toEqual([art, icon].sort());
    });

    it("a picture that was deleted here comes again with its set", async () => {
      const { b, other, id, art, icon } = await withArt(true);
      expect(await other.lib.hasArt(art)).toBe(true);
      await other.cloud.leave();
      await other.lib.collectArt(Date.now() + 1);
      expect(await other.lib.hasArt(art)).toBe(false);
      for (const [k, v] of (await login()).cookies) b.cookies.set(k, v);
      await other.cloud.enter();
      await other.cloud.download(id);
      expect(await other.lib.lacking(id)).toEqual([]);
      expect(await other.lib.hasArt(icon)).toBe(true);
    });

    it("no room when turned on: it goes on when there is", async () => {
      const { one, id } = await withArt(false);
      s.db.sql.exec("UPDATE users SET quota = 0");
      await expect(one.cloud.setPictures(id, true)).rejects.toThrow("full");
      expect(one.cloud.stateOf(id)).toBe("waiting");
      s.db.sql.exec("UPDATE users SET quota = NULL");
      await one.cloud.sync(false);
      expect(files()).toHaveLength(2);
      expect(one.cloud.stateOf(id)).toBe("saved");
    });

    it("a card moved into a set with pictures, where its picture isn't, gets it from the computer that has it", async () => {
      const { one, other, card, art, icon } = await withArt(false), { id: to } = await one.lib.addSet("Full");
      await one.cloud.keep(to);
      await other.cloud.sync();
      await other.cloud.download(to);
      await other.lib.moveCards([card], to);
      await other.cloud.sync(false);
      expect(files()).toEqual([]);
      await one.cloud.sync();
      expect(files().sort()).toEqual([art, icon].sort());
      await other.cloud.sync();
      expect(await other.lib.lacking(to)).toEqual([]);
    });

    it("a file made where the pictures aren't, opened in place of the set: nobody loses them", async () => {
      const { one, other, id, card, art, icon } = await withArt(false);
      const text = await (await writeSetFile(other.lib, id)).text();
      for (const c of [other, one]) {
        const read = await readSetFile(text);
        await c.cloud.still(async () => {
          read.bundle.sets[0]!.noPictures = c.lib.set(id)!.noPictures;
          await importSet(c.lib, read, () => c.lib.trashSet(id));
        });
        await c.cloud.sync();
      }
      await other.cloud.sync();
      for (const c of [one, other]) {
        expect(c.lib.card(card)!.doc).toMatchObject({ art: { id: art }, icon: ownIconKey(icon) });
        expect(c.lib.set(id)).toMatchObject({ noPictures: true, icons: [{ id: icon, name: "Crown" }] });
      }
      expect(await one.lib.lacking(id)).toEqual([]);
      expect(await other.lib.lacking(id)).toHaveLength(2);
      // a file from where they are brings them
      const whole = await readSetFile(await (await writeSetFile(one.lib, id)).text());
      await importSet(other.lib, whole, () => other.lib.trashSet(id));
      expect(await other.lib.lacking(id)).toEqual([]);
      expect(files()).toEqual([]);
    });
  });

  it("a set is never deleted while a file takes its place", async () => {
    const { id, one, other } = await two(), read = await readSetFile(await (await writeSetFile(one.lib, id)).text());
    let syncing: Promise<unknown> = Promise.resolve();
    await one.cloud.still(async () => {
      await one.lib.trashSet(id);
      syncing = one.cloud.sync(false); // it has to wait
      await new Promise((ok) => setTimeout(ok, 20));
      await importSet(one.lib, read);
    });
    await syncing;
    await other.cloud.sync();
    expect(other.told.removed).toEqual([]);
    expect(other.names(id)).toBe("A B C");
  });

  it("logging out leaves only the sets of this computer", async () => {
    const { id, one } = await two(), { id: mine } = await one.lib.addSet("Mine");
    await one.lib.saveDoc(one.find(id, "A"), doc("Last"));
    await one.cloud.leave();
    expect(one.lib.sets.map((x) => x.id)).toEqual([mine]);
    expect(await one.lib.store.all("cards")).toEqual([]);
    expect(one.cloud.user).toBeNull();
    const again = await computer(await login());
    await again.cloud.download(id);
    expect(again.names(id)).toBe("Last B C");
  });

  it("the session ends: the set stays and says so", async () => {
    const { id, one, b } = await two();
    b.cookies.clear();
    await one.lib.saveDoc(one.find(id, "A"), doc("Later"));
    await one.cloud.sync(false);
    expect(one.cloud.stateOf(id)).toBe("login");
    for (const [k, v] of (await login()).cookies) b.cookies.set(k, v);
    await one.cloud.enter();
    await one.cloud.sync();
    expect(one.cloud.stateOf(id)).toBe("saved");
  });
});

async function login() {
  const { keyOf } = await import("../../server/testing"), b = s.browser();
  await b.call("POST", "login", { name: "Ada", key: keyOf("Ada") });
  return b;
}

describe("the order of cards", () => {
  it("puts what only one side has behind its neighbor", () => {
    const by = (a: string, b: string, ids: string) => arrangeBy([...a], [...b], new Set(ids)).join("");
    expect(by("abc", "axbc", "abcx")).toBe("axbc");
    expect(by("cba", "abxc", "abcx")).toBe("cbxa");
    expect(by("abc", "xabc", "abcx")).toBe("xabc");
    expect(by("abcd", "ab", "abc")).toBe("abc");
    expect(by("", "", "ab")).toBe("ab");
  });
  it("sums differ", () => expect(sumOf("ab")).not.toBe(sumOf("ba")));
});

describe("passwords", () => {
  it("are mixed with the name, whatever its case", async () => {
    const [a, b, c] = await Promise.all([passwordKey("Ada", "correct horse"), passwordKey("ada", "correct horse"), passwordKey("eve", "correct horse")]);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
  it("that are easy to guess are refused", () => {
    for (const p of ["short", "password123", "Passw0rd!!", "1234567890", "aaaaaaaaaaaa", "qwertyuiop1", "adabyron12", "abcdefghijk"]) expect(passwordProblem(p, "adabyron"), p).not.toBeNull();
    for (const p of ["correct horse battery", "moonlit-dragon-parade", "xK9#mQ2$vL", "vier alte Schuhe"]) expect(passwordProblem(p, "adabyron"), p).toBeNull();
  });
});
