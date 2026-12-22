// Dev-only: real cards from the randomizer's card data (served at /dev/cards.json) and their wiki
// scans (research/ref, listed at /dev/scans.json). Shared by the compare tools and the dashboard.

import { chars, costNodes, elementsFromMarkup, newDoc, noteIds, SET_ICONS, type EditorDoc } from "../editor/model";
import { LANDSCAPE_LAYOUT } from "../render/landscape";
import { cardMarkup } from "../text/markup";
import type { TitleStyle } from "./titles";

export interface CardRecord {
  name: string;
  set: string;
  boxes?: string[];
  types: string[];
  cost: { coin: number | null; debt: number; potion: boolean; extra?: string } | null;
  illustrator?: string;
  text: string;
  text2?: string | null;
  image?: string;
  wikiTitle: string;
}

/** Copyright year printed on most cards of each set's current printing. */
export const SET_YEAR: Record<string, number> = {
  dominion: 2016, intrigue: 2016, seaside: 2022, alchemy: 2021, prosperity: 2022, "cornucopia-guilds": 2023,
  hinterlands: 2022, "dark-ages": 2017, adventures: 2022, empires: 2021, nocturne: 2021,
  renaissance: 2021, menagerie: 2020, allies: 2021, plunder: 2022, "rising-sun": 2024,
};

/** Corner coins of Treasures without a fixed value, as printed (the others have none). */
const CORNERS: Record<string, string> = {
  ...Object.fromEntries(["Amphora", "Bank", "Bauble", "Charm", "Crucible", "Figurine", "Fool's Gold", "Gondola", "Huge Turnip",
    "Investment", "Orb", "Pendant", "Philosopher's Stone", "Rice", "Scepter"].map((n) => [n, "?"])),
  Ducat: "0", "Sunken Treasure": "0", Fortune: "×2",
};

/** Landscape types printed without a cost coin. */
export const NO_COST = new Set(["Landmark", "Way", "Ally", "Trait", "Prophecy", "State", "Artifact", "Boon", "Hex"]);

/** Repairs slips in the card data: wiki bold marks left in (Inn) and a line break in mid-sentence (Advisor). */
export function cleanText(t: string): string {
  return t.replace(/'''([^]*?)'''/g, (_, b: string) => b.split("\n").map((l) => `**${l}**`).join("\n")).replace(/([a-z,])\n(?=[a-z])/g, (m, a: string, i: number) => (/^\n?or /.test(t.slice(i + 2)) ? m : `${a} `));
}

/** Card records by scan file name ("Merchant Ship.jpg"), and the scan file names on disk: second-edition
 *  cards and printings only (tools/wiki/editions.py writes the list). */
export async function loadCardData(): Promise<{ byFile: Map<string, CardRecord>; scans: string[] }> {
  const [cards, scans, printings] = (await Promise.all([
    fetch("/dev/cards.json").then((r) => (r.ok ? r.json() : { cards: [] })).catch(() => ({ cards: [] })),
    fetch("/dev/scans.json").then((r) => (r.ok ? r.json() : [])).catch(() => []),
    fetch("/research/printings.json").then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ])) as [{ cards: CardRecord[] }, string[], Record<string, unknown> | null];
  const byFile = new Map<string, CardRecord>();
  for (const c of cards.cards) {
    const f = c.image ?? `${c.wikiTitle}.jpg`;
    c.text = cleanText(c.text);
    if (c.text2) c.text2 = cleanText(c.text2);
    if (!byFile.has(f)) byFile.set(f, c);
  }
  return { byFile, scans: printings ? scans.filter((f) => f in printings) : scans };
}

/**
 * How the real cards set a list of outcomes that follows a lead-in ("… an…", "… is:"):
 *   "Action card, +1 Action" / "1 or 5: +3 Actions"   flush left, centered as a block (Ironworks, Aristocrat)
 *   "2+, gain an Imp;"                                one centered block, no gaps (Devil's Workshop)
 *   "or +1 Action per …;"                             the same, and no gap after the lead-in (Broker)
 */
