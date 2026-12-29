// The connection of this browser to the room of a set that several people may edit (server/room.ts). The library stays the
// place the app works with, as in sync.ts: what differs from the server's state (`Base`) was changed here and is sent, one
// message at a time. What others do is made to the server's state, and what isn't sent yet is put on top of it again. So a lost
// connection costs nothing, and nothing is sent twice: first comes what was missed, and only what still differs then is sent.
// One tab is connected; the others see what it writes to the library, and it sends what they write.

import type { Write } from "../library/db";
import type { CardRecord, Library, SetRecord } from "../library/library";
import { same } from "../editor/changes";
import { CloudError } from "./api";
import { applyToCard, applyToSet, diffCard, diffSet, HOLD, lineOf, linesOf, mergeCard, movesOf, SET_RULES, type FromRoom, type Person, type Place, type SetOp, type ToRoom } from "./ops";
import { cleanCloudCard, picturesIn, type CloudCard, type CloudSet } from "./records";
import type { Known, News } from "./sync";

export interface LiveSocket {
  onopen: (() => void) | null;
  onmessage: ((e: { data: string }) => void) | null;
  onclose: ((e: { code: number }) => void) | null;
  send(data: string): void;
  close(): void;
}
/** Between the tabs of this browser. */
export interface LiveChannel {
  onmessage: ((e: { data: unknown }) => void) | null;
  postMessage(v: unknown): void;
  close(): void;
}
/** What tabs tell each other: where the user is, from the tab that has it; who else is there, from the one that is connected; and
 *  a new tab asks for that. */
type TabTalk = { at: Place | null } | { people: Person[]; typing: [string, { who: string; until: number }][] } | { ask: true };

export interface LiveTools {
  channel?(name: string): LiveChannel;
  connect(path: string): LiveSocket;
  /** Runs something in one tab at a time, once no other tab does; `signal` gives up waiting. */
  hold(name: string, signal: AbortSignal, f: () => Promise<void>): Promise<void>;
}
export const browserTools = (): LiveTools => ({
  ...("BroadcastChannel" in globalThis ? { channel: (name: string) => new BroadcastChannel(name) as unknown as LiveChannel } : {}),
  connect: (path) => new WebSocket(new URL(`/api/${path}`, location.href.replace(/^http/, "ws"))) as unknown as LiveSocket,
  hold: async (name, signal, f) => {
    if (navigator.locks) await navigator.locks.request(name, { signal }, f);
    else await f();
  },
});

/** The set as the server has it. */
export interface Base {
  /** Null if that isn't known. */
  set: CloudSet | null;
  cards: Map<string, CloudCard>;
}

/** What the rest of the cloud (sync.ts) does for a connection. */
export interface LiveHost {
  lib: Library;
  known(): Known;
  /** Reads again what other tabs wrote and noted. */
  reread(): Promise<void>;
  path(): string;
  /** Nothing else changes the library because of the cloud meanwhile. */
  alone<T>(f: () => Promise<T>): Promise<T>;
  pull(news: News, base: Base, late: boolean): Promise<void>;
  write(w: Write): Promise<void>;
  /** What `Known.sending` says of a card that is sent, or of one that is gone. */
  sentSum(c: CloudCard | null): string;
  cardSum(c: CardRecord): string;
  cloudCard(c: CardRecord): CloudCard;
  cloudSet(s: SetRecord): CloudSet;
  partSums(s: CloudSet): Record<string, string>;
  /** Whether a card is still in another set of the cloud, which it has to leave first. */
  elsewhere(card: string): boolean;
  /** Cards have left the set on the server. Gives what is known of the sets that they are in now, where that changed. */
  left(cards: string[]): Known[];
  /** What waited for that can be sent. */
  go(): void;
  /** Pictures that the server doesn't have for sure; and smaller ones in place of those that are too large. */
  unsent(pictures: string[]): string[];
  shrink(cards: CardRecord[]): Promise<void>;
  /** Tells whether there were any. */
  sendPictures(): Promise<boolean>;
  getPictures(): Promise<void>;
  /** Versions may have been kept on the server. */
  getKept(): void;
  /** Keeps what was changed here as a version, as somebody else's change takes its place. */
  keepVersion(card: CardRecord): Promise<void>;
  held(who: string): void;
  changed(): void;
  failed(e: CloudError | null): void;
  /** The room is closed to this user, or couldn't be reached: the server says how it goes on. */
  ask(): void;
}

