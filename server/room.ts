// The room of a set that several people may edit: a Durable Object, one for each such set, to which their browsers are connected.
// It decides the order of all changes. A change is in the room's own storage before anybody hears of it, and in the database (D1)
// some seconds later. The room may be stopped at any moment and goes on from its storage, so nothing that counts is only in
// memory. It exists while somebody is connected; then it empties its storage, and the next time it begins from the database.
// Numbers go on where the database's are (`seq`, sets.ts), so a browser can go from the one to the other.

import { applyToCard, applyToSet, cleaned, cleanPlace, fullOrder, HOLD, linesOf, type FromRoom, type Person, type Place, type SetOp, type ToRoom } from "../src/cloud/ops";
import { cleanCloudCard, cleanCloudSet, isId, picturesIn, type CloudCard, type CloudSet } from "../src/cloud/records";
import { same } from "../src/editor/changes";
import { ceilings, LIMITS, type Database, type Env, type Statement } from "./db";
import { draw, type Sheet } from "./drawing";
import { LIVE, type Changed, type Visitor } from "./rooms";
import { EDITOR } from "./sets";

export interface RoomSocket {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  serializeAttachment(v: unknown): void;
  deserializeAttachment(): unknown;
}
/** The parts of a Durable Object's state that are used. */
export interface RoomState {
  storage: {
    sql: { exec(sql: string, ...values: (string | number | null)[]): { toArray(): Record<string, unknown>[] } };
    transactionSync<T>(f: () => T): T;
    getAlarm(): Promise<number | null>;
    setAlarm(time: number): Promise<void>;
    deleteAlarm(): Promise<void>;
    deleteAll(): Promise<void>;
  };
  acceptWebSocket(ws: RoomSocket): void;
  getWebSockets(): RoomSocket[];
  setWebSocketAutoResponse(pair: unknown): void;
}
/** What differs between the server and the tests. */
export interface RoomTools {
  now(): number;
  /** Makes a connection: this side of it, and the answer that carries the other. */
  connect(): { socket: RoomSocket; answer: Response };
}

interface Guest extends Visitor {
  /** The browser, once it has said hello. */
  client?: string;
  /** Where the user is in the set, if it is open there, and the user's color. */
  at?: Place | null;
  color?: number;
}
interface CardRow {
  id: string;
  doc: string | null;
  seq: number;
  editor: string | null;
  by: string | null;
}
/** Everything about the set but its cards. */
interface Meta {
  owner: string;
  set: string;
  doc: CloudSet;
  seq: number;
  docSeq: number;
  /** The set's number in the database, the bytes of its document there, and the mark of the last try to save. */
  saved: number;
  savedBytes: number;
  op: string;
  /** The owner's storage is full: no new cards. */
  full: boolean;
  /** Agents that changed something a moment ago, and where. They have no connection, so it is here. */
  agents?: (Person & { until: number })[];
}

/** From a change until it is in the database; from the last person's leaving until the room is empty; and after a failure. */
export const FLUSH = 3000, EMPTY = 30_000, AGAIN = 20_000;
/** So long after its last change an agent counts as there. */
export const AGENT_STAYS = 60_000;
/** Cards in one transaction with the database, and roughly the size of one message. */
const CHUNK = 40, PART = 400_000;
/** Messages that one browser may send in ten seconds, and how often it may say where the user is. */
const PACE = 200, PLACES = 100;

class No extends Error {
  constructor(readonly code: string, message: string, readonly more: { lines?: { line: string; who: string }[]; cards?: string[] } = {}) {
    super(message);
  }
}

export class RoomOfSet {
  private meta: Meta | null = null;
  private opening: Promise<void> | null = null;
  private flushing: Promise<boolean> | null = null;
  /** Who types where. It is only for some seconds, so it may be forgotten. */
  private held = new Map<string, { client: string; who: string; until: number }>();
  private pace = new Map<string, { count: number; until: number }>();

  constructor(private readonly state: RoomState, private readonly env: Env, private readonly tools: RoomTools) {}

