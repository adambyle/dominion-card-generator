// The user's sets, cards and named versions. Sets and cards are held in memory and written through
// to the store; versions and art are read when needed. A card belongs to exactly one set. Art is
// stored once per picture, under a hash of its bytes, and documents refer to it by that id.

import { backPicture, colorTypes, newDoc, ownIconId, ownIconKey, ownSymbolsOf, plain, type EditorDoc, type Node, type SetStyle } from "../editor/model";
import type { ColorKey } from "../render/colors";
import { isOwnColor, ownColorKey, type Looks, type OwnColor } from "../render/recolor";
import type { OwnSym } from "../text/markup";
import type { Store, Write } from "./db";
import { symbolsInRules } from "./ruletext";

export interface OwnIcon {
  id: string;
  name: string;
}

/** A symbol for the texts and costs of a set's cards, such as a coin of its own. */
export interface OwnSymbol {
  /** Its picture in the library. */
  id: string;
  name: string;
  /** It holds a number, as a coin does. */
  number?: boolean;
  /** Its height compared to a coin's (1 = the same). */
  size?: number;
}
export const symbolKey = (id: string): OwnSym => `own:${id}`;
const symbolId = (key: OwnSym): string => key.slice(4);

/** Cards of this type have this color, unless a card says otherwise. */
export interface TypeColor {
  type: string;
  color: ColorKey;
}

/** How many of a card a game has; absent = as in real games (sheet.ts). */
export interface Counts {
  standard?: number;
  victory?: number;
  landscape?: number;
  /** Piles of cards with a type of the user's own. */
  types?: Record<string, number>;
}

/** What new cards of a set start with. */
export interface CardDefaults {
  icon?: string;
  creditLeft?: Node[];
  creditRight?: Node[];
  /** How several symbols of a cost stand (EditorDoc.level). */
  level?: boolean;
}

/** What a set has more of than before (icons, colors, colors of types, symbols), taken off again unless one of `docs`
 *  uses it: for undoing cards that brought it along. */
export function withoutNew(was: SetRecord, now: SetRecord, docs: readonly EditorDoc[]): Partial<Pick<SetRecord, "icons" | "colors" | "typeColors" | "symbols">> {
  const fresh = <T extends { id: string }>(a: readonly T[] | undefined, b: readonly T[] | undefined, used: (id: string) => boolean) =>
    b?.filter((x) => used(x.id) || !!a?.some((y) => y.id === x.id));
  const typeColors = now.typeColors?.filter((t) => was.typeColors?.some((x) => sameType(x.type, t.type)));
  return {
    icons: fresh(was.icons, now.icons, (id) => docs.some((d) => d.icon === ownIconKey(id))),
    symbols: fresh(was.symbols, now.symbols, (id) => docs.some((d) => ownSymbolsOf(d).includes(symbolKey(id)))),
    colors: fresh(was.colors, now.colors, (id) => [...docs.flatMap((d) => [d.color1, d.color2]), ...(typeColors ?? []).map((t) => t.color)].includes(ownColorKey(id))),
    typeColors,
  };
}

export interface SetRecord {
  id: string;
  name: string;
  created: number;
  modified: number;
  /** Set icons the user added: pictures in the library. */
  icons?: OwnIcon[];
  /** Card colors the user made. */
  colors?: OwnColor[];
  typeColors?: TypeColor[];
  symbols?: OwnSymbol[];
  counts?: Counts;
  /** The pictures on the back of its cards; absent = the usual back. */
  backs?: { portrait?: string; landscape?: string };
  defaults?: CardDefaults;
  /** What players have to know about the whole set, as the text of ruletext.ts. */
  rules?: string;
  /** The folder it is in, in the list of sets. How the user files sets is not part of the set: it isn't exported. */
  folder?: string;
  /** In the cloud, it is without its pictures. A matter of where it is kept, like the folder: it isn't exported. */
  noPictures?: boolean;
  /** When it was last saved to a file. */
  filed?: number;
}

export interface CardRecord {
  id: string;
  setId: string;
  /** Order within the set. */
  pos: number;
  /** Cards with the same link belong together (a card and its Heirloom, a Traveller line, a split pile). */
  link?: string;
  /** A double-sided card: the id of the card on its back. The two are always linked. Read it with `reverseOf`: that
   *  card may be gone. */
  reverse?: string;
  doc: EditorDoc;
  created: number;
  modified: number;
}

