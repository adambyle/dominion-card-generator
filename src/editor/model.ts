// The editor's card document. Every editable part holds a list of content nodes: characters (with
// optional bold / italic overrides) and symbols (coin, debt, potion, VP, Sun, Book). Coins and debt carry
// their number inside them; a VP's number is the digits typed right before it.
//
// The document converts to the renderers' CardDoc: text-box elements become layout blocks, value
// fields become rows of pieces. Content indices travel along (src) so the editor can map the
// rendered glyphs back to caret positions.

import type { CardDoc, ScrollKind } from "../render/card";
import { TEXT_PLACES, type FormatDoc, type TextPlace } from "../render/formats";
import { isShape, SHAPES, sideOf, type Cut, type Shape, type Side } from "../render/shapes";
import { resolveColors, type CardColors, type ColorKey, type ColorName, type TypeColors } from "../render/colors";
import { bannerInk, isOwnColor, type ColorLook, type Ink, type Looks } from "../render/recolor";
import type { ValuePiece } from "../render/cost";
import type { SymbolSizes } from "../text/paint";
import type { Rect } from "../render/info";
import { CARD_LOOKS, LANDSCAPE_LAYOUT, LANDSCAPE_LOOKS, LANDSCAPE_TYPES, landscapeType, type LandscapeDoc, type LandscapeType } from "../render/landscape";
import { englishType, FOREIGN_BOLD } from "./languages";
import type { ArtPlacement, FieldPart, PartLayout, Tweak } from "../render/tweak";
import { isOwnSym, isVanilla, numbered, parseMarkup, type BigPart, type Block, type OwnSym, type Run, type Sym } from "../text/markup";

export type CharNode = { t: "c"; c: string; b?: boolean; i?: boolean };
/** `dx`, `dy`: moved by hand within a cost or corner value (ValuePiece). */
export type SymNode = { t: "s"; s: Sym; v: string; b?: boolean; i?: boolean; auto?: boolean; dx?: number; dy?: number };
export type Node = CharNode | SymNode;

/** What a set decides about how its cards look. */
export interface SetStyle {
  /** The set's own colors by their key. */
  looks: Looks;
  /** Colors that types bring. */
  types?: TypeColors;
  symbols?: SymbolSizes;
}
const PLAIN: SetStyle = { looks: {} };

export type ElementKind = "para" | "value" | "rule";

export interface TextElement {
  id: number;
  kind: ElementKind;
  nodes: Node[];
  /** Extra space above / below (proof px). */
  mt: number;
  mb: number;
  /** Set by "To small text": the element stays a paragraph even if it is only symbols. */
  small?: boolean;
  /** Size compared to the automatic one (1 = the same); a dividing line's length. */
  k?: number;
  /** "left": the lines share a left edge and the block is centered (choice lists). */
  align?: "left";
  /** Its lettering, by hand; absent = by the colors of the card (black on full art and mats). */
  ink?: Ink;
}

export { isShape, SHAPES, TEXT_PLACES, type Shape, type Side, type TextPlace };
export type BoxStyleChoice = "auto" | "half" | "edges";
/** A color forced by hand; an own color the set no longer has counts as "auto". */
export type ColorChoice = "auto" | ColorKey | LandscapeType;

/** The picture that is a card's own back, if it has one. */
export const backPicture = ({ back }: Pick<EditorDoc, "back">): string | undefined => (isBackWord(back) ? undefined : back);
/** Backs that aren't a picture: see `EditorDoc.back`. */
export const isBackWord = (v: unknown): v is "dominion" | "self" | "set" => v === "dominion" || v === "self" || v === "set";

export interface EditorDoc {
  v: 1;
  title: Node[];
  types: Node[];
  cost: Node[];
  cornerLeft: Node[];
  cornerRight: Node[];
  creditLeft: Node[];
  creditRight: Node[];
  /** Text on the Heirloom scroll or the Study banner. */
  heirloom: Node[];
  /** Which scroll the card has, by hand (true = the Heirloom's, from older documents); absent = by the types and
   *  the text (see autoScroll). */
  scroll?: boolean | "study";
  /** The Traveller arrow under the text, by hand; absent = by the types. */
  arrow?: boolean;
  /** Set icon ("" = none): a key of SET_ICONS, or "own:" and the id of a picture in the library. */
  icon: string;
  /** Real cards: the set whose printed sizes to follow. */
  printing?: string;
  elements: TextElement[];
  /** Card art, by its id in the library, and how it sits in its window. */
  art?: { id: string } & ArtPlacement;
  /** How many of it a game has; absent = by the types and the set (sheet.ts). */
  copies?: number;
  /** What is on the back: the id of a picture in the library, "dominion" for the usual back, "self" for this card
   *  again, or "set" for the set's back on a Shadow card. Absent = a Shadow card's own back (`isShadow`), the set's
   *  back, or else the usual one. */
  back?: string;
  /** The back of a Shadow card: how the card's art sits there, and the text on the banner. Absent = automatic. */
  shadowBack?: ArtPlacement & { text?: string };
  /** By hand; absent = portrait or landscape by the types. What a shape doesn't show (a marker's text) stays in the document. */
  shape?: Shape;
  /** The frame of a landscape card whose types have none. */
  plate?: LandscapeType;
  /** Sizes and places set by hand, for each shape. */
  layout?: Partial<Record<Shape, PartLayout>>;
  /** False: several symbols of a cost or corner value stand as printed, a debt a little higher. Absent = level (`isLevel`). */
  level?: boolean;
  /** The corners stay empty although the text has a value (see cornerNodes). */
  noCorners?: boolean;
  /** The two corners are changed one by one; otherwise equal ones stay equal. */
  cornersApart?: boolean;
  /** Rules and hints about the card, which aren't on it: see rules.ts. */
  rules?: Node[];
  /** Wording suggestions the user doesn't want for this card. */
  ignore?: string[];
  /** Text sizes (px) and body line pitch (em); whatever is absent is automatic. A body size also
   *  stops the text from shrinking to fit. */
  text?: { body?: number; lead?: number; pitch?: number };
  /** Landscape title lettering (a real card's); absent = the type's usual. */
  titleStyle?: { size: number; stretch: number; x: number; cy: number };
  boxStyle: BoxStyleChoice;
  color1: ColorChoice;
  /** Portrait cards only. "none" forces a single-color card. */
  color2: "auto" | "none" | ColorKey;
  /** Night's black text box (portrait cards), by hand; absent = by the types and colors. */
  night?: boolean;
  /** Night's box in a color instead of black (on landscapes, their box); "night" = dark. Absent = as the types and colors have it. */
  boxColor?: ColorKey | LandscapeType;
  /** Lettering of the title and types, and of the whole text, by hand: only older cards say so, as paragraphs (`TextElement.ink`) and colors have it now. */
  titleInk?: Ink;
  textInk?: Ink;
  /** Full art: a shadow behind the rules text, and where the text stands; absent = none, and by the types. */
  textShadow?: boolean;
  textAt?: TextPlace;
  /** It is the Randomizer of the split pile that it is linked with (library/randomizer.ts), and has that back. */
  randomizer?: true;
  /** Mats: the outline in a player's color, "#rrggbb"; absent = none. */
  outline?: string;
}

