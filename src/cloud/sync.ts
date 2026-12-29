// Keeps sets in the cloud. The library stays the place the app works with; for each set in the cloud a record beside it
// says what the server had when they last met: a number for the set and for each card, and a sum of its content. What
// differs from that was changed here, and what has a higher number on the server was changed elsewhere. So nothing has
// to be noted when something changes, and a closed window or a lost connection costs nothing.
// A set of another user that this one may edit works the same, but its record says which grant leads to it (`via`).
// While several people may edit a set, it is saved by its connection to a room instead (live.ts).

import { SET_PARTS } from "../library/clean";
import { mergeRules } from "../library/ruletext";
import type { Write } from "../library/db";
import { renew, type CardRecord, type Library, type SetRecord, type TrashRecord, type VersionRecord } from "../library/library";
import { CloudError, type About, type Api, type CloudUser } from "./api";
import { browserTools, CHECK, LiveSet, type Base, type LiveHost, type LiveTools } from "./live";
import type { Person, Place } from "./ops";
import { applyToSet, diffSet, mergeCard, mergeOrder } from "./ops";
import { cardToCloud as cloudCard, cleanCloudCard, cleanCloudSet, picturesIn, setToCloud as cloudSet, type CloudCard, type CloudSet } from "./records";

/** What the server had of a set. */
export interface Known {
  id: string;
  user: string;
  /** For a set of another user: the grant that lets this one edit it, and the owner's name. */
  via?: string;
  by?: string;
  seq: number;
  /** The number of the set's own document, the sums of its parts, and the order of its cards. */
  setSeq: number;
  parts: Record<string, string>;
  order: string[];
  cards: Record<string, [seq: number, sum: string]>;
  /** False while the set is in the cloud without its pictures, and after that until this browser has sent the ones it has. */
  filled?: false;
  /** Sums of what was sent and never answered, by card, and of the set's own document. The server may have it: then it is this
   *  browser's own and no change from elsewhere. */
  sending?: { cards: Record<string, string[]>; sets: { parts: Record<string, string>; order: string }[] };
  /** Cards that were deleted elsewhere, and when that was seen. */
  orphans?: Record<string, number>;
  /** It is edited live. What the server has of the set's own document, and of the cards that differ from it here. */
  live?: true;
  set?: CloudSet;
  bases?: Record<string, CloudCard>;
  /** The number of the last version that came from the server: those it keeps before an agent changes a card. */
  kept?: number;
}

/** What changed in a set on the server; a card without a document is deleted, `by` somebody other than its owner if it says so. */
export interface News {
  after: number;
  set: { seq: number; doc: CloudSet } | null;
  cards: Map<string, { seq: number; doc: unknown; by?: string }>;
}

/** A set as the server lists it. */
export interface CloudEntry {
  id: string;
  name: string;
  seq: number;
  bytes: number;
  count: number;
  modified: number;
  deleted: number | null;
  /** How many others may edit it. */
  editors?: number;
  /** For a set of another user, as in `Known`. */
  via?: string;
  by?: string;
  /** It can't be reached right now. */
  closed?: number;
  /** It is edited live. */
  live?: boolean;
  /** The number of the last version that the server kept. */
  kept?: number | null;
}

/** What a set takes up, in bytes, and the account as a whole. */
export interface SetStorage {
  cards: number;
  pictures: { id: string; bytes: number }[];
  usage: { bytes: number; deleted: number };
  quota: number;
}

export interface CloudHooks {
  /** Saves what is being edited and reads the library again: another tab may have changed it. */
  fresh(): Promise<void>;
  /** The library was changed; `label` names the change if it didn't come from another computer. */
  applied(label?: string): Promise<void>;
  /** Something on show changed: who is logged in, the list of sets, the state. */
  changed(): void;
  /** Cards that were changed both here and elsewhere: the change from here is a version now. */
  conflicts(cards: string[]): void;
  /** A set was deleted elsewhere. It is among the recently deleted. */
  removed(name: string): void;
  /** The user can't edit another user's set any more, and it left the library. `copy`: what wasn't saved yet is in this new set. */
  ended(name: string, by: string, copy: SetRecord | null): void;
  /** Cards have more versions than before. */
  versions(): void;
  /** Pictures arrived for cards that are here already. */
  pictures(): void;
  /** Puts what others changed in the library (`Library.receive`) and on show. It is quicker than `applied`. */
  came(w: Write): Promise<void>;
  /** Somebody else is typing where the user began to at the same moment. */
  held(who: string): void;
  /** A smaller picture for the cloud, or null when it is fine as it is. */
  shrink(blob: Blob): Promise<Blob | null>;
}

const BATCH = 20, BATCH_SIZE = 150_000; // the free plan gives the server 10 ms for a request
/** `WAIT_TOGETHER`: for a set that others edit too. */
const WAIT = 10_000, WAIT_TOGETHER = 2000, WAIT_LONGEST = 60_000, RETRY = 60_000, RETRY_LATE = 600_000;
/** The server cuts off a request that takes too long, which mostly works the next time. After so many in a row it is something else. */
const SOON = 5;
/** How long the versions of a card stay that was deleted elsewhere: when it was moved, it comes back in another set, maybe much later. */
const ORPHANED = 7 * 86_400_000;
const GONE = "";
/** What there is no room for, or is not taken now. What makes room goes on all the same. */
const REFUSED = ["full", "ceiling", "large", "closed"];
export const CONFLICT_NAME = "Your change from this computer";
/** The other of two cards with one id: a card was moved and changed at the same time, and is in both sets now. The same name on
 *  every computer, so that they all make the same card of it. */
export const twinOf = (id: string, setId: string): string => `${sumOf(`${id} ${setId}`)}-${sumOf(`${setId} ${id}`)}`;
export const OTHER_NAME = "Change from another computer";
const PARTS = ["name", ...SET_PARTS, "noPictures"] as const;

