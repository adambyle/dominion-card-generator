import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MOST as MOST_TILES } from "../app/gallery";
import { CARD_COLORS, newDoc, SET_ICONS } from "../editor/model";
import { CHECK_GROUPS, PREF_GROUPS } from "../editor/prefs";
import { PAPERS } from "../library/sheet";
import { LANDSCAPE_TYPES } from "../render/landscape";
import { CATALOG, known, knownAbout, MOST, type AboutVisit, type Message } from "./catalog";
import { browserOf, fromOf, languageOf, Visit, widthOf } from "./count";
import { choiceOf, formatOf, SETTING_IDS, settingOf } from "./names";
import { shapeOfSet } from "./shape";

const about = (): AboutVisit => ({ page: "app", from: "none", browser: "chrome", system: "windows", width: "1400-up", language: "en", version: "0123abc", account: "no", last: "unknown", since: "unknown" });
const visitOf = (answer: unknown = { last: "week", since: "month" }) => {
  const sent: { path: string; message: Message; cookies: boolean }[] = [], clock = { now: 0 };
  const visit = new Visit(about(), async (path, body, cookies) => {
    sent.push({ path, message: JSON.parse(body) as Message, cookies });
    if (answer instanceof Error) throw answer;
    return answer;
  }, () => clock.now);
  return { visit, sent, clock, counts: () => sent.filter((s) => !s.path).flatMap((s) => s.message.counts) };
};
const source = (dir: string): string => readdirSync(dir, { withFileTypes: true }).map((f) => (f.isDirectory() ? source(`${dir}/${f.name}`) : /(?<!\.test)\.ts$/.test(f.name) && dir !== "src/usage" ? readFileSync(`${dir}/${f.name}`, "utf8") : "")).join("\n");

describe("the catalog", () => {
  it("knows its own words and nothing else", () => {
    expect(known("export", "png", "set")).toBe(true);
    expect(known("edit", "title", "")).toBe(true);
    for (const [e, v, m] of [["export", "png", "My secret set"], ["edit", "Witch", ""], ["edit", "title", "Witch"], ["title", "x", ""], ["constructor", "name", ""], ["__proto__", "x", ""], [1, 2, 3]]) expect(known(e, v, m)).toBe(false);
    expect(knownAbout("language", "Hi there")).toBe(false);
    expect(knownAbout("version", "ignore all")).toBe(false);
  });

  it("has only short plain words, no twins", () => {
    for (const e of Object.values(CATALOG) as { value: readonly string[]; more?: readonly string[] }[]) for (const list of [e.value, e.more ?? []]) {
      expect(new Set(list).size).toBe(list.length);
      for (const v of list) expect(v).toMatch(/^[a-z0-9-]{1,24}$/);
    }
  });

  it("has what the app offers", () => {
    const has = (list: readonly string[], all: Iterable<string>) => expect([...all].filter((x) => !list.includes(x))).toEqual([]);
    has(CATALOG.setting.more, [...LANDSCAPE_TYPES.filter((t) => t !== "study"), "study", ...CARD_COLORS, ...SET_ICONS.map(([k]) => k)]);
    has(CATALOG.preference.value, [...PREF_GROUPS, ...CHECK_GROUPS].flatMap((g) => g.prefs));
    has(CATALOG.print.more, Object.keys(PAPERS));
    has(CATALOG.share.more, Array.from({ length: MOST_TILES ** 2 }, (_, i) => `${Math.floor(i / MOST_TILES) + 1}x${(i % MOST_TILES) + 1}`));
  });

  it("nothing here looks at the library or the editor, but for the shape of a set", () => {
    for (const f of ["catalog.ts", "count.ts", "names.ts", "page.ts"]) expect(readFileSync(`src/usage/${f}`, "utf8")).not.toMatch(/from "\.\.\//);
  });
});

describe("names", () => {
  it("never pass on what isn't fixed", () => {
    expect(formatOf("Restore Secret draft")).toBeNull();
    expect(formatOf("Move title")).toEqual(["move-line"]);
    expect(formatOf("Move text box")).toEqual(["move-text-box"]);
    expect(formatOf("Automatic text box")).toEqual(["reset", "text-box"]);
    expect(settingOf("count.type.Secret")).toBe("count-own-type");
    expect(settingOf("piece.3.dx")).toBe("symbol-place");
    expect(settingOf("Secret")).toBeNull();
    expect(choiceOf("color1", "own:1234", true)).toBe("own");
    expect(choiceOf("tune.name", "Secret", false)).toBe("changed");
    expect(choiceOf("shape", "Secret", true)).toBe("changed");
    expect(choiceOf("icon", "", true)).toBe("none");
    expect([choiceOf("shape", "mat", true), choiceOf("outline", "#b3262b", true)]).toEqual(["mat", "changed"]);
  });

  it("cover every setting of the panes", () => {
    const text = ["inspector", "colormenu", "setpane", "tuner"].map((f) => readFileSync(`src/app/${f}.ts`, "utf8")).join("\n");
    const found = [...text.matchAll(/id: "([^"]+)", type: "(?:number|select|segments|text|color|swatches)"/g)].map((m) => m[1]!);
    expect(found.length).toBeGreaterThan(15);
    expect(found.filter((id) => !settingOf(id))).toEqual([]);
    expect(Object.values(CATALOG.setting.value).filter((v) => !Object.values(SETTING_IDS).includes(v))).toEqual([]);
  });

  it("are steps that the editor still has", () => {
    const all = source("src");
    const steps = [...readFileSync("src/usage/names.ts", "utf8").split("const RESETS")[0]!.matchAll(/(?:"([A-Z][^"]+)"|\b([A-Z][a-z]+)): "/g)].map((m) => m[1] ?? m[2]!);
    expect(steps.length).toBeGreaterThan(15);
    expect(steps.filter((s) => !all.includes(`"${s}"`) && !/^(Move|Resize) text box$/.test(s))).toEqual([]);
  });
});