export type FieldId = "title" | "types" | "cost" | "cornerLeft" | "cornerRight" | "creditLeft" | "creditRight" | "heirloom";

/** Colors the frame assets support, for the type-color overrides. */
export const CARD_COLORS: ColorName[] = ["action", "treasure", "victory", "reaction", "duration", "reserve", "night", "ruins", "shelter", "curse"];

/** Set icons (assets/icons). */
export const SET_ICONS: [key: string, name: string][] = [
  ["dominion", "Dominion"], ["intrigue", "Intrigue"], ["seaside", "Seaside"], ["alchemy", "Alchemy"], ["prosperity", "Prosperity"],
  ["cornucopia-guilds", "Cornucopia & Guilds"], ["cornucopia", "Cornucopia"], ["guilds", "Guilds"], ["hinterlands", "Hinterlands"],
  ["dark-ages", "Dark Ages"], ["adventures", "Adventures"], ["empires", "Empires"], ["nocturne", "Nocturne"], ["renaissance", "Renaissance"],
  ["menagerie", "Menagerie"], ["allies", "Allies"], ["plunder", "Plunder"], ["rising-sun", "Rising Sun"], ["arcana", "Arcana"], ["promo", "Promo"],
];

export const TYPE_SEP = " - ";

/** An id for a paragraph that nobody else makes: two people may add one to the same card at once. */
export const newId = (): number => Math.floor(Math.random() * 2 ** 48);

export function chars(text: string): CharNode[] {
  return [...text].map((c) => ({ t: "c", c }));
}

export function plain(nodes: readonly Node[]): string {
  return nodes.map((n) => (n.t === "c" ? n.c : "")).join("");
}

export function newElement(kind: ElementKind = "para", nodes: Node[] = []): TextElement {
  return { id: newId(), kind, nodes, mt: 0, mb: 0 };
}

/** A paragraph or line beside another one, lettered like it. */
export const newBeside = (el: TextElement | undefined, kind: ElementKind = "para", nodes: Node[] = []): TextElement => ({ ...newElement(kind, nodes), ...(el?.ink ? { ink: el.ink } : {}) });

export function newDoc(): EditorDoc {
  return {
    v: 1,
    title: [],
    types: [],
    cost: [],
    cornerLeft: [],
    cornerRight: [],
    creditLeft: [],
    creditRight: [],
    heirloom: [],
    icon: "",
    elements: [],
    boxStyle: "auto",
    color1: "auto",
    color2: "auto",
  };
}

export function typesOf(doc: EditorDoc): string[] {
  return plain(doc.types).split(TYPE_SEP).map((t) => t.trim()).filter(Boolean);
}

/** What a scroll says before the name. */
export const SCROLL_START: Record<ScrollKind, string> = { heirloom: "Heirloom: ", study: "Study: " };
const scrollByTypes = (doc: EditorDoc): ScrollKind | null => (cardTypes(doc).includes("Learning") ? "study" : null);
/** Learning cards name their Study on a purple banner; other text belongs on the Heirloom's scroll. */
function autoScroll(doc: EditorDoc): ScrollKind | null {
  const text = plain(doc.heirloom).trim();
  if (/^study\b/i.test(text) || (scrollByTypes(doc) && !/^heirloom\b/i.test(text))) return "study";
  return text ? "heirloom" : null;
}
/** The scroll at the bottom of a portrait card's text box. */
export function scrollOf(doc: EditorDoc): ScrollKind | null {
  if (doc.scroll === undefined) return autoScroll(doc);
  return doc.scroll === true ? "heirloom" : doc.scroll || null;
}
export const hasScroll = (doc: EditorDoc): boolean => scrollOf(doc) !== null;
/** Shows a scroll or none, keeping its text for when it comes back. What the types would give leaves no trace;
 *  what only the text would give is written down, since the text can change. */
