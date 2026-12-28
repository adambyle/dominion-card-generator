// Cards from shardofhonor's generator, which this app is a rewrite of. Its Favorites export is a JSON list of
// the addresses of its page, one per card ("?title=Village&description=..."), with every field in them. Pictures
// are only links: fetching them is up to the app (app/oldcards.ts). What a field means follows its main.js;
// docs/card-files.md has the summary.

import { CARD_COLORS, cardTypes, colorOverrides, plain, setArrow, setShape, settleCorners, keepScroll } from "../editor/model";
import { resolveColors, type ColorName } from "../render/colors";
import type { Shape } from "../render/shapes";
import { CARD_LOOKS, LANDSCAPE_LOOKS, LANDSCAPE_TYPES, landscapeType, type LandscapeType } from "../render/landscape";
import { hexOf, rgbOf, type ColorLook } from "../render/recolor";
import type { ArtPlacement } from "../render/tweak";
import { readCardFile, type ReadCard } from "./cardfile";

export interface OldCard {
  name: string;
  /** Without its pictures. */
  read: ReadCard;
  shape: Shape;
  /** Links to the art and the set icon; LOCAL when it was a file on the user's computer. */
  art?: string;
  icon?: string;
  /** How the art was moved (-1 to 1 of the room there was) and enlarged. */
  place: { x: number; y: number; zoom: number };
  /** Its text has the old generator's custom symbol, which there is none of here. */
  customSymbol: boolean;
}

export interface OldCards {
  cards: OldCard[];
  /** Kinds of cards that this app doesn't make. */
  left: { name: string; kind: string }[];
}

export const LOCAL = "[local image]";
const KINDS: Record<string, string> = { 2: "double card" };
/** Its sizes, and the windows that their art fills. */
const SIZES: Record<string, Shape> = { 1: "landscape", 3: "full-art", 4: "pile-marker", 5: "mat" };
const WINDOWS: Record<Shape, [w: number, h: number]> = { portrait: [1150, 835], landscape: [1887, 730], "full-art": [1150, 1898], "pile-marker": [1250, 870], mat: [928, 684] };

/** The cards of a Favorites file; null when it is something else. */
export function readOldCards(text: string): OldCards | null {
  let list: unknown;
  try {
    list = JSON.parse(text.replace(/^\ufeff/, ""));
  } catch {
    return null; // the reader of card files tells what is wrong with it
  }
  if (!Array.isArray(list)) return null;
  const all = list.filter((s) => typeof s === "string").map((s) => new URLSearchParams(s)).filter((q) => q.has("title"));
  if (!all.length) return null;
  const out: OldCards = { cards: [], left: [] };
  for (const q of all) {
    const kind = KINDS[q.get("size") ?? ""];
    if (kind) out.left.push({ name: q.get("title")!.trim() || "Untitled card", kind });
    else out.cards.push(readOldCard(q));
  }
  return out;
}

// --- text ----------------------------------------------------------------------------------------

