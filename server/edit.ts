// How a user's agents change a set (mcp.ts). A tool does its work on the set as a library in memory, with the functions that the app
// uses; what differs then goes to the set's room as one change, so it merges with what people do at the same time. Before that, the
// server keeps a version of what somebody else than an agent wrote last. The owner's browser gets those among the card's versions
// (sync.ts), and agents can bring them back.

import { opsBetween, type SetOp } from "../src/cloud/ops";
import { cardToCloud, cleanCloudCard, cleanCloudSet, setToCloud, type CloudCard, type CloudSet } from "../src/cloud/records";
import { cardJson, setJson } from "../src/library/cardfile";
import { SET_PARTS } from "../src/library/clean";
import { memoryStore, type Write } from "../src/library/db";
import { cardName, Library, symbolKey, type CardRecord } from "../src/library/library";
import { ById, idsOf, patchDoc, patchSet, picturesOfSet, Refused, symbolName } from "../src/library/patch";
import { autoRandomizer, pileIn, randomizerIn } from "../src/library/randomizer";
import { readRules, writeRules } from "../src/library/ruletext";
import { count } from "./accounts";
import { DAY, LIMITS } from "./db";
import { Fail, isRaw, me, type Context, type Raw } from "./http";
import { looked } from "./looked";
import { nameSays } from "./names";
import { changeInRoom, isLive, tellRoom } from "./rooms";

const HOUR = 3_600_000;
export const EDIT_LIMITS = {
  /** Cards in one request. */
  cards: 200,
  /** New cards of a user, an hour and a day. */
  hour: 600,
  day: 2000,
  /** Cards changed a day. */
  changes: 100_000,
  /** Versions in one answer: of a set, and of a card with all they say. */
  versions: 100,
  whole: 20,
};

export interface Agent {
  id: string;
  name: string;
}
export interface Opened {
  lib: Library;
  id: string;
  folder: ById;
}

/** The id of a set, if the user's agents have it. */
export async function given(c: Context, id: unknown): Promise<string> {
  if (typeof id === "string" && (await c.db.prepare("SELECT 1 FROM agent_sets WHERE owner = ? AND set_id = ?").bind(me(c).id, id).first())) return id;
  throw new Fail(404, "set", "There is no such set, or the user hasn't given it to their agents. They can do that under Share in the card generator.");
}

/** A set that the user's agents have, with all its cards or only some. */
export async function open(c: Context, asked: unknown, only?: string[]): Promise<Opened> {
  const { id: owner } = me(c), id = await given(c, asked);
  // what was typed a moment ago is still in the room
  if (await isLive(c, owner, id)) await tellRoom(c, owner, id, "flush");
  const [s, r] = await c.db.batch([
    c.db.prepare("SELECT doc, modified FROM sets WHERE owner = ? AND id = ? AND deleted IS NULL").bind(owner, id),
    only ? c.db.prepare("SELECT id, doc FROM cards WHERE owner = ? AND set_id = ? AND doc IS NOT NULL AND id IN (SELECT value FROM json_each(?))").bind(owner, id, JSON.stringify(only)) : c.db.prepare("SELECT id, doc FROM cards WHERE owner = ? AND set_id = ? AND doc IS NOT NULL ORDER BY seq").bind(owner, id),
  ]);
  const row = s!.results[0] as { doc: string; modified: number } | undefined, set = row && cleanCloudSet(JSON.parse(row.doc));
  if (!set) throw new Fail(410, "gone", "That set isn't in the cloud any more.");
  const { order, ...parts } = set, at = new Map(order.map((x, i) => [x, i]));
  const cards = (r!.results as { id: string; doc: string }[]).flatMap((x): (CloudCard & { id: string })[] => {
    const card = cleanCloudCard(JSON.parse(x.doc));
    return card ? [{ ...card, id: x.id }] : [];
  });
  const lib = new Library(memoryStore());
  const records = cards.map((x, i) => ({ ...x, setId: id, pos: at.get(x.id) ?? order.length + i })), whole = { id, ...parts, modified: row.modified };
  const put: Write["put"] = [["sets", whole], ...records.map((x): ["cards", typeof x] => ["cards", x])];
  await lib.receive({ put });
  return { lib, id, folder: new ById(lib) };
}