  private get db(): Database {
    return this.env.DB!;
  }
  private sql<T = Record<string, unknown>>(q: string, ...values: (string | number | null)[]): T[] {
    return this.state.storage.sql.exec(q, ...values).toArray() as T[];
  }

  // --- coming and going -----------------------------------------------------------------------------------

  async fetch(request: { url: string; headers: Headers; text(): Promise<string> }): Promise<Response> {
    const v = JSON.parse(decodeURIComponent(request.headers.get("x-room") ?? "{}")) as Visitor, what = new URL(request.url).pathname.slice(1);
    if (what === "draw") return draw(this.env, JSON.parse(await request.text()) as Sheet);
    if (what === "change") return Response.json(await this.change(v, JSON.parse(await request.text()) as SetOp[]));
    if (what !== "join") {
      if (!this.there()) return Response.json({}); // nobody is in it
      if (!(await this.flush())) return Response.json({}, { status: 503 });
      if (what === "check") await this.check();
      return Response.json({});
    }
    await this.open(v.owner, v.set);
    const { socket, answer } = this.tools.connect();
    this.state.acceptWebSocket(socket);
    socket.serializeAttachment(v);
    return answer;
  }

  /** Whether the room has the set. */
  private there(): boolean {
    if (this.meta) return true;
    if (!this.sql("SELECT 1 FROM sqlite_master WHERE name = 'meta'").length) return false;
    const row = this.sql<{ value: string }>("SELECT value FROM meta")[0];
    if (row) this.meta = JSON.parse(row.value) as Meta;
    return !!row;
  }
  private keep(): void {
    this.sql("UPDATE meta SET value = ?", JSON.stringify(this.meta));
  }

  private async open(owner: string, set: string): Promise<void> {
    if (this.there()) return;
    await (this.opening ??= this.read(owner, set).finally(() => (this.opening = null)));
  }
  /** Reads the set from the database. */
  private async read(owner: string, set: string): Promise<void> {
    const cards: (CardRow & { bytes: number })[] = [];
    let row: { doc: string; seq: number; doc_seq: number } | undefined;
    // from the start if somebody saved in between
    for (let tries = 0; ; tries++) {
      cards.length = 0;
      const first = await this.setRow(owner, set);
      for (let after = -1, page: typeof cards; ; after = page.at(-1)!.seq) {
        page = (await this.db.prepare(`SELECT id, doc, seq, bytes, editor, ${EDITOR} AS "by" FROM cards WHERE owner = ? AND set_id = ? AND seq > ? ORDER BY seq LIMIT 200`).bind(owner, set, after).all<CardRow & { bytes: number }>()).results;
        cards.push(...page);
        if (page.length < 200) break;
      }
      row = await this.setRow(owner, set);
      if (!row || !first) throw new Error("the set is gone");
      if (row.seq === first.seq) break;
      if (tries > 5) throw new Error("the set is being saved all the time");
    }
    const doc = cleanCloudSet(JSON.parse(row.doc))!, order = doc.order.join();
    doc.order = fullOrder(doc.order, cards.filter((c) => c.doc !== null).map((c) => c.id));
    this.state.storage.transactionSync(() => {
      this.sql("CREATE TABLE IF NOT EXISTS meta (value TEXT NOT NULL)");
      // bytes: of the document in the database, null if it has none. dirty: what is here isn't there yet
      this.sql(`CREATE TABLE IF NOT EXISTS cards (id TEXT PRIMARY KEY, doc TEXT, seq INTEGER NOT NULL, editor TEXT, "by" TEXT, bytes INTEGER, dirty INTEGER NOT NULL DEFAULT 0)`);
      this.sql("CREATE INDEX IF NOT EXISTS cards_seq ON cards (seq)");
      this.sql("DELETE FROM meta");
      this.sql("DELETE FROM cards");
      for (const c of cards) this.sql(`INSERT INTO cards (id, doc, seq, editor, "by", bytes) VALUES (?, ?, ?, ?, ?, ?)`, c.id, c.doc, c.seq, c.editor, c.by, c.doc === null ? null : c.bytes);
      // an order that lacked cards is a change that the browsers have to hear of, or theirs never gets even with it
      const even = doc.order.join() === order, seq = row.seq + Number(!even);
      this.meta = { owner, set, doc, seq, docSeq: even ? row.doc_seq : seq, saved: row.seq, savedBytes: row.doc.length, op: "", full: false };
      this.sql("INSERT INTO meta VALUES (?)", JSON.stringify(this.meta));
    });
  }
  private async setRow(owner: string, set: string): Promise<{ doc: string; seq: number; doc_seq: number; op: string } | undefined> {
    return (await this.db.prepare("SELECT doc, seq, doc_seq, op FROM sets WHERE owner = ? AND id = ? AND deleted IS NULL").bind(owner, set).first<{ doc: string; seq: number; doc_seq: number; op: string }>()) ?? undefined;
  }