export function setScrollKind(doc: EditorDoc, kind: ScrollKind | null): void {
  const text = plain(doc.heirloom).trim();
  if (kind) {
    const was = /^(heirloom|study):?\s*/i.exec(text);
    if (!text || (was && !new RegExp(`^${kind}\\b`, "i").test(text))) {
      const name = chars(SCROLL_START[kind] + text.slice(was?.[0].length ?? 0));
      doc.heirloom.splice(0, doc.heirloom.length, ...name);
    }
  }
  delete doc.scroll;
  if (scrollByTypes(doc) !== kind) holdScroll(doc, kind);
  else keepScroll(doc, kind);
}
const holdScroll = (doc: EditorDoc, kind: ScrollKind | null): void => {
  doc.scroll = kind === "heirloom" ? true : (kind ?? false);
};
/** After an edit of the scroll's text: the scroll stays the kind it was, whatever the text says now. */
export function keepScroll(doc: EditorDoc, was: ScrollKind | null): void {
  if (scrollOf(doc) !== was) holdScroll(doc, was);
}

const autoArrow = (doc: EditorDoc): boolean => cardTypes(doc).includes("Traveller");
/** Whether a portrait card has the Traveller arrow. */
export const hasArrow = (doc: EditorDoc): boolean => doc.arrow ?? autoArrow(doc);
/** What the types would give leaves no trace. */
export function setArrow(doc: EditorDoc, on: boolean): void {
  if (on === autoArrow(doc)) delete doc.arrow;
  else doc.arrow = on;
}

const autoShape = (doc: EditorDoc): Shape => (landscapeType(cardTypes(doc)) ? "landscape" : "portrait");
export const shapeOf = (doc: EditorDoc): Shape => doc.shape ?? autoShape(doc);
/** Which way it lies. */
export const lies = (doc: EditorDoc): Side => sideOf(shapeOf(doc));
/** What a card is cut to: everything that is printed or shown at one size goes together. */
export const cutOf = (doc: EditorDoc): Cut => (shapeOf(doc) === "mat" ? "mat" : lies(doc));
export const isWide = (doc: EditorDoc): boolean => lies(doc) === "landscape";
/** Pile markers and mats have no types, cost, icon or credits, and are no cards of a pile. */
export const isPlain = (doc: EditorDoc): boolean => shapeOf(doc) === "pile-marker" || shapeOf(doc) === "mat";
/** Pile markers have a title and art only. */
export const hasText = (doc: EditorDoc): boolean => shapeOf(doc) !== "pile-marker";
/** The types as the card names them ("action" → "Action"). */
export const shownTypes = (doc: EditorDoc): string[] => typesOf(doc).map((t) => t[0]!.toUpperCase() + t.slice(1));
/** Types as the renderers know them, in English whatever the card's language ("Aktion" → "Action"). */
export const cardTypes = (doc: EditorDoc): string[] => shownTypes(doc).map(englishType);

/** Shadow cards have a back with their own art, so that they are found in a deck. */
export const isShadow = (doc: EditorDoc): boolean => shapeOf(doc) === "portrait" && cardTypes(doc).includes("Shadow");
/** The text on that back, by the language of the type. */
export const shadowText = (doc: EditorDoc): string => doc.shadowBack?.text ?? (typesOf(doc).some((t) => /^ombre$/i.test(t))
  ? "Lorsque vous mélangez cette carte, placez-la en dessous de votre deck." : "When shuffling this, put it on the bottom of your deck.");
/** How the art sits there: the same point of it in the middle as on the front. */
export const shadowPlace = ({ art, shadowBack: s }: EditorDoc): Required<ArtPlacement> => ({ zoom: s?.zoom ?? 1, x: s?.x ?? art?.x ?? 0.5, y: s?.y ?? art?.y ?? 0.5 });
/** Changes that back; undefined makes a value automatic again. */
export function setShadowBack(doc: EditorDoc, change: NonNullable<EditorDoc["shadowBack"]>): void {
  const next = Object.fromEntries(Object.entries({ ...doc.shadowBack, ...change }).filter(([, v]) => v !== undefined && v !== ""));
  if (Object.keys(next).length) doc.shadowBack = next;
  else delete doc.shadowBack;
}

/** The outlines that players' mats have (the first six of the real ones). */
export const PLAYER_COLORS: [name: string, color: string][] = [
  ["Red", "#e0492f"], ["Orange", "#fa7d0c"], ["Yellow", "#f2cf1f"], ["Green", "#1dab47"], ["Blue", "#35b2d6"], ["Black", "#17161a"], ["Purple", "#7b4a9e"], ["White", "#f2efe8"],
];

export function setShape(doc: EditorDoc, shape: Shape): void {
  if (shape === autoShape(doc)) delete doc.shape;
  else doc.shape = shape;
}

const OWN = "own:";
export const ownIconKey = (id: string): string => OWN + id;
/** The library picture behind a set icon of the user's own. */
export const ownIconId = (key: string): string | undefined => (key.startsWith(OWN) ? key.slice(OWN.length) : undefined);

// --- sizes and places set by hand ------------------------------------------------------------

export const layoutFor = (doc: EditorDoc): PartLayout => doc.layout?.[shapeOf(doc)] ?? {};
export const tweakOf = (doc: EditorDoc, id: FieldPart): Tweak => layoutFor(doc).parts?.[id] ?? {};

function putLayout(doc: EditorDoc, l: PartLayout): void {
  const all = { ...doc.layout };
  const shape = shapeOf(doc);
  if (l.box || l.parts) all[shape] = l;
  else delete all[shape];
  if (Object.keys(all).length) doc.layout = all;
  else delete doc.layout;
}

