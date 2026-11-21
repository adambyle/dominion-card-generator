import { loadBitmap, loadFonts, loadFrameAssets } from "./assets/browser";
import { renderCard, type CardDoc, type Resources } from "./render/card";
import { CARD_H, CARD_W, FrameCompositor } from "./render/frame";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>("card");
const ctx = canvas.getContext("2d")!;
const status = $<HTMLParagraphElement>("status");

interface CardRecord {
  name: string;
  set: string;
  types: string[];
  cost: { coin: number; debt: number; potion: boolean };
  illustrator?: string;
  image?: string;
  wikiTitle: string;
}

/** Copyright year printed on most cards of each set's current printing (editable in the panel). */
const SET_YEAR: Record<string, number> = {
  dominion: 2016, intrigue: 2016, seaside: 2022, alchemy: 2010, prosperity: 2022, cornucopia: 2022,
  hinterlands: 2022, "dark-ages": 2012, guilds: 2022, adventures: 2015, empires: 2016, nocturne: 2017,
  renaissance: 2018, menagerie: 2020, allies: 2022, plunder: 2022, "rising-sun": 2023,
};

let res: Resources | null = null;
let art: ImageBitmap | HTMLCanvasElement | undefined;
let scan: ImageBitmap | undefined;
const recordsByScan = new Map<string, CardRecord>();

function readDoc(): CardDoc {
  const types = $<HTMLInputElement>("types").value.split(/\s*(?:,|\s-\s)\s*/).map((t) => t.trim()).filter(Boolean);
  const cost = $<HTMLInputElement>("cost").value.trim();
  const boxStyle = $<HTMLSelectElement>("boxStyle").value;
  return {
    title: $<HTMLInputElement>("title").value,
    types,
    cost: { coin: cost === "" ? null : cost },
    illustrator: $<HTMLInputElement>("illustrator").value || undefined,
    year: Number($<HTMLInputElement>("year").value) || undefined,
    boxStyle: boxStyle === "edge" || boxStyle === "fill" ? boxStyle : undefined,
  };
}

let pending = false;
async function draw(): Promise<void> {
  if (!res || pending) return;
  pending = true;
  await new Promise(requestAnimationFrame);
  pending = false;
  const t = performance.now();
  await renderCard(ctx, readDoc(), res, art);
  drawComparison();
  status.textContent = `Rendered in ${(performance.now() - t).toFixed(0)} ms`;
}

function drawComparison(): void {
  const mode = $<HTMLSelectElement>("cmpMode").value;
  const amount = Number($<HTMLInputElement>("cmpAmount").value);
  if (!scan || mode === "off") return;
  ctx.save();
  if (mode === "blend") {
    ctx.globalAlpha = amount;
    ctx.drawImage(scan, 0, 0, CARD_W, CARD_H);
  } else if (mode === "difference") {
    ctx.globalCompositeOperation = "difference";
    ctx.drawImage(scan, 0, 0, CARD_W, CARD_H);
  } else if (mode === "wipe") {
    const x = Math.round(CARD_W * amount);
    ctx.drawImage(scan, x, 0, CARD_W - x, CARD_H, x, 0, CARD_W - x, CARD_H);
    ctx.fillStyle = "#f0f";
    ctx.fillRect(x - 1, 0, 2, CARD_H);
  }
  ctx.restore();
}

/** Loads a reference scan: fills the form from cards.json and uses the scan's own art window as art. */
async function loadReference(file: string): Promise<void> {
  const rec = recordsByScan.get(file);
  scan = await loadBitmap(`/research/ref/${encodeURIComponent(file)}`);
  if (rec) {
    $<HTMLInputElement>("title").value = rec.name;
    $<HTMLInputElement>("types").value = rec.types.join(" - ");
    $<HTMLInputElement>("cost").value = String(rec.cost.coin);
    $<HTMLInputElement>("illustrator").value = rec.illustrator ?? "";
    $<HTMLInputElement>("year").value = String(SET_YEAR[rec.set] ?? 2016);
  }
  // the scan's art window, cropped so it maps 1:1 onto the frame's art window
  const c = document.createElement("canvas");
  c.width = 1137;
  c.height = 857;
  c.getContext("2d")!.drawImage(scan, 60, 205, c.width, c.height, 0, 0, c.width, c.height);
  art = c;
  if ($<HTMLSelectElement>("cmpMode").value === "off") $<HTMLSelectElement>("cmpMode").value = "wipe";
  void draw();
}

async function init(): Promise<void> {
  const t = performance.now();
  const [assets, coin, missing] = await Promise.all([loadFrameAssets(), loadBitmap("/assets/symbols/coin.png"), loadFonts()]);
  res = { compositor: new FrameCompositor(assets), coin };
  status.textContent = missing.length
    ? `Missing fonts in fonts/: ${missing.join(", ")}`
    : `Assets loaded in ${(performance.now() - t).toFixed(0)} ms`;

  for (const id of ["title", "types", "cost", "illustrator", "year", "boxStyle", "cmpMode", "cmpAmount"]) {
    $(id).addEventListener("input", () => void draw());
  }
  $<HTMLInputElement>("art").addEventListener("change", async (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (f) art = await createImageBitmap(f);
    void draw();
  });
  $("ref").addEventListener("change", (e) => {
    const name = (e.target as HTMLInputElement).value;
    if (name) void loadReference(name.endsWith(".jpg") ? name : `${name}.jpg`);
  });
  $("zoom").addEventListener("change", (e) => {
    const z = (e.target as HTMLSelectElement).value;
    $("stage").classList.toggle("zoomed", z !== "fit");
    canvas.style.width = z === "fit" ? "" : `${CARD_W * Number(z) / devicePixelRatio}px`;
  });
  $("download").addEventListener("click", () => {
    canvas.toBlob((b) => {
      if (!b) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(b);
      a.download = `${readDoc().title || "card"}.png`;
      a.click();
      URL.revokeObjectURL(a.href);
    });
  });

  void draw();
  if (import.meta.env.DEV) Object.assign(window, { __dcg: { res, renderCard, readDoc, getScan: () => scan, getArt: () => art } });

  // reference scans (dev only; empty when research/ref or the randomizer data is absent)
  const [cards, scans] = await Promise.all([
    fetch("/dev/cards.json").then((r) => (r.ok ? r.json() : { cards: [] })).catch(() => ({ cards: [] })),
    fetch("/dev/scans.json").then((r) => (r.ok ? r.json() : [])).catch(() => []),
  ]) as [{ cards: CardRecord[] }, string[]];
  const byFile = new Map<string, CardRecord>();
  for (const c of cards.cards) if (!byFile.has(c.image ?? `${c.wikiTitle}.jpg`)) byFile.set(c.image ?? `${c.wikiTitle}.jpg`, c);
  const list = $<HTMLDataListElement>("refs");
  for (const f of scans) {
    const rec = byFile.get(f);
    if (rec) recordsByScan.set(f, rec);
    const o = document.createElement("option");
    o.value = f.replace(/\.jpg$/, "");
    list.append(o);
  }
  const q = new URLSearchParams(location.search).get("ref");
  if (q) {
    $<HTMLInputElement>("ref").value = q;
    void loadReference(`${q}.jpg`);
  }
}

init().catch((e) => {
  status.textContent = `Error: ${e instanceof Error ? e.message : String(e)}`;
  console.error(e);
});