const GONE = "", DIFFERS = "-";
/** In place of a card's sum: it goes to the server once more, as somebody may have taken it from there at the same moment. */
export const CHECK = "check";
/** Between two messages; a sign of life; the longest wait for an answer; after a refusal; the longest wait before trying to connect again. */
const PACE = 100, LIFE = 25_000, ANSWER = 10_000, REFUSED = 60_000, LONGEST = 30_000;
/** From a move of the user until the others are told: about as long as text takes, so that the caret comes with it. */
const MOVED = 150;
const CARDS = 40, SIZE = 300_000;

export class LiveSet {
  readonly client = crypto.randomUUID();
  /** Whether this is the tab that is connected, and whether it is and has all there is. */
  holds = false;
  on = false;
  private base: Base = { set: null, cards: new Map() };
  private want: string[] = [];
  private socket: LiveSocket | null = null;
  private news: (FromRoom & { t: "news" })["cards"] = [];
  private flying: { n: number; sums: Map<string, string> } | null = null;
  private n = 0;
  /** What differs since it is connected isn't sent yet: it may be old. */
  private late = true;
  private sentAt = 0;
  private failures = 0;
  over = false;
  private readonly stopped = new AbortController();
  private release = (): void => {};
  private turn: Promise<unknown> = Promise.resolve();
  private scanning = false;
  private noting = false;
  private timers: Partial<Record<"scan" | "connect" | "life" | "answer" | "refused" | "place", ReturnType<typeof setTimeout>>> = {};
  /** What the server doesn't take: cards with the state they had, and "" for the set itself. */
  private refused = new Map<string, string>();
  private typing = new Map<string, { who: string; until: number }>();

  /** Who else has the set open. */
  people: Person[] = [];
  /** Where the user is, in whichever tab, whether this is the tab, and what the room knows of it. */
  private place: Place | null | undefined;
  private leads = false;
  private told: Place | null = null;
  private readonly tabs: LiveChannel | null;

  constructor(readonly id: string, private readonly host: LiveHost, private readonly tools: LiveTools) {
    this.tabs = tools.channel?.(`dcg.live.${id}`) ?? null;
    if (this.tabs) this.tabs.onmessage = (e) => this.heard(e.data as TabTalk);
    this.say({ ask: true });
    void tools.hold(`dcg.live.${id}`, this.stopped.signal, async () => {
      if (this.over) return;
      await host.reread();
      if (this.over) return;
      this.holds = true;
      this.begin();
      this.connect();
      await new Promise<void>((ok) => (this.release = ok));
    }).catch((e: unknown) => {
      if (!this.over) console.error(e);
    });
  }

  stop(): void {
    this.over = true;
    this.on = false;
    this.holds = false;
    for (const t of Object.values(this.timers)) clearTimeout(t);
    this.stopped.abort();
    this.release();
    this.socket?.close();
    this.socket = null;
    this.people = [];
    this.tabs?.close();
  }

  /** Who is typing in a line of a card, if somebody else is. */
  typist(card: string, part: string | number): string | null {
    const t = this.typing.get(lineOf(card, part));
    return t && t.until > Date.now() ? t.who : null;
  }

  // --- who is there, and where -------------------------------------------------------------------------------