const stateOf = ({ lib, id }: Opened): { set: CloudSet; cards: Map<string, CloudCard> } => {
  const cards = lib.cardsOf(id);
  return structuredClone({ set: setToCloud(lib.set(id)!, cards.map((x) => x.id)), cards: new Map(cards.map((x) => [x.id, cardToCloud(x)])) });
};

/** Keeps versions of what a change is about, unless agents wrote it last. What is deleted is kept in any case. */
async function keep(c: Context, set: string, agent: Agent, ops: readonly SetOp[], op: string): Promise<void> {
  const { id: owner } = me(c), name = `Before ${agent.name}’s change`, gone = ops.flatMap((o) => (o.do === "gone" ? [o.id] : [])), changed = ops.flatMap((o) => (o.do === "edit" ? [o.id] : []));
  const ofSet = ops.some((o) => o.do === "prop" || o.do === "entry" || o.do === "move" || o.do === "gone");
  await c.db.batch([
    c.db.prepare(`INSERT INTO kept (owner, set_id, card, name, time, doc, pics, seq, op) SELECT owner, set_id, id, ?3, ?4, doc, pics, 0, ?5 FROM cards WHERE owner = ?1 AND set_id = ?2 AND doc IS NOT NULL
      AND (id IN (SELECT value FROM json_each(?6)) OR (id IN (SELECT value FROM json_each(?7)) AND (editor IS NULL OR editor NOT LIKE 'agent:%'))) ORDER BY id`).bind(owner, set, name, c.now, op, JSON.stringify(gone), JSON.stringify(changed)),
    ...(ofSet ? [c.db.prepare(`INSERT INTO kept (owner, set_id, card, name, time, doc, pics, seq, op) SELECT owner, id, '', ?3, ?4, doc, pics, doc_seq, ?5 FROM sets s WHERE owner = ?1 AND id = ?2
      AND NOT EXISTS (SELECT 1 FROM kept k WHERE k.owner = ?1 AND k.set_id = ?2 AND k.card = '' AND k.seq = s.doc_seq)`).bind(owner, set, name, c.now, op)] : []),
    c.db.prepare("DELETE FROM kept WHERE owner = ?1 AND set_id = ?2 AND n <= (SELECT n FROM kept WHERE owner = ?1 AND set_id = ?2 ORDER BY n DESC LIMIT 1 OFFSET ?3)").bind(owner, set, LIMITS.kept),
  ]);
}

export const roomless = () => new Fail(503, "closed", "Sets can't be changed by agents right now. Reading works.");

/** What a tool refuses, in its own words. */
async function asked<T>(f: () => Promise<T>): Promise<T> {
  try {
    return await f();
  } catch (e) {
    if (e instanceof Refused) throw new Fail(400, "bad", e.message);
    throw e;
  }
}

