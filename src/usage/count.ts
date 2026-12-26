// Counts which features are used, in memory, and sends the counts now and then. The only place that sends. It can't slow the
// editor down or break it: a message that fails is dropped, and nobody hears of it. What can be counted is in catalog.ts.

import { ABOUT, MOST, type AboutVisit, type Command, type Counted, type Event, type Menu, type Message, type More, type Value } from "./catalog";

declare const __VERSION__: string;

/** Sends to the server's /api/usage. `cookies`: only the question whether this browser was here before takes them along. */
export type Post = (path: "" | "/visit", body: string, cookies: boolean) => Promise<unknown>;
type Page = AboutVisit["page"];

/** Once in this many milliseconds, if there is something new. */
const EVERY = 5 * 60_000;

export class Visit {
  private readonly id = [...crypto.getRandomValues(new Uint8Array(8))].map((x) => x.toString(16).padStart(2, "0")).join("");
  private readonly counters = new Map<string, { event: string; value: string; more: string; times: number; seconds: number }>();
  /** What was sent in this visit: events, their values, and counters. */
  private readonly sent = new Set<string>();
  private readonly once = new Set<string>();
  private messages = 0;
  private view: { value: string; since: number } | null = null;
  private readonly start: number;

  constructor(readonly about: AboutVisit, private readonly post: Post, private readonly now: () => number = Date.now) {
    this.start = now();
    this.add("visit", about.page);
  }

  async ask(): Promise<void> {
    const r = (await this.post("/visit", "{}", true).catch(() => null)) as { last?: unknown; since?: unknown } | null;
    const one = <T extends string>(list: readonly T[], v: unknown): T => list.find((x) => x === v) ?? ("unknown" as T);
    this.about.last = one(ABOUT.last, r?.last);
    this.about.since = one(ABOUT.since, r?.since);
  }

  add(event: string, value: string, more = "", times = 1, seconds = 0): void {
    const key = `${event}/${value}/${more}`, c = this.counters.get(key) ?? { event, value, more, times: 0, seconds: 0 };
    c.times += times;
    c.seconds += seconds;
    this.counters.set(key, c);
  }

  /** Only the first time in this visit. */
  addOnce(event: string, value: string, more = ""): void {
    if (this.once.has(`${event}/${value}`)) return;
    this.once.add(`${event}/${value}`);
    this.add(event, value, more);
  }

  /** How long the visit has lasted. */
  range(): More<"first"> {
    const m = (this.now() - this.start) / 60_000;
    return m < 1 ? "under-1m" : m < 5 ? "1-5m" : m < 20 ? "5-20m" : "longer";
  }

  /** The view on show, while the window is in front; null when it isn't. */
  look(value: string | null): void {
    const { view } = this;
    if (view?.value === value) return;
    this.tick();
    this.view = value === null ? null : { value, since: this.now() };
  }

  /** Counts the time in the view until now. */
  private tick(): void {
    if (!this.view) return;
    const s = Math.min(3600, Math.round((this.now() - this.view.since) / 1000));
    if (s < 1) return;
    this.view.since = this.now();
    this.add("view", this.view.value, "", 0, s);
  }

  opened(value: string): void {
    this.add("view", value);
  }

  send(): void {
    this.tick();
    if (this.messages >= MOST.messages) this.counters.clear();
    const counts: Counted[] = [];
    for (const [key, c] of this.counters) {
      if (counts.length === MOST.counters) break;
      const value = `${c.event}/${c.value}`;
      const first = !this.sent.has(c.event) ? 3 : !this.sent.has(value) ? 2 : !this.sent.has(`${key}/`) ? 1 : 0;
      for (const k of [c.event, value, `${key}/`]) this.sent.add(k);
      counts.push([c.event, c.value, c.more, Math.min(10_000, c.times), Math.min(3600, c.seconds), first]);
      this.counters.delete(key);
    }
    if (!counts.length) return;
    this.messages++;
    const message: Message = { v: 1, visit: this.id, about: this.about, counts };
    void this.post("", JSON.stringify(message), false).catch(() => {});
    if (this.counters.size) this.send();
  }
}

// --- the visit of this page --------------------------------------------------------------------------

/** Null where nothing is counted: the dev server, tests, previews and copies of the site. */
let visit: Visit | null = null;