/** See `Library.linksOf`. */
export interface Links {
  cards: { id: string; link?: string; reverse?: string }[];
  order: string[];
}

export interface VersionRecord {
  id: string;
  cardId: string;
  name: string;
  time: number;
  doc: EditorDoc;
}

interface BlobRecord {
  id: string;
  blob: Blob;
  added: number;
}

/** Everything a set or card consists of, except its art. */
export interface Bundle {
  sets: SetRecord[];
  cards: CardRecord[];
  versions: VersionRecord[];
}

/** A deleted set, or cards deleted together. */
export interface TrashRecord {
  id: string;
  time: number;
  /** With a set in it, the whole set was deleted. */
  bundle: Bundle;
  /** The set, or the one the cards were in. */
  from: SetRecord;
  /** Another user who deleted them. */
  by?: string;
}

/** How long deleted things can be brought back. */
export const TRASH_DAYS = 30;

/** The library pictures a document shows. */
export const picturesOf = (doc: EditorDoc): string[] => [doc.art?.id, ownIconId(doc.icon), backPicture(doc), ...ownSymbolsOf(doc).map(symbolId)].filter((id) => id !== undefined);

/** The pictures a set needs besides those of its cards. */
export const setPictures = (s: Pick<SetRecord, "icons" | "defaults" | "symbols" | "backs" | "rules">): string[] => [...(s.icons ?? []).map((i) => i.id), ownIconId(s.defaults?.icon ?? ""), ...(s.symbols ?? []).map((x) => x.id), s.backs?.portrait, s.backs?.landscape, ...symbolsInRules(s.rules).map(symbolId)].filter((id) => id !== undefined);

/** Gives a card what new cards of its set start with; what has no default stays as it is. */
export const applyDefaults = (doc: EditorDoc, d: CardDefaults | undefined): void => void Object.assign(doc, copy(d ?? {}));

export const sameType = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
/** The colors a set gives to the types of these cards. */
export const typeColorsOf = (s: SetRecord, docs: readonly EditorDoc[]): TypeColor[] => {
  const types = docs.flatMap(colorTypes);
  return (s.typeColors ?? []).filter((c) => types.some((t) => sameType(t, c.type)));
};

const copy = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));
const uid = () => crypto.randomUUID();
const DAY = 86_400_000;

/** The same things under new ids, to stand beside the originals. */
export function renew(b: Bundle): Bundle {
  const ids = new Map<string, string>();
  const id = (old: string) => ids.get(old) ?? (ids.set(old, uid()), ids.get(old)!);
  const { sets, cards, versions } = copy(b);
  for (const s of sets) s.id = id(s.id);
  for (const c of cards) {
    [c.id, c.setId] = [id(c.id), id(c.setId)];
    if (c.link) c.link = id(c.link);
    if (c.reverse) c.reverse = id(c.reverse);
  }
  for (const v of versions) [v.id, v.cardId] = [uid(), id(v.cardId)];
  return { sets, cards, versions };
}

export const byName = (a: { name: string }, b: { name: string }): number => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });

/** The sets by folder, all by name; the ones in no folder come last. */
export function byFolder(sets: readonly SetRecord[]): { folder: string; sets: SetRecord[] }[] {
  const names = [...new Set(sets.map((s) => s.folder ?? ""))].sort((a, b) => Number(!a) - Number(!b) || byName({ name: a }, { name: b }));
  return names.map((folder) => ({ folder, sets: sets.filter((s) => (s.folder ?? "") === folder).sort(byName) }));
}

export const cardName = (doc: EditorDoc): string => plain(doc.title).trim() || "Untitled card";

export class Library {
  sets: SetRecord[] = [];
  private cards = new Map<string, CardRecord>();

  /** `onWrite` runs after each change (the app tells its other tabs). */
  constructor(readonly store: Store, private readonly onWrite: () => void = () => {}) {}

  async load(): Promise<void> {
    const [sets, cards] = await Promise.all([this.store.all<SetRecord>("sets"), this.store.all<CardRecord>("cards")]);
    this.sets = sets.sort((a, b) => a.created - b.created);
    this.cards = new Map(cards.map((c) => [c.id, c]));
  }

