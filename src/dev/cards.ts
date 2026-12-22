// Dev-only: real cards from the randomizer's card data (served at /dev/cards.json) and their wiki
// scans (research/ref, listed at /dev/scans.json). Shared by the compare tools and the dashboard.

import { newDoc, noteIds, type EditorDoc } from "../editor/model";
import { cleanText, type RealCard } from "../library/realcards";
import { LANDSCAPE_LAYOUT } from "../render/landscape";
import type { TitleStyle } from "./titles";

/** Card records by scan file name ("Merchant Ship.jpg"), and the scan file names on disk: second-edition
 *  cards and printings only (tools/wiki/editions.py writes the list). */
export async function loadCardData(): Promise<{ byFile: Map<string, RealCard>; scans: string[] }> {
  const [cards, scans, printings] = (await Promise.all([
    fetch("/dev/cards.json").then((r) => (r.ok ? r.json() : { cards: [] })).catch(() => ({ cards: [] })),
    fetch("/dev/scans.json").then((r) => (r.ok ? r.json() : [])).catch(() => []),
    fetch("/research/printings.json").then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ])) as [{ cards: (RealCard & { preview?: boolean })[] }, string[], Record<string, unknown> | null];
  const byFile = new Map<string, RealCard & { preview?: boolean }>();
  for (const c of cards.cards) {
    const f = c.image ?? `${c.wikiTitle}.jpg`;
    c.text = cleanText(c.text);
    if (c.text2) c.text2 = cleanText(c.text2);
    if (!byFile.has(f)) byFile.set(f, c);
  }
  return { byFile, scans: printings ? scans.filter((f) => f in printings || byFile.get(f)?.preview) : scans };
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
