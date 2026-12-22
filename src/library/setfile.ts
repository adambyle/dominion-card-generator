// Set files (.dcgset): one JSON file with a set, its cards, their versions and the art they use. Exact card
// files (.dcgcard) are the same for some cards of a set.

import { ownIconId, ownIconKey } from "../editor/model";
import type { OwnColor } from "../render/recolor";
import { ownColorKey } from "../render/recolor";
import { cleanColors, cleanDefaults, cleanDoc } from "./clean";
import { picturesOf, setPictures, type Bundle, type CardDefaults, type OwnIcon, type CardRecord, type Library, type VersionRecord } from "./library";

export const SET_FILE_EXT = ".dcgset";
export const CARD_FILE_EXT = ".dcgcard";
const FORMAT = "dominion-card-set";
const CARDS_FORMAT = "dominion-cards";

interface SetFile {
  format: typeof FORMAT | typeof CARDS_FORMAT;
  v: 1;
  set: { id: string; name: string; created: number; icons?: OwnIcon[]; colors?: OwnColor[]; defaults?: CardDefaults };
  cards: { id: string; link?: string; doc: unknown; created: number; modified: number; versions: { name: string; time: number; doc: unknown }[] }[];
  /** Art by id: { type, data (base64) }. */
  art: Record<string, { type: string; data: string }>;
}

export interface ReadSet {
  bundle: Bundle;
  art: Map<string, Blob>;
}

async function toBase64(b: Blob): Promise<string> {
  const bytes = new Uint8Array(await b.arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(data: string, type: string): Blob {
  return new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type });
}

export async function writeSetFile(lib: Library, setId: string): Promise<Blob> {
  return write(lib, await lib.bundle(setId), FORMAT);
}

/** Some cards of a set, with the set's icons and colors they use. */
export async function writeCardsFile(lib: Library, ids: readonly string[]): Promise<Blob> {
  const b = await lib.bundle(lib.card(ids[0]!)?.setId ?? "");
  b.cards = b.cards.filter((c) => ids.includes(c.id));
  b.versions = b.versions.filter((v) => ids.includes(v.cardId));
  const docs = [...b.cards, ...b.versions].map((r) => r.doc);
  for (const s of b.sets) {
    s.icons = s.icons?.filter((i) => docs.some((d) => d.icon === ownIconKey(i.id)));
    s.colors = s.colors?.filter((c) => docs.some((d) => [d.color1, d.color2].includes(ownColorKey(c.id))));
    delete s.defaults;
  }
  return write(lib, b, CARDS_FORMAT);
}

async function write(lib: Library, { sets: [set], cards, versions }: Bundle, format: SetFile["format"]): Promise<Blob> {
  if (!set) throw new Error("That set no longer exists.");
  const art: SetFile["art"] = {};
  for (const id of [...[...cards, ...versions].flatMap((r) => picturesOf(r.doc)), ...setPictures(set)]) {
    if (art[id]) continue;
    const blob = await lib.art(id);
    if (blob) art[id] = { type: blob.type, data: await toBase64(blob) };
  }
  const file: SetFile = {
    format,
    v: 1,
    set: { id: set.id, name: set.name, created: set.created, ...(set.icons ? { icons: set.icons } : {}), ...(set.colors ? { colors: set.colors } : {}), ...(set.defaults ? { defaults: set.defaults } : {}) },
    cards: cards.map((c) => ({
      id: c.id, ...(c.link ? { link: c.link } : {}), doc: c.doc, created: c.created, modified: c.modified,
      versions: versions.filter((v) => v.cardId === c.id).map(({ name, time, doc }) => ({ name, time, doc })),
    })),
    art,
  };
  return new Blob([JSON.stringify(file)], { type: "application/json" });
}

const str = (v: unknown, or: string) => (typeof v === "string" && v ? v : or);
const time = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Date.now());

/** Reads a set file. `asCopy` gives everything new ids, so it can sit beside the original. */
export const readSetFile = (text: string, asCopy = false): Promise<ReadSet> => read(text, FORMAT, "a card set file", asCopy);
export const readCardsFile = (text: string): Promise<ReadSet> => read(text, CARDS_FORMAT, "an exact card file", false);