  /** Takes in what came from the cloud. It doesn't count as a change made here. */
  async receive(w: Write): Promise<void> {
    for (const [s, r] of w.put ?? []) {
      if (s === "cards") this.cards.set(r.id, r as CardRecord);
      if (s === "sets") this.sets = [...this.sets.filter((x) => x.id !== r.id), r as SetRecord].sort((a, b) => a.created - b.created);
    }
    for (const [s, id] of w.del ?? []) {
      if (s === "cards") this.cards.delete(id);
      if (s === "sets") this.sets = this.sets.filter((x) => x.id !== id);
    }
    await this.store.write(w);
  }

  private async write(w: Write): Promise<void> {
    await this.store.write(w);
    this.onWrite();
  }

  set(id: string): SetRecord | undefined {
    return this.sets.find((s) => s.id === id);
  }

  card(id: string): CardRecord | undefined {
    return this.cards.get(id);
  }

  cardsOf(setId: string): CardRecord[] {
    return [...this.cards.values()].filter((c) => c.setId === setId).sort((a, b) => a.pos - b.pos);
  }

  // --- sets -------------------------------------------------------------------------------------

  async addSet(name: string): Promise<SetRecord> {
    const now = Date.now();
    const s: SetRecord = { id: uid(), name, created: now, modified: now };
    this.sets.push(s);
    await this.write({ put: [["sets", s]] });
    return s;
  }

  async updateSet(id: string, change: Partial<Pick<SetRecord, "name" | "filed" | "icons" | "colors" | "defaults" | "folder" | "typeColors" | "symbols" | "counts" | "backs" | "rules" | "noPictures">>): Promise<void> {
    const s = this.set(id);
    if (!s) return;
    Object.assign(s, change);
    if (Object.keys(change).some((k) => k !== "filed" && k !== "folder" && k !== "noPictures")) s.modified = Date.now();
    await this.write({ put: [["sets", s]] });
  }

  /** Offers an icon in a set; one that is there already keeps its name. */
  async addIcon(setId: string, icon: OwnIcon): Promise<void> {
    const icons = this.set(setId)?.icons ?? [];
    if (!icons.some((i) => i.id === icon.id)) await this.updateSet(setId, { icons: [...icons, icon] });
  }

  /** The looks of a set's own colors, by the key cards refer to them with. */
  looksOf(setId: string): Looks {
    return Object.fromEntries((this.set(setId)?.colors ?? []).map((c) => [ownColorKey(c.id), c.look]));
  }

  /** What a set decides about how its cards look. */
  styleOf(setId: string): SetStyle {
    const s = this.set(setId), looks = this.looksOf(setId);
    const types = (s?.typeColors ?? []).filter((t) => !isOwnColor(t.color) || looks[t.color]).map((t) => [t.type.toLowerCase(), t.color]);
    const sizes = (s?.symbols ?? []).filter((x) => x.size !== undefined).map((x) => [symbolKey(x.id), x.size]);
    return { looks, ...(types.length ? { types: Object.fromEntries(types) } : {}), ...(sizes.length ? { symbols: Object.fromEntries(sizes) } : {}) };
  }

  /** Offers a symbol in a set; one that is there already stays as it is. */
  async addSymbol(setId: string, symbol: OwnSymbol): Promise<void> {
    const symbols = this.set(setId)?.symbols ?? [];
    if (!symbols.some((s) => s.id === symbol.id)) await this.updateSet(setId, { symbols: [...symbols, symbol] });
  }

  /** Puts a color in a set, in place of the one with its id. */
  async putColor(setId: string, color: OwnColor): Promise<void> {
    const colors = this.set(setId)?.colors ?? [];
    await this.updateSet(setId, { colors: colors.some((c) => c.id === color.id) ? colors.map((c) => (c.id === color.id ? color : c)) : [...colors, color] });
  }

  /** The user's own icons a card can choose from: its set's, and the one it has (`icon`). */
  iconsFor(setId: string, icon: string): [key: string, name: string][] {
    const icons = this.set(setId)?.icons ?? [];
    const id = ownIconId(icon);
    const extra = id && !icons.some((i) => i.id === id) ? [{ id, name: "Your icon" }] : [];
    return [...icons, ...extra].map((i) => [ownIconKey(i.id), i.name]);
  }

  /** A set with its cards and versions, copied. */
  async bundle(setId: string): Promise<Bundle> {
    const s = this.set(setId);
    const cards = this.cardsOf(setId);
    const ids = new Set(cards.map((c) => c.id));
    const versions = (await this.store.all<VersionRecord>("versions")).filter((v) => ids.has(v.cardId));
    return copy({ sets: s ? [s] : [], cards, versions });
  }

