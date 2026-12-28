// Card files: one card as JSON that people can read, edit and compare, with its pictures beside it as
// ordinary image files. A card with pictures is handed out as a ZIP of both. What is automatic isn't
// written. A whole set is the files of its cards and a set.json. docs/card-files.md describes the format;
// older files must stay readable.

import { backPicture, bigParts, isBackWord, isEmpty, ownColorsOf, ownIconId, ownIconKey, ownSymbolsOf, SET_ICONS, settleKind, type EditorDoc, type Node, type TextElement } from "../editor/model";
import { COLOR_SLOTS, type ColorSlot } from "../editor/cardcolors";
import { ruleLines } from "../editor/rules";
import { isOwnColor, ownColorKey, type ColorLook } from "../render/recolor";
import { readText, writeText, type SymbolNames } from "./cardtext";
import { cleanColors, cleanCounts, cleanDoc, cleanSymbols, cleanTypeColors } from "./clean";
import { memoryStore } from "./db";
import { cardName, Library, picturesOf, sameType, setPictures, symbolKey, typeColorsOf, type Bundle, type CardDefaults, type CardRecord, type OwnSymbol, type TypeColor } from "./library";
import { readRules, renameSymbols, RULES_MOST, symbolsInRules, writeRule, writeRules } from "./ruletext";
import { takeSymbols, type ReadSet } from "./setfile";

const FORMAT = "dominion-card";
const SET_FORMAT = "dominion-set";
const SET_JSON = "set.json";
type Raw = Record<string, unknown>;
const isRaw = (v: unknown): v is Raw => !!v && typeof v === "object" && !Array.isArray(v);
const present = (o: Raw): Raw => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

export interface NamedFile {
  name: string;
  blob: Blob;
}

// --- writing -------------------------------------------------------------------------------------

function writeElement(el: TextElement, names: SymbolNames): string | Raw | null {
  if (isEmpty(el)) return null;
  const extra = present({
    above: el.mt || undefined, below: el.mb || undefined, size: el.k, ink: el.ink,
    small: el.small || (el.kind === "para" && bigParts(el.nodes)) ? true : undefined,
  });
  let text = "---";
  if (el.kind !== "rule") {
    text = writeText(el.nodes, true, names);
    if (/^(>|-{3,}$)/.test(text)) text = `\\${text}`;
    if (el.align) text = `> ${text}`;
  }
  return Object.keys(extra).length ? { text, ...extra } : text;
}

/** Two colors of one name would be read as one if they looked the same, so the look goes along. */
type Colors = Record<string, { name: string; look: ColorLook }>;
const writeColor = (key: string | undefined, colors: Colors): unknown =>
  (!key || key === "auto" ? undefined : isOwnColor(key) ? colors[key] && { name: colors[key].name, ...colors[key].look } : key);

const writeTypeColors = (list: readonly TypeColor[], colors: Colors): unknown =>
  (list.length ? Object.fromEntries(list.map((t) => [t.type, writeColor(t.color, colors)])) : undefined);

function writeCorners(doc: EditorDoc, names: SymbolNames): unknown {
  const left = writeText(doc.cornerLeft, false, names), right = writeText(doc.cornerRight, false, names);
  if (!left && !right) return doc.noCorners ? false : undefined;
  return left === right && !doc.cornersApart ? left : { left, right };
}