  /** The user is there now; null: the set isn't open. `front`: this is the window the user works in.
   *  A tab beside it says nothing, unless no tab has said anything yet. */
  goes(at: Place | null, front: boolean): void {
    if (this.over || (!front && !this.leads && this.place !== undefined) || (this.leads && same(at, this.place))) return;
    this.leads = true;
    this.place = at;
    this.say({ at });
    this.moved();
  }
  private say(m: TabTalk): void {
    if (!this.over) this.tabs?.postMessage(m);
  }
  private heard(m: TabTalk): void {
    if (this.over) return;
    if ("at" in m) {
      [this.leads, this.place] = [false, m.at];
      this.moved();
    } else if ("ask" in m) {
      if (this.holds) this.share();
    } else if (!this.holds) {
      [this.people, this.typing] = [m.people, new Map(m.typing)];
      this.host.changed();
    }
  }
  private share(): void {
    this.say({ people: this.people, typing: [...this.typing].filter(([, t]) => t.until > Date.now()) });
  }
  private moved(): void {
    if (!this.on || this.timers.place) return;
    this.timers.place = setTimeout(() => {
      delete this.timers.place;
      const at = this.place ?? null;
      if (!this.on || same(at, this.told)) return;
      this.told = at;
      this.send({ t: "at", at });
    }, MOVED);
  }
  private setPeople(people: Person[]): void {
    if (same(people, this.people)) return;
    this.people = people;
    this.share();
  }
  private types(line: string, who: string): void {
    this.typing.set(line, { who, until: Date.now() + HOLD });
  }

  // --- the server's state ---------------------------------------------------------------------------------

  private here(): CardRecord[] {
    return this.host.lib.cardsOf(this.id);
  }
  private own(): CloudSet | null {
    const s = this.host.lib.set(this.id);
    return s ? this.host.cloudSet(s) : null;
  }
  private dirty(k: Known, c: CardRecord): boolean {
    return k.cards[c.id]?.[1] !== this.host.cardSum(c);
  }

  /** Finds the server's state again from what was noted: a card that is as it was then is that itself. */
  private begin(): void {
    const { lib } = this.host, k = this.host.known(), own = this.own();
    this.base = { set: null, cards: new Map() };
    this.want = [];
    for (const [id, [, sum]] of Object.entries(k.cards)) {
      const c = lib.card(id), here = c?.setId === this.id ? c : undefined;
      if (sum === GONE) continue;
      const was = k.bases?.[id] ?? (here && !this.dirty(k, here) ? this.host.cloudCard(here) : undefined);
      if (was) this.base.cards.set(id, was);
      else this.want.push(id); // also one that was moved away: what others change in it goes there
    }
    const same = own && Object.entries(this.host.partSums(own)).every(([p, sum]) => k.parts[p] === sum);
    if (k.set || same) this.base.set = { ...(k.set ?? own!), order: [...k.order] };
    else this.want.push("");
  }

  /** Notes the server's state of what differs from it here. */
  private note(k: Known): ["cloud", Known] {
    const bases = this.here().flatMap((c) => (this.dirty(k, c) && this.base.cards.has(c.id) ? [[c.id, this.base.cards.get(c.id)!] as const] : []));
    if (bases.length) k.bases = Object.fromEntries(bases);
    else delete k.bases;
    if (this.base.set) k.set = { ...this.base.set, order: [] };
    return ["cloud", k];
  }

  // --- the connection ---------------------------------------------------------------------------------------