  async addBundle(b: Bundle): Promise<void> {
    const { sets, cards, versions } = copy(b);
    this.sets = [...this.sets.filter((s) => !sets.some((n) => n.id === s.id)), ...sets].sort((a, c) => a.created - c.created);
    for (const c of cards) this.cards.set(c.id, c);
    await this.write({
      put: [...sets.map((r) => ["sets", r] as const), ...cards.map((r) => ["cards", r] as const), ...versions.map((r) => ["versions", r] as const)]
        .map(([s, r]) => [s, r]),
    });
  }

  /** Copies a set with its cards, their versions and links. */
  async duplicateSet(id: string): Promise<SetRecord> {
    const b = renew(await this.bundle(id)), s = b.sets[0]!;
    s.created = s.modified = Date.now();
    delete s.filed;
    const names = this.sets.map((x) => x.name), name = `${s.name} (copy`;
    s.name = `${name})`;
    for (let i = 2; names.includes(s.name); i++) s.name = `${name} ${i})`;
    await this.addBundle(b);
    return this.set(s.id)!;
  }

  /** Gives a folder another name; "" takes its sets out of it. */
  async renameFolder(from: string, to: string): Promise<void> {
    const sets = this.sets.filter((s) => s.folder === from);
    for (const s of sets) {
      if (to) s.folder = to;
      else delete s.folder;
    }
    await this.write({ put: sets.map((s) => ["sets", s]) });
  }

  /** Brings the icons, colors and symbols that cards use from their old set into this one, and the colors of their
   *  types. What it has already is used as it is there. */
  async takeLooks(docs: readonly EditorDoc[], from: SetRecord, setId: string): Promise<void> {
    for (const doc of docs) {
      for (const k of [doc.color1, doc.color2]) {
        const color = from.colors?.find((c) => ownColorKey(c.id) === k);
        if (color && !this.looksOf(setId)[k]) await this.putColor(setId, copy(color));
      }
      for (const key of ownSymbolsOf(doc)) await this.addSymbol(setId, copy(from.symbols?.find((s) => symbolKey(s.id) === key)) ?? { id: symbolId(key), name: "Symbol" });
      for (const t of from.id === setId ? [] : typeColorsOf(from, [doc])) {
        const has = this.set(setId)?.typeColors ?? [], color = from.colors?.find((c) => ownColorKey(c.id) === t.color);
        if (has.some((x) => sameType(x.type, t.type))) continue;
        if (color && !this.looksOf(setId)[t.color]) await this.putColor(setId, copy(color));
        await this.updateSet(setId, { typeColors: [...has, copy(t)] });
      }
      const own = ownIconId(doc.icon);
      if (own) await this.addIcon(setId, { id: own, name: from.icons?.find((i) => i.id === own)?.name ?? "Your icon" });
    }
  }

  /** Deletes a set for good; `addBundle` with the result brings it back. */
  async deleteSet(id: string): Promise<Bundle> {
    const b = await this.bundle(id);
    this.sets = this.sets.filter((s) => s.id !== id);
    await this.drop(b, true);
    return b;
  }

  private async drop(b: Bundle, withSets: boolean, keep?: TrashRecord): Promise<void> {
    for (const c of b.cards) this.cards.delete(c.id);
    await this.write({
      ...(keep ? { put: [["trash", keep]] } : {}),
      del: [
        ...(withSets ? b.sets.map((r) => ["sets", r.id]) : []), ...b.cards.map((r) => ["cards", r.id]), ...b.versions.map((r) => ["versions", r.id]),
      ] as Write["del"],
    });
  }

  // --- recently deleted -------------------------------------------------------------------------

  /** Deletes a set, but keeps it to `restore`. */
  async trashSet(id: string): Promise<TrashRecord> {
    const b = await this.bundle(id);
    const t: TrashRecord = { id: uid(), time: Date.now(), bundle: b, from: b.sets[0]! };
    this.sets = this.sets.filter((s) => s.id !== id);
    await this.drop(b, true, t);
    return t;
  }