/** A short sum of a text (cyrb53): enough to notice a change. */
export function sumOf(s: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${s.length.toString(36)}-${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`;
}

const docSums = new WeakMap<object, string>(); // a changed card gets a new document
function cardSum(c: Pick<CardRecord, "doc" | "link" | "reverse">): string {
  let s = docSums.get(c.doc);
  if (!s) docSums.set(c.doc, (s = sumOf(JSON.stringify(c.doc))));
  return `${s} ${c.link ?? ""} ${c.reverse ?? ""}`;
}
/** Whether two cards say the same, whatever the order they say it in. */
const plainCard = (c: CloudCard): string => JSON.stringify({ ...cleanCloudCard(c), created: 0, modified: 0 });
const sameCard = (a: CloudCard, b: CloudCard): boolean => plainCard(a) === plainCard(b);
const partSums = (s: CloudSet): Record<string, string> => Object.fromEntries(PARTS.map((k) => [k, sumOf(JSON.stringify(s[k]) ?? "")]));

/** The sum of a part when they last met. A record from before there was such a part has none: it was empty. */
const NOTHING = sumOf("");
const wasPart = (k: Known, p: string): string => k.parts[p] ?? NOTHING;

/** `ids` in the order of `first`; what that doesn't have goes behind the card it follows in `second`. */
export function arrangeBy(first: readonly string[], second: readonly string[], ids: ReadonlySet<string>): string[] {
  const out = first.filter((id) => ids.has(id)), has = new Set(out);
  let before = "";
  for (const id of [...second, ...ids]) {
    if (ids.has(id) && !has.has(id)) {
      out.splice(before ? out.indexOf(before) + 1 : second.includes(id) ? 0 : out.length, 0, id);
      has.add(id);
    }
    if (has.has(id)) before = id;
  }
  return out;
}

/** Both sides changed a list: the server's entries, and those it doesn't have. */
function bothOf<T>(server: T, mine: T): T {
  if (!Array.isArray(server) || !Array.isArray(mine)) return server ?? mine;
  const key = (x: { id?: string; type?: string }) => x.id ?? x.type?.toLowerCase();
  return [...server, ...mine.filter((x) => !server.some((y) => key(y) === key(x)))] as T;
}

async function inTurn<T>(items: readonly T[], at: number, f: (x: T) => Promise<void>): Promise<void> {
  const list = [...items];
  await Promise.all(Array.from({ length: at }, async () => {
    for (let x = list.shift(); x !== undefined; x = list.shift()) await f(x);
  }));
}

/** Only one tab talks to the server at a time. */
type Lock = <T>(f: () => Promise<T>) => Promise<T>;
function makeLock(): Lock {
  if (globalThis.navigator?.locks) return (f) => navigator.locks.request("dcg.cloud", f) as Promise<Awaited<ReturnType<typeof f>>>;
  let last: Promise<unknown> = Promise.resolve();
  return (f) => {
    const p = last.then(f);
    last = p.catch(() => {});
    return p;
  };
}

export type SetState = "local" | "saved" | "saving" | "waiting" | "login";

export class Cloud {
  /** Undefined until the server has said. */
  about: About | undefined;
  /** All sets of the account, deleted ones too. */
  sets: CloudEntry[] = [];
  /** Sets of others that the user may edit; null while the server can't tell. */
  shared: CloudEntry[] | null = null;
  /** Why the last try failed. */
  problem: CloudError | null = null;
  /** How often in a row the server failed without saying why. */
  private errors = 0;
  private known = new Map<string, Known>();
  private busy = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private since = 0;
  /** Pictures that are on the server for sure: the account's under "", those of others' sets by grant. */
  private sent = new Map<string, Set<string>>();
  /** Pictures of cards that came from elsewhere, by set. This browser has them, and the server may not. */
  private offers = new Map<string, Set<string>>();
  /** What was read of a set and isn't in the library yet, by set. A card that comes in one set and leaves another was moved. */
  private arriving = new Map<string, Promise<News>>();

  /** Connections to the sets that are edited live. */
  private live = new Map<string, LiveSet>();
  private place: { set: string | null; at: Place; front: boolean } | null = null;
  private turn: Promise<unknown> = Promise.resolve();

  constructor(private readonly lib: Library, readonly api: Api, private readonly hooks: CloudHooks, private readonly lock: Lock = makeLock(), private readonly tools: LiveTools | null = "WebSocket" in globalThis && "location" in globalThis ? browserTools() : null) {}

  get user(): CloudUser | null {
    return this.about && !this.about.off ? this.about.user : null;
  }

  // --- what the app shows -------------------------------------------------------------------------

  /** Whether a set is in the cloud. */
  has(id: string): boolean {
    const k = this.known.get(id);
    return !!k && (!this.user || k.user === this.user.id);
  }

  stateOf(id: string): SetState {
    if (!this.has(id)) return "local";
    if (!this.user) return this.about || this.changedHere(id) ? "login" : "saved";
    if (this.changedHere(id)) return this.busy || this.live.get(id)?.on ? "saving" : "waiting";
    return "saved";
  }

  /** Sets of the account that aren't in this browser. */
  get elsewhere(): CloudEntry[] {
    return [...this.sets.filter((s) => !s.deleted), ...(this.shared ?? []).filter((s) => !s.closed)].filter((s) => !this.isHere(s));
  }
  private isHere(s: CloudEntry): boolean {
    const k = this.known.get(s.id);
    return !!k && k.by === s.by;
  }

  /** The owner of a set that belongs to another user. */
  ownerOf(id: string): string | undefined {
    return this.has(id) ? this.known.get(id)!.by : undefined;
  }
  viaOf(id: string): string | undefined {
    return this.has(id) ? this.known.get(id)!.via : undefined;
  }
  /** Whether others edit the set too. */
  together(id: string): boolean {
    return this.has(id) && (!!this.known.get(id)!.via || !!this.sets.find((s) => s.id === id)?.editors);
  }

  /** Whether what others change arrives by itself. */
  isLive(id: string): boolean {
    return this.has(id) && !!this.known.get(id)!.live;
  }
  /** Who is typing in a line of a card, if somebody else is. */
  typist(card: string, part: string | number): string | null {
    return this.live.get(this.lib.card(card)?.setId ?? "")?.typist(card, part) ?? null;
  }

  /** Who is typing in the rules of a set, if somebody else is. */
  rulesTypist(set: string): string | null {
    return this.live.get(set)?.typist("", "rules") ?? null;
  }

  /** Who else has a set open that is edited live, and where they are. */
  peopleIn(id: string): readonly Person[] {
    return this.live.get(id)?.people ?? [];
  }
  /** Where the user is: in which set, and where in it. `front`: this is the window the user works in. */
  here(set: string | null, at: Place, front: boolean): void {
    this.place = { set, at, front };
    for (const [id, l] of this.live) l.goes(id === set ? at : null, front);
  }

  /** What the server lists for a set: null if it isn't there, undefined if that isn't known. */
  private entryOf(k: Known): CloudEntry | null | undefined {
    if (!k.via) return this.sets.find((s) => s.id === k.id) ?? null;
    const s = this.shared?.find((x) => x.id === k.id && x.by === k.by);
    if (!this.shared || s?.closed) return undefined;
    if (s) k.via = s.via!; // it may be shared anew
    return s ?? null;
  }
  private path(k: Known): string {
    return `sets/${encodeURIComponent(k.via ?? k.id)}`;
  }
  private sentOf(k: Known): Set<string> {
    return this.sent.get(k.via ?? "") ?? this.sent.set(k.via ?? "", new Set()).get(k.via ?? "")!;
  }
  private async missing(k: Known, pictures: string[]): Promise<string[]> {
    return (await this.api.call<{ missing: string[] }>("POST", `pictures${k.via ? `?set=${k.via}` : ""}`, { pictures })).missing;
  }

  private changedHere(id: string): boolean {
    return this.textsChanged(id) || (this.known.get(id)?.filled === false && !this.lib.set(id)?.noPictures);
  }
  /** Whether all but some pictures is saved. */
  lacksPictures(id: string): boolean {
    return this.changedHere(id) && !this.textsChanged(id);
  }
  private textsChanged(id: string): boolean {
    const k = this.known.get(id), s = this.lib.set(id);
    if (!k || !s) return !!k;
    const cards = this.lib.cardsOf(id);
    return !k.setSeq || this.changedCards(k, cards).length > 0 || this.goneCards(k, cards).length > 0 || this.setChanged(k, cloudSet(s, cards.map((c) => c.id)));
  }
  private changedCards(k: Known, cards: CardRecord[]): CardRecord[] {
    return cards.filter((c) => k.cards[c.id]?.[1] !== cardSum(c));
  }
  private goneCards(k: Known, cards: CardRecord[]): string[] {
    const here = new Set(cards.map((c) => c.id));
    return Object.keys(k.cards).filter((id) => !here.has(id) && k.cards[id]![1] !== GONE);
  }
  private setChanged(k: Known, s: CloudSet): boolean {
    return this.orderChanged(k, s.order) || Object.entries(partSums(s)).some(([p, sum]) => wasPart(k, p) !== sum);
  }
  private orderChanged(k: Known, order: string[]): boolean {
    const here = new Set(order);
    return k.order.filter((id) => here.has(id)).join() !== order.join();
  }

  // --- when -----------------------------------------------------------------------------------------

  /** Asks the server who is logged in, and catches up. */
  async start(): Promise<void> {
    await this.load();
    await this.sync();
  }

  /** The library was written to. */
  noticed(): void {
    for (const l of this.live.values()) l.scan();
    const changed = this.user ? [...this.known.keys()].filter((id) => this.has(id) && !this.known.get(id)!.live && this.changedHere(id)) : [];
    if (!changed.length) return;
    const now = Date.now(), wait = changed.some((id) => this.together(id)) ? WAIT_TOGETHER : WAIT;
    this.since ||= now;
    this.later(Math.min(wait, Math.max(0, this.since + WAIT_LONGEST - now)));
  }

  /** Saves without waiting if there is something to save: a card or the page is left. */
  hurry(): void {
    if (this.since) this.later(0);
  }

  /** Looks whether others changed something, and gets it. For a set that is edited together: it costs little when nothing did. */
  async look(): Promise<void> {
    if (!this.user || this.busy) return;
    try {
      await this.list();
    } catch {
      return; // the next save or `sync` says why
    }
    const news = [...this.known.values()].some((k) => {
      if (k.live && this.entryOf(k)?.live) return false;
      const s = this.has(k.id) ? this.entryOf(k) : undefined;
      return s === null || (!!s && (!!s.deleted || s.seq > k.seq));
    });
    if (news) await this.sync();
  }

  private later(ms: number, ask = false): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.sync(ask), ms);
  }

  /** Saves what changed here; with `ask`, also gets what changed elsewhere. Failures are kept in `problem`. */
  async sync(ask = true): Promise<boolean> {
    clearTimeout(this.timer);
    if (!this.about) {
      this.about = await this.api.call<About>("GET", "me").catch((e: unknown) => {
        if (e instanceof CloudError && e.code === "offline") this.later(RETRY, true); // no event tells when the server is back
        return undefined;
      });
      this.hooks.changed();
    }
    if (!this.user) return false;
    return this.exclusive(async () => {
      await this.syncAll(ask);
    }).then(() => true, () => false);
  }

  private async syncAll(ask: boolean): Promise<void> {
    if (ask) await this.list();
    await this.hooks.fresh();
    this.since = 0;
    let failed: unknown = null;
    // everything is read before anything is sent: a card that left one set may be in another
    for (const k of ask ? [...this.known.values()] : []) {
      const entry = this.entryOf(k);
      if (this.has(k.id) && this.lib.set(k.id) && entry && !entry.deleted && !k.live && entry.seq > k.seq) await this.pull(k).catch((e: unknown) => {
        if (!(e instanceof CloudError) || ["offline", "login"].includes(e.code)) throw e; // else it fails again below
      });
    }
    // a card that was moved leaves its old set first: seen in both, it would become two (`twinOf`)
    for (const k of [...this.known.values()]) {
      const left = () => this.goneCards(k, this.lib.cardsOf(k.id)).filter((id) => this.known.has(this.lib.card(id)?.setId ?? ""));
      if (!this.has(k.id) || !this.lib.set(k.id)) continue;
      try {
        if (k.live && left().length) await this.settleLive(k);
        else for (let i = 0; i < 3 && left().length; i++) if (await this.push(k, false, left())) await this.pull(k);
      } catch (e) {
        if (!(e instanceof CloudError) || ["offline", "login"].includes(e.code)) throw e; // else it fails again below
      }
    }
    for (const id of [...this.known.keys()]) {
      if (!this.has(id)) continue;
      try {
        await this.syncSet(id, ask ? this.entryOf(this.known.get(id)!) : undefined);
      } catch (e) {
        if (!(e instanceof CloudError) || ["offline", "login"].includes(e.code)) throw e;
        failed = e; // one set doesn't keep the others
      }
    }
    for (const k of ask ? [...this.known.values()] : []) if (this.has(k.id) && !k.via && (this.entryOf(k)?.kept ?? 0) > (k.kept ?? 0)) await this.getKept(k);
    if (failed) throw failed;
    if (ask) await this.dropOrphans();
  }

  /** Gets the versions that the server kept before the user's agents changed cards. They are versions like others then. */
  private async getKept(k: Known): Promise<void> {
    for (let more = true; more; ) {
      const r = await this.api.call<{ more: boolean; kept: { n: number; card: string; name: string; time: number; doc: unknown }[] }>("GET", `${this.path(k)}/kept?after=${k.kept ?? 0}`);
      ({ more } = r);
      if (!r.kept.length || !this.lib.set(k.id)) return;
      await this.alone(async () => {
        const put: NonNullable<Write["put"]> = r.kept.flatMap(({ n, card, name, time, doc }) => {
          const was = this.lib.card(card)?.setId === k.id ? cleanCloudCard(doc) : null; // the set's own have no card
          return was ? [["versions", { id: `kept-${n}-${k.id}`, cardId: card, name, time, doc: was.doc } as VersionRecord]] : [];
        });
        k.kept = r.kept.at(-1)!.n;
        await this.lib.store.write({ put: [...put, ["cloud", k]] });
        if (put.length) this.hooks.versions();
      });
    }
  }

  /** After all sets were looked at. */
  private async dropOrphans(): Promise<void> {
    const late = Date.now() - ORPHANED, gone: string[] = [], put: ["cloud", Known][] = [];
    for (const k of this.known.values()) {
      const ids = Object.entries(k.orphans ?? {}).filter(([id, time]) => time < late || this.lib.card(id)).map(([id]) => id);
      if (!ids.length) continue;
      for (const id of ids) delete k.orphans![id];
      gone.push(...ids.filter((id) => !this.lib.card(id)));
      put.push(["cloud", k]);
    }
    if (!put.length) return;
    const versions = (await this.lib.store.all<VersionRecord>("versions")).filter((v) => gone.includes(v.cardId));
    await this.lib.store.write({ put, del: versions.map((v) => ["versions", v.id]) });
  }

  private async exclusive<T>(f: () => Promise<T>): Promise<T> {
    this.busy++;
    this.hooks.changed();
    try {
      const r = await this.lock(async () => {
        await this.load();
        this.arriving.clear();
        const done = await f();
        await this.mark(); // a set may have come that is
        return done;
      });
      this.problem = [...this.live.values()].map((l) => l.down).find((e) => e) ?? null;
      this.errors = 0;
      return r;
    } catch (e) {
      const p = e instanceof CloudError ? e : new CloudError("error", e instanceof Error ? e.message : String(e));
      if (!(e instanceof CloudError)) console.error(e);
      this.problem = p;
      if (p.code === "login" && this.about && !this.about.off) this.about.user = null;
      else this.later(p.code === "offline" || p.code === "busy" || (p.code === "error" && ++this.errors <= SOON) ? RETRY : RETRY_LATE);
      throw p;
    } finally {
      this.busy--;
      this.tend();
      for (const l of this.live.values()) l.scan(); // a card may wait to leave another set
      this.hooks.changed();
    }
  }

  /** Runs something that takes sets out of the library and puts them back, such as opening a file in place of a set,
   *  while nothing is synced: in between the set would count as deleted, everywhere. */
  async still<T>(f: () => Promise<T>): Promise<T> {
    return this.lock(() => this.alone(f));
  }

  private async load(): Promise<void> {
    // what this tab is connected to, only it knows
    this.known = new Map((await this.lib.store.all<Known>("cloud")).map((k) => [k.id, this.live.get(k.id)?.holds ? this.known.get(k.id) ?? k : k]));
  }
  /** Another tab wrote to the library: what it noted, and what it changed in a set that this tab is connected to. */
  async reread(): Promise<void> {
    if (!this.live.size) return;
    await this.load();
    this.noticed();
    this.hooks.changed();
  }

  private async list(): Promise<void> {
    const r = await this.api.call<{ sets: CloudEntry[]; shared?: CloudEntry[] | null }>("GET", "sets");
    [this.sets, this.shared] = [r.sets, r.shared ?? null];
    await this.mark();
    this.tend();
  }

  // --- sets that are edited live -------------------------------------------------------------------

  /** Notes which sets the server says are edited live. */
  private async mark(): Promise<void> {
    for (const k of this.known.values()) {
      const entry = this.has(k.id) ? this.entryOf(k) : undefined;
      if (entry === undefined || !!entry?.live === !!k.live) continue;
      if (entry?.live) k.live = true;
      else this.endLive(k);
      await this.lib.store.write({ put: [["cloud", k]] });
    }
  }
  private endLive(k: Known): void {
    delete k.live;
    delete k.bases;
    delete k.set;
    this.live.get(k.id)?.stop();
    this.live.delete(k.id);
  }
  /** Connects to what is edited live, and to nothing else. */
  private tend(): void {
    if (!this.tools) return;
    const wanted = (id: string) => !!this.user && this.isLive(id) && !!this.known.get(id)!.setSeq && !!this.lib.set(id);
    for (const [id, l] of this.live) if (l.over || !wanted(id)) {
      l.stop();
      this.live.delete(id);
    }
    for (const id of this.known.keys()) {
      if (!wanted(id)) continue;
      if (this.live.has(id)) this.live.get(id)!.wake();
      else {
        const l = new LiveSet(id, this.hostOf(id), this.tools), p = this.place;
        this.live.set(id, l);
        if (p) l.goes(id === p.set ? p.at : null, p.front);
      }
    }
  }
  private async settleLive(k: Known): Promise<void> {
    await this.live.get(k.id)?.settled(() => this.textsChanged(k.id));
  }
  private async alone<T>(f: () => Promise<T>): Promise<T> {
    const p = this.turn.then(f);
    this.turn = p.catch(() => {});
    return p;
  }
  private hostOf(id: string): LiveHost {
    const known = () => this.known.get(id)!;
    return {
      lib: this.lib, known, path: () => this.path(known()), alone: (f) => this.alone(f), sentSum: (c) => (c ? sumOf(plainCard(c)) : GONE), cardSum, cloudCard, cloudSet: (s) => cloudSet(s, []), partSums,
      reread: async () => {
        await this.hooks.fresh();
        const k = (await this.lib.store.get<Known>("cloud", id)) ?? this.known.get(id);
        if (k) this.known.set(id, k);
      },
      pull: (news, base, late) => this.take(known(), news, { base, late }),
      write: async (w) => {
        if (!this.known.has(id)) return; // it was let go of meanwhile
        if (w.put?.some(([s]) => s !== "cloud")) await this.hooks.came(w);
        else await this.lib.store.write(w);
      },
      elsewhere: (card) => [...this.known.values()].some((k) => k.id !== id && this.has(k.id) && (k.cards[card]?.[1] ?? GONE) !== GONE),
      left: (cards) => cards.flatMap((card) => this.checkIn(known(), card) ?? []),
      go: () => this.noticed(),
      unsent: (pictures) => pictures.filter((p) => !this.sentOf(known()).has(p)),
      shrink: (cards) => this.shrink(known(), cards),
      sendPictures: () => this.syncPictures(known(), false),
      getPictures: () => this.getPictures(known()),
      getKept: () => {
        if (!known().via) void this.getKept(known()).catch((e: unknown) => console.error(e)); // the next sync tries again
      },
      keepVersion: async (c) => {
        await this.lib.store.write({ put: [["versions", { id: crypto.randomUUID(), cardId: c.id, name: CONFLICT_NAME, time: Date.now(), doc: c.doc } as VersionRecord]] });
        this.hooks.conflicts([c.id]);
      },
      held: (who) => this.hooks.held(who),
      changed: () => this.hooks.changed(),
      failed: (e) => {
        if (e) this.problem = e;
        if (e && e.code !== "offline") this.later(RETRY_LATE, true);
        else if (!e && this.problem?.code === "offline") this.problem = null;
        this.hooks.changed();
      },
      ask: () => void this.sync(),
    };
  }

  // --- what the user does --------------------------------------------------------------------------

  private blank(id: string): Known {
    return { id, user: this.user!.id, seq: 0, setSeq: 0, parts: {}, order: [], cards: {} };
  }

  /** Puts a set in the cloud. One that is there already under the same id becomes one with it. */
  async keep(id: string): Promise<void> {
    await this.exclusive(async () => {
      await this.hooks.fresh();
      await this.list();
      const k = this.blank(id);
      this.known.set(id, k);
      try {
        await this.syncSet(id, this.sets.find((s) => s.id === id && !s.deleted), true);
      } catch (e) {
        if (!k.seq) this.known.delete(id); // nothing of it is there
        throw e;
      }
      await this.list();
    });
  }

  /** Takes a set out of the cloud. This browser has all of it, but for pictures that were never in the cloud. */
  async release(id: string): Promise<void> {
    await this.exclusive(async () => {
      await this.list();
      await this.hooks.fresh();
      const entry = this.sets.find((s) => s.id === id && !s.deleted);
      if (entry) await this.gather(id, entry);
      await this.api.call("DELETE", `sets/${encodeURIComponent(id)}`);
      this.known.delete(id);
      await this.lib.store.write({ del: [["cloud", id]] });
      await this.list();
    });
  }

  /** Gets all of a set that isn't here, and saves what there is room for: before something that makes room. */
  private async gather(id: string, entry: CloudEntry | null): Promise<void> {
    try {
      await this.syncSet(id, entry);
    } catch (e) {
      if (!(e instanceof CloudError) || !REFUSED.includes(e.code)) throw e;
      const k = this.known.get(id);
      if (k) await this.getPictures(k);
    }
  }

  /** Pictures of a set came into this browser by another way, such as a file: the cloud may lack them. */
  async offer(id: string): Promise<void> {
    if (!this.has(id) || this.lib.set(id)?.noPictures) return;
    await this.lock(async () => {
      await this.load();
      const k = this.known.get(id);
      if (!k) return;
      this.sent.clear();
      k.filled = false;
      await this.lib.store.write({ put: [["cloud", k]] });
    });
    await this.sync(false);
  }

  /** Keeps the pictures of a set in the cloud too, or only the cards. Before they are deleted there, this browser gets
   *  the ones it lacks. */
  async setPictures(id: string, on: boolean): Promise<void> {
    await this.exclusive(async () => {
      await this.list();
      await this.hooks.fresh();
      const entry = this.sets.find((s) => s.id === id) ?? null;
      await (on ? this.syncSet(id, entry) : this.gather(id, entry));
      if (!this.has(id) || !this.lib.set(id)) throw new CloudError("gone", "That set is no longer in the cloud.");
      const k = this.known.get(id)!;
      if (!on && k.live) this.endLive(k); // it ends the sharing
      await this.lib.updateSet(id, { noPictures: on ? undefined : true });
      await this.syncSet(id, undefined);
      await this.list();
    });
  }

  /** Saves what is waiting, and says why when a set isn't all in the cloud after it. */
  async settle(id: string): Promise<void> {
    await this.sync(false);
    if (this.stateOf(id) !== "saved") throw this.problem ?? new CloudError("busy", "The set isn’t saved to the cloud yet. Try again.");
  }

  /** What a set takes up in the cloud. */
  storage(id: string): Promise<SetStorage> {
    return this.api.call<SetStorage>("GET", `sets/${encodeURIComponent(id)}/storage`);
  }

  /** Deletes a set that isn't in this browser. */
  async removeThere(id: string): Promise<void> {
    await this.exclusive(async () => {
      await this.api.call("DELETE", `sets/${encodeURIComponent(id)}`);
      await this.list();
    });
  }

  /** Gets a set of the account into this browser, or one of another user by its grant. Tells its id. */
  async download(id: string): Promise<string> {
    const via = /^p[0-9a-f]{32}$/.test(id) ? id : undefined;
    await this.exclusive(async () => {
      let by: string | undefined;
      if (via) {
        const find = () => this.shared?.find((s) => s.via === via);
        if (!find()) await this.list();
        const s = find();
        if (!s) throw this.shared ? new CloudError("ended", "You can no longer edit this set.") : new CloudError("closed", "Shared sets can’t be edited right now.");
        [id, by] = [s.id, s.by!];
      }
      const there = this.known.get(id);
      if (there ? there.by !== by : via && this.lib.set(id)) await this.stepAside(id, !!there);
      if (!this.known.has(id)) this.known.set(id, { ...this.blank(id), ...(via ? { via, by: by! } : {}) });
      try {
        await this.syncSet(id, null, true);
      } catch (e) {
        if (!this.lib.set(id)) this.known.delete(id);
        throw e;
      }
    });
    return id;
  }

  /** Two sets that began as one file have the same id, and only one of them can be here. One that is in no cloud gets new ids. */
  private async stepAside(id: string, inCloud: boolean): Promise<void> {
    const { name } = this.lib.set(id) ?? { name: "That set" };
    if (inCloud) throw new CloudError("same", `${name} is already in the cloud, from the same file. Duplicate that set, delete the original, then open this file again.`);
    await this.hooks.fresh();
    await this.renewSet(id, "copy");
    await this.hooks.applied();
  }
  /** Puts a set under new ids. */
  private async renewSet(id: string, what: string): Promise<SetRecord> {
    const b = renew(await this.lib.bundle(id)), s = b.sets[0]!;
    s.name += ` (${what})`;
    delete s.filed;
    await this.lib.addBundle(b);
    await this.lib.deleteSet(id);
    return s;
  }

  /** Gives up editing another user's set. What wasn't sent yet goes there first. */
  async quit(id: string): Promise<void> {
    await this.exclusive(async () => {
      await this.hooks.fresh();
      const k = this.known.get(id);
      if (!k?.via) return;
      await this.syncSet(id, undefined).catch((e: unknown) => {
        if (!(e instanceof CloudError) || !REFUSED.includes(e.code)) throw e; // else it stays here, as a copy
      });
      if (!this.known.has(id)) return; // it ended meanwhile
      await this.api.call("DELETE", `shared/${k.via}`);
      if (this.textsChanged(id)) await this.endHere(k);
      else await this.forgetSet(id);
      await this.list();
    });
  }
  private async forgetSet(id: string): Promise<void> {
    this.known.delete(id);
    await this.lib.store.write({ del: [["cloud", id]] });
    if (this.lib.set(id)) await this.lib.deleteSet(id);
    await this.hooks.applied();
  }

  /** Brings back a set that was deleted in the cloud, into this browser too. */
  async restore(id: string): Promise<void> {
    await this.exclusive(async () => {
      await this.api.call("POST", `sets/${encodeURIComponent(id)}/restore`);
      await this.list();
    });
    if (!this.lib.set(id)) await this.download(id);
  }

  /** Somebody logged in or out, or changed the account. */
  async enter(): Promise<void> {
    this.about = await this.api.call<About>("GET", "me");
    [this.sent, this.problem] = [new Map(), null];
    this.offers.clear();
    if (!this.user) [this.sets, this.shared] = [[], null];
    await this.load();
    this.tend();
    this.hooks.changed();
  }

  /** Saves everything, then takes the account's sets out of this browser. */
  async leave(): Promise<void> {
    await this.exclusive(async () => {
      await this.syncAll(true).catch((e: unknown) => {
        const left = this.lib.sets.filter((s) => this.has(s.id) && this.changedHere(s.id)).map((s) => s.name);
        if (!(e instanceof CloudError) || !REFUSED.includes(e.code) || !left.length) throw e;
        throw new CloudError(e.code, `Not logged out, as ${left.join(", ")} can’t be saved: ${e.message} Remove ${left.length === 1 ? "it" : "them"} from the cloud, then log out.`);
      });
      const ids = [...this.known.keys()].filter((id) => this.has(id));
      if (ids.some((id) => this.changedHere(id))) throw new CloudError("busy", "The data changed in the meantime. Try again.");
      const cards = ids.flatMap((id) => this.lib.cardsOf(id).map((c) => c.id)), versions = await this.lib.store.all<VersionRecord>("versions");
      await this.api.call("POST", "logout");
      await this.lib.store.write({
        del: [...ids.flatMap((id): NonNullable<Write["del"]> => [["sets", id], ["cloud", id]]), ...cards.map((id): ["cards", string] => ["cards", id]), ...versions.filter((v) => cards.includes(v.cardId)).map((v): ["versions", string] => ["versions", v.id])],
      });
      this.forget();
      await this.hooks.applied();
    });
  }

  /** The account was deleted: its sets here are this browser's own now. Those of others go. */
  async orphan(): Promise<void> {
    this.live.forEach((l) => l.stop());
    this.live.clear();
    for (const k of [...this.known.values()]) if (this.has(k.id) && k.via) await this.forgetSet(k.id);
    await this.lib.store.write({ del: [...this.known.keys()].filter((id) => this.has(id)).map((id) => ["cloud", id]) });
    await this.load();
    this.forget();
    this.hooks.changed();
  }

  private forget(): void {
    if (this.about && !this.about.off) this.about.user = null;
    [this.sets, this.shared, this.since] = [[], null, 0];
    this.sent.clear();
    this.offers.clear();
    this.live.forEach((l) => l.stop());
    this.live.clear();
    clearTimeout(this.timer);
  }

  // --- how -------------------------------------------------------------------------------------------

  /** `entry`: the set on the server, null if it isn't there, undefined if nobody asked. `fresh`: it is new here or there. */
  private async syncSet(id: string, entry: CloudEntry | null | undefined, fresh = false): Promise<void> {
    const k = this.known.get(id)!;
    if (!fresh && k.setSeq && !this.lib.set(id)) return this.deleteThere(k);
    if (!fresh && entry !== undefined && (!entry || entry.deleted)) return k.via ? this.endHere(k) : this.deleteHere(id);
    if (k.live && k.setSeq && !fresh) {
      this.tend();
      await this.settleLive(k);
      return void (await this.syncPictures(k, !!entry));
    }
    let ask = fresh ? entry !== undefined : !!entry && entry.seq > k.seq;
    for (let i = 0; i < 6; i++) {
      try {
        if (ask) await this.pull(k);
        if (!(await this.push(k, fresh && !entry && entry !== null))) return void (await this.syncPictures(k, fresh || !!entry));
      } catch (e) {
        if (!fresh && k.via && e instanceof CloudError && ["gone", "ended"].includes(e.code)) return this.endHere(k);
        if (!fresh && e instanceof CloudError && e.code === "gone") return this.deleteHere(id);
        if (e instanceof CloudError && e.code === "live" && this.tools) { // it was shared a moment ago
          k.live = true;
          await this.lib.store.write({ put: [["cloud", k]] });
          this.tend();
          await this.settleLive(k);
          return void (await this.syncPictures(k, true));
        }
        throw e;
      }
      ask = true;
    }
    throw new CloudError("busy", "Too many changes to the set at once. Try again.");
  }

  private async deleteThere(k: Known): Promise<void> {
    const { id } = k;
    await this.api.call("DELETE", k.via ? `shared/${k.via}` : this.path(k));
    this.known.delete(id);
    await this.lib.store.write({ del: [["cloud", id]] });
    await this.list();
  }

  private async deleteHere(id: string): Promise<void> {
    const name = this.lib.set(id)?.name;
    this.known.delete(id);
    await this.lib.store.write({ del: [["cloud", id]] });
    if (!name) return;
    await this.lib.trashSet(id);
    await this.hooks.applied();
    this.hooks.removed(name);
  }

  /** The user may not edit another user's set any more. It leaves the library; if something wasn't saved yet, that stays as a set of the user's own. */
  private async endHere(k: Known): Promise<void> {
    await this.hooks.fresh();
    const s = this.lib.set(k.id), copy = s && this.textsChanged(k.id) ? await this.renewSet(k.id, "my copy") : null;
    await this.forgetSet(k.id);
    if (s) this.hooks.ended(s.name, k.by!, copy);
  }

  /** Reads what changed on the server. */
  private read(k: Known): Promise<News> {
    if (k.live && this.live.get(k.id)?.on) return Promise.resolve({ after: k.seq, set: null, cards: new Map() }); // it has all there is
    let p = this.arriving.get(k.id);
    if (!p) {
      p = this.readAll(k);
      this.arriving.set(k.id, p);
      p.catch(() => this.arriving.delete(k.id));
    }
    return p;
  }
  private async readAll(k: Known): Promise<News> {
    interface Page {
      seq: number;
      more: boolean;
      set: { seq: number; doc: unknown } | null;
      cards: { id: string; seq: number; doc: unknown; by?: string }[];
    }
    const cards: News["cards"] = new Map();
    let after = k.seq, set: News["set"] = null;
    for (;;) {
      const page = await this.api.call<Page>("GET", `${this.path(k)}?after=${after}`);
      const doc = page.set && cleanCloudSet(page.set.doc);
      if (page.set && doc) set = { seq: page.set.seq, doc };
      for (const c of page.cards) cards.set(c.id, c);
      if (!page.more) return { after: page.seq, set, cards };
      after = page.cards.at(-1)!.seq;
    }
  }

  /** Gets what changed on the server. */
  private async pull(k: Known): Promise<void> {
    const { lib } = this, news = await this.read(k), { set, cards } = news;
    // the pictures first: no card is shown without its art if the cloud has it
    const wanted: string[] = [], bare = set ? !!set.doc.noPictures : !!lib.set(k.id)?.noPictures;
    for (const p of picturesIn(JSON.stringify([set, ...cards.values()]))) {
      if (!(await lib.hasArt(p))) wanted.push(p);
      else if (!bare && !this.sentOf(k).has(p)) this.offers.set(k.id, (this.offers.get(k.id) ?? new Set()).add(p));
    }
    if (bare) wanted.length = 0;
    await inTurn(wanted, 4, async (p) => {
      const blob = await this.api.getPicture(p, k.via);
      if (blob) await lib.addArt(blob);
    });

    await Promise.all([...this.live.values()].map((l) => l.quiet()));
    await this.alone(() => this.take(k, news));
  }

  /** The other sets that may still have a card of `k` on the server: it was moved from there here, or sent there and never answered. */
  private alsoIn(k: Known, id: string): Known[] {
    if (this.lib.card(id)?.setId !== k.id) return [];
    return [...this.known.values()].filter((o) => o !== k && this.has(o.id) && this.lib.set(o.id) && ((o.cards[id]?.[1] ?? GONE) !== GONE || o.sending?.cards[id]?.some((x) => x !== GONE)));
  }
  /** A card is gone from `k`, as it was moved from there. If the server had it in its new set too, it is sent there again: somebody
   *  may have moved it the other way at the same moment, and then it would be in neither. Gives the record that changed. */
  private checkIn(k: Known, id: string): Known | undefined {
    const at = this.known.get(this.lib.card(id)?.setId ?? ""), was = at?.cards[id];
    if (!at || !was || was[1] === GONE || at === k) return undefined;
    at.cards[id] = [was[0], CHECK];
    return at;
  }

  /** Brings what changed on the server into the library. `live`: for a set that is edited live, what the server had before; then what
   *  was changed on both sides is put together. `late`: it was missed for a while. */
  private async take(k: Known, { after, set, cards }: News, live?: { base: Base; late: boolean }): Promise<void> {
    const { lib } = this;
    await this.hooks.fresh();
    /** Another set in the cloud that a card is in here, though it comes in this one. */
    const otherSet = (id: string): Known | undefined => {
      const at = lib.card(id)?.setId;
      return at === undefined || at === k.id ? undefined : this.known.get(at);
    };
    /** What was known of a card that the server had. One that was gone from there isn't known when it comes back: it didn't leave here. */
    const knownOf = (id: string) => (k.cards[id]?.[1] === GONE ? undefined : k.cards[id]);
    const left = (o: Known, id: string): boolean => !!o.sending?.cards[id]?.includes(GONE);
    /** Whether a card in a set here isn't as the server had it. Also when it left that set, which was never answered, and is back:
     *  others may have put theirs in its place without seeing it. */
    const differs = (o: Known, c: CardRecord): boolean => o.cards[c.id]?.[1] !== cardSum(c) || left(o, c.id);
    const others = new Map<string, News>();
    for (const [id, { doc }] of cards) {
      const o = knownOf(id) ? undefined : otherSet(id);
      for (const x of doc === null ? this.alsoIn(k, id) : o ? [o] : []) if (!others.has(x.id)) others.set(x.id, await this.read(x));
    }
    const put: NonNullable<Write["put"]> = [], del: NonNullable<Write["del"]> = [], conflicts: string[] = [], now = Date.now();
    const mine = lib.cardsOf(k.id), wasOrder = mine.map((c) => c.id), result = new Map(mine.map((c) => [c.id, c])), changed = new Set<string>(), twins = new Map<string, string>();
    const versions = await lib.store.all<VersionRecord>("versions");
    // what others moved from one of the user's sets to another looked deleted first
    const lost = k.via ? [] : (await lib.trash()).filter((t) => t.by);
    const reordered = this.orderChanged(k, wasOrder), { sending } = k, trashed = new Map<string, CardRecord[]>();
    for (const [id, { seq, doc, by }] of cards) {
      const known = knownOf(id), there = lib.card(id), here = there?.setId === k.id ? there : undefined;
      const edited = here && differs(k, here);
      if (doc === null) {
        live?.base.cards.delete(id);
        // it was moved here, and nobody answered that it left its old set: that isn't somebody else who deleted it
        const arrived = [...this.known.values()].some((o) => o !== k && left(o, id));
        if (here && (arrived || (live && !live.late ? known?.[1] === CHECK : edited))) k.cards[id] = [seq, GONE]; // it goes there again, unless it turns up in another set
        else {
          delete k.cards[id];
          if (!here) {
            const at = known && this.checkIn(k, id);
            if (at) put.push(["cloud", at]);
            continue;
          }
          result.delete(id);
          const from = this.alsoIn(k, id).find((o) => {
            const news = others.get(o.id)?.cards.get(id);
            return news ? news.doc !== null : (o.cards[id]?.[1] ?? GONE) !== GONE;
          });
          if (from) { // somebody moved it the other way: it stays where it still is
            from.cards[id] = [from.cards[id]?.[0] ?? 0, "back"];
            put.push(["cards", { ...here, setId: from.id, pos: (lib.cardsOf(from.id).at(-1)?.pos ?? 0) + 1 } as CardRecord], ["cloud", from]);
            continue;
          }
          del.push(["cards", id]);
          // what was sent from here is no longer what this computer wants: whoever has the card there now keeps it
          for (const o of this.known.values()) if (o !== k && o.sending?.cards[id]) {
            delete o.sending.cards[id];
            put.push(["cloud", o]);
          }
          if (edited) { // it may have been moved: then this comes back with it
            const v: VersionRecord = { id: crypto.randomUUID(), cardId: id, name: CONFLICT_NAME, time: now, doc: here.doc };
            versions.push(v);
            put.push(["versions", v]);
          }
          if (by && !k.via) trashed.set(by, [...(trashed.get(by) ?? []), here]);
          else (k.orphans ??= {})[id] = now;
        }
        continue;
      }
      const card = cleanCloudCard(doc);
      if (!card) continue;
      const own = !!sending?.cards[id]?.includes(sumOf(plainCard(card)));
      // what is there after it left from here is no change to what it was then, but what somebody else had
      const was = live && !(live.late && left(k, id)) ? live.base.cards.get(id) ?? (seq === known?.[0] ? card : undefined) : undefined;
      if (live) {
        live.base.cards.set(id, card);
        if (here && was) {
          const next: CardRecord = { id, setId: k.id, pos: here.pos, ...mergeCard(id, was, cloudCard(here), card) };
          k.cards[id] = [seq, sameCard(cloudCard(next), card) ? cardSum(next) : "-"];
          result.set(id, next);
          changed.add(id);
          continue;
        }
      }
      if (here && sameCard(cloudCard(here), card)) {
        k.cards[id] = [seq, cardSum(here)];
        continue;
      }
      if (own && (here || !there)) { // it was sent from here and has changed since, or is deleted: that goes there next
        k.cards[id] = [seq, "sent"];
        continue;
      }
      const trashedBefore = there ? undefined : lost.find((t) => t.bundle.cards.some((c) => c.id === id));
      if (trashedBefore) {
        const b = trashedBefore.bundle, back = b.versions.filter((v) => v.cardId === id), { doc: old } = b.cards.find((c) => c.id === id)!;
        // whoever brings it back may not have had its last text
        if (JSON.stringify(cleanCloudCard({ ...card, doc: old })?.doc) !== JSON.stringify(card.doc)) back.push({ id: crypto.randomUUID(), cardId: id, name: OTHER_NAME, time: now, doc: old });
        [b.cards, b.versions] = [b.cards.filter((c) => c.id !== id), b.versions.filter((v) => v.cardId !== id)];
        put.push(...back.map((v): ["versions", VersionRecord] => ["versions", v]));
        if (b.cards.length) put.push(["trash", trashedBefore]);
        else del.push(["trash", trashedBefore.id]);
      }
      const other = there && !here ? otherSet(id) : undefined;
      if (there && !here) {
        if (known || own) { // moved to another set here
          k.cards[id] = [seq, "moved"];
          if (was) { // what was changed there goes along
            const next = mergeCard(id, was, cloudCard(there), card);
            if (!sameCard(next, cloudCard(there))) put.push(["cards", { ...there, ...next }]);
            continue;
          }
          // and changed elsewhere: it is deleted there next, so that change is kept with it
          if (!own && JSON.stringify(cleanCloudCard(cloudCard(there))!.doc) !== JSON.stringify(card.doc)) put.push(["versions", { id: crypto.randomUUID(), cardId: id, name: OTHER_NAME, time: now, doc: card.doc } as VersionRecord]);
          continue;
        }
        if (!this.known.has(there.setId)) { // from a file with the same cards: that one is another card from now on
          const other = { ...there, id: crypto.randomUUID() as string };
          put.push(["cards", other], ...versions.filter((v) => v.cardId === id).map((v): ["versions", VersionRecord] => ["versions", { ...v, cardId: other.id }]));
        }
      }
      if (other && other.cards[id]?.[1] !== GONE && others.get(other.id)?.cards.get(id)?.doc !== null) {
        // It is in both sets: two cards from now on. The same one keeps the id, whichever computer sees it first.
        if (k.id < other.id) {
          const twin = twinOf(id, other.id);
          const news = others.get(other.id)?.cards.get(id), newer = news && cleanCloudCard(news.doc), was = other.cards[id];
          const keep = (name: string, doc: CardRecord["doc"]) => put.push(["versions", { id: crypto.randomUUID(), cardId: twin, name, time: now, doc } as VersionRecord]);
          if (newer && differs(other, there!)) keep(CONFLICT_NAME, there!.doc); // changed on both sides
          if (!lib.card(twin) && !cards.get(twin)?.doc) put.push(["cards", { ...there!, ...newer, id: twin }]);
          else keep(OTHER_NAME, (newer || there!).doc);
          if (news || was) { // else it was never there, and what comes there later is somebody else's
            other.cards[id] = [news?.seq ?? was![0], "moved"];
            put.push(["cloud", other]);
          }
          const next: CardRecord = { id, setId: k.id, pos: 0, ...card };
          result.set(id, next);
          changed.add(id);
          k.cards[id] = [seq, cardSum(next)];
          continue;
        }
        const twin = twinOf(id, k.id);
        k.cards[id] = [seq, "moved"];
        if (!lib.card(twin) && !cards.get(twin)?.doc) result.set(twin, { id: twin, setId: k.id, pos: 0, ...card });
        else put.push(["versions", { id: crypto.randomUUID(), cardId: twin, name: OTHER_NAME, time: now, doc: card.doc } as VersionRecord]);
        twins.set(id, twin);
        if (result.has(twin)) changed.add(twin);
        continue;
      }
      // also when it was moved here from another set elsewhere
      const from = other?.cards[id], mine = here ? edited && here : other && differs(other, there!) && there;
      if (other && from) {
        other.cards[id] = [from[0], GONE]; // it is gone from there
        put.push(["cloud", other]);
      }
      if (mine && JSON.stringify(cleanCloudCard(cloudCard(mine))!.doc) !== JSON.stringify(card.doc)) {
        put.push(["versions", { id: crypto.randomUUID(), cardId: id, name: CONFLICT_NAME, time: now, doc: mine.doc } as VersionRecord]);
        conflicts.push(id);
      }
      const next: CardRecord = { id, setId: k.id, pos: here?.pos ?? 0, ...card };
      result.set(id, next);
      changed.add(id);
      k.cards[id] = [seq, cardSum(next)];
    }

    const local = lib.set(k.id);
    // what others delete from the user's set can be brought back here, before the card that moves up into its place
    for (const [by, gone] of local ? trashed : []) {
      const theirs = versions.filter((v) => gone.some((c) => c.id === v.cardId));
      put.push(["trash", { id: crypto.randomUUID(), time: now, bundle: { sets: [], cards: gone.map((c) => ({ ...c, pos: c.pos - 0.5 })), versions: theirs }, from: local!, by } as TrashRecord]);
      del.push(...theirs.map((v): ["versions", string] => ["versions", v.id]));
    }
    const newOrder = !!set && set.doc.order.join() !== k.order.join() && !sending?.sets.some((x) => x.order === set.doc.order.join());
    const wasSet = live && (live.base.set ?? (set?.seq === k.setSeq ? set.doc : null)), mineNow = local && cloudSet(local, wasOrder);
    if (live && set) live.base.set = { ...set.doc, order: [...set.doc.order] };
    if (set && live && wasSet && mineNow) {
      const next = structuredClone(set.doc);
      // the server's state as it was may have moved on already (live.ts): then what was noted last counts
      for (const op of diffSet(k.set ? { ...k.set, order: [] } : wasSet, mineNow)) applyToSet(next, op);
      next.rules = mergeRules((k.set ?? wasSet).rules, mineNow.rules, set.doc.rules) || undefined;
      const { order: _, noPictures: __, ...theirs } = next, bare = { ...local! };
      for (const p of SET_PARTS) delete bare[p];
      put.push(["sets", { ...bare, ...theirs }]);
      [k.setSeq, k.parts] = [set.seq, partSums(set.doc)];
    } else if (set) {
      const { order, ...theirs } = set.doc, sums = partSums(set.doc);
      // what was sent from here and not answered is no change from elsewhere
      const was = (p: string): string => (sending?.sets.some((x) => x.parts[p] === sums[p]) ? sums[p]! : wasPart(k, p));
      const next: SetRecord = { ...(local ?? { id: k.id, modified: now }), ...theirs };
      const own = local && cloudSet(local, []), ownSums = own && partSums(own);
      for (const p of PARTS) {
        const value = !own || ownSums![p] === was(p) ? theirs[p] : sums[p] === was(p) ? own[p] : p === "name" ? theirs.name : p === "rules" ? mergeRules(undefined, own[p], theirs[p]) : bothOf<unknown>(theirs[p], own[p]);
        if (value === undefined) delete (next as Partial<SetRecord>)[p];
        else Object.assign(next, { [p]: value });
      }
      put.push(["sets", next]);
      [k.setSeq, k.parts, k.order] = [set.seq, sums, order];
    }
    const ids = new Set(result.keys()), theirOrder = live && set && wasSet ? mergeOrder(k.order, wasOrder, set.doc.order) : null;
    if (theirOrder) k.order = set!.doc.order;
    (theirOrder ? arrangeBy(theirOrder.map((id) => twins.get(id) ?? id), wasOrder, ids) : reordered && !newOrder ? arrangeBy(wasOrder, k.order.map((id) => twins.get(id) ?? id), ids) : arrangeBy(k.order.map((id) => twins.get(id) ?? id), wasOrder, ids)).forEach((id, i) => {
      const c = result.get(id)!;
      if (c.pos === i + 1 && !changed.has(id)) return;
      put.push(["cards", { ...c, pos: i + 1 } as CardRecord]);
    });
    k.seq = after;
    this.arriving.delete(k.id);
    if (!live || live.late) delete k.sending; // else the answer is still to come
    await lib.store.write({ put: [...put, ["cloud", k]], del });
    if (put.length || del.length) await this.hooks.applied();
    if (conflicts.length) this.hooks.conflicts(conflicts);
  }

  /** Sends what changed here. True when the server has something newer to get. */
  private async push(k: Known, create: boolean, left?: string[]): Promise<boolean> {
    const { lib } = this;
    if (!lib.set(k.id)) return false;
    let cards = lib.cardsOf(k.id);
    const bare = !!lib.set(k.id)!.noPictures;
    if (!bare && !left) await this.shrink(k, k.filled === false || this.offers.has(k.id) ? cards : this.changedCards(k, cards));
    cards = lib.cardsOf(k.id);
    const set = cloudSet(lib.set(k.id)!, cards.map((c) => c.id)), sums = partSums(set);
    // written down now: the user goes on while it is sent
    const items = [
      ...(left ? [] : this.changedCards(k, cards)).map((c) => ({ id: c.id, sum: cardSum(c), json: JSON.stringify(cloudCard(c)) })),
      ...(left ?? this.goneCards(k, cards)).map((id) => ({ id, sum: GONE, json: "null" })),
    ];
    const sendSet = !left && (!k.setSeq || this.setChanged(k, set));
    if (!items.length && !sendSet) return false;

    const pictures = bare ? [] : picturesIn(JSON.stringify([sendSet ? set : null, items.map((x) => x.json)])).filter((p) => !this.sentOf(k).has(p));
    let refused: CloudError | null = null;
    if (pictures.length) {
      const missing = await this.missing(k, pictures);
      const away = new Set<string>();
      await inTurn(missing, 2, async (p) => {
        const blob = await lib.art(p);
        if (blob) await this.api.putPicture(p, blob, k.via).catch((e: unknown) => {
          if (create || !(e instanceof CloudError) || !REFUSED.includes(e.code)) throw e;
          refused = e; // no room for it, but the texts are saved
          away.add(p);
        });
        else away.add(p);
      });
      if (refused) k.filled = false; // it is tried again
      if (missing.length) this.sent.clear(); // for its room, the server may have dropped some that no card shows any more
      for (const p of pictures) if (!away.has(p)) this.sentOf(k).add(p);
    }

    let news = false;
    const moved = new Set<Known>();
    for (let first = true; first || items.length; first = false) {
      const batch: typeof items = [];
      for (let size = 0; items.length && batch.length < BATCH && (!batch.length || size + items[0]!.json.length < BATCH_SIZE); ) {
        size += items[0]!.json.length;
        batch.push(items.shift()!);
      }
      const sending = (k.sending ??= { cards: {}, sets: [] });
      for (const x of batch) (sending.cards[x.id] ??= []).push(x.sum === GONE ? GONE : sumOf(plainCard(JSON.parse(x.json) as CloudCard)));
      if (sendSet && first) sending.sets.push({ parts: sums, order: set.order.join() });
      await lib.store.write({ put: [["cloud", k]] }); // the window may be closed before the answer comes
      const r = await this.api.call<{ was: number; seq: number; saved: Record<string, number>; set: number | null; conflict: boolean }>("POST", this.path(k), {
        ...(create && first ? { create } : {}), ...(sendSet && first ? { set: { base: k.setSeq, doc: set } } : {}),
        cards: batch.map((x) => ({ id: x.id, base: k.cards[x.id]?.[0] ?? 0, doc: JSON.parse(x.json) as unknown })),
      });
      for (const x of batch) {
        const seq = r.saved[x.id];
        if (seq === undefined) continue;
        delete sending.cards[x.id];
        if (x.sum === GONE) {
          delete k.cards[x.id];
          const at = this.checkIn(k, x.id);
          if (at) moved.add(at);
        } else k.cards[x.id] = [seq, x.sum];
      }
      if (sendSet && first && r.set !== null) {
        [k.setSeq, k.parts, k.order] = [r.set, sums, set.order];
        sending.sets = [];
      }
      if (!sending.sets.length && !Object.keys(sending.cards).length) delete k.sending;
      if (r.was === k.seq) k.seq = r.seq;
      else news = true; // somebody saved in between: that is still to come
      await lib.store.write({ put: [k, ...moved].map((x) => ["cloud", x]) });
      if (r.conflict) return true;
    }
    if (refused && !news) throw refused as CloudError;
    return news;
  }

  /** Evens out the pictures of a set beyond those of the cards just saved: with `ask` gets what is missing here, and sends
   *  what this browser has and the cloud should. */
  private async syncPictures(k: Known, ask: boolean): Promise<boolean> {
    const { lib } = this, set = lib.set(k.id);
    if (!set) return false;
    if (set.noPictures) {
      this.offers.delete(k.id);
      if (k.filled === false) return false;
      k.filled = false;
      this.sent.clear(); // they are gone from there, also for other sets that show them later
      await lib.store.write({ put: [["cloud", k]] });
      return false;
    }
    if (ask) await this.getPictures(k); // first: they come even when there is no room for what is sent
    const offers = k.filled === false ? picturesIn(JSON.stringify([cloudSet(set, []), lib.cardsOf(k.id).map((c) => c.doc)])) : [...(this.offers.get(k.id) ?? [])];
    const send: string[] = [];
    for (const p of offers) if (!this.sentOf(k).has(p) && (await lib.hasArt(p))) send.push(p);
    let sent = false;
    if (send.length) {
      const missing = new Set(await this.missing(k, send));
      if (missing.size) this.sent.clear(); // as in `push`
      await inTurn(send, 2, async (p) => {
        const blob = missing.has(p) && (await lib.art(p));
        if (blob) {
          await this.api.putPicture(p, blob, k.via);
          sent = true;
        }
        this.sentOf(k).add(p);
      });
    }
    this.offers.delete(k.id);
    if (k.filled !== false) return sent;
    delete k.filled;
    await lib.store.write({ put: [["cloud", k]] });
    return sent;
  }

  /** Gets the pictures of a set that are missing here and that the cloud has. */
  private async getPictures(k: Known): Promise<void> {
    const { lib } = this, lack = (await lib.lacking(k.id)).filter((p) => picturesIn(p).length);
    if (!lack.length) return;
    const missing = new Set(await this.missing(k, lack));
    let got = 0;
    await inTurn(lack.filter((p) => !missing.has(p)), 4, async (p) => {
      const blob = await this.api.getPicture(p, k.via);
      if (blob) got += Number((await lib.addArt(blob)) === p);
    });
    if (got) this.hooks.pictures();
  }

  /** Large pictures, and kinds the cloud doesn't take, are drawn anew, for all cards of the set that show them. */
  private async shrink(k: Known, changed: CardRecord[]): Promise<void> {
    const { lib } = this, set = lib.set(k.id)!, swap = new Map<string, string>();
    for (const p of picturesIn(JSON.stringify([changed.map((c) => c.doc), cloudSet(set, [])]))) {
      if (this.sentOf(k).has(p)) continue;
      const blob = await lib.art(p), small = blob && (await this.hooks.shrink(blob));
      if (small) swap.set(p, await lib.addArt(small));
    }
    if (!swap.size) return;
    const swapped = <T>(v: T): T => {
      let s = JSON.stringify(v);
      for (const [a, b] of swap) s = s.replaceAll(a, b);
      return JSON.parse(s) as T;
    };
    await this.hooks.fresh();
    const uses = (v: unknown) => picturesIn(JSON.stringify(v)).some((p) => swap.has(p));
    const cards = lib.cardsOf(k.id).filter((c) => uses(c.doc)), now = lib.set(k.id)!;
    await lib.store.write({ put: [...cards.map((c): ["cards", CardRecord] => ["cards", swapped(c)]), ...(uses(now) ? [["sets", swapped(now)] as ["sets", SetRecord]] : [])] });
    await this.hooks.applied("Smaller picture for the cloud");
  }
}