  private connect(): void {
    clearTimeout(this.timers.connect);
    if (this.over || !this.holds || this.socket) return;
    let socket: LiveSocket;
    try {
      socket = this.tools.connect(`${this.host.path()}/live`);
    } catch (e) {
      console.error(e);
      return;
    }
    this.socket = socket;
    this.told = null;
    socket.onopen = () => this.hello();
    socket.onmessage = (e) => {
      if (this.socket !== socket) return;
      clearTimeout(this.timers.answer);
      if (e.data !== "pong") this.after(() => (this.socket === socket ? this.take(JSON.parse(e.data) as FromRoom) : undefined));
    };
    socket.onclose = () => {
      if (this.socket === socket) this.lost();
    };
    this.life();
  }
  private hello(): void {
    this.on = false;
    this.flying = null;
    this.news = [];
    this.send({ t: "hello", client: this.client, after: this.host.known().seq, want: this.want });
  }
  private send(m: ToRoom): void {
    try {
      this.socket?.send(JSON.stringify(m));
    } catch {
      this.lost();
    }
  }
  private life(): void {
    clearTimeout(this.timers.life);
    this.timers.life = setTimeout(() => {
      if (!this.socket) return;
      try {
        this.socket.send("ping");
      } catch {
        return this.lost();
      }
      this.expect();
      this.life();
    }, LIFE);
  }
  /** Something has to come now: a connection can be dead without a sign of it. */
  private expect(): void {
    clearTimeout(this.timers.answer);
    this.timers.answer = setTimeout(() => this.lost(), ANSWER);
  }
  private lost(): void {
    const { socket } = this;
    this.socket = null;
    socket?.close();
    [this.on, this.flying] = [false, null];
    clearTimeout(this.timers.life);
    clearTimeout(this.timers.answer);
    if (this.over) return;
    this.setPeople([]);
    this.failures++;
    clearTimeout(this.timers.connect);
    this.timers.connect = setTimeout(() => this.connect(), Math.min(LONGEST, 500 * 2 ** this.failures) * (0.5 + Math.random() / 2));
    if (this.down) {
      this.host.failed(this.down);
      if (this.failures % 4 === 2) this.host.ask(); // it may not be edited live any more
    }
    this.host.changed();
  }
  /** Why nothing is sent, if it couldn't connect more than once. */
  get down(): CloudError | null {
    return this.holds && !this.on && this.failures > 1 ? new CloudError("offline", "No connection to the server.") : null;
  }
  /** Tries again at once: the network is back, or the window. */
  wake(): void {
    if (this.holds && !this.socket) this.connect();
  }

  /** One after the other, as they came. */
  private after(f: () => Promise<void> | undefined): void {
    this.turn = this.turn.then(f).catch((e: unknown) => {
      console.error(e);
      this.lost(); // from the last thing that is noted
      if (this.holds) this.begin();
    });
  }

  // --- what comes ---------------------------------------------------------------------------------------------

  private async take(m: FromRoom): Promise<void> {
    if (this.over) return;
    if (m.t === "end") {
      this.stop();
      this.host.ask();
    } else if (m.t === "news") {
      this.news.push(...m.cards);
      if (m.more) return;
      const cards: News["cards"] = new Map(this.news.map((c) => [c.id, c]));
      this.news = [];
      await this.host.alone(() => this.host.pull({ after: m.seq, set: m.set, cards }, this.base, true));
      this.want = [];
      await this.host.write({ put: [this.note(this.host.known())] });
      [this.on, this.late, this.failures] = [true, true, 0];
      this.host.failed(null);
      this.moved();
      this.pictures(true);
      this.host.getKept();
      this.scan();
    } else if (m.t === "people") this.setPeople(m.people.filter((p) => p.client !== this.client));
    else if (m.t === "pictures") this.pictures(false);
    else if (m.t === "no") await this.host.alone(() => this.refuse(m));
    else if (m.t === "op") {
      if (!this.on) return;
      if (m.was !== this.host.known().seq) return this.hello(); // something is missing
      await this.host.alone(() => (m.client === this.client && m.n === this.flying?.n ? this.confirmed(m) : this.theirs(m)));
      if (m.agent) this.host.getKept();
      this.scan();
    }
    this.host.changed();
  }