  /** Deletes cards of one set, but keeps them to `restore`. */
  async trashCards(ids: readonly string[]): Promise<TrashRecord> {
    const b = await this.bundleOf(ids);
    const t: TrashRecord = { id: uid(), time: Date.now(), bundle: b, from: copy(this.set(b.cards[0]!.setId)!) };
    await this.drop(b, false, t);
    return t;
  }

  /** What was deleted, the last first. */
  async trash(): Promise<TrashRecord[]> {
    return (await this.store.all<TrashRecord>("trash")).sort((a, b) => b.time - a.time);
  }

  /** Brings back what was deleted. Cards whose set is gone go to `into`. What is in the library again by now,
   *  from a file, stays as it is: this comes beside it. */
  async restore(id: string, into: string): Promise<{ setId: string; cards: string[] } | null> {
    const t = await this.store.get<TrashRecord>("trash", id);
    if (!t) return null;
    let b = copy(t.bundle);
    const whole = b.sets.length > 0;
    if (b.sets.some((s) => this.set(s.id)) || b.cards.some((c) => this.cards.has(c.id))) {
      b = renew(b);
      for (const s of b.sets) if (this.sets.some((x) => x.name === s.name)) s.name += " (restored)";
    }
    const setId = b.sets[0]?.id ?? (this.set(t.from.id) ? t.from.id : into);
    if (!whole) {
      const last = this.cardsOf(setId).at(-1)?.pos ?? 0;
      b.cards.forEach((c, i) => {
        c.setId = setId;
        if (setId !== t.from.id) c.pos = last + i + 1;
      });
      await this.takeLooks(b.cards.map((c) => c.doc), t.from, setId);
    }
    await this.addBundle(b);
    await this.forget([id]);
    return { setId, cards: b.cards.map((c) => c.id) };
  }

  /** Deletes for good what was deleted. */
  async forget(ids: readonly string[]): Promise<void> {
    if (ids.length) await this.write({ del: ids.map((id) => ["trash", id]) });
  }

  /** Lets go of what was deleted long ago. */
  async collectTrash(olderThan = Date.now() - TRASH_DAYS * DAY): Promise<void> {
    await this.forget((await this.trash()).filter((t) => t.time < olderThan).map((t) => t.id));
  }

  // --- cards ------------------------------------------------------------------------------------

  /** A new card of a set, before anything is typed. */
  blankCard(setId: string): EditorDoc {
    const doc = newDoc();
    applyDefaults(doc, this.set(setId)?.defaults);
    return doc;
  }

  async addCard(setId: string, doc: EditorDoc = this.blankCard(setId), after?: string, id: string = uid()): Promise<CardRecord> {
    const list = this.cardsOf(setId);
    const now = Date.now();
    // not between linked cards
    const last = after && (this.linked(after).at(-1)?.id ?? after);
    const i = list.findIndex((c) => c.id === last);
    const at = i < 0 ? list.length : i + 1;
    const prev = list[at - 1]?.pos ?? 0;
    const c: CardRecord = { id, setId, pos: at < list.length ? (prev + list[at]!.pos) / 2 : prev + 1, doc: copy(doc), created: now, modified: now };
    this.cards.set(c.id, c);
    await this.write({ put: [["cards", c]] });
    return c;
  }

  // --- linked cards -----------------------------------------------------------------------------

  /** The cards linked with a card, itself included, in set order; empty when it stands alone. */
  linked(id: string): CardRecord[] {
    const c = this.cards.get(id);
    const all = c?.link ? this.cardsOf(c.setId).filter((x) => x.link === c.link) : [];
    return all.length > 1 ? all : [];
  }

  /** The cards given and all linked with them, each once. A group keeps its order, unless several of its
   *  cards are given: then those come first, as given. */
  withLinked(ids: readonly string[]): string[] {
    const out = new Set<string>();
    for (const id of ids) {
      const group = this.linked(id).map((c) => c.id), given = ids.filter((x) => group.includes(x));
      if (given.length > 1) out.add(id);
      if (given.length < 2 || id === given.at(-1)) for (const x of group.length ? group : [id]) out.add(x);
    }
    return [...out];
  }

