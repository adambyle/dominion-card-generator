// What the server keeps and where. D1 (SQLite) has everything but the pictures, which are in R2 under "<user>/<hash>".
// Only the parts of Cloudflare's interfaces that are used are typed here, so that tests can stand in for them.

export interface Result<T> {
  results: T[];
  meta: { changes: number; size_after?: number };
}
export interface Statement {
  bind(...values: unknown[]): Statement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<Result<T>>;
  run(): Promise<Result<unknown>>;
}
export interface Database {
  prepare(sql: string): Statement;
  /** All or nothing, in order. */
  batch(list: Statement[]): Promise<Result<Record<string, unknown>>[]>;
}
export interface Bucket {
  put(key: string, body: ArrayBuffer, options?: { sha256?: string; httpMetadata?: { contentType?: string } }): Promise<unknown>;
  get(key: string): Promise<{ body: ReadableStream | null } | null>;
  delete(keys: string | string[]): Promise<void>;
  list(options: { prefix: string; limit?: number }): Promise<{ objects: { key: string }[]; truncated: boolean }>;
}

/** Durable Objects: one room for each set that is edited live (room.ts). */
export interface Rooms {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }): Promise<Response> };
}

/** Browser Run: a browser at Cloudflare, that takes pictures of cards for agents (picture.ts). Only the Worker with the rooms has it. */
export interface Browser {
  quickAction(what: "screenshot" | "snapshot", options: Record<string, unknown>): Promise<Response>;
}