  /** Makes a change to the server's state. Tells which cards it was about, null for those that are gone. */
  private advance(m: FromRoom & { t: "op" }): Map<string, CloudCard | null> {
    const { cards } = this.base, out = new Map<string, CloudCard | null>();
    const set = structuredClone(this.base.set); // what was noted of it stays as it was
    for (const op of m.ops) {
      if (set) applyToSet(set, op);
      if (op.do === "card") out.set(op.id, cleanCloudCard(op.card));
      else if (op.do === "gone") out.set(op.id, null);
      else if (op.do === "edit") {
        const was = out.get(op.id) ?? cards.get(op.id);
        if (was) out.set(op.id, applyToCard(was, op));
      }
    }
    for (const [id, card] of out) card ? cards.set(id, card) : cards.delete(id);
    this.base.set = set;
    return out;
  }

  /** What was sent from here has its place now. */
  private async confirmed(m: FromRoom & { t: "op" }): Promise<void> {
    const { host } = this, { lib } = host, k = host.known(), { sums } = this.flying!, put: NonNullable<Write["put"]> = [];
    const left: string[] = [];
    const edited = new Set(m.ops.flatMap((o) => (o.do === "card" ? [o.id] : [])));
    for (const [id, card] of this.advance(m)) {
      if (!card) {
        delete k.cards[id];
        left.push(id);
        continue;
      }
      let c = lib.card(id);
      if (c && c.setId !== this.id) c = undefined;
      const diff = c && diffCard(id, card, host.cloudCard(c));
      if (c && diff && edited.has(id) && sums.get(id) === host.cardSum(c)) { // the room corrected it
        c = { ...c, ...card };
        put.push(["cards", c]);
      }
      k.cards[id] = [m.at[id]!, c && !diff ? host.cardSum(c) : c && put.some(([, r]) => r === c) ? host.cardSum(c) : DIFFERS];
    }
    this.flying = null;
    this.late = false;
    delete k.sending;
    this.noteSet(k, m);
    k.seq = m.seq;
    this.sums(k);
    await host.write({ put: [...put, this.note(k), ...host.left(left).map((x): ["cloud", Known] => ["cloud", x])] });
    if (left.length) host.go();
  }
  private noteSet(k: Known, m: FromRoom & { t: "op" }): void {
    if (m.set === undefined || !this.base.set) return;
    [k.setSeq, k.order, k.parts] = [m.set, this.base.set.order, this.host.partSums(this.base.set)];
  }
  /** Where nothing differs but the way it is written, what is here counts. */
  private sums(k: Known): void {
    const own = this.own();
    if (own && this.base.set && !diffSet(this.base.set, own).length) k.parts = { ...k.parts, ...this.host.partSums(own) };
  }

  /** Somebody else changed something. */
  private async theirs(m: FromRoom & { t: "op" }): Promise<void> {
    const { host } = this, { lib } = host, k = host.known(), before = new Map(this.base.cards);
    for (const line of m.ops.flatMap(linesOf)) this.types(line, m.who);
    this.share();
    const touched = this.advance(m), cards = [...touched];
    if (m.set !== undefined || cards.some(([id, card]) => !card || lib.card(id)?.setId !== this.id || !before.has(id))) {
      const news: News["cards"] = new Map(cards.map(([id, doc]) => [id, { seq: m.at[id]!, doc, ...(m.own ? {} : { by: m.who }) }]));
      // it looks at what the server had before
      const base: Base = { set: this.base.set, cards: before };
      await host.pull({ after: m.seq, set: m.set === undefined ? null : { seq: m.set, doc: this.base.set! }, cards: news }, base, false);
      await host.write({ put: [this.note(host.known())] });
    } else { // only cards that are here: by far the most, and it has to be quick
      const put: NonNullable<Write["put"]> = [];
      for (const [id, card] of cards) {
        const c = lib.card(id)!, next: CardRecord = { id, setId: c.setId, pos: c.pos, ...mergeCard(id, before.get(id)!, host.cloudCard(c), card!) };
        put.push(["cards", next]);
        k.cards[id] = [m.at[id]!, diffCard(id, card!, host.cloudCard(next)) ? DIFFERS : host.cardSum(next)];
      }
      k.seq = m.seq;
      await host.write({ put });
      await host.write({ put: [this.note(k)] });
    }
    if (picturesIn(JSON.stringify(m.ops)).length) this.pictures(false);
  }