/** Changes a part's own numbers; undefined (or no move) makes one automatic again. */
export function setTweak(doc: EditorDoc, id: FieldPart, change: Tweak): void {
  const { box, parts } = layoutFor(doc);
  const t: Tweak = { ...tweakOf(doc, id), ...change };
  for (const k of Object.keys(t) as (keyof Tweak)[]) if (!t[k]) delete t[k];
  const next = { ...parts, [id]: t };
  if (!Object.keys(t).length) delete next[id];
  putLayout(doc, { ...(Object.keys(next).length ? { parts: next } : {}), ...(box ? { box } : {}) });
}

export type ValueFieldId = "cost" | "cornerLeft" | "cornerRight";
export const isValueField = (id: string): id is ValueFieldId => id === "cost" || id === "cornerLeft" || id === "cornerRight";

// --- Treasure values in the corners -----------------------------------------------------------

export type CornerId = "cornerLeft" | "cornerRight";
export const isCorner = (id: string): id is CornerId => id === "cornerLeft" || id === "cornerRight";
const cloneNodes = (nodes: readonly Node[]): Node[] => nodes.map((n) => ({ ...n }));
const sameNodes = (a: readonly Node[], b: readonly Node[]): boolean => {
  const key = (l: readonly Node[]) => JSON.stringify(l.map((n) => (n.t === "s" ? [n.s, n.v, n.dx ?? 0, n.dy ?? 0] : n.c)));
  return key(a) === key(b);
};

/** The value a Treasure's text gives its corners: the coins and Potions of its first large value that has any. */
export function inferredCorner(doc: EditorDoc): Node[] {
  if (!cardTypes(doc).includes("Treasure")) return [];
  for (const el of doc.elements) {
    if (el.kind !== "value") continue;
    const out = (bigParts(el.nodes) ?? []).flatMap((p): Node[] => ((p.sym === "coin" && p.value) || p.sym === "potion" ? [{ t: "s", s: p.sym, v: p.sym === "coin" ? p.value : p.inside ?? "" }] : []));
    if (out.length) return out;
  }
  return [];
}

/** Whether the corners follow the text: nothing was put in them by hand, nor were they emptied. */
export const autoCorners = (doc: EditorDoc): boolean => !doc.noCorners && !doc.cornerLeft.length && !doc.cornerRight.length;
/** What a corner shows. */
export const cornerNodes = (doc: EditorDoc, id: CornerId): Node[] => (autoCorners(doc) ? inferredCorner(doc) : doc[id]);

/** Writes automatic values into the corners, to be edited there. */
export function fillCorners(doc: EditorDoc): void {
  if (!autoCorners(doc)) return;
  const nodes = inferredCorner(doc);
  doc.cornerLeft.push(...cloneNodes(nodes));
  doc.cornerRight.push(...cloneNodes(nodes));
}

/** After editing: corners that say what the text says follow it again; emptied ones stay empty. */
export function settleCorners(doc: EditorDoc): void {
  const auto = inferredCorner(doc), { cornerLeft: l, cornerRight: r } = doc;
  delete doc.noCorners;
  if (!l.length && !r.length) {
    if (auto.length) doc.noCorners = true;
  } else if (!doc.cornersApart && sameNodes(l, auto) && sameNodes(r, auto)) {
    l.length = 0;
    r.length = 0;
  }
}

export const cornersMatch = (doc: EditorDoc): boolean => !doc.cornersApart && sameNodes(doc.cornerLeft, doc.cornerRight);
/** Gives the other corner what this one has. */
export function mirrorCorner(doc: EditorDoc, from: CornerId): void {
  const to = doc[from === "cornerLeft" ? "cornerRight" : "cornerLeft"];
  to.splice(0, to.length, ...cloneNodes(doc[from]));
}

/** Whether a corner multiplies (Fortune's ×2). */
export const isTimes = (nodes: readonly Node[]): boolean => nodes.some((n) => n.t === "s" && n.s === "coin" && n.v.startsWith("×"));
/** Puts × before a corner's number, or takes it away; both corners when they are the same. */
export function setTimes(doc: EditorDoc, id: CornerId, on: boolean): void {
  fillCorners(doc);
  const both = cornersMatch(doc), nodes = doc[id];
  const coin = nodes.find((n): n is SymNode => n.t === "s" && n.s === "coin");
  if (!coin) {
    if (on) nodes.unshift({ t: "s", s: "coin", v: "×2" });
  } else if (on !== coin.v.startsWith("×")) coin.v = on ? `×${/^\d+$/.test(coin.v) ? coin.v : "2"}` : coin.v.slice(1);
  delete doc.noCorners;
  if (both) mirrorCorner(doc, id);
}

/** Moves one symbol of a value row to (dx, dy) from its place in the row; 0 leaves no trace. */
export function setPieceMove(doc: EditorDoc, id: ValueFieldId, src: number, move: { dx?: number; dy?: number }): void {
  const n = doc[id][src];
  if (n?.t !== "s") return;
  for (const k of ["dx", "dy"] as const) {
    const v = move[k];
    if (v === undefined) continue;
    n[k] = +Math.min(2000, Math.max(-2000, v)).toFixed(1);
    if (!n[k]) delete n[k];
  }
}

/** Sets the area of the rules text; the automatic one clears it. */
export function setTextBox(doc: EditorDoc, box: Rect, auto: Rect): void {
  const { parts } = layoutFor(doc);
  const same = (["x0", "y0", "x1", "y1"] as const).every((k) => Math.abs(box[k] - auto[k]) < 0.5);
  putLayout(doc, { ...(parts ? { parts } : {}), ...(same ? {} : { box }) });
}