  private guests(): { ws: RoomSocket; guest: Guest }[] {
    return this.state.getWebSockets().map((ws) => ({ ws, guest: ws.deserializeAttachment() as Guest })).filter((g) => g.guest);
  }
  private send(ws: RoomSocket, m: FromRoom): void {
    try {
      ws.send(JSON.stringify(m));
    } catch {
      /* it is closed already */
    }
  }
  private end(ws: RoomSocket): void {
    this.send(ws, { t: "end" });
    try {
      ws.serializeAttachment(null); // it is nobody's from now on
      ws.close(4003, "ended");
    } catch {
      /* it is closed already */
    }
  }

  /** A connection has closed. */
  async left(ws: RoomSocket): Promise<void> {
    if ((ws.deserializeAttachment() as Guest | null)?.at) this.tellPeople(ws);
    if (!this.guests().some((g) => g.ws !== ws)) await this.soon(EMPTY);
  }

  // --- messages ---------------------------------------------------------------------------------------------

  async message(ws: RoomSocket, data: string | ArrayBuffer): Promise<void> {
    const guest = ws.deserializeAttachment() as Guest | null;
    if (!guest || typeof data !== "string" || data.length > LIMITS.body * 2) return ws.close(4000, "unreadable");
    let m: ToRoom;
    try {
      m = JSON.parse(data) as ToRoom;
    } catch {
      return ws.close(4000, "unreadable");
    }
    if (!this.there()) return ws.close(4001, "again"); // it was emptied meanwhile: joining fills it
    if (m.t === "hello") return this.hello(ws, guest, m);
    if (!guest.client) return ws.close(4000, "unreadable");
    if (m.t === "at") {
      if (!this.tooMany(`${guest.client} at`, PLACES)) this.move(ws, guest, cleanPlace(m.at));
      return;
    }
    if (this.tooMany(guest.client, PACE)) return this.send(ws, { t: "no", n: m.t === "op" ? m.n : 0, code: "slow", message: "Too many changes at once. They will be saved shortly." });
    if (m.t === "pictures") return this.tell(ws, { t: "pictures" });
    if (m.t === "op") await this.take(ws, guest, m);
  }

  private tooMany(what: string, most: number): boolean {
    const now = this.tools.now(), pace = this.pace.get(what);
    if (pace && pace.until >= now) return ++pace.count > most;
    this.pace.set(what, { count: 1, until: now + 10_000 });
    return false;
  }

  // --- who is there -----------------------------------------------------------------------------------------
  // It is kept with the connections, so it lasts as long as they do and never reaches the database.

