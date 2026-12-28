// Reads a card document that came from outside (a set file, old storage): keeps what is well formed
// and drops the rest, so a damaged or hand-edited file can't break the editor.

import { CARD_COLORS, isShape, newDoc, newId, setShadowBack, SHAPES, TEXT_PLACES, type TextPlace, type EditorDoc, type Node, type TextElement } from "../editor/model";
import type { CardDefaults, Counts, OwnSymbol, SetRecord, TypeColor } from "./library";
import type { Rect } from "../render/info";
import { LANDSCAPE_TYPES } from "../render/landscape";
import type { FieldPart, PartLayout, Tweak } from "../render/tweak";
import type { ColorKey } from "../render/colors";
import { isHex, type ColorLook, type OwnColor } from "../render/recolor";
import { isOwnSym, type Sym } from "../text/markup";
import { RULES_MOST } from "./ruletext";

type Raw = Record<string, unknown>;
const OWN_ID = /^[\w-]{1,64}$/;
const SYMS: Sym[] = ["coin", "debt", "potion", "vp", "sun", "book"];
const isRaw = (v: unknown): v is Raw => !!v && typeof v === "object" && !Array.isArray(v);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const oneOf = <T>(v: unknown, list: readonly T[], or: T): T => (list.includes(v as T) ? (v as T) : or);

function nodes(v: unknown): Node[] {
  if (!Array.isArray(v)) return [];
  const out: Node[] = [];
  for (const n of v) {
    if (!isRaw(n)) continue;
    const style = { ...(typeof n.b === "boolean" ? { b: n.b } : {}), ...(typeof n.i === "boolean" ? { i: n.i } : {}) };
    if (n.t === "c" && typeof n.c === "string") for (const c of n.c) out.push({ t: "c", c, ...style });
    else if (n.t === "s" && (SYMS.includes(n.s as Sym) || (typeof n.s === "string" && isOwnSym(n.s) && OWN_ID.test(n.s.slice(4))))) {
      out.push({ t: "s", s: n.s as Sym, v: typeof n.v === "string" ? n.v : "", ...style, ...(n.auto === true ? { auto: true } : {}), ...present({ dx: between(n.dx, -2000, 2000), dy: between(n.dy, -2000, 2000) }) });
    }
  }
  return out;
}

function element(v: unknown): TextElement | null {
  if (!isRaw(v)) return null;
  return {
    id: num(v.id) ?? newId(),
    kind: oneOf(v.kind, ["para", "value", "rule"] as const, "para"),
    nodes: nodes(v.nodes),
    mt: num(v.mt) ?? 0,
    mb: num(v.mb) ?? 0,
    ...present({ k: between(v.k, 0.2, 4) }),
    ...(v.small === true ? { small: true } : {}),
    ...(v.align === "left" ? { align: "left" as const } : {}),
    ...(v.ink === "black" || v.ink === "white" ? { ink: v.ink } : {}),
  };
}

const between = (v: unknown, min: number, max: number): number | undefined => {
  const n = num(v);
  return n === undefined ? undefined : Math.min(max, Math.max(min, n));
};
/** Keeps the values that are there. */
const present = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

const PARTS: FieldPart[] = ["title", "types", "cost", "cornerLeft", "cornerRight", "creditLeft", "creditRight", "heirloom", "icon"];

function partLayout(v: unknown): PartLayout | undefined {
  if (!isRaw(v)) return undefined;
  const parts: PartLayout["parts"] = {};
  for (const id of PARTS) {
    const t = isRaw(v.parts) ? v.parts[id] : undefined;
    if (!isRaw(t)) continue;
    const own: Tweak = present({ size: between(t.size, 5, 1500), dx: between(t.dx, -2000, 2000), dy: between(t.dy, -2000, 2000), w: between(t.w, 20, 2000) });
    if (Object.keys(own).length) parts[id] = own;
  }
  let box: Rect | undefined;
  if (isRaw(v.box)) {
    const [x0, y0, x1, y1] = [v.box.x0, v.box.y0, v.box.x1, v.box.y1].map((n) => between(n, -2000, 4000));
    if (x0 !== undefined && y0 !== undefined && x1 !== undefined && y1 !== undefined && x1 - x0 >= 50 && y1 - y0 >= 50) box = { x0, y0, x1, y1 };
  }
  if (!box && !Object.keys(parts).length) return undefined;
  return { ...(Object.keys(parts).length ? { parts } : {}), ...(box ? { box } : {}) };
}