/** Changes how the art sits; the usual placement leaves no trace. */
export function setArtPlace(doc: EditorDoc, p: ArtPlacement): void {
  if (!doc.art) return;
  const { id, ...was } = doc.art;
  const { zoom = 1, x = 0.5, y = 0.5 } = { ...was, ...p };
  doc.art = { id, ...(zoom > 1 ? { zoom } : {}), ...(Math.abs(x - 0.5) > 1e-4 ? { x } : {}), ...(Math.abs(y - 0.5) > 1e-4 ? { y } : {}) };
}

/** True when an element has nothing visible (it is removed when it loses focus). */
export function isEmpty(el: TextElement): boolean {
  return el.kind !== "rule" && el.nodes.every((n) => n.t === "c" && /\s/.test(n.c));
}

// --- auto bold -----------------------------------------------------------------------------

/** Placeholder characters for symbols, so keyword patterns can be regular expressions. */
const PH: Record<Exclude<Sym, OwnSym>, string> = { coin: "\uE000", debt: "\uE001", potion: "\uE002", vp: "\uE003", sun: "\uE004", book: "\uE005" };
const PH_OWN = "\uE006";

function flat(nodes: readonly Node[]): string {
  return nodes.map((n) => (n.t === "c" ? n.c : isOwnSym(n.s) ? PH_OWN : PH[n.s])).join("");
}

const KEYWORDS = [
  // +1 Card, +2 Actions, +1 Buy, +1 Coffers, +1 Villager, +1 Favor (any number); Governor's +1 (+3) Cards; but
  // Adventures' "+1 Card token" is plain
  /\+\d+ (?:\(\+\d+\) )?(?:Cards?|Actions?|Buys?|Coffers?|Villagers?|Favors?)(?![\p{L}])(?! tokens?(?![\p{L}]))/gu,
  // +Actions (Snowy Village), +Cards (Way of the Chameleon)
  /\+(?:Cards|Actions|Buys|Coffers|Villagers|Favors)(?![\p{L}])/gu,
  // Allies: a Favor, 5 Favors
  /(?<![\p{L}\d])(?:\d+ )?Favors?(?![\p{L}])/gu,
  // a plus before any symbol: +$2, +debt, + Sun, +potion
  /\+ ?[\uE000-\uE004\uE006]/gu,
  // +1 VP, +1 Sun, +1 and a symbol of one's own
  /\+\d+ ?[\uE003\uE004\uE006]/gu,
  /(?<![\p{L}])(?:Setup|Overpay):/gu,
  ...FOREIGN_BOLD,
];

/** Which nodes are bold by default (Dominion's +X keywords, Favors, "Setup:" and "Overpay:"). */
export function autoBold(nodes: readonly Node[]): boolean[] {
  const s = flat(nodes);
  const out = new Array<boolean>(nodes.length).fill(false);
  for (const re of KEYWORDS) {
    re.lastIndex = 0;
    for (let m = re.exec(s); m; m = re.exec(s)) for (let k = m.index; k < m.index + m[0].length; k++) out[k] = true;
  }
  return out;
}

export function boldAt(nodes: readonly Node[], auto: readonly boolean[], i: number): boolean {
  return nodes[i]!.b ?? auto[i]!;
}

// --- conversion to layout runs -------------------------------------------------------------