export const slug = (name: string): string =>
  name.normalize("NFKD").replace(/[\u0300-\u036f'’]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 60) || "card";
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif", "image/bmp": "bmp", "image/svg+xml": "svg" };
const typeOf = (name: string): string => {
  const ext = name.toLowerCase().split(".").pop()!.replace("jpeg", "jpg");
  return Object.keys(EXT).find((t) => EXT[t] === ext) ?? "";
};

/** Files that go out together: their names differ, and a picture used twice is there once. */
export class Folder {
  readonly files: NamedFile[] = [];
  private readonly taken = new Set<string>();
  private readonly pictures = new Map<string, string>();
  constructor(private readonly lib: Library) {}

  name(base: string): string {
    let name = base;
    for (let i = 2; this.taken.has(name); i++) name = `${base}-${i}`;
    this.taken.add(name);
    return name;
  }
  json(name: string, data: Raw, at = this.files.length): void {
    this.files.splice(at, 0, { name, blob: new Blob([`${JSON.stringify(data, null, 2)}\n`], { type: "application/json" }) });
  }
  async picture(id: string | undefined, name: () => string): Promise<string | undefined> {
    const known = id && this.pictures.get(id), blob = id && !known && (await this.lib.art(id));
    if (!id || known) return known;
    // one that isn't in this browser is named all the same: where the set is opened again, its place is known
    const file = `${name()}.${blob ? EXT[blob.type] ?? "img" : "jpg"}`;
    if (blob) this.files.push({ name: file, blob });
    this.pictures.set(id, file);
    return file;
  }
  /** What a file says about an icon: its key, or a picture of the user's. */
  async icon(setId: string, key: string): Promise<unknown> {
    const own = ownIconId(key);
    if (!own) return key || undefined;
    const name = this.lib.iconsFor(setId, key).find(([k]) => k === key)![1];
    const file = await this.picture(own, () => this.name(`${slug(name)}.icon`));
    return file && { file, name };
  }
}

/** What texts call symbols: short, and each differently. The same list gives the same names, so a set's file needs no other word about them. */
function shortNames(list: readonly { id: string; name: string }[]): Map<ReturnType<typeof symbolKey>, string> {
  const names = new Map<ReturnType<typeof symbolKey>, string>(), taken = new Set<string>();
  for (const s of list) {
    const short = slug(s.name).replace(/[^a-z0-9-]/g, "") || "symbol";
    let name = short;
    for (let i = 2; taken.has(name); i++) name = `${short}-${i}`;
    taken.add(name);
    names.set(symbolKey(s.id), name);
  }
  return names;
}

const writeSymbol = async (folder: Folder, s: OwnSymbol): Promise<Raw | undefined> => {
  const file = await folder.picture(s.id, () => folder.name(`${slug(s.name)}.symbol`));
  return file ? present({ file, name: s.name, holdsNumber: s.number, size: s.size }) : undefined;
};

/** Adds a card's JSON file, and its pictures; gives the name of the JSON file. */
export async function writeCard(folder: Folder, lib: Library, card: CardRecord, inSet = false): Promise<string> {
  const at = folder.files.length, base = folder.name(slug(cardName(card.doc)));
  folder.json(`${base}.json`, await cardJson(folder, lib, card, inSet, base), at);
  return `${base}.json`;
}

/** What a card's JSON file says. `inSet`: a file about the whole set comes with it, which has the colors of the types.
 *  `base`: what its pictures are called. */
export async function cardJson(folder: Folder, lib: Library, card: CardRecord, inSet = false, base = ""): Promise<Raw> {
  const { doc } = card;
  const set = lib.set(card.setId), colors = Object.fromEntries((set?.colors ?? []).map((c) => [ownColorKey(c.id), c]));
  // short names for the symbols in the texts
  const own = ownSymbolsOf(doc).map((key) => set?.symbols?.find((s) => symbolKey(s.id) === key) ?? { id: key.slice(4), name: "Symbol" });
  const names = shortNames(own), symbols: Raw = Object.fromEntries([...names.values()].map((n) => [n, undefined]));
  const art = await folder.picture(doc.art?.id, () => base);
  for (const s of own) symbols[names.get(symbolKey(s.id))!] = await writeSymbol(folder, s);
  const back = await folder.picture(backPicture(doc), () => folder.name(`${base}.back`));
  const other = inSet ? undefined : lib.reverseOf(card.id); // set.json names the files
  const text = (nodes: readonly Node[]) => writeText(nodes, false, names) || undefined;
  const { id: _, ...place } = doc.art ?? { id: "" };
  const show = doc.scroll === true ? "heirloom" : doc.scroll === false ? "none" : doc.scroll;
  return present({
    format: FORMAT, v: 1, id: card.id,
    title: writeText(doc.title), types: writeText(doc.types),
    cost: text(doc.cost), levelSymbols: doc.level, corners: writeCorners(doc, names),
    text: doc.elements.map((e) => writeElement(e, names)).filter((e) => e !== null),
    rules: doc.rules && ruleLines(doc.rules).map((l) => writeRule(l, names)),
    scroll: show ? { text: writeText(doc.heirloom), show } : text(doc.heirloom),
    travellerArrow: doc.arrow,
    symbols: own.length ? symbols : undefined,
    icon: await folder.icon(card.setId, doc.icon),
    art: art && { file: art, ...place },
    illustration: text(doc.creditLeft), copyright: text(doc.creditRight),
    shape: doc.shape, plate: doc.plate,
    color1: writeColor(doc.color1, colors), color2: writeColor(doc.color2, colors), boxColor: writeColor(doc.boxColor, colors), boxStyle: doc.boxStyle === "auto" ? undefined : doc.boxStyle,
    typeColors: inSet || !set ? undefined : writeTypeColors(typeColorsOf(set, [doc]), colors),
    blackBox: doc.night, titleInk: doc.titleInk, textInk: doc.textInk, textShadow: doc.textShadow, textPlace: doc.textAt, outline: doc.outline, randomizer: doc.randomizer,
    textSize: doc.text, layout: doc.layout,
    copies: doc.copies, back: other ? { card: other.id } : back ? { file: back } : isBackWord(doc.back) ? doc.back : undefined, shadowBack: doc.shadowBack,
    printing: doc.printing, titleStyle: doc.titleStyle, ignoreHints: doc.ignore,
  });
}

export async function writeCards(lib: Library, cards: readonly CardRecord[]): Promise<NamedFile[]> {
  const folder = new Folder(lib);
  for (const c of cards) await writeCard(folder, lib, c);
  return folder.files;
}

/** A whole set: its cards, and set.json with their order and links, and what else belongs to the set. */
export async function writeSetFiles(lib: Library, setId: string): Promise<NamedFile[]> {
  const set = lib.set(setId), folder = new Folder(lib), names = new Map<string, string>();
  if (!set) throw new Error("That set no longer exists.");
  folder.name(SET_JSON.replace(".json", ""));
  for (const c of lib.cardsOf(setId)) names.set(c.id, await writeCard(folder, lib, c, true));
  folder.json(SET_JSON, await setJson(folder, lib, setId, names), 0);
  return folder.files;
}

/** What set.json says. `names`: what each card is called in it. */
export async function setJson(folder: Folder, lib: Library, setId: string, names: ReadonlyMap<string, string>): Promise<Raw> {
  const set = lib.set(setId)!;
  const groups = [...new Set(lib.cardsOf(setId).map((c) => lib.linked(c.id).map((l) => names.get(l.id)!)).filter((g) => g.length).map((g) => JSON.stringify(g)))];
  const icons = [], symbols = [], d = set.defaults ?? {}, colors = Object.fromEntries((set.colors ?? []).map((c) => [ownColorKey(c.id), c]));
  // one that was taken off the list may still be in the rules
  const listed = [...(set.symbols ?? []), ...symbolsInRules(set.rules).filter((key) => !set.symbols?.some((s) => symbolKey(s.id) === key)).map((key) => ({ id: key.slice(4), name: "Symbol" }))];
  for (const s of listed) symbols.push(await writeSymbol(folder, s));
  const pairs = lib.cardsOf(setId).flatMap((c) => (lib.reverseOf(c.id) ? [[names.get(c.id)!, names.get(c.reverse!)!]] : []));
  const backs: Raw = {};
  for (const k of ["portrait", "landscape"] as const) {
    const file = await folder.picture(set.backs?.[k], () => folder.name(`${k}.back`));
    if (file) backs[k] = { file };
  }
  for (const i of set.icons ?? []) icons.push(await folder.icon(setId, ownIconKey(i.id)));
  const text = (nodes: readonly Node[] | undefined) => writeText(nodes ?? []) || undefined;
  const start = present({ icon: await folder.icon(setId, d.icon ?? ""), illustration: text(d.creditLeft), copyright: text(d.creditRight), levelSymbols: d.level });
  return present({
    format: SET_FORMAT, v: 1, id: setId, name: set.name, cards: [...names.values()],
    linked: groups.length ? groups.map((g) => JSON.parse(g) as string[]) : undefined,
    doubleSided: pairs.length ? pairs : undefined,
    newCards: Object.keys(start).length ? start : undefined,
    icons: icons.some(Boolean) ? icons.filter(Boolean) : undefined,
    colors: set.colors?.length ? set.colors.map((c) => ({ name: c.name, ...c.look })) : undefined,
    typeColors: writeTypeColors(set.typeColors ?? [], colors),
    symbols: symbols.some(Boolean) ? symbols.filter(Boolean) : undefined,
    rules: set.rules ? writeRules(readRules(set.rules), shortNames(listed)).split("\n") : undefined,
    counts: set.counts, backs: Object.keys(backs).length ? backs : undefined,
  });
}

// --- reading -------------------------------------------------------------------------------------

type ReadSymbol = Omit<OwnSymbol, "id"> & { file: string; blob?: Blob };
/** A built-in color, or a look with its name. */
type ReadTypeColor = { type: string; color: TypeColor["color"] | { name: string; look: ColorLook } };

export interface ReadCard {
  id?: string;
  /** Art and own icon and colors aren't in it yet: importCard puts them in. */
  doc: EditorDoc;
  art?: { file: string; blob?: Blob; zoom?: unknown; x?: unknown; y?: unknown };
  icon?: { file: string; blob?: Blob; name: string };
  colors: { slot: ColorSlot; name: string; look: ColorLook }[];
  /** Own symbols: the texts have them as "own:" and `key`. */
  symbols?: (ReadSymbol & { key: string })[];
  typeColors?: ReadTypeColor[];
  back?: { file: string; blob?: Blob };
  /** The id of the card on its back. */
  reverse?: string;
  /** The JSON file it is from. */
  file?: string;
  /** Only from single files: saved versions, and what is the same for linked cards. */
  versions?: { name: string; time: number; read: ReadCard }[];
  link?: string;
}

const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
/** Costs and corners: a bare number is coins. */
const readValue = (v: unknown): Node[] => (/^\d+$/.test(str(v)) ? [{ t: "s", s: "coin", v: str(v) }] : readText(str(v)));

function readElement(v: unknown): Raw | null {
  const e: Raw = isRaw(v) ? v : { text: v };
  const raw = str(e.text);
  if (!raw.trim()) return null;
  const extra = present({ mt: e.above, mb: e.below, k: e.size, small: e.small, ink: e.ink });
  if (/^-{3,}$/.test(raw.trim())) return { kind: "rule", nodes: [], ...extra };
  const list = /^> ?/.exec(raw);
  const el = { kind: "para", nodes: readText(raw.slice(list?.[0].length ?? 0), true), ...extra } as unknown as TextElement;
  settleKind(el);
  return { ...el, ...(list ? { align: "left" } : {}) };
}


function parse(text: string, name: string): unknown {
  try {
    return JSON.parse(text.replace(/^\ufeff/, ""));
  } catch (e) {
    throw new Error(`${name} isn't valid JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
}

type Find = (file: string) => Blob | undefined;
const readIcon = (v: unknown, find: Find) => (isRaw(v) && str(v.file) ? { file: str(v.file), blob: find(str(v.file)), name: str(v.name) || "Your icon" } : undefined);
const builtIn = (v: unknown): string => SET_ICONS.find(([k]) => k === v)?.[0] ?? "";
export const readColor = (v: unknown) => (isRaw(v) ? cleanColors([{ id: "new", name: v.name, look: v }])[0] : undefined);

const readSymbol = (v: unknown, find: Find): ReadSymbol | undefined => {
  if (!isRaw(v) || !str(v.file)) return undefined;
  const { id: _, ...s } = cleanSymbols([{ id: "new", name: v.name, number: v.holdsNumber, size: v.size }])[0]!;
  return { ...s, file: str(v.file), blob: find(str(v.file)) };
};
const readTypeColors = (v: unknown): ReadTypeColor[] =>
  Object.entries(isRaw(v) ? v : {}).flatMap(([type, c]): ReadTypeColor[] => {
    const own = readColor(c);
    if (own) return type.trim() ? [{ type: type.trim(), color: { name: own.name, look: own.look } }] : [];
    return cleanTypeColors([{ type, color: c }]).filter((t) => !isOwnColor(t.color));
  });

/** Reads a card's JSON. `find` looks up a picture by the name the card gives it. */
export function readCardFile(text: string, find: Find, name = "That file"): ReadCard {
  const f = parse(text, name);
  if (!isRaw(f) || f.format !== FORMAT) throw new Error(`${name} isn't a card file.`);
  if (f.v !== 1) throw new Error(`${name} was made by a newer version of this app.`);
  const corners = isRaw(f.corners) ? f.corners : { left: f.corners, right: f.corners };
  const scroll = isRaw(f.scroll) ? f.scroll : { text: f.scroll };
  const lines = typeof f.text === "string" ? f.text.split(/\r?\n/) : Array.isArray(f.text) ? f.text : [];
  const doc = cleanDoc({
    v: 1, title: readText(str(f.title)), types: readText(str(f.types)), cost: readValue(f.cost), level: f.levelSymbols,
    cornerLeft: readValue(corners.left), cornerRight: readValue(corners.right), cornersApart: isRaw(f.corners), noCorners: f.corners === false,
    elements: lines.map(readElement).filter((e) => e !== null),
    rules: readRules(f.rules),
    heirloom: readText(str(scroll.text)), scroll: scroll.show === "heirloom" ? true : scroll.show === "none" ? false : scroll.show,
    arrow: f.travellerArrow, icon: builtIn(f.icon),
    creditLeft: readText(str(f.illustration)), creditRight: readText(str(f.copyright)),
    shape: f.shape, plate: f.plate, color1: isRaw(f.color1) ? "auto" : f.color1, color2: isRaw(f.color2) ? "auto" : f.color2, boxColor: f.boxColor, boxStyle: f.boxStyle,
    night: f.blackBox, titleInk: f.titleInk, textInk: f.textInk, textShadow: f.textShadow, textAt: f.textPlace, outline: f.outline, randomizer: f.randomizer,
    text: f.textSize, layout: f.layout, printing: f.printing, titleStyle: f.titleStyle, ignore: f.ignoreHints, copies: f.copies, back: isBackWord(f.back) ? f.back : undefined, shadowBack: f.shadowBack,
  })!;
  const out: ReadCard = { doc, colors: [], ...(str(f.id) ? { id: str(f.id) } : {}) };
  if (isRaw(f.art) && str(f.art.file)) out.art = { file: str(f.art.file), blob: find(str(f.art.file)), zoom: f.art.zoom, x: f.art.x, y: f.art.y };
  const icon = readIcon(f.icon, find);
  if (icon) out.icon = icon;
  if (isRaw(f.back) && str(f.back.file)) out.back = { file: str(f.back.file), blob: find(str(f.back.file)) };
  if (isRaw(f.back) && str(f.back.card)) out.reverse = str(f.back.card);
  const symbols = isRaw(f.symbols) ? f.symbols : {};
  out.symbols = ownSymbolsOf(doc).map((k) => k.slice(4)).map((key) => ({ key, ...(readSymbol(symbols[key], find) ?? { name: key, file: `the symbol ${key}` }) }));
  const types = readTypeColors(f.typeColors);
  if (types.length) out.typeColors = types;
  for (const slot of COLOR_SLOTS) {
    const own = readColor(f[slot]);
    if (own) out.colors.push({ slot, name: own.name, look: own.look });
  }
  return out;
}

const clean = (n: string) => n.replace(/\\/g, "/").replace(/^(\.\/)+/, "").toLowerCase();
const lastPart = (n: string) => n.split("/").pop()!;
/** Looks for pictures beside a file, or else of that name anywhere. */
function finder(files: readonly NamedFile[], beside: string): Find {
  const all = new Map(files.map((f) => [clean(f.name), f.blob])), folder = clean(beside).replace(/[^/]*$/, "");
  return (file) => {
    const want = clean(file);
    const found = all.get(folder + want) ?? [...all].find(([n]) => lastPart(n) === lastPart(want))?.[1];
    return found && (/^image\//.test(found.type) ? found : new Blob([found], { type: typeOf(file) }));
  };
}

/** The cards among some files (a ZIP's, or ones dropped together), each with its pictures: those in its own
 *  folder, or else of that name anywhere. `name` is each JSON file's own. */
export async function readCards(files: readonly NamedFile[]): Promise<ReadCard[]> {
  const out: ReadCard[] = [];
  for (const { name, blob } of files) {
    if (!/\.json$/i.test(name)) continue;
    const card = { ...readCardFile(await blob.text(), finder(files, name), lastPart(name)), file: clean(name) };
    if (out.some((c) => c.id === card.id)) delete card.id; // a copied file is a card of its own
    out.push(card);
  }
  return out;
}

/** The cards of a .dcgcard file. */
export function cardsIn({ bundle, art }: ReadSet): ReadCard[] {
  const set = bundle.sets[0];
  const take = (from: EditorDoc): ReadCard => {
    const doc = structuredClone(from), own = ownIconId(doc.icon), out: ReadCard = { doc, colors: [] };
    if (doc.art) {
      const { id, ...place } = doc.art;
      out.art = { file: "its art", blob: art.get(id), ...place };
      delete doc.art;
    }
    if (own) {
      out.icon = { file: "its set icon", blob: art.get(own), name: set?.icons?.find((i) => i.id === own)?.name ?? "Your icon" };
      doc.icon = "";
    }
    const back = backPicture(doc);
    if (back) {
      out.back = { file: "its back", blob: art.get(back) };
      delete doc.back;
    }
    out.symbols = ownSymbolsOf(doc).map((k) => {
      const { id, ...s } = set?.symbols?.find((x) => symbolKey(x.id) === k) ?? { id: k.slice(4), name: "Symbol" };
      return { ...s, key: id, file: `the symbol ${s.name}`, blob: art.get(id) };
    });
    if (set) {
      out.typeColors = typeColorsOf(set, [doc]).flatMap((t): ReadTypeColor[] => {
        const color = set.colors?.find((c) => ownColorKey(c.id) === t.color);
        return color ? [{ type: t.type, color: { name: color.name, look: color.look } }] : isOwnColor(t.color) ? [] : [t];
      });
    }
    for (const slot of COLOR_SLOTS) {
      const color = set?.colors?.find((c) => ownColorKey(c.id) === doc[slot]);
      if (color) out.colors.push({ slot, name: color.name, look: color.look });
      if (isOwnColor(doc[slot] ?? "")) {
        if (slot === "boxColor") delete doc.boxColor;
        else doc[slot] = "auto";
      }
    }
    return out;
  };
  return bundle.cards.map((c) => ({
    ...take(c.doc), id: c.id, ...(c.link ? { link: c.link } : {}), ...(c.reverse ? { reverse: c.reverse } : {}),
    versions: bundle.versions.filter((v) => v.cardId === c.id).map((v) => ({ name: v.name, time: v.time, read: take(v.doc) })),
  }));
}

// --- into the library ------------------------------------------------------------------------------

/** The document for a card of a set, with the pictures and colors stored. Pictures that didn't come with the
 *  file stay those of `old`, the card it replaces; the names of the others are in `missing`. */
export async function takeIn(lib: Library, setId: string, read: ReadCard, old?: EditorDoc): Promise<{ doc: EditorDoc; missing: string[] }> {
  const doc = structuredClone(read.doc), missing: string[] = [];
  if (read.art) {
    const { file, blob, zoom, x, y } = read.art;
    const id = blob ? await lib.addArt(blob) : old?.art?.id;
    if (id) doc.art = cleanDoc({ v: 1, art: { id, zoom, x, y } })!.art;
    if (!blob) missing.push(file);
  }
  if (read.icon) {
    const { file, blob, name } = read.icon;
    if (blob) {
      const id = await lib.addArt(blob);
      await lib.addIcon(setId, { id, name });
      doc.icon = ownIconKey(id);
    } else {
      if (old && ownIconId(old.icon)) doc.icon = old.icon;
      missing.push(file);
    }
  }
  if (read.back) {
    const id = read.back.blob ? await lib.addArt(read.back.blob) : old && backPicture(old);
    if (id) doc.back = id;
    if (!read.back.blob) missing.push(read.back.file);
  }
  const symbols = new Map<string, string>();
  for (const { key, file, blob, ...s } of read.symbols ?? []) {
    // without its picture, one of that name in the set will do
    const id = blob ? await lib.addArt(blob) : lib.set(setId)?.symbols?.find((x) => sameType(x.name, s.name))?.id;
    if (id) symbols.set(key, id);
    if (id && blob) await lib.addSymbol(setId, { id, ...s });
    if (!blob) missing.push(file);
  }
  takeSymbols(doc, (key) => symbols.get(key));
  await typeColorsIn(lib, setId, read.typeColors ?? []);
  for (const { slot, name, look } of read.colors) doc[slot] = await colorIn(lib, setId, name, look);
  return { doc, missing };
}

/** Gives a set colors for types it has none for. */
async function typeColorsIn(lib: Library, setId: string, list: readonly ReadTypeColor[]): Promise<void> {
  for (const { type, color } of list) {
    if (lib.set(setId)?.typeColors?.some((t) => sameType(t.type, type))) continue;
    const key = typeof color === "string" ? color : await colorIn(lib, setId, color.name, color.look);
    await lib.updateSet(setId, { typeColors: [...(lib.set(setId)?.typeColors ?? []), { type, color: key }] });
  }
}

/** The key of a color in a set, which gets it if it hasn't one just like it. */
export async function colorIn(lib: Library, setId: string, name: string, look: ColorLook) {
  const key = (l: ColorLook) => JSON.stringify(Object.entries(l).sort(([a], [b]) => (a < b ? -1 : 1)));
  let color = lib.set(setId)?.colors?.find((c) => c.name === name && key(c.look) === key(look));
  if (!color) await lib.putColor(setId, (color = { id: crypto.randomUUID(), name, look }));
  return ownColorKey(color.id);
}

/** Gives a card the saved versions of the file that it hasn't yet. */
export async function takeVersions(lib: Library, card: CardRecord, read: ReadCard): Promise<void> {
  if (!read.versions?.length) return;
  const has = await lib.versions(card.id);
  for (const v of read.versions) {
    if (has.some((h) => h.name === v.name && h.time === v.time)) continue;
    const { doc } = await takeIn(lib, card.setId, v.read);
    await lib.putVersion({ id: crypto.randomUUID(), cardId: card.id, name: v.name, time: v.time, doc });
  }
}

export interface SetFiles {
  id: string;
  name: string;
  /** The set, to be added with importSet. `old`: the library with the set it replaces, whose saved versions
   *  stay, and pictures that didn't come along. */
  read(how: { asCopy?: boolean; old?: Library }): Promise<{ read: ReadSet; missing: string[] }>;
}

/** A set among some files; null when there is no set.json. */
export async function readSetFiles(files: readonly NamedFile[]): Promise<SetFiles | null> {
  const file = files.find((f) => lastPart(clean(f.name)) === SET_JSON);
  const f = file && parse(await file.blob.text(), SET_JSON);
  if (!file || !isRaw(f) || f.format !== SET_FORMAT) return null;
  if (f.v !== 1) throw new Error("That set was made by a newer version of this app.");
  const folder = clean(file.name).replace(/[^/]*$/, ""), find = finder(files, file.name);
  const all = await readCards(files.filter((x) => x !== file && clean(x.name).startsWith(folder)));
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  // in the order of the list; cards it doesn't name come last
  const place = (names: unknown[], c: ReadCard) => names.findIndex((n) => folder + clean(str(n)) === c.file) + 1 || Infinity;
  const cards = all.map((c, i) => ({ c, i, at: place(list(f.cards), c) })).sort((a, b) => (a.at === b.at ? a.i - b.i : a.at - b.at)).map((x) => x.c);
  const id = str(f.id) || crypto.randomUUID(), name = str(f.name).trim() || "Untitled set";

  return {
    id, name,
    read: async ({ asCopy, old }) => {
      // put together in a library of its own
      const lib = new Library(memoryStore()), missing = new Set<string>();
      const before = await old?.bundle(id);
      if (old && before) {
        for (const p of picturesIn(before)) {
          const blob = await old.art(p);
          if (blob) await lib.addArt(blob);
        }
        await lib.addBundle(before);
      }
      const setId = before ? id : (await lib.addSet(name)).id;
      const oldIcons = lib.set(setId)!.icons ?? [], oldSymbols = lib.set(setId)!.symbols ?? [], oldBacks = lib.set(setId)!.backs ?? {}, oldColors = lib.set(setId)!.colors ?? [];
      const iconIn = async (v: unknown): Promise<string> => {
        const i = readIcon(v, find);
        if (!i) return builtIn(v);
        if (!i.blob) missing.add(i.file);
        const iconId = i.blob ? await lib.addArt(i.blob) : oldIcons.find((o) => o.name === i.name)?.id;
        if (iconId) await lib.addIcon(setId, { id: iconId, name: i.name });
        return iconId ? ownIconKey(iconId) : "";
      };
      await lib.updateSet(setId, { name, icons: [], defaults: {}, typeColors: [], symbols: [], rules: undefined, counts: cleanCounts(f.counts), backs: undefined });
      for (const i of list(f.icons)) await iconIn(i);
      const listed = new Set<string>();
      for (const c of list(f.colors).map(readColor)) if (c) listed.add(await colorIn(lib, setId, c.name, c.look));
      await typeColorsIn(lib, setId, readTypeColors(f.typeColors));
      const named = list(f.symbols).map((v) => readSymbol(v, find)), called = [...shortNames(named.flatMap((s, i) => (s ? [{ id: String(i), name: s.name }] : [])))], symbolIds = new Map<string, string>();
      for (const [i, s] of named.entries()) {
        if (!s) continue;
        const { file: from, blob, ...rest } = s;
        if (!blob) missing.add(from);
        const symbolId = blob ? await lib.addArt(blob) : oldSymbols.find((o) => o.name === s.name)?.id;
        if (!symbolId) continue;
        await lib.addSymbol(setId, { id: symbolId, ...rest });
        symbolIds.set(called.find(([key]) => key === symbolKey(String(i)))![1], symbolId);
      }
      const rules = renameSymbols(writeRules(readRules(f.rules)), (name) => symbolIds.get(name)).slice(0, RULES_MOST);
      if (rules.trim()) await lib.updateSet(setId, { rules });
      const backs: { portrait?: string; landscape?: string } = {};
      for (const k of ["portrait", "landscape"] as const) {
        const v = isRaw(f.backs) ? f.backs[k] : undefined;
        if (!isRaw(v) || !str(v.file)) continue;
        const blob = find(str(v.file)), picture = blob ? await lib.addArt(blob) : oldBacks[k];
        if (!blob) missing.add(str(v.file));
        if (picture) backs[k] = picture;
      }
      if (Object.keys(backs).length) await lib.updateSet(setId, { backs });

      const ids: string[] = [];
      for (const c of cards) {
        const was = !asCopy && c.id ? lib.card(c.id) : undefined;
        const t = await takeIn(lib, setId, c, was?.doc);
        for (const m of t.missing) missing.add(m);
        if (was) await lib.saveDoc(was.id, t.doc);
        ids.push(was?.id ?? (await lib.addCard(setId, t.doc, undefined, asCopy ? undefined : c.id)).id);
      }
      await lib.deleteCards(lib.cardsOf(setId).map((c) => c.id).filter((x) => !ids.includes(x)));
      const groups = list(f.linked).map((g) => ({ names: list(g), link: crypto.randomUUID() as string }));
      ids.forEach((x, i) => {
        const rec = lib.card(x)!, group = groups.find((g) => place(g.names, cards[i]!) < Infinity);
        rec.pos = i + 1;
        delete rec.link;
        delete rec.reverse;
        if (group) rec.link = group.link;
      });
      for (const pair of list(f.doubleSided).map(list)) {
        const [front, back] = pair.map((n) => ids[cards.findIndex((c) => place([n], c) < Infinity)]);
        if (front && back) await lib.setReverse(front, back);
      }

      const start = isRaw(f.newCards) ? f.newCards : {}, icon = await iconIn(start.icon);
      const text = (v: unknown) => (str(v) ? readText(str(v)) : undefined);
      const defaults = present({ icon: icon || undefined, creditLeft: text(start.illustration), creditRight: text(start.copyright), level: typeof start.levelSymbols === "boolean" ? start.levelSymbols : undefined }) as CardDefaults;
      const bundle = await lib.bundle(setId), art = new Map<string, Blob>(), set = bundle.sets[0]!;
      const docs = [...bundle.cards, ...bundle.versions].map((r) => r.doc);
      set.colors = set.colors?.filter((c) => listed.has(ownColorKey(c.id)) || !oldColors.some((o) => o.id === c.id) || docs.some((d) => ownColorsOf(d).includes(ownColorKey(c.id))) || set.typeColors?.some((t) => t.color === ownColorKey(c.id)));
      for (const k of ["typeColors", "symbols"] as const) if (!set[k]?.length) delete set[k];
      if (Object.keys(defaults).length) set.defaults = defaults;
      else delete set.defaults;
      for (const p of picturesIn(bundle)) {
        const blob = await lib.art(p);
        if (blob) art.set(p, blob);
      }
      if (!asCopy) for (const r of [set, ...bundle.cards]) "setId" in r ? (r.setId = id) : (r.id = id);
      return { read: { bundle, art }, missing: [...missing] };
    },
  };
}

const picturesIn = (b: Bundle): Set<string> => new Set([...[...b.cards, ...b.versions].flatMap((r) => picturesOf(r.doc)), ...b.sets.flatMap(setPictures)]);