export function cleanDefaults(v: unknown): CardDefaults | undefined {
  if (!isRaw(v)) return undefined;
  const text = (x: unknown) => (nodes(x).length ? nodes(x) : undefined);
  const d: CardDefaults = present({ icon: typeof v.icon === "string" && v.icon ? v.icon : undefined, creditLeft: text(v.creditLeft), creditRight: text(v.creditRight), level: typeof v.level === "boolean" ? v.level : undefined });
  return Object.keys(d).length ? d : undefined;
}

/** A set's own colors; those without a usable banner color are dropped. */
export function cleanColors(v: unknown): OwnColor[] {
  const out: OwnColor[] = [];
  for (const c of Array.isArray(v) ? v : []) {
    if (!isRaw(c) || typeof c.id !== "string" || !OWN_ID.test(c.id) || !isRaw(c.look) || !isHex(c.look.banner) || out.some((o) => o.id === c.id)) continue;
    const l = c.look;
    const hex = (x: unknown) => (isHex(x) ? x : undefined);
    const ink = (x: unknown) => (x === "black" || x === "white" ? x : undefined);
    const look: ColorLook = present({
      texture: oneOf(l.texture, CARD_COLORS, "action"), banner: l.banner as string, grain: between(l.grain, 0, 2.5), edge: hex(l.edge), center: hex(l.center),
      spread: between(l.spread, 0.2, 4), metal: hex(l.metal), wide: hex(l.wide), ink: ink(l.ink), textInk: ink(l.textInk),
    });
    out.push({ id: c.id, name: typeof c.name === "string" && c.name.trim() ? c.name : "Own color", look });
  }
  return out;
}

const colorKey = (v: unknown): ColorKey | undefined =>
  (typeof v === "string" && v.startsWith("own:") && OWN_ID.test(v.slice(4)) ? (v as ColorKey) : CARD_COLORS.find((c) => c === v));

const name = (v: unknown, or: string) => (typeof v === "string" && v.trim() ? v.trim() : or);

/** The colors of types; the first of each type counts. */
export function cleanTypeColors(v: unknown): TypeColor[] {
  const out: TypeColor[] = [];
  for (const t of Array.isArray(v) ? v : []) {
    const type = isRaw(t) ? name(t.type, "") : "", color = isRaw(t) ? colorKey(t.color) : undefined;
    if (type && color && !out.some((o) => o.type.toLowerCase() === type.toLowerCase())) out.push({ type, color });
  }
  return out;
}

export const SYMBOL_SIZE = { min: 0.3, max: 2.5 };
/** A set's own symbols, without looking whether their pictures are there. */
export function cleanSymbols(v: unknown): OwnSymbol[] {
  const out: OwnSymbol[] = [];
  for (const s of Array.isArray(v) ? v : []) {
    if (!isRaw(s) || typeof s.id !== "string" || !OWN_ID.test(s.id) || out.some((o) => o.id === s.id)) continue;
    out.push({ id: s.id, name: name(s.name, "Symbol"), ...(s.number === true ? { number: true } : {}), ...present({ size: between(s.size, SYMBOL_SIZE.min, SYMBOL_SIZE.max) }) });
  }
  return out;
}

export const MAX_COPIES = 99;
const copies = (v: unknown): number | undefined => {
  const n = between(v, 0, MAX_COPIES);
  return n === undefined ? undefined : Math.round(n);
};
export function cleanCounts(v: unknown): Counts | undefined {
  if (!isRaw(v)) return undefined;
  const types = Object.entries(isRaw(v.types) ? v.types : {}).flatMap(([t, n]) => (t.trim() && copies(n) !== undefined ? [[t.trim(), copies(n)!] as const] : []));
  const c: Counts = present({ standard: copies(v.standard), victory: copies(v.victory), landscape: copies(v.landscape), types: types.length ? Object.fromEntries(types) : undefined });
  return Object.keys(c).length ? c : undefined;
}

/** What a set holds besides its name and cards. */
export const SET_PARTS = ["icons", "colors", "typeColors", "symbols", "counts", "backs", "defaults", "rules"] as const;
export type SetParts = Pick<SetRecord, (typeof SET_PARTS)[number]>;

/** `has`: whether a picture is there. */
export function cleanSetParts(v: Raw, has: (picture: string) => boolean): SetParts {
  const icons = (Array.isArray(v.icons) ? v.icons : []).filter((i) => isRaw(i) && typeof i.id === "string" && has(i.id)).map((i: Raw) => ({ id: i.id as string, name: typeof i.name === "string" && i.name ? i.name : "Your icon" }));
  const colors = cleanColors(v.colors), typeColors = cleanTypeColors(v.typeColors), symbols = cleanSymbols(v.symbols).filter((s) => has(s.id));
  const from = isRaw(v.backs) ? v.backs : {}, back = (x: unknown) => (typeof x === "string" && has(x) ? x : undefined);
  const backs = present({ portrait: back(from.portrait), landscape: back(from.landscape) });
  const some = <T>(list: T[]) => (list.length ? list : undefined);
  return present({ icons: some(icons), colors: some(colors), typeColors: some(typeColors), symbols: some(symbols), counts: cleanCounts(v.counts), backs: Object.keys(backs).length ? backs : undefined, defaults: cleanDefaults(v.defaults), rules: typeof v.rules === "string" && v.rules.trim() ? v.rules.slice(0, RULES_MOST) : undefined });
}