  private move(ws: RoomSocket, guest: Guest, at: Place | null): void {
    if (same(at, guest.at ?? null)) return;
    const color = guest.color ?? this.guests().find((g) => g.ws !== ws && g.guest.color !== undefined && g.guest.user === guest.user)?.guest.color ?? this.freeColor();
    ws.serializeAttachment({ ...guest, at, color });
    this.tellPeople();
  }
  private freeColor(): number {
    const taken = [...this.guests().map((g) => g.guest.color), ...(this.meta!.agents ?? []).map((a) => a.color)];
    let color = 0;
    while (taken.includes(color)) color++;
    return color;
  }
  /** An agent did something, on this card if it was about one. */
  private sees(client: string, name: string, card: string | undefined): void {
    const meta = this.meta!, was = meta.agents?.find((a) => a.client === client);
    meta.agents = [...(meta.agents ?? []).filter((a) => a !== was), { client, name, color: was?.color ?? this.freeColor(), at: card ? { card } : {}, until: this.tools.now() + AGENT_STAYS }];
    this.keep();
    this.tellPeople();
  }
  /** Agents that haven't done anything for a while are gone. */
  private agentsLeave(): void {
    const { agents } = this.meta!, stay = agents?.filter((a) => a.until > this.tools.now());
    if (!agents || stay!.length === agents.length) return;
    if (stay!.length) this.meta!.agents = stay;
    else delete this.meta!.agents;
    this.keep();
    this.tellPeople();
  }
  private people(without?: RoomSocket): Person[] {
    const people = this.guests().flatMap(({ ws, guest: { client, name, color, at } }) => (ws !== without && client && at ? [{ client, name, color: color ?? 0, at }] : []));
    return [...people, ...(this.meta!.agents ?? []).map(({ until: _, ...a }) => a)].sort((a, b) => a.color - b.color);
  }
  private tellPeople(without?: RoomSocket): void {
    const people = this.people(without);
    for (const { ws, guest } of this.guests()) if (ws !== without && guest.client) this.send(ws, { t: "people", people });
  }

  /** To everybody else. */
  private tell(from: RoomSocket | null, m: FromRoom): void {
    for (const { ws, guest } of this.guests()) if (ws !== from && guest.client) this.send(ws, m);
  }

  private hello(ws: RoomSocket, guest: Guest, m: ToRoom & { t: "hello" }): void {
    const { seq, docSeq, doc } = this.meta!, client = String(m.client).slice(0, 64), want = Array.isArray(m.want) ? m.want.filter(isId) : [];
    // the same browser again: what is still under way on its old connection would come after what it sends now
    let { color } = guest, was = false;
    for (const g of this.guests()) if (g.ws !== ws && g.guest.client === client) {
      [color, was] = [g.guest.color, was || !!g.guest.at];
      g.ws.serializeAttachment(null);
      g.ws.close(4001, "again");
    }
    // a number that never was: it saw what the room has lost
    const after = typeof m.after === "number" && m.after <= seq ? m.after : -1;
    ws.serializeAttachment({ ...guest, client, color });
    const rows = this.sql<CardRow>(`SELECT id, doc, seq, "by" FROM cards WHERE seq > ? OR id IN (SELECT value FROM json_each(?)) ORDER BY seq`, after, JSON.stringify(want));
    let part: (FromRoom & { t: "news" })["cards"] = [], size = 0;
    const set = docSeq > after || (m.want as unknown[])?.includes("") ? { seq: docSeq, doc } : null;
    const flush = (more: boolean) => {
      this.send(ws, { t: "news", more, seq, set: more ? null : set, cards: part });
      [part, size] = [[], 0];
    };
    for (const c of rows) {
      part.push({ id: c.id, seq: c.seq, doc: c.doc === null ? null : (JSON.parse(c.doc) as unknown), ...(c.doc === null && c.by ? { by: c.by } : {}) });
      if ((size += c.doc?.length ?? 0) > PART) flush(true);
    }
    flush(false);
    if (was) this.tellPeople();
    else if (this.people().length) this.send(ws, { t: "people", people: this.people() });
  }