/** A word that starts with a symbol: a number before it, its sign, the symbol, what is written inside, and the rest. */
const SYMBOL = /^([-+]?\d+)?([-+]?)([@^%#$°&§])([\d?]*[-+*]?)(.*)$/su;
const NAMES: Record<string, string> = { "@": "debt", "^": "potion", "%": "vp", "#": "vp", "$": "coin", "°": "sun", "&": "book" };

const escape = (s: string) => s.replace(/[\\{*]/g, "\\$&");

/** `value`: a cost or corner, where a number before a coin is the coin's. */
function word(w: string, bold: (w: string) => string, value = false): string {
  const m = SYMBOL.exec(w);
  if (!m) return w && bold(w);
  let before = (m[1] ?? "") + m[2]!, inside = m[4]!;
  const sym = NAMES[m[3]!], rest = word(m[5]!, bold, value);
  if (!sym) return `${before}${m[3]}${escape(inside)}${rest}`;
  if (sym === "coin" || sym === "debt") {
    if (value && !inside) [before, inside] = ["", before];
    return `${before}{${sym}${inside && `:${inside.replace(/^[+-]/, "\\$&")}`}}${rest}`;
  }
  before += escape(inside);
  return `${before}${sym === "sun" && before ? " " : ""}{${sym}}${rest}`;
}

const values = (s: string) => s.split(/\s+/).map((w) => word(w, escape, true)).join("");

/** What "+1 ..." made bold, in any case; the user could add words. */
const BONUS = "card|buy|action|coffer|villager|aktion|karte|kauf|käufe|dorfbewohner|münze";
const ALWAYS_ITALIC = /^(?:Study:|Heirloom: |Erbstück: )/;
const ITALIC_PHRASES = /\(This is not in the Supply\.\)|Keep this until Clean-up\./g;

function paragraphs(description: string, boldKeys: string): string[] {
  const own = boldKeys.split(";").map((k) => k.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).filter(Boolean);
  // spaces inside a bonus are held together while the line is taken apart
  const bonus = new RegExp(`(?:([-+]\\d+)[ \\u00a0]+|(\\+))((?:${[BONUS, ...own].join("|")})\\p{L}*)`, "giu");
  const favor = /(?<![\p{L}\d+-])(?:([-+]?\d+)[ \u00a0]+|(\+))?((?:favors?|gefallen)(?!\p{L}))/giu;
  const HELD = "\u0001", BOLD = "\u0002";
  const mark = (_: string, n: string | undefined, plus: string | undefined, what: string) => `${BOLD}${n ? n + HELD : (plus ?? "")}${what}`;
  const show = (w: string): string => {
    if (!w.includes(BOLD)) return escape(w);
    const [, body, end] = /^(.*?)([,;.?!:]?)$/su.exec(w)!;
    return `**${escape(body!.replaceAll(BOLD, "").replaceAll(HELD, " "))}**${end}`;
  };
  const out: string[] = [];
  for (const raw of description.replace(/\r\n?/g, "\n").replace(/[\u0001\u0002]/g, "").split("\n")) {
    const italic = raw.includes("[i]") || ALWAYS_ITALIC.test(raw.trim());
    const line = raw.replaceAll("[i]", "").trim();
    if (!line) continue;
    if (/^-+$/.test(line)) {
      out.push("---");
      continue;
    }
    const text = line.replace(bonus, mark).replace(favor, mark).split(" ").map((w) => word(w, show)).join(" ").replace(/^>/, "\\>");
    out.push(italic ? `*${text}*` : text.replace(ITALIC_PHRASES, "*$&*"));
  }
  return out;
}

// --- colors --------------------------------------------------------------------------------------

/** Its colors in the order of its menu, by which a card refers to them. The numbers multiply (and after the
 *  third: lift) the red, green and blue of a neutral card; they are needed for a landscape's color on a
 *  portrait card, which has none like it here. */
const COLORS: [name: string, factors: number[]][] = [
  ["Action", [1, 1, 1]], ["Treasure", [1.1, 0.95, 0.55]], ["Victory", [0.75, 0.9, 0.65]], ["Reaction", [0.65, 0.8, 1.05]],
  ["Duration", [1.2, 0.8, 0.4]], ["Reserve", [0.9, 0.75, 0.5]], ["Curse", [0.85, 0.6, 1.1]], ["Shelter", [1.05, 0.65, 0.5]],
  ["Ruins", [0.75, 0.6, 0.35]], ["Landmark", [0.45, 1.25, 0.85]], ["Night", [0.3, 0.4, 0.45]], ["Boon", [1.4, 1.35, 0.55]],
  ["Hex", [0.75, 0.6, 2.1]], ["State", [1.1, 1.3, 1.3, 0.6, 0.15, 0]], ["Artifact", [1.15, 1, 0.75, 0.3, 0.15, 0.05]],
  ["Project", [1.15, 0.95, 0.9, 0.4, 0.2, 0.15]], ["Way", [1, 1.15, 1.25, 0.25, 0.3, 0.35]], ["Ally", [1, 0.95, 0.85, 0.35, 0.3, 0.15]],
  ["Trait", [0.95, 0.8, 1.1, 0.3, 0.25, 0.35]], ["Prophecy", [0.6, 1, 1.2, 0.1, 0.2, 0.3]], ["Study", [0.55, 0.52, 0.72]],
];

type Color = ColorName | LandscapeType | { name: string; look: ColorLook };

function lookFrom(f: number[], wide: boolean): ColorLook {
  const neutral = rgbOf((wide ? LANDSCAPE_LOOKS.event : CARD_LOOKS.action).banner);
  return { texture: "action", banner: hexOf(neutral.map((v, i) => 255 * (f[i + 3] ?? 0) + v * (f[i]! - (f[i + 3] ?? 0)))) };
}

/** Color 0 or 1 of a card; null when the second is the same as the first. */
function colorOf(q: URLSearchParams, k: 0 | 1, wide: boolean): Color | null {
  const numbers = (keys: string[]) => keys.map((c) => Number.parseFloat(q.get(`c${k}.${c}`) ?? "")).map((v) => (Number.isFinite(v) ? v : 0));
  const own = q.has(`c${k}.0.0`) ? numbers(["0.0", "0.1", "0.2", "1.0", "1.1", "1.2"]) : q.has(`c${k}.0`) ? numbers(["0", "1", "2"]) : null;
  if (own) {
    const look = lookFrom(own, wide);
    return { name: `Custom ${look.banner}`, look };
  }
  const i = (Number.parseInt(q.get(`color${k}`) ?? "", 10) || 0) - k;
  if (i < 0) return null;
  const [name, factors] = COLORS[i] ?? COLORS[0]!, key = name.toLowerCase();
  if (wide && key === "action") return "event";
  return CARD_COLORS.find((c) => c === key) ?? (wide ? LANDSCAPE_TYPES.find((t) => t === key)! : { name, look: lookFrom(factors, false) });
}

/** Colors that are what the types give are left automatic. */
function setColors(q: URLSearchParams, { doc, colors }: ReadCard, wide: boolean): void {
  const first = colorOf(q, 0, wide)!, second = wide ? null : colorOf(q, 1, wide), types = cardTypes(doc);
  const put = (slot: "color1" | "color2", c: Color) => {
    if (typeof c === "object") colors.push({ slot, ...c });
    else if (slot === "color1") doc.color1 = c;
    else doc.color2 = c as ColorName;
  };
  if (wide) {
    if (first !== (landscapeType(types) ?? doc.plate ?? "event")) put("color1", first);
    return;
  }
  // its second color is the one on top
  put("color1", second ?? first);
  if (second) put("color2", first);
  else doc.color2 = "none";
  const auto = resolveColors(types), now = colorOverrides(doc, types);
  if (!colors.length && now && auto.banner1 === now.banner1 && auto.banner2 === now.banner2 && auto.night === now.night) doc.color1 = doc.color2 = "auto";
}

// --- the card ------------------------------------------------------------------------------------

function readOldCard(q: URLSearchParams): OldCard {
  const get = (k: string) => (q.get(k) ?? "").trim(), on = (k: string) => q.get(k) === "true";
  const shape = SIZES[get("size")] ?? "portrait", wide = shape === "landscape", tall = shape === "portrait" || shape === "full-art", scroll = get("type2"), text = paragraphs(q.get("description") ?? "", get("boldkeys"));
  const corners = !tall ? "" : values(get("preview"));
  // only portrait cards have a scroll here: its text stays readable
  if (shape !== "portrait" && scroll) text.push(`*${escape(scroll)}*`);
  const read = readCardFile(JSON.stringify({
    format: "dominion-card", v: 1, title: escape(get("title")), types: escape(get("type")), cost: values(get("price")), text,
    ...(corners ? { corners } : {}), scroll: shape === "portrait" ? escape(scroll) : "", illustration: escape(get("credit")), copyright: escape(get("creator")),
  }), () => undefined);
  const { doc } = read;
  setShape(doc, shape);
  // its text stood in the middle
  if (shape === "full-art" && doc.elements.length) doc.textAt = "middle";
  if (wide && !landscapeType(cardTypes(doc))) {
    const color = colorOf(q, 0, true), plate = on("trait") ? "trait" : LANDSCAPE_TYPES.find((t) => t === color);
    if (plate && plate !== "event") doc.plate = plate;
  }
  if (tall) settleCorners(doc);
  if (shape === "portrait") {
    keepScroll(doc, scroll ? (on("study") ? "study" : "heirloom") : null);
    if (on("traveller")) setArrow(doc, true);
  }
  if (tall || wide) setColors(q, read, wide);
  else if (shape === "pile-marker") {
    const c = colorOf(q, 0, false)!;
    if (typeof c === "object") read.colors.push({ slot: "color1", ...c });
    else doc.color1 = c;
  }
  const link = (k: string) => get(k) || undefined, number = (k: string, or: number) => (Number.isFinite(Number.parseFloat(get(k))) ? Number.parseFloat(get(k)) : or);
  return {
    name: plain(doc.title).trim() || "Untitled card", read, shape, art: link("picture"), icon: link("expansion"),
    place: { x: number("picture-x", 0), y: number("picture-y", 0), zoom: number("picture-zoom", 1) },
    customSymbol: [get("description"), get("price"), get("preview")].some((s) => s.split(/\s+/).some((w) => /^(?:[-+]?\d+)?[-+]?§/.test(w))),
  };
}

/** Where the art was: the point of the picture in the middle of the window. */
export function oldPlace(pic: { width: number; height: number }, { place, shape }: Pick<OldCard, "place" | "shape">): Required<ArtPlacement> {
  const [w, h] = WINDOWS[shape], zoom = Math.max(1, place.zoom);
  const k = Math.max(w / pic.width, h / pic.height) * zoom;
  const at = (move: number, window: number, size: number) => +(0.5 - (move * (1 - window / size)) / 2).toFixed(5);
  return { zoom, x: at(place.x, w, pic.width * k), y: at(place.y, h, pic.height * k) };
}
