// Changes that a program describes in the text of the card files (cardfile.ts), with ids in place of the names of files: how an agent
// edits a set (server/edit.ts). Only what is named changes, and what the text form doesn't tell stays as it is.

import { applyChanges, changesOf, copy, isRaw, type Raw } from "../editor/changes";
import { CARD_COLORS, isEmpty, isShape, ownIconKey, ownSymbolsOf, SET_ICONS, SHAPES, TEXT_PLACES, type TextPlace, type EditorDoc, type TextElement } from "../editor/model";
import { COLOR_SLOTS, type ColorSlot } from "../editor/cardcolors";
import { ownColorKey, type OwnColor } from "../render/recolor";
import { cardJson, colorIn, Folder, readCardFile, readColor, slug } from "./cardfile";
import { mendTags, readText } from "./cardtext";
import { cleanCounts, cleanDoc, cleanSymbols } from "./clean";
import { readRules, renameSymbols, RULES_MOST, symbolsInRules, writeRules } from "./ruletext";
import { takeSymbols } from "./setfile";
import { picturesOf, sameType, setPictures, type CardDefaults, type CardRecord, type Library, type OwnSymbol, type SetRecord, type TypeColor } from "./library";

/** What was asked for doesn't work; the message says why. */
export class Refused extends Error {}

/** Names pictures by their id. */
export class ById extends Folder {
  override async picture(id: string | undefined): Promise<string | undefined> {
    return id;
  }
}

/** What a card's text may say. */
const CARD_FIELDS = ["title", "types", "cost", "levelSymbols", "corners", "text", "rules", "scroll", "travellerArrow", "symbols", "icon", "art", "illustration", "copyright", "shape", "plate", "color1", "color2", "boxColor", "boxStyle",
  "blackBox", "titleInk", "textInk", "textShadow", "textPlace", "outline", "randomizer", "textSize", "layout", "copies", "back", "shadowBack", "printing", "titleStyle", "ignoreHints"];
const SET_FIELDS = ["name", "linked", "doubleSided", "newCards", "icons", "colors", "typeColors", "symbols", "counts", "backs", "rules"];
/** These are given whole; of other objects, only what is named changes. */
const WHOLE = ["color1", "color2", "boxColor", "icon", "back"];

function known(patch: Raw, fields: readonly string[], what: string): void {
  const no = Object.keys(patch).filter((k) => !fields.includes(k) && !["id", "format", "v"].includes(k));
  if (no.length) throw new Refused(`There is no "${no.join('", "')}" in ${what}. There is: ${fields.join(", ")}.`);
}

/** JSON merge patch (RFC 7396): null takes something out. */
function merge(was: unknown, patch: unknown): unknown {
  if (!isRaw(patch)) return patch;
  const out: Raw = isRaw(was) ? { ...was } : {};
  for (const [k, v] of Object.entries(patch)) {
    if (k === "__proto__") continue;
    if (v === null) delete out[k];
    else out[k] = merge(out[k], v);
  }
  return out;
}

/** What a symbol of the set is called in the texts of its cards; its id, where its name can't tell it from others. */
export function symbolName(s: OwnSymbol, all: readonly OwnSymbol[]): string {
  const name = slug(s.name);
  return /^[\w-]{1,64}$/.test(name) && !all.some((x) => x.id !== s.id && slug(x.name) === name) ? name : s.id;
}