/** Bindings and settings of the Pages project (docs/server.md). Without DB, PICTURES and SECRET there are no accounts. */
export interface Env {
  DB?: Database;
  PICTURES?: Bucket;
  /** Without it, sets that others can edit are saved as all others are. */
  ROOMS?: Rooms;
  BROWSER?: Browser;
  /** Goes into every stored password and signature, and is never in the database. */
  SECRET?: string;
  TURNSTILE_KEY?: string;
  TURNSTILE_SECRET?: string;
  GOOGLE_ID?: string;
  GOOGLE_SECRET?: string;
  /** Sends emails (mail.ts): the key of Resend and the sender, "Name <address>". Without both there are none. The key "log" only shows them on the server's console. */
  RESEND_KEY?: string;
  MAIL_FROM?: string;
  /** "paid" once the Cloudflare account is on Workers Paid: raises the ceilings. Anything else means the free plan. */
  PLAN?: string;
  /** Other addresses the app may call from: the dev server. */
  ORIGINS?: string;
  /** Contributions (support.ts): the signing secret of Buy Me a Coffee's webhook, and the address of the page there. Without both there is no Support window. */
  SUPPORT_SECRET?: string;
  SUPPORT_PAGE?: string;
  /** Usage statistics (usage.ts): where counts go, and what reads them back. */
  USAGE?: { writeDataPoint(point: { indexes: string[]; blobs: string[]; doubles: number[] }): void };
  ACCOUNT_ID?: string;
  USAGE_TOKEN?: string;
  /** Opens the reports. */
  USAGE_KEY?: string;
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT NOT NULL, name_key TEXT NOT NULL UNIQUE, email TEXT, google TEXT UNIQUE, salt TEXT, pass TEXT,
    recovery TEXT, notify INTEGER, role TEXT NOT NULL DEFAULT 'user', status TEXT NOT NULL DEFAULT 'active', quota INTEGER, created INTEGER NOT NULL, seen INTEGER NOT NULL, tidied INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, id TEXT NOT NULL, user TEXT NOT NULL, created INTEGER NOT NULL, seen INTEGER NOT NULL, device TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user)`,
  // seq goes up with every change in the set; doc_seq is the one that changed the set's own doc. bytes and count include its cards.
  // op marks the last save, so that the parts of a save can tell that it goes ahead (sets.ts)
  `CREATE TABLE IF NOT EXISTS sets (owner TEXT NOT NULL, id TEXT NOT NULL, doc TEXT NOT NULL, seq INTEGER NOT NULL, doc_seq INTEGER NOT NULL, bytes INTEGER NOT NULL, count INTEGER NOT NULL,
    pics TEXT NOT NULL, modified INTEGER NOT NULL, deleted INTEGER, op TEXT NOT NULL, PRIMARY KEY (owner, id))`,
  // a deleted card stays as an empty row, so that other computers notice. editor: who changed it last, if that wasn't the owner: a user's id, or "agent:" and the name of the owner's agent
  `CREATE TABLE IF NOT EXISTS cards (owner TEXT NOT NULL, set_id TEXT NOT NULL, id TEXT NOT NULL, doc TEXT, seq INTEGER NOT NULL, bytes INTEGER NOT NULL, pics TEXT NOT NULL, editor TEXT, PRIMARY KEY (owner, set_id, id))`,
  `CREATE INDEX IF NOT EXISTS cards_seq ON cards (owner, set_id, seq)`,
  `CREATE TABLE IF NOT EXISTS pictures (owner TEXT NOT NULL, hash TEXT NOT NULL, type TEXT NOT NULL, bytes INTEGER NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (owner, hash))`,
  `CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, time INTEGER NOT NULL, user TEXT, what TEXT NOT NULL, detail TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, until INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value INTEGER NOT NULL)`,
  // the size of all pictures, without reading every row
  `INSERT OR IGNORE INTO settings VALUES ('bytes', 0), ('signups', 1), ('uploads', 1), ('usage', 1), ('shares', 1), ('agents', 1)`,
  `CREATE TRIGGER IF NOT EXISTS pictures_in AFTER INSERT ON pictures BEGIN UPDATE settings SET value = value + NEW.bytes WHERE key = 'bytes'; END`,
  `CREATE TRIGGER IF NOT EXISTS pictures_out AFTER DELETE ON pictures BEGIN UPDATE settings SET value = value - OLD.bytes WHERE key = 'bytes'; END`,
  // links to sets (shares.ts). A set that is deleted or taken out of the cloud loses its link, so that it can't be open again by surprise when it comes back
  `CREATE TABLE IF NOT EXISTS shares (id TEXT PRIMARY KEY, owner TEXT NOT NULL, set_id TEXT NOT NULL, created INTEGER NOT NULL, copy INTEGER NOT NULL DEFAULT 1, day INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0,
    export INTEGER NOT NULL DEFAULT 0, UNIQUE (owner, set_id))`,
  `CREATE TRIGGER IF NOT EXISTS shares_trash AFTER UPDATE OF deleted ON sets WHEN NEW.deleted IS NOT NULL BEGIN DELETE FROM shares WHERE owner = NEW.owner AND set_id = NEW.id; END`,
  `CREATE TRIGGER IF NOT EXISTS shares_gone AFTER DELETE ON sets BEGIN DELETE FROM shares WHERE owner = OLD.owner AND set_id = OLD.id; END`,
  // and one whose pictures leave the cloud: a link is for a set with its pictures
  `CREATE TRIGGER IF NOT EXISTS shares_bare AFTER UPDATE OF doc ON sets WHEN json_extract(NEW.doc, '$.noPictures') AND json_extract(OLD.doc, '$.noPictures') IS NULL
    BEGIN DELETE FROM shares WHERE owner = NEW.owner AND set_id = NEW.id; END`,
  // links in emails (mail.ts), by the hash of their secret
  `CREATE TABLE IF NOT EXISTS links (token TEXT PRIMARY KEY, user TEXT NOT NULL, what TEXT NOT NULL, email TEXT NOT NULL, until INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS links_user ON links (user)`,
  `CREATE INDEX IF NOT EXISTS users_email ON users (email)`,
  // sets shared with one person (shares.ts), by account or by an address that some account has confirmed or will. edit: they may change it. They end with the set as links do
  `CREATE TABLE IF NOT EXISTS grants (id TEXT PRIMARY KEY, owner TEXT NOT NULL, set_id TEXT NOT NULL, user TEXT, email TEXT, created INTEGER NOT NULL, copy INTEGER NOT NULL, export INTEGER NOT NULL,
    hidden INTEGER NOT NULL DEFAULT 0, day INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0, edit INTEGER NOT NULL DEFAULT 0, UNIQUE (owner, set_id, user), UNIQUE (owner, set_id, email))`,
  `CREATE INDEX IF NOT EXISTS grants_user ON grants (user)`,
  `CREATE INDEX IF NOT EXISTS grants_email ON grants (email)`,
  `CREATE TRIGGER IF NOT EXISTS grants_trash AFTER UPDATE OF deleted ON sets WHEN NEW.deleted IS NOT NULL BEGIN DELETE FROM grants WHERE owner = NEW.owner AND set_id = NEW.id; END`,
  `CREATE TRIGGER IF NOT EXISTS grants_gone AFTER DELETE ON sets BEGIN DELETE FROM grants WHERE owner = OLD.owner AND set_id = OLD.id; END`,
  `CREATE TRIGGER IF NOT EXISTS grants_bare AFTER UPDATE OF doc ON sets WHEN json_extract(NEW.doc, '$.noPictures') AND json_extract(OLD.doc, '$.noPictures') IS NULL
    BEGIN DELETE FROM grants WHERE owner = NEW.owner AND set_id = NEW.id; END`,
  // agents that a user has connected (agents.ts): what they may use, by its hash. until: when the code or the key ends. before: the last key to renew with, changed at `turned`
  `CREATE TABLE IF NOT EXISTS agents (id TEXT PRIMARY KEY, user TEXT NOT NULL, name TEXT NOT NULL, client TEXT NOT NULL, back TEXT NOT NULL, challenge TEXT NOT NULL, code TEXT NOT NULL UNIQUE, key TEXT UNIQUE, refresh TEXT UNIQUE,
    before TEXT UNIQUE, until INTEGER NOT NULL, turned INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, seen INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS agents_user ON agents (user)`,
  // the sets that a user has given to their agents. It ends with the set, as links do
  `CREATE TABLE IF NOT EXISTS agent_sets (owner TEXT NOT NULL, set_id TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (owner, set_id))`,
  `CREATE TRIGGER IF NOT EXISTS agent_sets_trash AFTER UPDATE OF deleted ON sets WHEN NEW.deleted IS NOT NULL BEGIN DELETE FROM agent_sets WHERE owner = NEW.owner AND set_id = NEW.id; END`,
  `CREATE TRIGGER IF NOT EXISTS agent_sets_gone AFTER DELETE ON sets BEGIN DELETE FROM agent_sets WHERE owner = OLD.owner AND set_id = OLD.id; END`,
  `CREATE TRIGGER IF NOT EXISTS agent_sets_bare AFTER UPDATE OF doc ON sets WHEN json_extract(NEW.doc, '$.noPictures') AND json_extract(OLD.doc, '$.noPictures') IS NULL
    BEGIN DELETE FROM agent_sets WHERE owner = NEW.owner AND set_id = NEW.id; END`,
  // versions of cards, kept before an agent of the owner changes them (edit.ts); of the set's own document with no card. seq: the card's number while it is as
  // agents left it: until somebody else changes it, no other version is needed. op marks those of one change
  `CREATE TABLE IF NOT EXISTS kept (n INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, set_id TEXT NOT NULL, card TEXT NOT NULL, name TEXT NOT NULL, time INTEGER NOT NULL, doc TEXT NOT NULL, pics TEXT NOT NULL, seq INTEGER NOT NULL, op TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS kept_card ON kept (owner, set_id, card, n)`,
  `CREATE TRIGGER IF NOT EXISTS kept_gone AFTER DELETE ON sets BEGIN DELETE FROM kept WHERE owner = OLD.owner AND set_id = OLD.id; END`,
  // costs and contributions in US cents (support.ts). A cost goes on until the next one. amount is after fees; a correction has no gross
  `CREATE TABLE IF NOT EXISTS support_costs (month INTEGER PRIMARY KEY, amount INTEGER NOT NULL)`,
  `INSERT OR IGNORE INTO support_costs VALUES (202612, 500)`,
  `CREATE TABLE IF NOT EXISTS support (id TEXT PRIMARY KEY, time INTEGER NOT NULL, amount INTEGER NOT NULL, gross INTEGER, note TEXT NOT NULL, refunded INTEGER NOT NULL DEFAULT 0)`,
  // cards that agents drafted outside any set (drafts.ts), by the hash of the secret in their address. sheet: what the drawing page reads
  `CREATE TABLE IF NOT EXISTS drafts (token TEXT PRIMARY KEY, user TEXT NOT NULL, sheet TEXT NOT NULL, name TEXT NOT NULL, file TEXT NOT NULL, picture TEXT, until INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS drafts_user ON drafts (user)`,
];
/** Columns that came after their table. SQLite can't add one only if it is missing, so a refusal means that it is there. */
const ADDED = [
  "ALTER TABLE shares ADD COLUMN export INTEGER NOT NULL DEFAULT 0",
  // emails about sharing: 1 or 0; empty for who has never been told about them, and so gets none
  "ALTER TABLE users ADD COLUMN notify INTEGER",
  "ALTER TABLE grants ADD COLUMN edit INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE cards ADD COLUMN editor TEXT",
];

const ready = new WeakMap<Database, Promise<unknown>>();
/** Makes the tables on first use, and what was added since. It looks for the newest parts only: whatever is added next needs
 *  another question here. Nothing in SCHEMA changes what is there already. */
export function prepareTables(db: Database): Promise<unknown> {
  let p = ready.get(db);
  if (!p) {
    p = db.prepare("SELECT u.notify, g.edit, p.id, k.editor, s.owner, v.n, d.token FROM users u LEFT JOIN kept v ON v.n = -1 LEFT JOIN agent_sets s ON s.owner = '' LEFT JOIN grants g ON g.id = '' LEFT JOIN support p ON p.id = '' LEFT JOIN cards k ON k.owner = '' LEFT JOIN drafts d ON d.token = '' LIMIT 1").all().catch(async () => {
      await db.batch(SCHEMA.map((s) => db.prepare(s)));
      for (const s of ADDED) await db.prepare(s).run().catch(() => {});
    });
    p.catch(() => ready.delete(db));
    ready.set(db, p);
  }
  return p;
}

export const DAY = 86_400_000;
/** What everybody's data together may take. The free plan refuses a database over 500 MB; R2 bills what is over 10 GB on
 *  either plan. On the paid plan nothing but these stops the costs of storage. */
const CEILINGS = {
  free: { pictures: 8e9, database: 450e6 },
  paid: { pictures: 50e9, database: 5e9 },
};
export const ceilings = (env: Env) => CEILINGS[env.PLAN?.trim().toLowerCase() === "paid" ? "paid" : "free"];

export const LIMITS = {
  quota: 300e6,
  sets: 50,
  cards: 2000,
  picture: 5e6,
  record: 128_000,
  body: 1_000_000,
  /** Cards in one request: the free plan allows 50 database queries for each. */
  batch: 20,
  signupsPerAddress: 3,
  signupsPerDay: 200,
  /** Emails: Resend's free plan sends 100 a day, 3,000 a month. New passwords have a share of their own, so that sign-ups can't use it up. */
  confirmsPerDay: 40,
  confirmsPerUser: 5,
  confirmsPerAddress: 3,
  confirmDays: 3,
  resetsPerDay: 30,
  resetsPerUser: 5,
  resetsPerAddress: 10,
  resetMinutes: 30,
  /** Emails that a set was shared: in all, from one user, to one user. */
  noticesPerDay: 25,
  noticesPerSender: 10,
  noticesPerUser: 5,
  noticeDays: 30,
  /** Sharing with people: for one set, and tries a day, as a try tells whether a username exists. */
  people: 50,
  /** Of them, who may change it. */
  editors: 10,
  peoplePerDay: 50,
  sessionDays: 60,
  trashDays: 30,
  /** How long the server has the versions that were kept before an agent's changes, and how many of a set. */
  keptDays: 90,
  kept: 5000,
  eventDays: 90,
};