async function read(text: string, format: SetFile["format"], what: string, asCopy: boolean): Promise<ReadSet> {
  let f: Partial<SetFile> | null = null;
  try {
    f = JSON.parse(text) as Partial<SetFile>;
  } catch {
    /* reported below */
  }
  if (!f || f.format !== format || !f.set || !Array.isArray(f.cards)) throw new Error(`That isn't ${what}.`);
  if (f.v !== 1) throw new Error("That file was made by a newer version of this app.");
  const uid = () => crypto.randomUUID() as string;
  const setId = asCopy ? uid() : str(f.set.id, uid());
  const cards: CardRecord[] = [];
  const versions: VersionRecord[] = [];
  const links = new Map<string, string>();
  for (const c of f.cards) {
    const doc = cleanDoc(c?.doc);
    if (!doc) continue;
    const id = asCopy ? uid() : str(c.id, uid());
    let link = typeof c.link === "string" && c.link ? c.link : undefined;
    if (link && asCopy) {
      if (!links.has(link)) links.set(link, uid());
      link = links.get(link);
    }
    cards.push({ id, setId, pos: cards.length + 1, ...(link ? { link } : {}), doc, created: time(c.created), modified: time(c.modified) });
    for (const v of Array.isArray(c.versions) ? c.versions : []) {
      const d = cleanDoc(v?.doc);
      if (d) versions.push({ id: uid(), cardId: id, name: str(v.name, "Version"), time: time(v.time), doc: d });
    }
  }
  const art = new Map<string, Blob>();
  for (const [id, a] of Object.entries(f.art ?? {})) {
    if (typeof a?.data !== "string" || !/^image\//.test(a.type)) continue;
    try {
      art.set(id, fromBase64(a.data, a.type));
    } catch {
      /* damaged picture: the card opens without it */
    }
  }
  const now = Date.now();
  const icons = (Array.isArray(f.set.icons) ? f.set.icons : []).filter((i) => typeof i?.id === "string" && art.has(i.id)).map((i) => ({ id: i.id, name: str(i.name, "Your icon") }));
  const colors = cleanColors(f.set.colors);
  const defaults = cleanDefaults(f.set.defaults);
  return { bundle: { sets: [{ id: setId, name: str(f.set.name, "Untitled set"), created: asCopy ? now : time(f.set.created), modified: now, ...(icons.length ? { icons } : {}), ...(colors.length ? { colors } : {}), ...(defaults ? { defaults } : {}) }], cards, versions }, art };
}

/** Adds a read set to the library. Art ids are recomputed, so a file can't replace other art; and a card
 *  that is in another set by now stays there, so the file's gets a new id. `ready` runs once the art is
 *  stored, before the cards are added: art is what may not fit in the browser's storage. */
export async function importSet(lib: Library, { bundle, art }: ReadSet, ready?: () => Promise<unknown>): Promise<void> {
  const ids = new Map<string, string>();
  for (const [id, blob] of art) ids.set(id, await lib.addArt(blob));
  const iconIn = (key: string) => {
    const id = ownIconId(key);
    return id === undefined ? key : ids.has(id) ? ownIconKey(ids.get(id)!) : "";
  };
  for (const { doc } of [...bundle.cards, ...bundle.versions]) {
    doc.icon = iconIn(doc.icon);
    if (!doc.art) continue;
    const id = ids.get(doc.art.id);
    if (id) doc.art.id = id;
    else delete doc.art;
  }
  for (const s of bundle.sets) {
    for (const i of s.icons ?? []) i.id = ids.get(i.id)!;
    if (s.defaults?.icon) s.defaults.icon = iconIn(s.defaults.icon);
  }
  await ready?.();
  for (const c of bundle.cards) {
    if (!lib.card(c.id)) continue;
    const id = crypto.randomUUID();
    for (const v of bundle.versions) if (v.cardId === c.id) v.cardId = id;
    c.id = id;
  }
  await lib.addBundle(bundle);
}