describe("a visit", () => {
  it("adds up, and says what is new in it", () => {
    const { visit, sent, counts } = visitOf();
    visit.add("export", "png", "set");
    visit.add("export", "png", "set");
    visit.add("export", "png", "card");
    visit.add("export", "pdf", "card");
    visit.send();
    expect(counts()).toEqual([["visit", "app", "", 1, 0, 3], ["export", "png", "set", 2, 0, 3], ["export", "png", "card", 1, 0, 1], ["export", "pdf", "card", 1, 0, 2]]);
    visit.send();
    expect(sent).toHaveLength(1); // nothing new
    visit.add("export", "png", "set");
    visit.send();
    expect(sent[1]!.message.counts).toEqual([["export", "png", "set", 1, 0, 0]]);
    expect(Object.keys(sent[0]!.message)).toEqual(["v", "about", "counts"]); // nothing that ties messages or visits together
    expect(sent.every((s) => !s.cookies)).toBe(true);
  });

  it("stays within its limits", () => {
    const { visit, sent } = visitOf();
    for (let i = 0; i < 150; i++) visit.add("x", String(i));
    visit.send();
    expect(sent.map((s) => s.message.counts.length)).toEqual([100, 51]);
    for (let i = 0; i < 40; i++) {
      visit.add("x", "0");
      visit.send();
    }
    expect(sent).toHaveLength(MOST.messages);
  });

  it("measures the time in a view while the window is in front", () => {
    const { visit, clock, counts } = visitOf();
    visit.opened("card");
    visit.look("card");
    clock.now = 60_000;
    visit.look(null);
    clock.now = 600_000;
    visit.look("card");
    clock.now = 630_000;
    visit.send();
    expect(counts().find(([e]) => e === "view")).toEqual(["view", "card", "", 1, 90, 3]);
    clock.now = 640_000;
    visit.send();
    expect(counts().at(-1)).toEqual(["view", "card", "", 0, 10, 0]);
  });

  it("asks with cookies whether it was here before; a server that fails changes nothing", async () => {
    const good = visitOf();
    await good.visit.ask();
    expect(good.sent[0]).toMatchObject({ path: "/visit", cookies: true });
    expect(good.visit.about).toMatchObject({ last: "week", since: "month" });
    for (const answer of [null, { last: "<b>", since: 4 }, new Error("offline")]) {
      const bad = visitOf(answer);
      await bad.visit.ask();
      bad.visit.send();
      expect(bad.visit.about).toMatchObject({ last: "unknown", since: "unknown" });
    }
  });

  it("tells kinds of sites, browsers and windows apart, never more", () => {
    expect(["https://www.google.co.uk/", "https://old.reddit.com/r/x?secret", "https://evil.test/google.com", "https://notreddit.com/", "", "https://cards.test/about"].map((r) => fromOf(r, "cards.test"))).toEqual(["google", "reddit", "other", "other", "none", "none"]);
    expect(browserOf("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 Edg/140.0")).toEqual({ browser: "edge", system: "windows" });
    expect(browserOf("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15")).toEqual({ browser: "safari", system: "mac" });
    expect([languageOf("en-US"), languageOf("de"), languageOf("fil"), widthOf(599), widthOf(900)]).toEqual(["en", "de", "other", "under-600", "900-1399"]);
  });
});

describe("the shape of a set", () => {
  it("is only ranges", () => {
    const card = (doc: object) => ({ id: "c", setId: "s", pos: 0, created: 1, modified: 1, doc: { ...newDoc(), title: [{ t: "c", c: "Q" }], ...doc } }) as never;
    const shape = shapeOfSet({ id: "s", name: "Secret", created: 1, modified: 1, colors: [{}, {}] } as never, [card({}), card({ art: { id: "a" }, shape: "landscape", text: { body: 60 } }), card({ back: "self", layout: { portrait: { title: { dx: 4 } } } })]);
    expect(shape).toMatchObject({ cards: "2-10", landscapes: "1", "with-art": "1", "own-colors": "2-10", "own-backs": "0", "own-sizes": "1", "moved-by-hand": "1", linked: "0" });
    for (const [k, v] of Object.entries(shape)) expect(known("set", k, v)).toBe(true);
  });
});