  /** Links a card (and what it is linked with) to another card's group, and puts it after them. */
  async link(id: string, to: string): Promise<void> {
    const a = this.cards.get(to), b = this.cards.get(id);
    if (!a || !b || a === b || a.setId !== b.setId || (a.link && a.link === b.link)) return;
    const group = this.linked(to).length ? this.linked(to) : [a], more = this.linked(id).length ? this.linked(id) : [b];
    const link = group.length > 1 ? a.link! : uid();
    for (const c of [...group, ...more]) c.link = link;
    const all = [...group, ...more], rest = this.cardsOf(a.setId).filter((c) => !all.includes(c));
    const at = rest.filter((c) => c.pos < group[0]!.pos).length;
    await this.place(all, rest, at);
  }

  /** How these cards, and those linked with them, are linked now, and the order of their set: for undo. */
  linksOf(ids: readonly string[]): Links {
    const all = new Set(ids.flatMap((id) => [this.cards.get(id), ...this.linked(id)]).filter((c) => !!c));
    return { cards: [...all].map(({ id, link, reverse }) => ({ id, link, reverse })), order: this.cardsOf([...all][0]?.setId ?? "").map((c) => c.id) };
  }

  /** Links those cards as they were, and puts the set in that order. */
  async putLinks({ cards, order }: Links): Promise<void> {
    const put: CardRecord[] = [];
    for (const { id, link, reverse } of cards) {
      const c = this.cards.get(id);
      if (!c) continue;
      delete c.link;
      delete c.reverse;
      put.push(Object.assign(c, link && { link }, reverse && { reverse }));
    }
    await this.write({ put: put.map((x) => ["cards", x]) });
    const there = order.filter((id) => this.cards.has(id));
    if (put[0] && there.length) await this.moveCards(there, put[0].setId, 0);
  }

  /** The card on the back of a double-sided one. */
  reverseOf(id: string): CardRecord | undefined {
    const c = this.cards.get(id), r = c?.reverse ? this.cards.get(c.reverse) : undefined;
    return r && r !== c && r.setId === c!.setId && r.link === c!.link ? r : undefined;
  }

  /** The card that has this one on its back. */
  frontOf(id: string): CardRecord | undefined {
    return this.linked(id).find((c) => c.reverse === id && c.id !== id);
  }

  /** Puts a card on the back of another, or (null) takes it off; they stay linked then. A card has one place: what
   *  either was on, or had on its back, is let go. */
  async setReverse(id: string, back: string | null): Promise<void> {
    const c = this.cards.get(id), b = back === null ? undefined : this.cards.get(back);
    if (!c || (back !== null && (!b || b === c || b.setId !== c.setId))) return;
    const changed = new Set([c, ...(b ? [b] : [])]);
    for (const x of b ? this.cardsOf(c.setId) : []) if (x.reverse === c.id || x.reverse === b!.id) changed.add(x);
    for (const x of changed) delete x.reverse;
    if (b) {
      c.reverse = b.id;
      await this.link(b.id, c.id);
    }
    await this.write({ put: [...changed].map((x) => ["cards", x]) });
  }

  /** Takes a card out of its group; it goes after the ones that stay together. */
  async unlink(id: string): Promise<void> {
    const c = this.cards.get(id), others = this.linked(id).filter((x) => x.id !== id);
    if (!c || !others.length) return;
    delete c.link;
    delete c.reverse;
    for (const x of others) if (x.reverse === id) delete x.reverse;
    if (others.length === 1) delete others[0]!.link;
    const rest = this.cardsOf(c.setId).filter((x) => x !== c);
    await this.place([c], rest, rest.indexOf(others.at(-1)!) + 1);
  }

  private async place(cards: CardRecord[], rest: CardRecord[], at: number): Promise<void> {
    const list = [...rest];
    list.splice(at, 0, ...cards);
    list.forEach((x, i) => (x.pos = i + 1));
    await this.write({ put: list.map((x) => ["cards", x]) });
  }

  /** Saves a card's document; does nothing when it hasn't changed. */
  async saveDoc(id: string, doc: EditorDoc): Promise<boolean> {
    const c = this.cards.get(id);
    if (!c || JSON.stringify(c.doc) === JSON.stringify(doc)) return false;
    c.doc = copy(doc);
    c.modified = Date.now();
    await this.write({ put: [["cards", c]] });
    return true;
  }