  private async take(ws: RoomSocket, guest: Guest, m: ToRoom & { t: "op" }): Promise<void> {
    const out = await this.make(guest, m);
    if (out instanceof No) this.send(ws, { t: "no", n: m.n, code: out.code, message: out.message, ...out.more });
  }
  /** Makes a change and tells everybody, or says why not. */
  private async make(guest: Guest, m: ToRoom & { t: "op" }): Promise<No | (FromRoom & { t: "op" })> {
    let out: FromRoom & { t: "op" };
    const before = this.meta;
    try {
      out = this.state.storage.transactionSync(() => this.apply(guest, m));
    } catch (e) {
      this.meta = before;
      if (!(e instanceof No)) console.error(e);
      return e instanceof No ? e : new No("bad", "The server can’t read this change.");
    }
    // it is stored: Cloudflare holds messages back until it is
    this.tell(null, out);
    await this.soon(FLUSH);
    return out;
  }
  /** A change of an agent. The server has looked whether it may make it. */
  private async change(v: Visitor, ops: SetOp[]): Promise<Changed> {
    await this.open(v.owner, v.set);
    const client = `agent:${v.agent}`, out = await this.make({ ...v, client }, { t: "op", n: 1, ops });
    if (out instanceof No) return { code: out.code, message: out.message, ...out.more };
    this.sees(client, v.name, out.ops.flatMap((o) => ("id" in o && o.do !== "gone" ? [o.id] : [])).at(-1));
    return { at: out.at, ...(out.set === undefined ? {} : { set: out.set }) };
  }

  /** Makes a change, all of it or nothing. */
  private apply(guest: Guest, m: ToRoom & { t: "op" }): FromRoom & { t: "op" } {
    if (!Array.isArray(m.ops) || !m.ops.length || typeof m.n !== "number") throw new No("bad", "The server can’t read this change.");
    const own = guest.user === this.meta!.owner && !guest.agent, client = guest.client!, now = this.tools.now();
    for (const [line, h] of this.held) if (h.until < now) this.held.delete(line);
    const lines = m.ops.flatMap(linesOf), taken = lines.filter((l) => this.held.has(l) && this.held.get(l)!.client !== client);
    if (taken.length) throw new No("held", "Someone else is typing there.", { lines: taken.map((line) => ({ line, who: this.held.get(line)!.who })) });

    const meta: Meta = structuredClone(this.meta!), was = meta.seq, cards = new Map<string, CloudCard | null>(), ops: SetOp[] = [];
    const read = (id: string): CloudCard | null => {
      const c = cards.get(id);
      if (c !== undefined) return c;
      const doc = this.sql<CardRow>("SELECT doc FROM cards WHERE id = ?", id)[0]?.doc;
      return doc ? (JSON.parse(doc) as CloudCard) : null;
    };
    /** The browser doesn't know what the card is now. It hears of that before it hears that this wasn't done, and then decides anew. */
    const unseen = (op: { id: string; seen?: number }) => typeof op.seen === "number" && !cards.has(op.id) && !!read(op.id) && this.sql<CardRow>("SELECT seq FROM cards WHERE id = ?", op.id)[0]!.seq > op.seen;
    let ofSet = false, fresh = 0;
    for (const op of m.ops) {
      if (op.do === "set") throw new Error("only the room says that");
      if ("id" in op && !isId(op.id)) throw new Error("no such card");
      if (op.do === "card") {
        const card = cleanCloudCard(op.card);
        if (!card) throw new No("bad", "A card can't be read.", { cards: [op.id] });
        if (unseen(op)) continue;
        if (!read(op.id)) {
          fresh++;
          if (meta.full) throw new No("full", guest.agent ? "The user’s cloud storage is full." : own ? "Your cloud storage is full. Everything is still saved in this browser." : "The cloud storage of the set’s owner is full. Your changes are still saved in this browser.", { cards: [op.id] });
        }
        cards.set(op.id, card);
        ops.push({ ...op, card });
      } else if (op.do === "edit") {
        const old = read(op.id);
        if (!old) continue; // it was deleted meanwhile
        const next = applyToCard(old, op), clean = cleaned(op.id, next);
        if (!clean) throw new No("bad", "A card can't be read.", { cards: [op.id] });
        cards.set(op.id, clean);
        ops.push(clean === next ? op : { do: "card", id: op.id, card: clean });
      } else if (op.do === "gone") {
        if (!read(op.id) || unseen(op)) continue;
        cards.set(op.id, null);
        ops.push(op);
      } else {
        if (op.do === "move" && !read(op.id)) continue;
        ops.push(op);
      }
      if (applyToSet(meta.doc, op)) ofSet = true;
    }
    if (ofSet) {
      const clean = cleanCloudSet(meta.doc)!;
      if (!same(clean, meta.doc)) {
        meta.doc = clean;
        ops.push({ do: "set", doc: clean });
      }
      if (JSON.stringify(meta.doc).length > LIMITS.record) throw new No("large", "The set itself is too large for the cloud.");
    }
    if (fresh && this.sql<{ n: number }>("SELECT COUNT(*) AS n FROM cards WHERE doc IS NOT NULL")[0]!.n + fresh > LIMITS.cards) throw new No("full", `A set in the cloud holds up to ${LIMITS.cards} cards.`, { cards: m.ops.flatMap((o) => (o.do === "card" ? [o.id] : [])) });
    const at: Record<string, number> = {};
    for (const [id, card] of cards) {
      const doc = card && JSON.stringify(card);
      if (doc && doc.length > LIMITS.record) throw new No("large", "A card is too large for the cloud.", { cards: [id] });
      at[id] = ++meta.seq;
      this.put(id, doc, meta.seq, own ? null : guest.agent ? { user: `agent:${guest.name}`, name: guest.name } : guest);
    }
    if (ofSet) meta.docSeq = ++meta.seq;
    this.meta = meta;
    this.keep();
    for (const l of lines) this.held.set(l, { client, who: guest.name, until: now + HOLD });
    return { t: "op", was, seq: meta.seq, at, ...(ofSet ? { set: meta.docSeq } : {}), client, n: m.n, who: guest.name, own, ...(guest.agent ? { agent: true as const } : {}), ops };
  }
  private put(id: string, doc: string | null, seq: number, by: { user: string; name: string } | null): void {
    this.sql(`INSERT INTO cards (id, doc, seq, editor, "by", dirty) VALUES (?1, ?2, ?3, ?4, ?5, 1) ON CONFLICT (id) DO UPDATE SET doc = ?2, seq = ?3, editor = ?4, "by" = ?5, dirty = 1`, id, doc, seq, by?.user ?? null, by?.name ?? null);
  }