/** Does something to a set, and brings what is different then into its room: all of it, or nothing. */
export async function change(c: Context, agent: Agent, set: unknown, f: (o: Opened) => Promise<void>): Promise<Opened> {
  if (!c.env.ROOMS) throw roomless();
  const o = await open(c, set), before = stateOf(o), u = me(c), was = (await c.db.prepare("SELECT doc_seq FROM sets WHERE owner = ? AND id = ?").bind(u.id, o.id).first<{ doc_seq: number }>())!.doc_seq;
  await asked(() => f(o));
  const ops = opsBetween(before, stateOf(o));
  if (!ops.length) return o;
  const fresh = ops.filter((x) => x.do === "card").length, all = new Set(ops.map((x) => ("id" in x ? x.id : ""))).size;
  if (fresh && ((await count(c, `agent new:${u.id}`, HOUR, fresh)) > EDIT_LIMITS.hour || (await count(c, `agent new day:${u.id}`, DAY, fresh)) > EDIT_LIMITS.day)) throw new Fail(429, "slow", `Agents can add ${EDIT_LIMITS.hour} cards an hour and ${EDIT_LIMITS.day} a day. Go on later.`);
  if ((await count(c, `agent edits:${u.id}`, DAY, all)) > EDIT_LIMITS.changes) throw new Fail(429, "slow", `Agents can change ${EDIT_LIMITS.changes} cards a day. Go on tomorrow.`);

  const op = crypto.randomUUID(), undo = () => c.db.prepare("DELETE FROM kept WHERE op = ? AND owner = ?").bind(op, u.id).run();
  await keep(c, o.id, agent, ops, op);
  // if the room doesn't answer, it may have made the change: the versions stay
  const r = await changeInRoom(c, o.id, agent, ops);
  if ("code" in r) {
    await undo();
    if (r.code !== "held") throw new Fail(400, r.code, `Nothing was changed: ${r.message}`);
    const cards = [...new Set((r.lines ?? []).map((l) => l.line.slice(0, l.line.lastIndexOf(" "))))];
    if (cards.includes("")) throw new Fail(409, "held", `Nothing was changed: ${r.lines?.[0]?.who ?? "somebody"} is typing in the rules of the set right now. Wait some seconds, read the set again, then try again.`);
    throw new Fail(409, "held", `Nothing was changed: ${r.lines?.[0]?.who ?? "somebody"} is typing in ${cards.length > 1 ? "cards" : "the card"} ${cards.join(", ")} right now. Wait some seconds, read the card again, then try again.`);
  }
  // the set itself is as agents left it, until somebody else changes it
  if (r.set !== undefined) await c.db.prepare("UPDATE kept SET seq = ?1 WHERE owner = ?2 AND set_id = ?3 AND card = '' AND (seq = ?4 OR op = ?5)").bind(r.set, u.id, o.id, was, op).run();
  return o;
}

// --- the tools -----------------------------------------------------------------------------------------------

const items = (v: unknown, what: string): Raw[] => {
  if (!Array.isArray(v) || !v.length || v.length > EDIT_LIMITS.cards || !v.every(isRaw)) throw new Fail(400, "bad", `"${what}" is a list of 1 to ${EDIT_LIMITS.cards} cards.`);
  return v;
};
const many = (ids: string[]): string[] => {
  if (ids.length > EDIT_LIMITS.cards) throw new Fail(400, "bad", `Up to ${EDIT_LIMITS.cards} cards at once.`);
  return ids;
};
/** Says which of several cards something is wrong with. */
async function about<T>(card: string, f: () => Promise<T>): Promise<T> {
  try {
    return await f();
  } catch (e) {
    if (e instanceof Refused) throw new Refused(`${card}: ${e.message}`);
    throw e;
  }
}
/** What was changed of a card, as it is now. */
async function told({ lib, folder }: Opened, id: string, patch: Raw): Promise<Raw> {
  const now = await cardJson(folder, lib, lib.card(id)!, true);
  return { id, ...Object.fromEntries(Object.keys(patch).filter((k) => k !== "id" && k in now).map((k) => [k, now[k]])) };
}

/** Questions about cards as they are now, so that an agent hears of what a change asks for elsewhere on the card, such as a * on the cost, and of new names that real cards have. */
export function asks({ lib }: Pick<Opened, "lib">, ids: readonly string[], named: readonly string[]): Raw {
  const cards = ids.flatMap((id) => {
    const doc = lib.card(id)!.doc, taken = named.includes(id) && doc.title.length ? nameSays(cardName(doc)) : undefined;
    const says = [...looked(doc).filter((x) => x.key), ...(taken ? [{ says: taken }] : [])];
    return says.length ? [{ id, says }] : [];
  });
  return cards.length ? { check: cards } : {};
}

export async function editCards(c: Context, agent: Agent, args: Raw): Promise<unknown> {
  const list = items(args.cards, "cards");
  if (new Set(list.map((x) => x.id)).size !== list.length) throw new Fail(400, "bad", "Each card is in the list once, with its id.");
  const o = await change(c, agent, args.set, async ({ lib, id }) => {
    const pictures = picturesOfSet(lib, id);
    for (const patch of list) {
      const card = lib.card(idsOf(lib, id, [patch.id], "cards")[0]!)!;
      await about(card.id, async () => lib.saveDoc(card.id, await patchDoc(lib, card, patch, pictures)));
    }
  });
  return { cards: await Promise.all(list.map((p) => told(o, p.id as string, p))), ...asks(o, list.map((p) => p.id as string), list.filter((p) => "title" in p).map((p) => p.id as string)) };
}