  /** The room doesn't take what was sent. */
  private async refuse(m: FromRoom & { t: "no" }): Promise<void> {
    const { host } = this, { lib } = host;
    if (this.flying?.n !== m.n) return;
    const { sums } = this.flying;
    this.flying = null;
    delete host.known().sending;
    if (m.code === "slow") return this.later(2000);
    if (m.code !== "held") {
      for (const id of m.cards ?? [""]) this.refused.set(id, sums.get(id) ?? "");
      clearTimeout(this.timers.refused);
      this.timers.refused = setTimeout(() => {
        this.refused.clear();
        this.scan();
      }, REFUSED);
      host.failed(new CloudError(m.code, m.message));
      return this.later(0);
    }
    // two began in one line at the same time: the first to arrive has it
    const put = new Map<string, CardRecord>(), set = lib.set(this.id);
    let ofSet: SetRecord | null = null;
    for (const { line, who } of m.lines ?? []) {
      this.types(line, who);
      if (line === SET_RULES) {
        if (set && !this.late) ofSet = { ...set, rules: this.base.set?.rules }; // else it goes there when the line is free
        continue;
      }
      const at = line.lastIndexOf(" "), [id, part] = [line.slice(0, at), line.slice(at + 1)], c = put.get(id) ?? lib.card(id), was = this.base.cards.get(id)?.doc;
      if (!c || !was) continue;
      if (this.late && !put.has(id)) await host.keepVersion(c); // it was written while there was no connection
      const doc = { ...c.doc, elements: c.doc.elements.map((e) => (String(e.id) === part ? { ...e, nodes: was.elements.find((x) => x.id === e.id)?.nodes ?? e.nodes } : e)) };
      if (part in was) Object.assign(doc, { [part]: (was as unknown as Record<string, unknown>)[part] });
      put.set(id, { ...c, doc });
    }
    await host.write({ put: [...(ofSet ? [["sets", ofSet] as ["sets", SetRecord]] : []), ...[...put.values()].map((c): ["cards", CardRecord] => ["cards", c])] });
    host.held(m.lines?.[0]?.who ?? "Somebody");
    this.later(0);
  }

  // --- what goes ------------------------------------------------------------------------------------------------

  private later(ms: number): void {
    clearTimeout(this.timers.scan);
    this.timers.scan = setTimeout(() => this.scan(), ms);
  }
  /** Sends what changed here, if anything did. */
  scan(): void {
    if (this.holds && !this.on && !this.noting) { // the window may be closed before there is a connection
      this.noting = true;
      this.after(async () => {
        this.noting = false;
        if (this.holds && !this.on) await this.host.write({ put: [this.note(this.host.known())] });
      });
    }
    if (!this.on || this.flying || this.scanning) return;
    const wait = this.sentAt + PACE - Date.now();
    if (wait > 0) return this.later(wait);
    this.scanning = true;
    this.after(async () => {
      this.scanning = false;
      if (this.on && !this.flying) await this.host.alone(() => this.give());
      this.host.changed();
    });
  }

  /** The set's rules, written while there was no connection, go when nobody else is typing in them. */
  private waits(op: SetOp): boolean {
    return this.late && linesOf(op).includes(SET_RULES) && !!this.typist("", "rules");
  }