  // --- the database -------------------------------------------------------------------------------------------

  /** Wakes the room after a while, unless it wakes sooner anyway. */
  private async soon(ms: number): Promise<void> {
    const time = this.tools.now() + ms, set = await this.state.storage.getAlarm();
    if (set === null || set > time) await this.state.storage.setAlarm(time);
  }

  async alarm(): Promise<void> {
    if (!this.there()) return;
    if (!(await this.flush().catch((e: unknown) => void console.error(e)))) return this.soon(AGAIN);
    await this.check();
    if (!this.there()) return;
    this.agentsLeave();
    const until = this.meta!.agents?.map((a) => a.until) ?? [];
    if (until.length) return this.soon(Math.max(0, Math.min(...until) - this.tools.now()));
    if (!this.guests().length && !this.waiting()) await this.empty();
  }
  private waiting(): boolean {
    return this.meta!.docSeq > this.meta!.saved || this.sql("SELECT 1 FROM cards WHERE dirty = 1 LIMIT 1").length > 0;
  }
  private async empty(): Promise<void> {
    this.meta = null;
    await this.state.storage.deleteAlarm();
    await this.state.storage.deleteAll();
  }

  /** Brings what changed to the database. False when it has to be tried again. */
  flush(): Promise<boolean> {
    return (this.flushing ??= this.flushAll().finally(() => (this.flushing = null)));
  }
  private async flushAll(): Promise<boolean> {
    for (let i = 0; i < 200; i++) {
      if (!this.there() || !this.waiting()) return true;
      await this.flushSome();
    }
    return false;
  }
  /** In the order of their numbers: whoever reads the database then has everything up to the number it says. */
  private async flushSome(): Promise<void> {
    const meta = this.meta!, { owner, set, saved } = meta, now = this.tools.now(), op = crypto.randomUUID();
    const rows = this.sql<CardRow & { bytes: number | null }>("SELECT id, doc, seq, editor, bytes FROM cards WHERE dirty = 1 ORDER BY seq LIMIT ?", CHUNK);
    const all = rows.length < CHUNK, last = all ? meta.seq : rows.at(-1)!.seq, withSet = meta.docSeq > saved && meta.docSeq <= last;
    const doc = JSON.stringify(meta.doc), docSeq = meta.docSeq;
    const bytes = rows.reduce((n, c) => n + (c.doc?.length ?? 0) - (c.bytes ?? 0), withSet ? doc.length - meta.savedBytes : 0);
    const count = rows.reduce((n, c) => n + Number(c.doc !== null) - Number(c.bytes !== null), 0);
    meta.op = op;
    this.keep();
    const list: Statement[] = [
      withSet
        ? this.db.prepare("UPDATE sets SET doc = ?, doc_seq = ?, pics = ?, seq = ?, bytes = bytes + ?, count = count + ?, modified = ?, op = ? WHERE owner = ? AND id = ? AND seq = ? AND deleted IS NULL").bind(doc, docSeq, JSON.stringify(picturesIn(doc)), last, bytes, count, now, op, owner, set, saved)
        : this.db.prepare("UPDATE sets SET seq = ?, bytes = bytes + ?, count = count + ?, modified = ?, op = ? WHERE owner = ? AND id = ? AND seq = ? AND deleted IS NULL").bind(last, bytes, count, now, op, owner, set, saved),
      ...rows.map((c) => this.db.prepare(`INSERT INTO cards (owner, set_id, id, doc, seq, bytes, pics, editor) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?9 WHERE EXISTS (SELECT 1 FROM sets WHERE owner = ?1 AND id = ?2 AND op = ?8)
        ON CONFLICT (owner, set_id, id) DO UPDATE SET doc = excluded.doc, seq = excluded.seq, bytes = excluded.bytes, pics = excluded.pics, editor = excluded.editor`).bind(owner, set, c.id, c.doc, c.seq, c.doc?.length ?? 0, JSON.stringify(picturesIn(c.doc ?? "")), op, c.editor)),
    ];
    const [first] = await this.db.batch(list);
    if (!this.there()) return;
    if (!first!.meta.changes) return this.absorb();
    this.state.storage.transactionSync(() => {
      // what changed while it was written stays to be written
      for (const c of rows) this.sql("UPDATE cards SET bytes = ?, dirty = CASE seq WHEN ? THEN 0 ELSE 1 END WHERE id = ?", c.doc?.length ?? null, c.seq, c.id);
      this.meta!.saved = last;
      if (withSet) this.meta!.savedBytes = doc.length;
      this.keep();
    });
  }