const isDigit = (c: string) => /^[0-9?]$/.test(c);
const isSign = (c: string) => c === "+" || c === "-" || c === "−";
/** A folded sign or number must start a word. */
const wordStart = (nodes: readonly Node[], i: number) => {
  const p = nodes[i - 1];
  return !p || (p.t === "c" && /[\s(“"]/.test(p.c));
};

/** The number inside a symbol that is printed without one. */
const inside = (n: SymNode) => (n.v && ["vp", "potion", "sun", "book"].includes(n.s) ? { inside: n.v } : {});

/** Signs before coins / debt and numbers before VP shields are drawn as part of the symbol. */
function folds(nodes: readonly Node[]): Map<number, { signSrc?: number; valueSrc?: number; value: string; sign: string }> {
  const out = new Map<number, { signSrc?: number; valueSrc?: number; value: string; sign: string }>();
  nodes.forEach((n, i) => {
    if (n.t !== "s") return;
    if (n.s === "coin" || n.s === "debt" || isOwnSym(n.s)) {
      const p = nodes[i - 1];
      if (p && p.t === "c" && isSign(p.c) && wordStart(nodes, i - 1)) out.set(i, { signSrc: i - 1, value: n.v, sign: p.c === "+" ? "+" : "-" });
    } else if (n.s === "vp") {
      // "1VP" or "1 VP": the number (and a single space) belong to the shield
      const gap = nodes[i - 1]?.t === "c" && (nodes[i - 1] as CharNode).c === " " ? 1 : 0;
      let j = i - gap;
      while (j > 0 && nodes[j - 1]!.t === "c" && isDigit((nodes[j - 1] as CharNode).c)) j--;
      if (j === i - gap) return;
      let signSrc: number | undefined;
      const p = nodes[j - 1];
      if (p && p.t === "c" && isSign(p.c) && wordStart(nodes, j - 1)) signSrc = j - 1;
      else if (!wordStart(nodes, j)) return;
      out.set(i, { signSrc, valueSrc: j, value: plain(nodes.slice(j, i - gap)), sign: signSrc === undefined ? "" : (nodes[signSrc] as CharNode).c === "+" ? "+" : "-" });
    }
  });
  return out;
}

export function toRuns(nodes: readonly Node[]): Run[] {
  const auto = autoBold(nodes);
  const fold = folds(nodes);
  const consumed = new Set<number>();
  for (const [i, f] of fold) {
    if (f.signSrc !== undefined) consumed.add(f.signSrc);
    if (f.valueSrc !== undefined) for (let k = f.valueSrc; k < i; k++) consumed.add(k);
  }
  const runs: Run[] = [];
  nodes.forEach((n, i) => {
    if (consumed.has(i)) return;
    const bold = boldAt(nodes, auto, i);
    const italic = !!n.i;
    if (n.t === "s") {
      const f = fold.get(i);
      runs.push({
        kind: "sym", sym: n.s, sign: f?.sign ?? "", value: n.s === "vp" ? (f?.value ?? "") : n.v, ...inside(n), bold, italic,
        src: i, signSrc: f?.signSrc, valueSrc: f?.valueSrc,
      });
      return;
    }
    if (n.c === "\n") {
      runs.push({ kind: "break", src: i });
      return;
    }
    const prev = runs[runs.length - 1];
    if (prev && prev.kind === "text" && prev.bold === bold && prev.italic === italic && prev.src! + prev.text.length === i) prev.text += n.c;
    else runs.push({ kind: "text", text: n.c, bold, italic, src: i });
  });
  return runs;
}

/** Big value pieces when the content is only symbols and numbers, with at least one symbol: $2, 2 VP, 3 potion
 *  (spaces allowed). */
export function bigParts(nodes: readonly Node[]): BigPart[] | null {
  const fold = folds(nodes);
  const parts: BigPart[] = [];
  const used = new Set<number>();
  for (const [i, f] of fold) {
    // "+$2" is a vanilla line, not a big value; "-2 VP" is one (Miserable)
    if (f.signSrc !== undefined) {
      if (f.sign !== "-" || nodes[i]!.t !== "s" || (nodes[i] as { s: Sym }).s !== "vp") return null;
      used.add(f.signSrc);
    }
    if (f.valueSrc !== undefined) for (let k = f.valueSrc; k < i; k++) used.add(k);
  }
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]!;
    if (used.has(i)) continue;
    if (n.t === "c") {
      if (n.c === " ") continue;
      if (!isDigit(n.c)) return null;
      // a number in front of another symbol, or by itself
      const last = parts[parts.length - 1], before = nodes[i - 1];
      if (last?.sym === "num" && before?.t === "c" && isDigit(before.c)) last.value += n.c;
      else parts.push({ sym: "num", value: n.c, src: i });
      continue;
    }
    if (n.s === "vp") {
      const f = fold.get(i);
      parts.push(f ? { sym: "vp", value: (f.sign === "-" ? "-" : "") + f.value, src: i, valueSrc: f.signSrc ?? f.valueSrc, ...inside(n) } : { sym: "vp", value: "", src: i, ...inside(n) });
      continue;
    }
    parts.push({ sym: n.s, value: n.v, src: i, ...inside(n) });
  }
  return parts.some((p) => p.sym !== "num") ? parts : null;
}

/** Symbols and numbers alone are shown large, unless the user made them text; with words they are a paragraph. */
export function settleKind(el: TextElement): void {
  if (el.kind === "rule") return;
  const big = !!bigParts(el.nodes);
  if (el.kind === "value" ? !big : big && !el.small) el.kind = big ? "value" : "para";
}

export function toBlock(el: TextElement): Block {
  const m = { mt: el.mt, mb: el.mb, ...(el.k ? { k: el.k } : {}) };
  if (el.kind === "rule") return { kind: "divider", ...m };
  if (el.kind === "value") {
    const parts = bigParts(el.nodes);
    if (parts) return { kind: "big", parts, ...m };
  }
  const runs = toRuns(el.nodes);
  if (el.align === "left") return { kind: "para", runs, vanilla: false, align: "left", ...m };
  return { kind: "para", runs, vanilla: runs.some((r) => r.kind !== "break") && isVanilla(runs), ...m };
}

/** A value field (cost, corners) as a row of pieces. Stray digits count as a coin. */
export function valuePieces(nodes: readonly Node[]): ValuePiece[] {
  const fold = folds(nodes);
  const out: ValuePiece[] = [];
  let digits = "";
  let digitsSrc = 0;
  const flush = () => {
    if (digits) out.push({ sym: "coin", value: digits, src: digitsSrc });
    digits = "";
  };
  const used = new Set<number>();
  for (const [i, f] of fold) if (f.valueSrc !== undefined) for (let k = f.valueSrc; k < i; k++) used.add(k);
  nodes.forEach((n, i) => {
    if (used.has(i)) return;
    if (n.t === "c") {
      if (isDigit(n.c)) {
        if (!digits) digitsSrc = i;
        digits += n.c;
      }
      return;
    }
    flush();
    if (n.s === "sun" || n.s === "book") return;
    if (n.s === "vp") {
      const f = fold.get(i);
      out.push({ sym: "vp", value: f?.value ?? "", src: i, valueSrc: f?.valueSrc, ...inside(n) });
    } else out.push({ sym: n.s, value: n.s === "potion" ? "" : n.v, src: i, ...inside(n), ...(n.dx ? { dx: n.dx } : {}), ...(n.dy ? { dy: n.dy } : {}) });
  });
  flush();
  return out;
}

/** Every node of a card, wherever it is, also in the rules about it. */
export const nodesOf = (doc: EditorDoc): Node[] =>
  [doc.title, doc.types, doc.cost, doc.cornerLeft, doc.cornerRight, doc.creditLeft, doc.creditRight, doc.heirloom, ...doc.elements.map((e) => e.nodes), doc.rules ?? []].flat();

/** The user's own symbols on a card. */
export const ownSymbolsOf = (doc: EditorDoc): OwnSym[] => [...new Set(nodesOf(doc).flatMap((n) => (n.t === "s" && isOwnSym(n.s) ? [n.s] : [])))];

/** The types of a card a set can give colors to: as written, and in English where they are known. */
export const colorTypes = (doc: EditorDoc): string[] => [...new Set([...cardTypes(doc), ...shownTypes(doc)])];

/** The colors a card shows, whoever chose them. */
export function colorsShown(doc: EditorDoc, style: SetStyle): string[] {
  const shape = shapeOf(doc);
  if (shape === "portrait" || shape === "full-art") {
    const c = colorsOf(doc, cardTypes(doc), style);
    const box = shape === "portrait" && doc.boxColor && doc.boxColor !== "night" && boxColorOf(doc, style) ? doc.boxColor : null;
    return [...new Set<string | null>(shape === "portrait" ? [c.banner1, c.banner2, c.box1, c.box2, box] : [c.banner1, c.banner2])].filter((k) => k !== null);
  }
  if (shape === "mat") return [];
  if (shape === "pile-marker") return isOwnColor(doc.color1) && style.looks[doc.color1] ? [doc.color1] : [];
  const look = colorTint(doc, style), own = Object.keys(style.looks).find((k) => style.looks[k] === look);
  return [...new Set([own, doc.boxColor])].filter((k) => k !== undefined && isOwnColor(k) && !!style.looks[k]) as string[];
}

/** The keys of the user's own colors on a card. */
export const ownColorsOf = (doc: EditorDoc): string[] => [...new Set([doc.color1, doc.color2, doc.boxColor ?? "auto"])].filter(isOwnColor);

/** The color of a pile marker's frame, if one was chosen: its types, which it doesn't show, have no say. */
export function markerColor(doc: EditorDoc, looks: Looks): string | undefined {
  const c = doc.color1;
  if (c === "auto") return undefined;
  return (isOwnColor(c) ? looks[c] : isLandscapeColor(c) ? LANDSCAPE_LOOKS[c] : CARD_LOOKS[c])?.banner;
}

/** The color behind the text that a card has by hand, and the lettering on it; undefined = none, or one that the set no longer has. */
export function boxColorOf({ boxColor: c }: EditorDoc, { looks }: SetStyle): { color: string; ink: Ink } | undefined {
  if (!c) return undefined;
  if (c === "night") return NIGHT_BOX;
  const look = isOwnColor(c) ? looks[c] : isLandscapeColor(c) ? LANDSCAPE_LOOKS[c] : CARD_LOOKS[c];
  return look && { color: look.banner, ink: look.textInk ?? bannerInk({ ...look, ink: undefined }) };
}
const NIGHT_BOX = { color: "#3c3c3c", ink: "white" } as const;

/** What colors a landscape card: a type, or a look; undefined = as its frame is. */
export function tintOf(doc: EditorDoc, style: SetStyle = PLAIN): LandscapeType | ColorLook | undefined {
  const tint = colorTint(doc, style), box = boxColorOf(doc, style);
  if (!box) return tint;
  const look = typeof tint === "object" ? tint : LANDSCAPE_LOOKS[tint ?? landscapeType(cardTypes(doc)) ?? doc.plate ?? "event"];
  return { ...look, wide: box.color, textInk: box.ink };
}
function colorTint(doc: EditorDoc, { looks, types }: SetStyle = PLAIN): LandscapeType | ColorLook | undefined {
  let c = doc.color1;
  // a color the set no longer has counts as automatic
  if (c === "auto" || (isOwnColor(c) && !looks[c])) c = colorTypes(doc).map((t) => types?.[t.toLowerCase()]).find((k) => k !== undefined) ?? "auto";
  if (c === "auto") return undefined;
  if (isOwnColor(c)) return looks[c];
  return isLandscapeColor(c) ? c : CARD_LOOKS[c];
}
const isLandscapeColor = (c: string): c is LandscapeType => (LANDSCAPE_TYPES as readonly string[]).includes(c);

/** The colors a portrait card shows. */
export const colorsOf = (doc: EditorDoc, types: string[], style: SetStyle): CardColors => ({ ...resolveColors(types, style.types), ...colorOverrides(doc, types, style) });

/** What was set by hand, applied to the colors the types give; undefined = nothing was. Night never shares the
 *  banners: beside another color it only makes the text box black, as on real cards. */
export function colorOverrides(doc: EditorDoc, types: string[], { looks, types: own }: SetStyle = PLAIN): CardColors | undefined {
  let { color1, color2 } = doc;
  if (isOwnColor(color1) && !looks[color1]) color1 = "auto";
  if (isOwnColor(color2) && !looks[color2]) color2 = "auto";
  if (isLandscapeColor(color1)) color1 = "auto"; // set while the card was a landscape
  const box = boxColorOf(doc, { looks });
  if (color1 === "auto" && color2 === "auto" && doc.night === undefined && !box) return undefined;
  const c = resolveColors(types, own);
  if (color1 !== "auto") c.banner1 = c.box1 = color1;
  if (color2 !== "auto") c.banner2 = c.box2 = color2 === "none" ? null : color2;
  const beside = (a: ColorKey, b: ColorKey | null): [ColorKey, ColorKey | null] => (b === "night" ? [a, null] : a === "night" && b ? [b, null] : [a, b]);
  [c.banner1, c.banner2] = beside(c.banner1, c.banner2);
  [c.box1, c.box2] = beside(c.box1, c.box2);
  c.night = doc.night ?? (c.night || color1 === "night" || color2 === "night" || !!box);
  if (box && box !== NIGHT_BOX) {
    c.night = true;
    c.box = box;
  }
  if (!c.night && c.box1 === "night") c.box1 = "action";
  return c;
}

/** The renderers' input (portrait and landscape share it). */
/** Several symbols of a value stand level, unless the user wants them as printed or a real printing is copied. */
export const isLevel = (doc: Pick<EditorDoc, "level" | "printing">): boolean => doc.level ?? !doc.printing;

export function toCardDoc(doc: EditorDoc, style: SetStyle = PLAIN): CardDoc & LandscapeDoc & FormatDoc {
  const types = cardTypes(doc);
  return {
    title: plain(doc.title),
    types,
    typeLine: plain(doc.types),
    cost: {},
    // costs and Treasure corners never show VP (older saved cards may still hold one)
    costRow: valuePieces(doc.cost).filter((p) => p.sym !== "vp"),
    corners: {
      left: valuePieces(cornerNodes(doc, "cornerLeft")).filter((p) => p.sym !== "vp"),
      right: valuePieces(cornerNodes(doc, "cornerRight")).filter((p) => p.sym !== "vp"),
    },
    level: isLevel(doc),
    blocks: doc.elements.map((e) => ({ ...toBlock(e), ...(e.ink ?? doc.textInk ? { ink: e.ink ?? doc.textInk } : {}) })),
    creditLeft: plain(doc.creditLeft),
    credit: plain(doc.creditRight),
    heirloom: hasScroll(doc) ? plain(doc.heirloom) : undefined,
    scroll: scrollOf(doc) ?? undefined,
    arrow: doc.arrow,
    icon: doc.icon || undefined,
    printing: doc.printing,
    textStyle: doc.text && {
      ...(doc.text.body ? { fixed: true, bodySize: doc.text.body, vanillaSize: doc.text.body * 1.025 } : {}),
      ...(doc.text.lead ? { vanillaSize: doc.text.lead } : {}),
      ...(doc.text.pitch ? { bodyPitch: doc.text.pitch } : {}),
    },
    art: doc.art && { zoom: doc.art.zoom, x: doc.art.x, y: doc.art.y },
    layout: doc.layout?.[shapeOf(doc)],
    frame: landscapeType(types) ? undefined : doc.plate,
    tint: tintOf(doc, style),
    landscape: doc.titleStyle && { title: { ...LANDSCAPE_LAYOUT.title, maxWidth: 870, ...doc.titleStyle } },
    colors: colorOverrides(doc, types, style) ?? (style.types ? resolveColors(types, style.types) : undefined),
    looks: style.looks,
    symbolSizes: style.symbols,
    titleInk: doc.titleInk,
    textInk: doc.textInk,
    shape: shapeOf(doc),
    textShadow: doc.textShadow,
    textAt: doc.textAt,
    marker: markerColor(doc, style.looks),
    outline: doc.outline,
    boxStyle: doc.boxStyle === "half" ? "fill" : doc.boxStyle === "edges" ? "edge" : undefined,
  };
}

// --- markup → elements (dev tools: load a real card into the editor) ----------------------

export function elementsFromMarkup(text: string): TextElement[] {
  const out: TextElement[] = [];
  for (const b of parseMarkup(text)) {
    if (b.kind === "divider") out.push(newElement("rule"));
    else if (b.kind === "big") {
      const nodes: Node[] = [];
      b.parts.forEach((p, k) => {
        if (k) nodes.push({ t: "c", c: " " });
        if (p.sym === "vp") nodes.push(...chars(p.value), { t: "s", s: "vp", v: "" });
        else if (p.sym === "num") nodes.push(...chars(p.value));
        else nodes.push({ t: "s", s: p.sym, v: p.value });
      });
      out.push(newElement("value", nodes));
    } else {
      const nodes: Node[] = [];
      for (const r of b.runs) {
        if (r.kind === "break") nodes.push({ t: "c", c: "\n" });
        else if (r.kind === "text") for (const c of r.text) nodes.push({ t: "c", c, b: r.bold, i: r.italic || undefined });
        else {
          const sign = r.sign === "-" ? "−" : r.sign;
          if (r.sym === "vp") nodes.push(...chars(sign + r.value), { t: "s", s: "vp", v: "" });
          else if (r.sym === "sun" && sign) nodes.push(...chars(`${sign}${r.value || "1"} `), { t: "s", s: "sun", v: "" });
          else nodes.push(...chars(sign), { t: "s", s: r.sym, v: numbered.has(r.sym) ? r.value : "" });
        }
      }
      // keep only the bold flags that differ from the automatic ones
      const auto = autoBold(nodes);
      nodes.forEach((n, i) => {
        if (n.t === "c") n.b = n.b === auto[i] ? undefined : n.b;
      });
      const el = newElement("para", nodes);
      if (b.align) el.align = b.align;
      out.push(el);
    }
  }
  return out;
}

/** Value-field nodes from a cost record (dev tools). */
export function costNodes(cost: { coin: number | null; debt: number; potion: boolean } | null): Node[] {
  if (!cost) return [];
  const out: Node[] = [];
  if (cost.coin !== null && !(cost.coin === 0 && (cost.debt || cost.potion))) out.push({ t: "s", s: "coin", v: String(cost.coin) });
  if (cost.debt) out.push({ t: "s", s: "debt", v: String(cost.debt) });
  if (cost.potion) out.push({ t: "s", s: "potion", v: "" });
  return out;
}
