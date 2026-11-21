// Dev-only tools (never shipped): load a real card into the editor and compare our render with its
// scan. Used from the browser console:
//
//   await __dcg.ref("Fortune")              load the card (text, cost, types, credits, the scan's art)
//                                           and wipe-compare with the scan; ?ref=Fortune does the same
//   __dcg.mode("blend" | "difference" | "wipe" | "off", amount)
//   await __dcg.compare(["Moat", "Peddler"])   text-band differences (see measure.ts)
//   await __dcg.sheet(["Alms", "Cheap"], "name", 0.4)   ours beside the scan → research/out/renders
//
// Needs research/ref (scans) and the randomizer's cards.json (vite.config.ts serves both in dev).

import type { Editor } from "../editor/editor";
import { chars, costNodes, elementsFromMarkup, newDoc, toCardDoc, type EditorDoc } from "../editor/model";
import { renderCard, type Resources } from "../render/card";
import { CARD_H, CARD_W } from "../render/frame";
import type { RenderInfo } from "../render/info";
import { LANDSCAPE_H, LANDSCAPE_LAYOUT, LANDSCAPE_W, landscapeType, renderLandscape, type LandscapeResources } from "../render/landscape";
import { loadBitmap } from "../assets/browser";
import { cardMarkup } from "../text/markup";
import { compareText, formatComparison } from "./measure";

interface CardRecord {
  name: string;
  set: string;
  types: string[];
  cost: { coin: number | null; debt: number; potion: boolean } | null;
  illustrator?: string;
  text: string;
  text2?: string | null;
  image?: string;
  wikiTitle: string;
}

/** Copyright year printed on most cards of each set's current printing. */
const SET_YEAR: Record<string, number> = {
  dominion: 2016, intrigue: 2016, seaside: 2022, alchemy: 2010, prosperity: 2022, cornucopia: 2022,
  hinterlands: 2022, "dark-ages": 2012, guilds: 2022, adventures: 2015, empires: 2016, nocturne: 2017,
  renaissance: 2018, menagerie: 2020, allies: 2022, plunder: 2022, "rising-sun": 2023,
};

/** Landscape types printed without a cost coin. */
const NO_COST = new Set(["Landmark", "Way", "Ally", "Trait", "Prophecy", "State", "Artifact", "Boon", "Hex"]);

type Art = ImageBitmap | HTMLCanvasElement;
type Mode = "off" | "blend" | "difference" | "wipe";

export interface DevApp {
  editor: Editor;
  res: Resources;
  landRes: LandscapeResources;
  canvas: HTMLCanvasElement;
  getArt(): Art | undefined;
  setArt(a: Art | undefined): void;
  setAfterRender(f: ((ctx: CanvasRenderingContext2D, info: RenderInfo) => void) | null): void;
  render(): Promise<void>;
}