export function listMarkup(text: string): string {
  const lines = text.split("\n");
  const at = lines.findIndex((l) => /(:|…|\.\.\.|\ufffd)$/.test(l.trim()));
  if (at < 0) return text;
  let end = at + 1;
  while (end < lines.length && !/^(---|\*\(|\{(cost|potion|vp)[^}]*\}$)/.test(lines[end]!)) end++;
  const items = lines.slice(at + 1, end);
  if (items.length < 3) return text;
  const head = lines.slice(0, at + 1), tail = lines.slice(end);
  // the lead-in gets its own line ("Trash a card from your hand. / If it's an…"), without a gap
  if (at > 0 && items.every((l) => /^\w+ card, /i.test(l))) {
    if (!/^(\*\*|\{)/.test(head[at - 1]!)) head.splice(at - 1, 2, `${head[at - 1]}{br}${head[at]}`);
  } else if (items.every((l) => /^\w+ card, /i.test(l))) head[at] = head[at]!.replace(/\. (?=[^.]*(…|\.\.\.|\ufffd)$)/, ".{br}");
  if (items.every((l) => /^(\w+ card, |\d+ or \d+: )/i.test(l))) return [...head, ...items.map((l) => `> ${l}`), ...tail].join("\n");
  if (items.some((l) => /^or /.test(l))) return [...head.slice(0, -1), [head[at], ...items].join("{br}"), ...tail].join("\n");
  return [...head, items.join("{br}"), ...tail].join("\n");
}

/** A hand-corrected version of a card (research/cards), saved from the editor's ?ref= view. */
export async function savedDoc(name: string): Promise<EditorDoc | null> {
  const r = await fetch(`/dev/card?name=${encodeURIComponent(name)}`);
  if (!r.ok) return null;
  const doc = { ...newDoc(), ...((await r.json()) as EditorDoc) };
  noteIds(doc);
  return doc;
}

export async function saveDoc(name: string, doc: EditorDoc | null): Promise<void> {
  const r = await fetch(`/dev/card?name=${encodeURIComponent(name)}`, { method: "POST", body: doc ? JSON.stringify(doc) : "" });
  if (!r.ok) throw new Error(`Could not save ${name}: HTTP ${r.status}`);
}

/** Scan alignment (tools/extract/register.py): proof position → scan position. */
export type Reg = Record<string, { M?: number[][]; ok?: boolean } | null>;
export const loadReg = (): Promise<Reg> => fetch("/research/out/extract/reg.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({}));

/** The scan drawn onto a proof-size canvas, lined up with our frame. */
export function alignedScan(scan: ImageBitmap, M?: number[][]): HTMLCanvasElement {
  const land = scan.width > scan.height;
  const c = document.createElement("canvas");
  [c.width, c.height] = land ? [2016, 1260] : [1260, 2016];
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.imageSmoothingQuality = "high";
  g.drawImage(scan, 0, 0, c.width, c.height); // the bleed the shift uncovers
  if (M) {
    const [[a, b, e], [d, f, h]] = M as [[number, number, number], [number, number, number]];
    g.setTransform(new DOMMatrix([a, d, b, f, e, h]).inverse());
    g.drawImage(scan, 0, 0, c.width, c.height);
    g.resetTransform();
  }
  return c;
}

/** The scan's art window, used as our card's art. */
export function scanArt(aligned: HTMLCanvasElement): HTMLCanvasElement {
  const win = aligned.width > aligned.height ? LANDSCAPE_LAYOUT.art : { x0: 60, y0: 205, x1: 1197, y1: 1062 };
  const c = document.createElement("canvas");
  c.width = win.x1 - win.x0;
  c.height = win.y1 - win.y0;
  c.getContext("2d")!.drawImage(aligned, -win.x0, -win.y0);
  return c;
}

/** Line breaks, text sizes and spacing read off a card's scan (fit.ts), kept in research/cards/_fits.json. */
export interface SavedFit { text: NonNullable<EditorDoc["text"]>; breaks: number[][]; mt: number[] }
export const loadFits = (): Promise<Record<string, SavedFit>> => fetch("/dev/card?name=_fits").then((r) => (r.ok ? r.json() : {})).catch(() => ({}));

/** Landscape titles that depart from their type's rule (titles.ts), kept in research/cards/_titles.json. */
export const loadTitles = (): Promise<Record<string, TitleStyle>> => fetch("/dev/card?name=_titles").then((r) => (r.ok ? r.json() : {})).catch(() => ({}));

export function applyTitle(doc: EditorDoc, t: TitleStyle | undefined): EditorDoc {
  if (t) doc.titleStyle = { ...t };
  return doc;
}

export function applyFit(doc: EditorDoc, fit: SavedFit | undefined): EditorDoc {
  if (!fit || fit.breaks.length !== doc.elements.length) return doc;
  doc.text = { ...fit.text };
  doc.elements.forEach((el, i) => {
    // a break takes the place of the space before the word
    for (const at of fit.breaks[i]!) {
      const n = el.nodes[at - 1];
      if (n?.t === "c" && n.c === " ") el.nodes[at - 1] = { t: "c", c: "\n" };
    }
    el.mt = fit.mt[i] ?? 0;
  });
  return doc;
}

/** The editor document for a card record. */
/** Cards whose two-color text box is not in their colors' usual style. */
const BOX_STYLE: Record<string, EditorDoc["boxStyle"]> = { Crown: "half", Demesne: "edges" };

export function docFor(rec: CardRecord): EditorDoc {
  const doc = newDoc();
  // (Devil's Workshop alone is printed with a straight one)
  doc.title = chars(rec.name === "Devil's Workshop" ? rec.name : rec.name.replace(/'/g, "’"));
  doc.types = chars(rec.types.join(" - "));
  doc.boxStyle = BOX_STYLE[rec.name] ?? "auto";
  const cost = rec.cost ?? { coin: null, debt: 0, potion: false };
  const noCost = !cost.coin && !cost.debt && !cost.potion && rec.types.some((t) => NO_COST.has(t));
  doc.cost = noCost ? [] : costNodes(cost);
  const coin = doc.cost.find((n) => n.t === "s" && n.s === "coin");
  if (coin?.t === "s" && cost.extra) coin.v += cost.extra; // 8*, 4+
  // "Heirloom: Goat" is printed on its own scroll, not in the text
  const takeHeirloom = (t: string) => t.replace(/\n?\*(Heirloom: [^*]+)\*\s*$/, (_, h: string) => {
    doc.heirloom = chars(h);
    return "";
  });
  const text = takeHeirloom(rec.text);
  doc.elements = elementsFromMarkup(cardMarkup(listMarkup(text), takeHeirloom(rec.text2 ?? "")));
  // Treasures repeat their fixed value in the title's corners
  if (rec.types.includes("Treasure")) {
    const v = /^\{(cost:\d+|potion)\}$/m.exec(rec.text)?.[1] ?? (rec.name in CORNERS ? `cost:${CORNERS[rec.name]}` : undefined);
    if (v) for (const k of ["cornerLeft", "cornerRight"] as const) doc[k] = v === "potion" ? [{ t: "s", s: "potion", v: "" }] : [{ t: "s", s: "coin", v: v.slice(5) }];
  }
  // States carry no set icon
  doc.icon = SET_ICONS.some(([k]) => k === rec.set) && !rec.types.includes("State") ? rec.set : "";
  doc.creditLeft = rec.illustrator ? chars(`Illustration: ${rec.illustrator}`) : [];
  doc.creditRight = chars(`© ${SET_YEAR[rec.set] ?? 2016} Rio Grande Games`);
  return doc;
}