export function count<E extends Event>(event: E, value: Value<E>, ...more: [More<E>?]): void {
  visit?.add(event, value, more[0] as string | undefined);
}
export function countOnce<E extends Event>(event: E, value: Value<E>, ...more: [More<E>?]): void {
  visit?.addOnce(event, value, more[0] as string | undefined);
}
/** A command, where it was, and how it was started. */
export function command(id: Command, at: Menu | "pane" | "key" | "button" | "search", by: Value<"by">): void {
  count("command", id, at);
  count("by", by);
}
/** Counts something that finishes a card, and how long it took to get there. */
export function finish(): void {
  if (visit) countOnce("first", "finish", visit.range());
}
/** The first edit of the visit. True once. */
let edited = false;
export function firstEdit(): boolean {
  if (edited || !visit) return false;
  edited = true;
  countOnce("first", "edit", visit.range());
  return true;
}

/** Counts where something failed. Never why: a message can hold the name of a file or a card. */
export function failing<T>(where: Value<"error">, p: Promise<T>): Promise<T> {
  return p.catch((e: unknown) => {
    count("error", where);
    throw e;
  });
}

let shown: Value<"view"> | null = null;
const inFront = () => document.visibilityState === "visible" && document.hasFocus();
export function viewing(v: Value<"view">): void {
  if (v === shown) return;
  shown = v;
  visit?.opened(v);
  visit?.look(inFront() ? v : null);
}
export function loggedIn(yes: boolean): void {
  if (visit) visit.about.account = yes ? "yes" : "no";
}

const SITE = "dominion-generator.pages.dev";
/** The kinds of sites that are told apart. The address itself isn't sent. */
const FROM: [RegExp, AboutVisit["from"]][] = [
  [/(^|\.)google\.[a-z.]+$/, "google"], [/(^|\.)bing\.com$/, "bing"], [/(^|\.)duckduckgo\.com$/, "duckduckgo"], [/(^|\.)(reddit\.com|redd\.it)$/, "reddit"], [/(^|\.)discord(app)?\.com$/, "discord"],
  [/(^|\.)boardgamegeek\.com$/, "bgg"], [/(^|\.)github\.(com|io)$/, "github"], [/(^|\.)(youtube\.com|youtu\.be)$/, "youtube"],
];
export function fromOf(referrer: string, here: string): AboutVisit["from"] {
  let host = "";
  try {
    host = new URL(referrer).hostname;
  } catch {
    return "none";
  }
  return host === here ? "none" : FROM.find(([r]) => r.test(host))?.[1] ?? "other";
}
export function browserOf(agent: string): Pick<AboutVisit, "browser" | "system"> {
  const is = (r: RegExp) => r.test(agent);
  return {
    browser: is(/Edg/) ? "edge" : is(/OPR|SamsungBrowser|Vivaldi/) ? "other" : is(/Firefox|FxiOS/) ? "firefox" : is(/Chrome|CriOS/) ? "chrome" : is(/Safari/) ? "safari" : "other",
    system: is(/Android/) ? "android" : is(/iPhone|iPad|iPod/) ? "ios" : is(/Windows/) ? "windows" : is(/Mac OS X|Macintosh/) ? "mac" : is(/Linux|CrOS|X11/) ? "linux" : "other",
  };
}
export const widthOf = (w: number): AboutVisit["width"] => (w < 600 ? "under-600" : w < 900 ? "600-899" : w < 1400 ? "900-1399" : "1400-up");
export const languageOf = (l: string): string => /^([a-z]{2})(-|$)/.exec(l.toLowerCase())?.[1] ?? "other";

/** Starts counting on the real site. VITE_COUNT=1 turns it on in the dev server, to try it. */
export function startCounting(page: Page): void {
  if (visit || (location.hostname !== SITE && import.meta.env.VITE_COUNT !== "1")) return;
  try {
    // never the cookie of the login with the counts: sendBeacon would send it
    visit = new Visit({
      page, from: fromOf(document.referrer, location.hostname), ...browserOf(navigator.userAgent), width: widthOf(innerWidth), language: languageOf(navigator.language), version: __VERSION__,
      account: "no", last: "unknown", since: "unknown",
    }, async (path, body, cookies) => {
      const r = await fetch(`/api/usage${path}`, { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true, credentials: cookies ? "same-origin" : "omit" });
      return path && r.ok ? r.json() : null;
    });
    const v = visit;
    void v.ask();
    const leave = () => {
      v.look(null);
      v.send();
    };
    document.addEventListener("visibilitychange", () => (document.hidden ? leave() : v.look(inFront() ? shown : null)));
    window.addEventListener("pagehide", leave);
    window.addEventListener("blur", () => v.look(null));
    window.addEventListener("focus", () => v.look(shown));
    setInterval(() => v.send(), EVERY);
  } catch (e) {
    console.error(e);
  }
}