export async function installDevTools(app: DevApp): Promise<void> {
  const [cards, scans] = (await Promise.all([
    fetch("/dev/cards.json").then((r) => (r.ok ? r.json() : { cards: [] })).catch(() => ({ cards: [] })),
    fetch("/dev/scans.json").then((r) => (r.ok ? r.json() : [])).catch(() => []),
  ])) as [{ cards: CardRecord[] }, string[]];
  const byFile = new Map<string, CardRecord>();
  for (const c of cards.cards) {
    const f = c.image ?? `${c.wikiTitle}.jpg`;
    if (!byFile.has(f)) byFile.set(f, c);
  }

  let scan: ImageBitmap | undefined;
  let mode: Mode = "wipe";
  let amount = 0.5;

  const overlay = (ctx: CanvasRenderingContext2D) => {
    if (!scan || mode === "off") return;
    const W = ctx.canvas.width, H = ctx.canvas.height;
    if ((scan.width > scan.height) !== (W > H)) return;
    const sx = scan.width / W;
    ctx.save();
    if (mode === "blend") {
      ctx.globalAlpha = amount;
      ctx.drawImage(scan, 0, 0, W, H);
    } else if (mode === "difference") {
      ctx.globalCompositeOperation = "difference";
      ctx.drawImage(scan, 0, 0, W, H);
    } else {
      const x = Math.round(W * amount);
      ctx.drawImage(scan, x * sx, 0, (W - x) * sx, scan.height, x, 0, W - x, H);
      ctx.fillStyle = "#f0f";
      ctx.fillRect(x - 1, 0, 2, H);
    }
    ctx.restore();
  };

  /** The editor document for a card record. */
  const docFor = (rec: CardRecord): EditorDoc => {
    const doc = newDoc();
    doc.title = chars(rec.name);
    doc.types = chars(rec.types.join(" - "));
    const cost = rec.cost ?? { coin: null, debt: 0, potion: false };
    const noCost = !cost.coin && !cost.debt && !cost.potion && rec.types.some((t) => NO_COST.has(t));
    doc.cost = noCost ? [] : costNodes(cost);
    doc.elements = elementsFromMarkup(cardMarkup(rec.text, rec.text2));
    doc.creditLeft = rec.illustrator ? chars(`Illustration: ${rec.illustrator}`) : [];
    doc.creditRight = chars(`© ${SET_YEAR[rec.set] ?? 2016} Rio Grande Games`);
    return doc;
  };

  /** Loads a scan and its card; the scan's own art window becomes the art. */
  const load = async (name: string) => {
    const file = name.endsWith(".jpg") ? name : `${name}.jpg`;
    scan = await loadBitmap(`/research/ref/${encodeURIComponent(file)}`);
    const rec = byFile.get(file);
    if (rec) app.editor.load(docFor(rec));
    const land = scan.width > scan.height;
    const W = land ? LANDSCAPE_W : CARD_W;
    const win = land ? LANDSCAPE_LAYOUT.art : { x0: 60, y0: 205, x1: 1197, y1: 1062 };
    const k = scan.width / W;
    const c = document.createElement("canvas");
    c.width = win.x1 - win.x0;
    c.height = win.y1 - win.y0;
    c.getContext("2d")!.drawImage(scan, win.x0 * k, win.y0 * k, c.width * k, c.height * k, 0, 0, c.width, c.height);
    app.setArt(c);
    return rec;
  };

  const ref = async (name: string | null, m: Mode = mode, a = amount) => {
    if (!name) {
      scan = undefined;
      app.setAfterRender(null);
      await app.render();
      return;
    }
    mode = m;
    amount = a;
    await load(name);
    app.setAfterRender(overlay);
    await app.render();
  };

  const setMode = async (m: Mode, a = amount) => {
    mode = m;
    amount = a;
    await app.render();
  };

  /** Loads each reference scan in turn and reports text-band differences. */
  const compare = async (names: string[], patch: Record<string, unknown> = {}, raw = false) => {
    const out: string[] = [];
    const results: Record<string, Awaited<ReturnType<typeof compareText>>> = {};
    for (const n of names) {
      await load(n);
      const r = await compareText({ ...toCardDoc(app.editor.doc), ...patch }, app.res, scan!);
      results[n] = r;
      out.push(formatComparison(n, r));
    }
    return raw ? results : out.join("\n");
  };

  /** Renders the current card into a fresh canvas (no overlay). */
  const renderNow = async () => {
    const doc = toCardDoc(app.editor.doc);
    const lt = landscapeType(doc.types);
    const c = document.createElement("canvas");
    [c.width, c.height] = lt ? [LANDSCAPE_W, LANDSCAPE_H] : [CARD_W, CARD_H];
    const g = c.getContext("2d")!;
    if (lt) await renderLandscape(g, doc, app.landRes, app.getArt());
    else await renderCard(g, doc, app.res, app.getArt());
    return c;
  };

  /** Saves a canvas to research/out/renders/<name>.png through the dev server. */
  const save = async (c: HTMLCanvasElement, name: string) => {
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r));
    await fetch(`/dev/save?name=${encodeURIComponent(name)}`, { method: "POST", body: blob });
  };

  /** Ours beside the scan, for each card; saved as one review sheet. */
  const sheet = async (names: string[], name = "sheet", scale = 0.5) => {
    const pairs: [HTMLCanvasElement, ImageBitmap][] = [];
    for (const n of names) {
      await load(n);
      pairs.push([await renderNow(), scan!]);
    }
    const w = Math.max(...pairs.map(([c]) => c.width)) * scale;
    const out = document.createElement("canvas");
    out.width = w * 2 + 10;
    out.height = pairs.reduce((t, [c]) => t + c.height * scale + 10, 0);
    const g = out.getContext("2d")!;
    g.fillStyle = "#333";
    g.fillRect(0, 0, out.width, out.height);
    let y = 0;
    for (const [c, s] of pairs) {
      const h = c.height * scale;
      g.drawImage(c, 0, y, c.width * scale, h);
      g.drawImage(s, w + 10, y, c.width * scale, h);
      y += h + 10;
    }
    await save(out, name);
    return `${names.length} cards → research/out/renders/${name}.png`;
  };

  Object.assign(window, {
    __dcg: {
      ...app, scans, ref, mode: setMode, compare, renderNow, save, sheet, getScan: () => scan,
      doc: () => app.editor.doc,
    },
  });

  const q = new URLSearchParams(location.search).get("ref");
  if (q) await ref(q);
}