export function cleanDoc(v: unknown): EditorDoc | null {
  if (!isRaw(v) || v.v !== 1) return null;
  const doc = newDoc();
  for (const k of ["title", "types", "cost", "cornerLeft", "cornerRight", "creditLeft", "creditRight", "heirloom"] as const) doc[k] = nodes(v[k]);
  if (typeof v.icon === "string") doc.icon = v.icon;
  if (typeof v.printing === "string") doc.printing = v.printing;
  if (typeof v.scroll === "boolean" || v.scroll === "study") doc.scroll = v.scroll;
  if (typeof v.arrow === "boolean") doc.arrow = v.arrow;
  if (v.noCorners === true) doc.noCorners = true;
  if (v.cornersApart === true) doc.cornersApart = true;
  if (typeof v.level === "boolean") doc.level = v.level;
  const seen = new Set<number>();
  for (const e of Array.isArray(v.elements) ? v.elements : []) {
    const el = element(e);
    if (!el) continue;
    if (seen.has(el.id)) el.id = Math.max(...seen) + 1;
    seen.add(el.id);
    doc.elements.push(el);
  }
  if (isRaw(v.text)) {
    const body = num(v.text.body), lead = num(v.text.lead), pitch = num(v.text.pitch);
    if (body ?? lead ?? pitch) doc.text = { ...(body ? { body } : {}), ...(lead ? { lead } : {}), ...(pitch ? { pitch } : {}) };
  }
  if (isRaw(v.titleStyle)) {
    const [size, stretch, x, cy] = [v.titleStyle.size, v.titleStyle.stretch, v.titleStyle.x, v.titleStyle.cy].map(num);
    if (size && stretch && x !== undefined && cy !== undefined) doc.titleStyle = { size, stretch, x, cy };
  }
  if (isRaw(v.art) && typeof v.art.id === "string") {
    doc.art = present({ id: v.art.id, zoom: between(v.art.zoom, 1, 20), x: between(v.art.x, 0, 1), y: between(v.art.y, 0, 1) });
  }
  Object.assign(doc, present({ copies: copies(v.copies) }));
  if (typeof v.back === "string" && OWN_ID.test(v.back)) doc.back = v.back;
  if (isRaw(v.shadowBack)) {
    const { text, zoom, x, y } = v.shadowBack;
    setShadowBack(doc, present({ text: typeof text === "string" ? text.trim().slice(0, 200) : undefined, zoom: between(zoom, 1, 20), x: between(x, 0, 1), y: between(y, 0, 1) }));
  }
  if (isShape(v.shape)) doc.shape = v.shape;
  const plate = LANDSCAPE_TYPES.find((t) => t === v.plate);
  if (plate) doc.plate = plate;
  if (isRaw(v.layout)) {
    const from = v.layout, all = present(Object.fromEntries(SHAPES.map((s) => [s, partLayout(from[s])])));
    if (Object.keys(all).length) doc.layout = all;
  }
  const ignore = (Array.isArray(v.ignore) ? v.ignore : []).filter((k) => typeof k === "string");
  if (ignore.length) doc.ignore = ignore;
  const rules = nodes(v.rules);
  if (rules.length) doc.rules = rules;
  if (typeof v.night === "boolean") doc.night = v.night;
  for (const k of ["titleInk", "textInk"] as const) if (v[k] === "black" || v[k] === "white") doc[k] = v[k];
  if (v.randomizer === true) doc.randomizer = true;
  if (v.textShadow === true) doc.textShadow = true;
  if (TEXT_PLACES.some((p) => p === v.textAt)) doc.textAt = v.textAt as TextPlace;
  if (isHex(v.outline)) doc.outline = v.outline.toLowerCase();
  doc.boxStyle = oneOf(v.boxStyle, ["auto", "half", "edges"] as const, "auto");
  doc.color1 = colorKey(v.color1) ?? LANDSCAPE_TYPES.find((t) => t === v.color1) ?? "auto";
  const box = colorKey(v.boxColor) ?? LANDSCAPE_TYPES.find((t) => t === v.boxColor);
  if (box) doc.boxColor = box;
  doc.color2 = v.color2 === "none" ? "none" : colorKey(v.color2) ?? "auto";
  return doc;
}