/** Texts with symbols of the set written as {symbol:name}, also where only {name} was. A tag that doesn't exist is refused: it would be printed as it is. */
function tagged(patch: Raw, symbols: readonly OwnSymbol[]): Raw {
  const mend = (tag: string): string => {
    const [, name, value] = /^\{([\w-]+)(?:[: ]([^]*))?\}$/.exec(tag) ?? [], own = name && symbols.map((s) => symbolName(s, symbols)).find((n) => sameType(n, name));
    if (own) return `{symbol:${own}${value ? ` ${value}` : ""}}`;
    const there = symbols.map((s) => `{symbol:${symbolName(s, symbols)}}`);
    throw new Refused(`There is no symbol or tag "${tag.slice(0, 80)}". There is: {coin:3} {debt:4} {vp} {potion} {sun} {book} {br}${there.length ? `, and the set's own symbols ${there.join(" ")}` : ". The set has no symbols of its own; the user adds them in the card generator"}. A brace that is to be printed is written \\{.`);
  };
  const fix = (v: unknown, styled: boolean): unknown => {
    if (typeof v === "string") return mendTags(v, styled, mend);
    if (Array.isArray(v)) return v.map((x) => fix(x, styled));
    return isRaw(v) ? { ...v, ...Object.fromEntries(["text", "left", "right"].filter((k) => k in v).map((k) => [k, fix(v[k], styled)])) } : v;
  };
  const texts = ["title", "types", "cost", "corners", "text", "rules", "scroll", "illustration", "copyright"].filter((k) => k in patch);
  return { ...patch, ...Object.fromEntries(texts.map((k) => [k, fix(patch[k], k === "text" || k === "rules")])) };
}

/** The pictures of a set. */
export const picturesOfSet = (lib: Library, setId: string): Set<string> => new Set([...setPictures(lib.set(setId)!), ...lib.cardsOf(setId).flatMap((c) => picturesOf(c.doc))]);

/** The document that a card's text describes. */
function docOf(lib: Library, setId: string, json: Raw, pictures: ReadonlySet<string>): EditorDoc {
  const set = lib.set(setId)!, text: Raw = { ...json, format: "dominion-card", v: 1 };
  const colors: Partial<Record<ColorSlot, OwnColor>> = {};
  for (const slot of COLOR_SLOTS) {
    const v = text[slot];
    if (v === undefined || v === "auto" || (slot === "color2" && v === "none")) continue;
    const own = typeof v === "string" ? set.colors?.find((c) => sameType(c.name, v)) : undefined;
    if (own) {
      colors[slot] = own;
      delete text[slot];
    } else if (isRaw(v) && !readColor(v)) throw new Refused(`${slot} needs a banner color, such as { "name": "Moss", "banner": "#4a6b3c" }.`);
  }
  if (text.shape !== undefined && !isShape(text.shape)) throw new Refused(`There is no shape "${String(text.shape)}". There is: ${SHAPES.join(", ")}.`);
  if (text.textPlace !== undefined && !TEXT_PLACES.includes(text.textPlace as TextPlace)) throw new Refused(`"textPlace" is one of ${TEXT_PLACES.join(", ")}.`);
  if (text.randomizer !== undefined && typeof text.randomizer !== "boolean") throw new Refused('"randomizer" is true or null. Only add_cards takes the id of a card of the pile.');
  if (text.outline !== undefined && !/^#[0-9a-f]{6}$/i.test(String(text.outline))) throw new Refused('"outline" is a color such as "#b3262b".');
  const read = readCardFile(JSON.stringify(text), () => undefined, "The card"), { doc } = read;
  for (const slot of COLOR_SLOTS) {
    const said = text[slot];
    if (typeof said === "string" && doc[slot] !== said) throw new Refused(`There is no color "${said}". There is: ${CARD_COLORS.join(", ")}, the types of landscapes, and the set's own colors by their names.`);
    if (colors[slot]) doc[slot] = ownColorKey(colors[slot].id);
  }
  const has = (id: string) => {
    if (!pictures.has(id)) throw new Refused(`There is no picture "${id}" in this set. Only pictures that are in the set already can be used, by their ids. add_pictures adds new ones, once the user has agreed.`);
    return id;
  };
  if (read.art) {
    const { file, zoom, x, y } = read.art;
    doc.art = cleanDoc({ v: 1, art: { id: has(file), zoom, x, y } })!.art;
  }
  if (read.icon) doc.icon = ownIconKey(has(read.icon.file));
  else if (typeof text.icon === "string" && text.icon && !doc.icon) throw new Refused(`There is no icon "${text.icon}". There is: ${SET_ICONS.map(([k]) => k).join(", ")}, and pictures as { "file": id }.`);
  if (read.back) doc.back = has(read.back.file);
  if (read.reverse) throw new Refused("What card is on the back of another is said in the set's doubleSided, not in the card.");
  const symbols = new Map<string, string>();
  for (const { key, file } of read.symbols ?? []) {
    const id = pictures.has(file) ? file : set.symbols?.find((s) => slug(s.name) === key || s.id === key)?.id;
    if (!id) throw new Refused(`There is no symbol "${key}" in this set.${set.symbols?.length ? ` There is: ${set.symbols.map((s) => slug(s.name)).join(", ")}.` : ""}`);
    symbols.set(key, id);
  }
  takeSymbols(doc, (key) => symbols.get(key));
  return doc;
}

/** Gives the paragraphs of `next` the ids of those of `was` that they come from: ones that say the same, then by their places. */
function keepIds(was: readonly TextElement[], next: TextElement[]): void {
  const text = (e: TextElement) => JSON.stringify({ ...e, id: 0 }), left = [...was], open: TextElement[] = [];
  for (const e of next) {
    const i = left.findIndex((x) => text(x) === text(e));
    if (i < 0) open.push(e);
    else e.id = left.splice(i, 1)[0]!.id;
  }
  for (const e of open) {
    const from = left.findIndex((x) => x.kind === e.kind);
    if (from >= 0) e.id = left.splice(from, 1)[0]!.id;
  }
}

const isPart = (v: unknown): v is Raw | undefined => v === undefined || isRaw(v);

/** A card's document with some of its fields changed. Colors that it describes come into the set. */
export async function patchDoc(lib: Library, card: CardRecord, asked: Raw, pictures: ReadonlySet<string>): Promise<EditorDoc> {
  known(asked, CARD_FIELDS, "a card");
  const patch = tagged(asked, lib.set(card.setId)?.symbols ?? []);
  const json = await cardJson(new ById(lib), lib, card, true), next: Raw = { ...json };
  // equal corners are told as one
  if (isRaw(patch.corners) && typeof json.corners === "string") json.corners = { left: json.corners, right: json.corners };
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete next[k];
    else next[k] = WHOLE.includes(k) || !isPart(json[k]) ? v : merge(json[k], v);
  }
  const { setId, doc } = card;
  if (isRaw(next.art) && !next.art.file) throw new Refused("The card has no art. Its picture is needed: { \"file\": id }, one that is in the set.");
  const own = new Set([...pictures, ...picturesOf(doc)]);
  // a color of the card that the set no longer has isn't told, and isn't changed either
  const before = docOf(lib, setId, json, own), after = docOf(lib, setId, next, own);
  const shown = doc.elements.filter((e) => !isEmpty(e));
  if (shown.length === before.elements.length) before.elements.forEach((e, i) => (e.id = shown[i]!.id));
  else before.elements = copy(doc.elements);
  keepIds(before.elements, after.elements);
  const out = copy(doc);
  applyChanges(out, changesOf(before, after));
  // the text has a color of the set as a whole, and says nothing of one that is gone
  for (const slot of COLOR_SLOTS) {
    const look = readColor(patch[slot]);
    Object.assign(out, { [slot]: patch[slot] === undefined ? doc[slot] : look ? await colorIn(lib, setId, look.name, look.look) : after[slot] });
  }
  return cleanDoc(out)!;
}

// --- the set itself ------------------------------------------------------------------------------------------

const list = (v: unknown, what: string): unknown[] => {
  if (v === null) return [];
  if (!Array.isArray(v)) throw new Refused(`"${what}" is a list.`);
  return v;
};
const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** Links cards as these groups say, and no others. */
async function linkAs(lib: Library, setId: string, v: unknown): Promise<void> {
  const groups = list(v, "linked").map((g) => idsOf(lib, setId, g, "linked")), all = groups.flat();
  if (new Set(all).size !== all.length || groups.some((g) => g.length < 2)) throw new Refused("Each group in \"linked\" has two or more cards, and a card is in one group at most.");
  const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));
  for (const c of lib.cardsOf(setId)) {
    const now = lib.linked(c.id).map((x) => x.id);
    if (now.length && !groups.some((g) => same(g, now))) await lib.unlink(c.id);
  }
  for (const g of groups) {
    for (const id of g.slice(1)) await lib.link(id, g[0]!);
    if (lib.linked(g[0]!).map((c) => c.id).join() === g.join()) continue;
    const rest = lib.cardsOf(setId).map((c) => c.id), at = rest.findIndex((id) => g.includes(id));
    await lib.moveCards(g, setId, at);
  }
}
export function idsOf(lib: Library, setId: string, v: unknown, what: string): string[] {
  if (!Array.isArray(v) || !v.length || v.some((x) => typeof x !== "string")) throw new Refused(`"${what}" needs the ids of cards.`);
  const ids = [...new Set(v as string[])], no = ids.filter((id) => lib.card(id)?.setId !== setId);
  if (no.length) throw new Refused(`There is no card "${no.join('", "')}" in this set.`);
  return ids;
}
async function pairAs(lib: Library, setId: string, v: unknown): Promise<void> {
  const pairs = list(v, "doubleSided").map((p) => idsOf(lib, setId, p, "doubleSided")), all = pairs.flat();
  if (pairs.some((p) => p.length !== 2) || new Set(all).size !== all.length) throw new Refused("Each entry of \"doubleSided\" is [front, back], and a card is in one of them at most.");
  for (const c of lib.cardsOf(setId)) if (lib.reverseOf(c.id) && !pairs.some(([a, b]) => a === c.id && b === c.reverse)) await lib.setReverse(c.id, null);
  for (const [a, b] of pairs) if (lib.reverseOf(a!)?.id !== b) await lib.setReverse(a!, b!);
}