  /** What the server doesn't have, in parts. */
  private diff(): SetOp[] {
    const { host } = this, k = host.known(), here = this.here(), ops: SetOp[] = [], { set, cards } = this.base;
    if (!set || !this.own()) return [];
    const ids = new Set(here.map((c) => c.id)), there = Object.keys(k.cards).filter((id) => k.cards[id]![1] !== GONE);
    for (const id of there) if (!ids.has(id)) ops.push({ do: "gone", id, ...(host.lib.card(id) ? { seen: k.seq } : {}) });
    const onServer = set.order.filter((id) => ids.has(id)), known = new Set(onServer);
    for (const m of movesOf(onServer, here.map((c) => c.id).filter((id) => known.has(id)))) ops.push({ do: "move", ...m });
    if (!this.refused.has("")) ops.push(...diffSet(set, this.own()!).filter((op) => !this.waits(op)));
    let after: string | null = null, size = 0, n = 0;
    for (const c of here) {
      const was = cards.get(c.id), isThere = known.has(c.id);
      if (n < CARDS && size < SIZE && this.dirty(k, c) && this.refused.get(c.id) !== host.cardSum(c)) {
        const card = host.cloudCard(c), op: SetOp | null = k.cards[c.id]?.[1] === CHECK ? { do: "card", id: c.id, card, seen: k.seq } : was ? diffCard(c.id, was, card) : (k.cards[c.id] && k.cards[c.id]![1] !== GONE) || host.elsewhere(c.id) ? null : { do: "card", id: c.id, card, after, seen: k.seq };
        if (op) {
          ops.push(op);
          n++;
          size += JSON.stringify(op).length;
          if (op.do === "card") after = c.id;
        } else if (was) k.cards[c.id] = [k.cards[c.id]?.[0] ?? 0, host.cardSum(c)]; // only written in another way
      }
      if (isThere) after = c.id;
    }
    return ops;
  }

  private async give(): Promise<void> {
    const { host } = this, k = host.known();
    let ops = this.diff();
    const pictures = host.lib.set(this.id)?.noPictures ? [] : host.unsent(picturesIn(JSON.stringify(ops)));
    if (pictures.length) {
      await host.shrink(this.here().filter((c) => ops.some((o) => "id" in o && o.id === c.id)));
      ops = this.diff();
      k.filled = false;
    }
    this.sums(k);
    const { set } = this.base, mine = this.own();
    if (this.late && set && mine && diffSet(set, mine).some((op) => this.waits(op))) this.later(HOLD);
    else if (!ops.length) this.late = false;
    if (!ops.length) {
      return;
    }
    // if the connection is lost before the answer comes, the room may have it all the same
    k.sending = { cards: Object.fromEntries(ops.flatMap((o) => (o.do === "gone" ? [[o.id, [host.sentSum(null)]]] : o.do === "card" ? [[o.id, [host.sentSum(o.card)]]] : []))), sets: [] };
    await host.write({ put: [this.note(k)] });
    if (!this.on) return;
    this.flying = { n: ++this.n, sums: new Map(this.here().map((c) => [c.id, host.cardSum(c)])) };
    this.sentAt = Date.now();
    this.send({ t: "op", n: this.n, ops });
    this.expect();
    if (pictures.length) this.pictures(false, true);
  }

  private carrying: Promise<void> = Promise.resolve();
  /** Gets and sends pictures beside everything else, as they take longer: a card goes to the others at once, and its picture follows. */
  private pictures(both: boolean, send = both): void {
    this.carrying = this.carrying.then(async () => {
      if (this.over) return;
      if (send && (await this.host.sendPictures())) this.send({ t: "pictures" });
      if (both || !send) await this.host.getPictures();
      this.host.changed();
    }).catch((e: unknown) => this.host.failed(e instanceof CloudError ? e : new CloudError("error", String(e))));
  }

  /** Until all that is here is on the server too, pictures as well. */
  async settled(changed: () => boolean): Promise<void> {
    this.wake();
    for (const end = Date.now() + 15_000; changed(); await new Promise((ok) => setTimeout(ok, 20))) {
      this.scan(); // or another tab does it
      if (this.over) throw new CloudError("ended", "You can no longer edit this set.");
      if (this.refused.size) throw new CloudError("full", "Some changes can't be saved to the cloud.");
      if ((!this.on && this.failures > 1) || Date.now() > end) throw new CloudError("offline", "No connection to the server.");
    }
    await this.carrying;
  }
  /** Until what has arrived is in the library. */
  quiet(): Promise<unknown> {
    return this.turn;
  }
}