/** Fields that replace_text looks through. */
export const SEARCHED = ["title", "types", "cost", "text", "rules", "scroll", "illustration", "copyright"];
/** Finds a text as read_cards tells it: straight quotes find curly ones too, and a brace or star one that is only printed. */
function finder(find: string): RegExp {
  const literal = (s: string) => s.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");
  return new RegExp((find.match(/\\[^]|[^]/gu) ?? []).map((c) => (/^['‘’]$/.test(c) ? "(?:\\\\'|['‘’])" : /^["“”]$/.test(c) ? '(?:\\\\"|["“”])' : c === "{" || c === "*" ? `\\\\?${literal(c)}` : literal(c))).join(""), "gu");
}
const lineOf = (v: unknown): string => (typeof v === "string" ? v : isRaw(v) && typeof v.text === "string" ? v.text : "");

export async function replaceText(c: Context, agent: Agent, args: Raw): Promise<unknown> {
  const { find, replace, fields = ["text", "rules"] } = args;
  if (typeof find !== "string" || !find || find.length > 1000 || typeof replace !== "string" || replace.length > 1000) throw new Fail(400, "bad", '"find" and "replace" are texts of up to 1000 characters; "replace" may be empty.');
  if (!Array.isArray(fields) || !fields.length || fields.some((f) => !SEARCHED.includes(f as string))) throw new Fail(400, "bad", `"fields" is a list of these: ${SEARCHED.join(", ")}.`);
  const re = finder(find), swap = (s: string) => s.replace(re, () => replace);
  const swapped = (v: unknown): unknown => {
    if (typeof v === "string") return swap(v);
    // a line that had nothing else goes
    if (Array.isArray(v)) return v.map(swapped).filter((x, i) => lineOf(x) === lineOf(v[i]) || !/^(?:- |> )?\s*$/.test(lineOf(x)));
    return isRaw(v) && typeof v.text === "string" ? { ...v, text: swap(v.text) } : v;
  };
  let cards: Raw[] = [];
  const work = async ({ lib, id, folder }: Opened): Promise<void> => {
    const pictures = picturesOfSet(lib, id), only = args.cards === undefined ? lib.cardsOf(id).map((x) => x.id) : idsOf(lib, id, args.cards, "cards");
    cards = [];
    for (const card of only.map((x) => lib.card(x)!)) {
      const was = await cardJson(folder, lib, card, true), title = cardName(card.doc);
      const patch = Object.fromEntries((fields as string[]).filter((f) => f in was).map((f) => [f, swapped(was[f])] as const).filter(([f, v]) => JSON.stringify(v) !== JSON.stringify(was[f])));
      if (!Object.keys(patch).length) continue;
      await about(`${title} (${card.id})`, async () => lib.saveDoc(card.id, await patchDoc(lib, card, patch, pictures)));
      const now = await cardJson(folder, lib, lib.card(card.id)!, true);
      cards.push({ id: card.id, title, changes: Object.keys(patch).flatMap((field): Raw[] => {
        const [a, b] = [was[field], now[field]].map((v) => (Array.isArray(v) ? v : [v ?? ""]).map(lineOf)) as [string[], string[]];
        return a.length === b.length ? a.flatMap((x, i) => (x === b[i] ? [] : [{ field, was: x, now: b[i] }])) : [{ field, was: a, now: b }];
      }) });
    }
    many(cards.map((x) => x.id as string));
  };
  const dry = args.dry_run === true, o = dry ? await open(c, args.set) : await change(c, agent, args.set, work);
  if (dry) await asked(() => work(o));
  const ids = cards.map((x) => x.id as string);
  return { [dry ? "wouldChange" : "changed"]: cards.length, cards, ...(cards.length ? asks(o, ids, fields.includes("title") ? ids : []) : { note: `Nothing in ${fields.join(", ")} has that text. Upper and lower case count, and a text is found only within one paragraph.` }) };
}

/** Where cards go: behind a card, or first with null. */
function indexAfter(lib: Library, set: string, after: unknown, without: readonly string[]): number {
  if (after === undefined) return Infinity;
  if (after === null) return 0;
  const [id] = idsOf(lib, set, [after], "after");
  if (without.includes(id!)) throw new Refused('"after" can\'t be one of the cards that move.');
  // not between linked cards
  const last = lib.linked(id!).filter((x) => !without.includes(x.id)).at(-1)?.id ?? id;
  return lib.cardsOf(set).filter((x) => !without.includes(x.id)).findIndex((x) => x.id === last) + 1;
}

/** The Randomizer of the split pile that this card is in, written from the pile. */
async function addRandomizer(lib: Library, setId: string, of: string): Promise<CardRecord> {
  const [card] = idsOf(lib, setId, [of], "randomizer");
  if (!pileIn(lib, card!).length) throw new Refused(`The card "${of}" isn't in a split pile. Link its cards first, with "linked" in edit_set.`);
  const there = randomizerIn(lib, card!);
  if (there) throw new Refused(`The pile has a Randomizer already: "${there.id}".`);
  const made = await lib.addCard(setId, autoRandomizer(lib, card!), card);
  await lib.link(made.id, card!);
  return lib.card(made.id)!;
}

export async function addCards(c: Context, agent: Agent, args: Raw): Promise<unknown> {
  const list = items(args.cards, "cards"), ids: string[] = [];
  const o = await change(c, agent, args.set, async ({ lib, id }) => {
    const pictures = picturesOfSet(lib, id), made: string[] = [];
    for (const [i, patch] of list.entries()) {
      await about(`Card ${i + 1}`, async () => {
        const of = typeof patch.randomizer === "string" ? patch.randomizer : undefined, card = of === undefined ? await lib.addCard(id) : await addRandomizer(lib, id, of);
        ids.push(card.id);
        if (of !== undefined) made.push(card.id);
        const { randomizer: _, ...rest } = patch;
        await lib.saveDoc(card.id, await patchDoc(lib, card, of === undefined ? patch : rest, pictures));
      });
    }
    // a Randomizer stands with its pile
    const others = ids.filter((x) => !made.includes(x)), at = indexAfter(lib, id, args.after, others);
    if (at !== Infinity && others.length) await lib.moveCards(others, id, at);
  });
  return { added: ids.map((id) => ({ id, title: cardName(o.lib.card(id)!.doc) })), ...asks(o, ids, ids) };
}

export async function deleteCards(c: Context, agent: Agent, args: Raw): Promise<unknown> {
  let gone: string[] = [];
  await change(c, agent, args.set, async ({ lib, id }) => {
    gone = many(idsOf(lib, id, args.cards, "cards"));
    await lib.deleteCards(gone);
  });
  return { deleted: gone, note: "restore_version brings them back, and so can the user, from Recently deleted." };
}

export async function moveCards(c: Context, agent: Agent, args: Raw): Promise<unknown> {
  const { lib, id } = await change(c, agent, args.set, async ({ lib, id }) => {
    const ids = many(idsOf(lib, id, args.cards, "cards"));
    await lib.moveCards(ids, id, indexAfter(lib, id, args.after, ids));
  });
  return { order: lib.cardsOf(id).map((x) => x.id) };
}

export async function aboutSet({ lib, id, folder }: Opened): Promise<Raw> {
  const said = await setJson(folder, lib, id, new Map(lib.cardsOf(id).map((x) => [x.id, x.id])));
  const symbols = lib.set(id)!.symbols ?? [], use = new Map(symbols.map((s) => [s.id, `{symbol:${symbolName(s, symbols)}${s.number ? " 3" : ""}}`]));
  // with their ids, so that cards keep them when they get another name or look
  const rules = lib.set(id)!.rules, names = new Map(symbols.map((s) => [symbolKey(s.id), symbolName(s, symbols)]));
  return { ...said, ...(rules ? { rules: writeRules(readRules(rules), names).split("\n") } : {}), ...(said.symbols ? { symbols: (said.symbols as Raw[]).map((s) => ({ ...s, use: use.get(s.file as string) })) } : {}), ...(said.colors ? { colors: lib.set(id)!.colors!.map((x) => ({ id: x.id, name: x.name, ...x.look })) } : {}) };
}

export async function editSet(c: Context, agent: Agent, args: Raw): Promise<unknown> {
  const { set, ...patch } = args;
  const o = await change(c, agent, set, (x) => patchSet(x.lib, x.id, patch, picturesOfSet(x.lib, x.id))), now = await aboutSet(o);
  return { id: o.id, ...Object.fromEntries(Object.keys(patch).filter((k) => k in now).map((k) => [k, now[k]])) };
}

// --- versions ------------------------------------------------------------------------------------------------

interface KeptRow {
  n: number;
  card: string;
  name: string;
  time: number;
  doc: string;
}

export async function listVersions(c: Context, args: Raw): Promise<unknown> {
  const o = await open(c, args.set), card = typeof args.card === "string" ? args.card : null;
  const { results } = await c.db.prepare(`SELECT n, card, name, time, doc FROM kept WHERE owner = ?1 AND set_id = ?2 ${card === null ? "" : "AND card = ?4"} ORDER BY n DESC LIMIT ?3`)
    .bind(...[me(c).id, o.id, card === null ? EDIT_LIMITS.versions : EDIT_LIMITS.whole, ...(card === null ? [] : [card])]).all<KeptRow>();
  const versions = await Promise.all(results.map(async (k) => {
    const line = { version: k.n, name: k.name, time: new Date(k.time).toISOString() };
    if (!k.card) return { ...line, of: "the set itself" };
    const was = cleanCloudCard(JSON.parse(k.doc))!, gone = !o.lib.card(k.card);
    const record: CardRecord = { ...was, id: k.card, setId: o.id, pos: 0 };
    return { ...line, card: k.card, title: cardName(was.doc), ...(gone ? { deleted: true } : {}), ...(card === null ? {} : { says: await cardJson(o.folder, o.lib, record, true) }) };
  }));
  return { versions };
}

export async function restoreVersion(c: Context, agent: Agent, args: Raw): Promise<unknown> {
  let card = "";
  const o = await change(c, agent, args.set, async ({ lib, id }) => {
    const k = typeof args.version === "number" ? await c.db.prepare("SELECT card, doc FROM kept WHERE owner = ? AND set_id = ? AND n = ?").bind(me(c).id, id, args.version).first<KeptRow>() : null;
    if (!k) throw new Fail(404, "version", "There is no such version of this set. list_versions tells which there are.");
    card = k.card;
    if (!card) {
      const was = cleanCloudSet(JSON.parse(k.doc))!;
      await lib.updateSet(id, { name: was.name, ...Object.fromEntries(SET_PARTS.map((p) => [p, was[p]])) });
      const there = new Set(lib.cardsOf(id).map((x) => x.id)), order = was.order.filter((x) => there.has(x));
      if (order.length) await lib.moveCards([...order, ...[...there].filter((x) => !order.includes(x))], id, 0);
      return;
    }
    const was = cleanCloudCard(JSON.parse(k.doc))!;
    if (lib.card(card)) return void (await lib.saveDoc(card, was.doc));
    const { link, reverse } = was, group = link ? lib.cardsOf(id).filter((x) => x.link === link) : [];
    const { order } = cleanCloudSet({ order: [], ...(await lastOrder(c, id, card)) })!, before = order.slice(0, order.indexOf(card)).reverse().find((x) => lib.card(x));
    await lib.addCard(id, was.doc, before, card);
    if (group.length) await lib.link(card, group.at(-1)!.id);
    if (reverse && group.some((x) => x.id === reverse)) await lib.setReverse(card, reverse);
  });
  return card ? { card: await cardJson(o.folder, o.lib, o.lib.card(card)!, true) } : { set: await aboutSet(o) };
}
/** The last document of the set that is kept with this card in it: where it was. */
async function lastOrder(c: Context, set: string, card: string): Promise<Raw> {
  const row = await c.db.prepare("SELECT doc FROM kept WHERE owner = ? AND set_id = ? AND card = '' AND INSTR(doc, ?) > 0 ORDER BY n DESC LIMIT 1").bind(me(c).id, set, JSON.stringify(card)).first<{ doc: string }>();
  return row ? (JSON.parse(row.doc) as Raw) : {};
}