/** Changes what is named of a set itself. Lists are given whole. */
export async function patchSet(lib: Library, setId: string, patch: Raw, pictures: ReadonlySet<string>): Promise<void> {
  known(patch, SET_FIELDS, "a set");
  const set = lib.set(setId)!, change: Partial<SetRecord> = {};
  const has = (v: unknown, what: string): string => {
    const id = isRaw(v) ? v.file : v;
    if (typeof id !== "string" || !pictures.has(id)) throw new Refused(`"${what}" needs { "file": id } with a picture that is in the set already. add_pictures adds new ones, once the user has agreed.`);
    return id;
  };
  if (patch.name !== undefined) {
    if (!text(patch.name)) throw new Refused("A set needs a name.");
    change.name = text(patch.name).slice(0, 200);
  }
  if (patch.icons !== undefined) change.icons = list(patch.icons, "icons").map((i) => ({ id: has(i, "icons"), name: (isRaw(i) && text(i.name)) || "Your icon" }));
  if (patch.symbols !== undefined) {
    const symbols = list(patch.symbols, "symbols").map((s) => ({ id: has(s, "symbols"), ...(isRaw(s) ? { name: s.name, number: s.holdsNumber, size: s.size } : {}) }));
    change.symbols = cleanSymbols(symbols);
    const gone = lib.cardsOf(setId).find((c) => ownSymbolsOf(c.doc).some((k) => set.symbols?.some((s) => k === `own:${s.id}`) && !change.symbols!.some((s) => k === `own:${s.id}`)));
    if (gone) throw new Refused(`A symbol that would go is still on the card "${gone.id}".`);
    if (patch.rules === undefined && symbolsInRules(set.rules).some((k) => set.symbols?.some((s) => k === `own:${s.id}`) && !change.symbols!.some((s) => k === `own:${s.id}`))) throw new Refused("A symbol that would go is still in the set's rules.");
  }
  if (patch.colors !== undefined) {
    change.colors = list(patch.colors, "colors").map((v): OwnColor => {
      const c = readColor(v), said = isRaw(v) ? v.id : undefined;
      if (!c || !isRaw(v) || !text(v.name)) throw new Refused('Each of the "colors" needs a name and a banner color, such as { "name": "Moss", "banner": "#4a6b3c" }.');
      return { ...c, id: (set.colors?.find((x) => x.id === said) ?? (said === undefined ? set.colors?.find((x) => x.name === c.name) : undefined))?.id ?? crypto.randomUUID() };
    });
    if (new Set(change.colors.map((c) => c.id)).size !== change.colors.length) throw new Refused("Two of the colors are the same one.");
  }
  if (patch.counts !== undefined) change.counts = cleanCounts(merge(set.counts, patch.counts ?? {}));
  if (patch.counts === null) change.counts = undefined;
  if (patch.backs !== undefined) {
    const backs = { ...(patch.backs === null ? {} : set.backs) };
    for (const [k, v] of Object.entries(isRaw(patch.backs) ? patch.backs : {})) {
      if (k !== "portrait" && k !== "landscape") throw new Refused('"backs" has "portrait" and "landscape".');
      if (v === null) delete backs[k];
      else backs[k] = has(v, "backs");
    }
    change.backs = Object.keys(backs).length ? backs : undefined;
  }
  if (patch.newCards !== undefined) {
    const d: CardDefaults = { ...(patch.newCards === null ? {} : set.defaults) }, v = isRaw(patch.newCards) ? patch.newCards : {};
    known(v, ["icon", "illustration", "copyright", "levelSymbols"], "newCards");
    if ("icon" in v) {
      if (typeof v.icon === "string" && !SET_ICONS.some(([k]) => k === v.icon)) throw new Refused(`There is no icon "${v.icon}".`);
      d.icon = v.icon === null ? undefined : typeof v.icon === "string" ? v.icon : ownIconKey(has(v.icon, "icon"));
    }
    for (const [from, to] of [["illustration", "creditLeft"], ["copyright", "creditRight"]] as const) if (from in v) d[to] = text(v[from]) ? readText(text(v[from])) : undefined;
    if ("levelSymbols" in v) d.level = typeof v.levelSymbols === "boolean" ? v.levelSymbols : undefined;
    for (const k of Object.keys(d) as (keyof CardDefaults)[]) if (d[k] === undefined) delete d[k];
    change.defaults = Object.keys(d).length ? d : undefined;
  }
  if (patch.rules !== undefined) {
    if (patch.rules !== null && typeof patch.rules !== "string" && !(Array.isArray(patch.rules) && patch.rules.every((l) => typeof l === "string"))) throw new Refused('"rules" is a list of lines, each a text.');
    const symbols = change.symbols ?? set.symbols ?? [], said = tagged({ rules: patch.rules ?? [] }, symbols).rules;
    const rules = renameSymbols(writeRules(readRules(said)), (name) => {
      const id = symbols.find((s) => symbolName(s, symbols) === name || s.id === name)?.id;
      if (!id) throw new Refused(`There is no symbol "${name}" in this set.${symbols.length ? ` There is: ${symbols.map((s) => symbolName(s, symbols)).join(", ")}.` : ""}`);
      return id;
    });
    if (rules.length > RULES_MOST) throw new Refused(`The rules of a set have up to ${RULES_MOST} letters.`);
    change.rules = rules.trim() ? rules : undefined;
  }
  await lib.updateSet(setId, change);
  if (patch.typeColors !== undefined) {
    const out: TypeColor[] = [];
    if (patch.typeColors !== null && !isRaw(patch.typeColors)) throw new Refused('"typeColors" says a color for each type, such as { "Spell": "Moss" }.');
    for (const [type, v] of Object.entries(patch.typeColors ?? {})) {
      const own = typeof v === "string" ? lib.set(setId)!.colors?.find((c) => sameType(c.name, v)) : undefined, look = isRaw(v) ? readColor(v) : undefined, usual = CARD_COLORS.find((c) => c === v);
      if (!type.trim() || (!own && !look && !usual)) throw new Refused(`The color of the type "${type}" is one of ${CARD_COLORS.join(", ")}, the name of one of the set's colors, or a new one with a name and a banner color.`);
      out.push({ type: type.trim(), color: own ? ownColorKey(own.id) : look ? await colorIn(lib, setId, look.name, look.look) : usual! });
    }
    await lib.updateSet(setId, { typeColors: out });
  }
  if (patch.linked !== undefined) await linkAs(lib, setId, patch.linked);
  if (patch.doubleSided !== undefined) await pairAs(lib, setId, patch.doubleSided);
}