  /** The database isn't as it was left: an answer got lost, or somebody saved past the room, just before the set was shared.
   *  What is in both stays as it is here, and everything gets numbers above those of the database. */
  private async absorb(): Promise<void> {
    const { owner, set, saved } = this.meta!, row = await this.setRow(owner, set);
    if (!row) return this.close();
    const { results } = await this.db.prepare(`SELECT id, doc, seq, bytes, editor, ${EDITOR} AS "by" FROM cards WHERE owner = ? AND set_id = ? AND seq > ?`).bind(owner, set, saved).all<CardRow & { bytes: number }>();
    if (!this.there()) return;
    const mine = row.op === this.meta!.op, ops: SetOp[] = [], at: Record<string, number> = {};
    let out: FromRoom | null = null;
    this.state.storage.transactionSync(() => {
      const meta = this.meta!, was = meta.seq;
      meta.seq = Math.max(meta.seq, row.seq);
      for (const c of results) {
        const here = this.sql<{ dirty: number }>("SELECT dirty FROM cards WHERE id = ?", c.id)[0], bytes = c.doc === null ? null : c.bytes;
        if (!mine && !here?.dirty) {
          const card = c.doc === null ? null : cleanCloudCard(JSON.parse(c.doc));
          this.put(c.id, card && JSON.stringify(card), 0, c.editor ? { user: c.editor, name: c.by ?? "" } : null);
          ops.push(card ? { do: "card", id: c.id, card } : { do: "gone", id: c.id });
          applyToSet(meta.doc, ops.at(-1)!);
        }
        this.sql("UPDATE cards SET bytes = ? WHERE id = ?", bytes, c.id);
      }
      if (!mine && row.doc_seq > saved && meta.docSeq <= saved) {
        const doc = cleanCloudSet(JSON.parse(row.doc))!;
        meta.doc = { ...doc, order: fullOrder(doc.order, meta.doc.order) };
        ops.push({ do: "set", doc: meta.doc });
      }
      for (const c of this.sql<{ id: string }>("SELECT id FROM cards WHERE dirty = 1 ORDER BY seq")) this.sql("UPDATE cards SET seq = ? WHERE id = ?", (at[c.id] = ++meta.seq), c.id);
      meta.docSeq = ++meta.seq;
      [meta.saved, meta.savedBytes] = [row.seq, row.doc.length];
      this.keep();
      out = { t: "op", was, seq: meta.seq, at, set: meta.docSeq, client: "", n: 0, who: "", own: true, ops };
    });
    this.tell(null, out!);
  }