  /** Puts cards, in the order given, at an index of a set (their own or another). The index counts the
   *  cards that aren't in `ids`. Linked cards go along, except when a card moves within its group; and
   *  no card lands between linked ones. */
  async moveCards(ids: readonly string[], setId: string, index = Infinity): Promise<void> {
    const moved = ids.map((id) => this.cards.get(id)).filter((c) => c !== undefined);
    if (!moved.length) return;
    let list = this.cardsOf(setId).filter((c) => !moved.includes(c));
    let at = Math.min(index, list.length);
    const { link } = moved[0]!;
    const within = link !== undefined && moved.every((c) => c.link === link && c.setId === setId) && (list[at - 1]?.link === link || list[at]?.link === link);
    if (!within) {
      const all = this.withLinked(ids).map((id) => this.cards.get(id)).filter((c) => c !== undefined);
      at -= list.slice(0, at).filter((c) => all.includes(c)).length;
      list = list.filter((c) => !all.includes(c));
      while (at > 0 && at < list.length && list[at]!.link !== undefined && list[at - 1]!.link === list[at]!.link) at++;
      moved.splice(0, Infinity, ...all);
    }
    for (const c of moved) c.setId = setId;
    await this.place(moved, list, at);
  }

  private async bundleOf(ids: readonly string[]): Promise<Bundle> {
    const versions = (await this.store.all<VersionRecord>("versions")).filter((v) => ids.includes(v.cardId));
    return copy({ sets: [], cards: ids.map((id) => this.cards.get(id)).filter((c) => c !== undefined), versions });
  }

  /** Deletes cards for good; `addBundle` with the result brings them back. */
  async deleteCards(ids: readonly string[]): Promise<Bundle> {
    const b = await this.bundleOf(ids);
    await this.drop(b, false);
    return b;
  }

  // --- versions ---------------------------------------------------------------------------------

  /** A card's named versions, newest first. */
  async versions(cardId: string): Promise<VersionRecord[]> {
    return (await this.store.all<VersionRecord>("versions")).filter((v) => v.cardId === cardId).sort((a, b) => b.time - a.time);
  }

  async addVersion(cardId: string, name: string, doc: EditorDoc): Promise<VersionRecord> {
    const v: VersionRecord = { id: uid(), cardId, name, time: Date.now(), doc: copy(doc) };
    await this.write({ put: [["versions", v]] });
    return v;
  }

  async renameVersion(v: VersionRecord, name: string): Promise<void> {
    await this.putVersion({ ...v, name });
  }

  async putVersion(v: VersionRecord): Promise<void> {
    await this.write({ put: [["versions", v]] });
  }

  async deleteVersion(id: string): Promise<void> {
    await this.write({ del: [["versions", id]] });
  }

  // --- art --------------------------------------------------------------------------------------

  async addArt(blob: Blob): Promise<string> {
    const hash = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
    const id = [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
    const rec: BlobRecord = { id, blob, added: Date.now() };
    await this.store.write({ put: [["blobs", rec]] });
    return id;
  }

  async art(id: string): Promise<Blob | undefined> {
    return (await this.store.get<BlobRecord>("blobs", id))?.blob;
  }

  /** The pictures a set refers to that aren't in this browser: the set came from the cloud or a file without them.
   *  With `versions`, also those of the named versions. */
  async lacking(setId: string, versions = false): Promise<string[]> {
    const s = this.set(setId), docs = (versions ? await this.bundle(setId).then((b) => [...b.cards, ...b.versions]) : this.cardsOf(setId)).map((r) => r.doc);
    const out: string[] = [];
    for (const id of new Set([...docs.flatMap(picturesOf), ...(s ? setPictures(s) : [])])) if (!(await this.hasArt(id))) out.push(id);
    return out;
  }

  hasArt(id: string): Promise<boolean> {
    return this.store.has("blobs", id);
  }

  /** Removes pictures no card, version or set uses, deleted ones included. Recent art stays: an undo or another tab may want it. */
  async collectArt(olderThan = Date.now() - DAY): Promise<number> {
    const versions = await this.store.all<VersionRecord>("versions");
    const gone = await this.trash();
    const docs = [...this.cards.values(), ...versions, ...gone.flatMap((t) => [...t.bundle.cards, ...t.bundle.versions])];
    const used = new Set([...docs.flatMap((r) => picturesOf(r.doc)), ...[...this.sets, ...gone.map((t) => t.from)].flatMap(setPictures)]);
    const old = (await this.store.all<BlobRecord>("blobs")).filter((b) => !used.has(b.id) && b.added < olderThan);
    if (old.length) await this.store.write({ del: old.map((b) => ["blobs", b.id]) });
    return old.length;
  }
}