  /** Whoever may not edit the set any more has to leave, and all when nobody but the owner may. Also looks whether there is room for more. */
  async check(): Promise<void> {
    if (!this.there()) return;
    const { owner, set } = this.meta!, guests = this.guests();
    const [state, ok, tokens, room] = await this.db.batch([
      this.db.prepare(`SELECT 1 FROM sets s JOIN users o ON o.id = s.owner AND o.status = 'active' WHERE s.owner = ?1 AND s.id = ?2 AND s.deleted IS NULL AND ${LIVE}`).bind(owner, set),
      this.db.prepare(`SELECT u.id FROM users u WHERE u.id IN (SELECT value FROM json_each(?3)) AND u.status = 'active'
        AND (u.id = ?1 OR (SELECT value FROM settings WHERE key = 'shares') = 1 AND EXISTS (SELECT 1 FROM grants g WHERE g.owner = ?1 AND g.set_id = ?2 AND g.edit = 1 AND (g.user = u.id OR g.email = u.email)))`).bind(owner, set, JSON.stringify(guests.map((g) => g.guest.user))),
      this.db.prepare("SELECT token FROM sessions WHERE token IN (SELECT value FROM json_each(?))").bind(JSON.stringify(guests.map((g) => g.guest.token))),
      this.db.prepare("SELECT quota, (SELECT COALESCE(SUM(bytes), 0) FROM pictures WHERE owner = ?1) + (SELECT COALESCE(SUM(bytes), 0) FROM sets WHERE owner = ?1) AS used FROM users WHERE id = ?1").bind(owner),
    ]);
    if (!this.there()) return;
    if (!state!.results.length) return this.close();
    const users = new Set(ok!.results.map((r) => r.id)), sessions = new Set(tokens!.results.map((r) => r.token));
    const out = guests.filter(({ guest }) => !users.has(guest.user) || !sessions.has(guest.token));
    for (const { ws } of out) this.end(ws);
    if (out.some(({ guest }) => guest.at)) this.tellPeople();
    const { quota, used } = room!.results[0] as { quota: number | null; used: number };
    const full = used > (quota ?? LIMITS.quota) || (room!.meta.size_after ?? 0) > ceilings(this.env).database;
    if (full === this.meta!.full) return;
    this.meta!.full = full;
    this.keep();
  }

  /** The set isn't edited live any more. */
  private async close(): Promise<void> {
    if (this.there() && this.waiting() && (await this.setRow(this.meta!.owner, this.meta!.set)) && !(await this.flushAll())) return this.soon(AGAIN);
    for (const { ws } of this.guests()) this.end(ws);
    await this.empty();
  }
}
