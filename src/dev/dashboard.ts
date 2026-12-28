// Dev page (/dashboard.html): every card with a scan, ours beside the real one, worst first.
// "Check" renders cards and stores scores and thumbnails in research/out/dash; marks (correct /
// wrong) are kept in research/cards/_marks.json, next to the hand-corrected cards.

import { loadBitmap, loadFonts, loadIcons, loadOverlays, loadPlates, loadSymbols, landscapePlates } from "../assets/browser";
import { plain, toCardDoc } from "../editor/model";
import { renderCard } from "../render/card";
import type { RenderInfo } from "../render/info";
import { landscapeType, renderLandscape } from "../render/landscape";
import { PlateCompositor } from "../render/plates";
import { applyFit, applyTitle, loadFits, loadTitles, type SavedFit, alignedScan, loadCardData, loadReg, savedDoc, scanArt } from "./cards";
import { docFor, type RealCard } from "../library/realcards";
import { fitText, scanLines, SKIP_LANDSCAPE, SKIP_LANDSCAPE_TOP, SKIP_PORTRAIT } from "./fit";
import { canvasMeasurer } from "../text/paint";
import { DEFAULT_TEXT_STYLE } from "../text/layout";
import { SET_STYLE, withSetSymbols } from "../render/sets";
import { fitTitle, type TitleStyle } from "./titles";
import { score, textScore, type Scores } from "./score";

interface Result extends Scores { at: number }
interface Item { file: string; name: string; rec: RealCard }
type Key = keyof Scores;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const json = <T>(url: string, none: T): Promise<T> => fetch(url, { cache: "no-store" }).then((r) => (r.ok ? (r.json() as Promise<T>) : none)).catch(() => none);

const [plates, symbols, , overlays, icons, { byFile, scans }, reg] = await Promise.all([
  loadPlates(), loadSymbols(), loadFonts(), loadOverlays(), loadIcons(), loadCardData(), loadReg(),
]);
const res = { compositor: new PlateCompositor(plates), symbols, overlays, icons };
const landRes = { plate: landscapePlates(), symbols, icons };
const results = await json<Record<string, Result>>("/research/out/dash/results.json", {});
const marks = await json<Record<string, "good" | "bad">>("/dev/card?name=_marks", {});
const fits = await loadFits();
const titles = await loadTitles();
const saved = new Set((await json<string[]>("/dev/card", [])).filter((n) => !n.startsWith("_")));

// base cards (their own full-art frame) are out of scope
const items: Item[] = scans.flatMap((file) => {
  const rec = byFile.get(file);
  // "basic": the full-art base cards, which are not drawn, and the Ruins, which are
  return rec && ((rec as { kind?: string }).kind !== "basic" || rec.types.includes("Ruins")) ? [{ file, name: file.replace(/\.jpg$/, ""), rec }] : [];
});

// --- rendering -------------------------------------------------------------------------------

async function loadScan(it: Item): Promise<HTMLCanvasElement> {
  const ref = `/research/ref/${encodeURIComponent(it.file)}`;
  const bmp = await loadBitmap(ref);
  const scan = alignedScan(bmp, reg[it.file]?.M);
  bmp.close();
  return scan;
}

/** `f`: the fitted text layout to use (null = none). */
async function renderOurs(it: Item, scan: HTMLCanvasElement, f: SavedFit | null | undefined, title: TitleStyle | "blank" | undefined = titles[it.name]) {
  const doc = toCardDoc((saved.has(it.name) ? await savedDoc(it.name) : null) ?? applyTitle(applyFit(docFor(it.rec), f ?? undefined), title === "blank" ? undefined : title));
  if (title === "blank") doc.title = "";
  const ours = document.createElement("canvas");
  [ours.width, ours.height] = [scan.width, scan.height];
  const g = ours.getContext("2d", { willReadFrequently: true })!;
  const land = !!landscapeType(doc.types);
  if (land !== scan.width > scan.height) throw new Error(`${it.name}: the scan has another shape`);
  const info: RenderInfo = land ? await renderLandscape(g, doc, landRes, scanArt(scan)) : await renderCard(g, doc, res, scanArt(scan));
  return { ours, heirloom: !!doc.heirloom, info };
}

async function pair(it: Item) {
  const scan = await loadScan(it);
  return { scan, ...(await renderOurs(it, scan, fits[it.name])) };
}

function difference(ours: HTMLCanvasElement, scan: HTMLCanvasElement): HTMLCanvasElement {
  const c = document.createElement("canvas");
  [c.width, c.height] = [ours.width, ours.height];
  const g = c.getContext("2d")!;
  g.drawImage(ours, 0, 0);
  g.globalCompositeOperation = "difference";
  g.drawImage(scan, 0, 0);
  return c;
}

const px = (c: HTMLCanvasElement) => c.getContext("2d")!.getImageData(0, 0, c.width, c.height);
const post = (file: string, body: BodyInit) => fetch(`/dev/dash?file=${encodeURIComponent(file)}`, { method: "POST", body });

async function check(it: Item): Promise<void> {
  const { ours, scan, heirloom } = await pair(it);
  results[it.name] = { ...score(px(ours), px(scan), heirloom, it.rec.types.includes("Trait")), at: Date.now() };
  // thumbnail strip: ours | scan | difference
  const k = (ours.width > ours.height ? 480 : 300) / ours.width;
  const w = Math.round(ours.width * k), h = Math.round(ours.height * k);
  const t = document.createElement("canvas");
  [t.width, t.height] = [w * 3, h];
  const g = t.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  [ours, scan, difference(ours, scan)].forEach((c, i) => g.drawImage(c, i * w, 0, w, h));
  const blob = await new Promise<Blob | null>((r) => t.toBlob(r, "image/jpeg", 0.85));
  await post(`${it.name}.jpg`, blob!);
}

/** Text sizes and line breaks as printed. */
async function fit(it: Item, scan?: HTMLCanvasElement) {
  scan ??= await loadScan(it);
  const land = scan.width > scan.height;
  const doc = docFor(it.rec);
  const g = document.createElement("canvas").getContext("2d")!;
  const box: [number, number, number, number] = land ? (it.rec.types.includes("Trait") ? [205, 905, 1820, 1180] : [120, 905, 1890, 1180]) : [100, 1098, 1160, doc.heirloom.length ? 1685 : 1765];
  const skip = !land ? SKIP_PORTRAIT : it.rec.set === "menagerie" ? SKIP_LANDSCAPE_TOP : SKIP_LANDSCAPE, img = px(scan);
  return { fit: fitText(doc, img, box, canvasMeasurer(g), skip, withSetSymbols(DEFAULT_TEXT_STYLE, SET_STYLE[it.rec.set])), lines: scanLines(img, box, skip), box };
}

/** Reads the layout off the scan and keeps it if the card then matches better than without it. */
async function fitCard(it: Item): Promise<boolean> {
  const scan = await loadScan(it);
  const { fit: r } = await fit(it, scan);
  const real = px(scan);
  if (saved.has(it.name)) return false;
  const round = (x: number) => Math.round(x * 10) / 10;
  const f: SavedFit | null = !r?.body ? null : {
    text: { body: round(r.body), ...(r.vanilla ? { lead: round(r.vanilla) } : {}), ...(r.pitch && r.pitch > 1 && r.pitch < 1.45 ? { pitch: Math.round(r.pitch * 1000) / 1000 } : {}) },
    breaks: r.breaks, mt: r.breaks.map(() => 0),
  };
  const plain0 = await renderOurs(it, scan, null);
  const before = textScore(px(plain0.ours), real, plain0.heirloom);
  const els = docFor(it.rec).elements;
  let best: { f: SavedFit; text: number } | null = null;
  // renders a layout and remembers it if it is the best so far
  const attempt = async (f: SavedFit) => {
    const p = await renderOurs(it, scan, f);
    const text = textScore(px(p.ours), real, p.heirloom);
    // elements must follow each other: a wrong match can score well with text on top of a big coin
    const boxes = p.info.text!.layout?.blocks ?? [];
    const ordered = boxes.every((b, i) => i === 0 || b.inkTop > boxes[i - 1]!.inkBottom - 30);
    if (ordered && (!best || text < best.text)) best = { f: { ...f, mt: f.mt.map(Math.round) }, text };
    return p.info.text!.layout;
  };
  for (let round_ = 0; f && round_ < 4; round_++) {
    const L = await attempt(f);
    if (!L) break;
    // how far each element's first line sits from the scan's
    let rule = 0, prev: number | null = null;
    const d = els.map((el, i) => {
      if (el.kind === "rule") {
        const y = r!.rules[rule++];
        return y === undefined ? null : y - (L.blocks[i]!.inkTop + L.blocks[i]!.inkBottom) / 2;
      }
      const y = r!.base[i]![0], line = L.lines.find((l) => l.block === i);
      return y === undefined || !line ? null : y - line.baseline;
    });
    const mt = f.mt.slice();
    let sum = 0;
    d.forEach((v, i) => {
      if (v === null) return;
      if (prev !== null) { mt[i]! += v - prev; sum += v - prev; }
      prev = v;
    });
    // the block is centered: growing it by `sum` moves its top up by half of that
    const first = d.find((v) => v !== null) ?? 0;
    mt[0]! += 2 * first! + sum;
    f.mt = mt;
  }
  // widths read off a scan are good to about 1 %: try a little around them, and the layout saved before
  if (best) {
    const { f: b } = best as { f: SavedFit };
    for (const k of [0.995, 1.005, 1.01]) {
      await attempt({ ...b, text: { ...b.text, body: round(b.text.body! * k), ...(b.text.pitch ? { pitch: Math.round((b.text.pitch / k) * 1000) / 1000 } : {}) } });
    }
  }
  if (fits[it.name]) await attempt(fits[it.name]!);
  if (!best || (best as { text: number }).text > before - 1) { delete fits[it.name]; return false; }
  fits[it.name] = (best as { f: SavedFit }).f;
  return true;
}

async function fitMany(list: Item[]): Promise<number> {
  let next = 0, kept = 0;
  const bar = $<HTMLProgressElement>("progress");
  bar.hidden = false;
  bar.max = list.length;
  bar.value = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let it = list[next++]; it; it = list[next++]) {
      try { if (await fitCard(it)) kept++; } catch (e) { console.error(it.name, e); }
      bar.value++;
    }
  }));
  bar.hidden = true;
  await fetch("/dev/card?name=_fits", { method: "POST", body: JSON.stringify(fits) });
  return kept;
}

/** Reads titles off the scans of landscapes whose usual lettering (from the type) misses the print. */
async function fitTitles(list: Item[]): Promise<number> {
  const todo = list.filter((it) => landscapeType(it.rec.types) && !it.rec.types.includes("Trait"));
  const bar = $<HTMLProgressElement>("progress");
  bar.hidden = false;
  bar.max = todo.length;
  bar.value = 0;
  let next = 0, kept = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let it = todo[next++]; it; it = todo[next++]) {
      try {
        const scan = await loadScan(it), real = px(scan);
        delete titles[it.name];
        const usual = await renderOurs(it, scan, fits[it.name], undefined);
        const before = score(px(usual.ours), real, false).title;
        if (before > 8) {
          const line = usual.info.title.lines[0]!, size = line.ascent / 0.8;
          const blank = await renderOurs(it, scan, fits[it.name], "blank");
          const text = plain(docFor(it.rec).title);
          const { fit: t } = fitTitle(text, scan, blank.ours, { size, stretch: 1, x: line.x, cy: line.y - 0.39 * size });
          const after = score(px((await renderOurs(it, scan, fits[it.name], t)).ours), real, false).title;
          if (after < before - 4) { titles[it.name] = t; kept++; }
        }
      } catch (e) { console.error(it.name, e); }
      bar.value++;
    }
  }));
  bar.hidden = true;
  await fetch("/dev/card?name=_titles", { method: "POST", body: JSON.stringify(titles) });
  return kept;
}

let running = false;
async function checkMany(list: Item[]): Promise<string[]> {
  if (running) return [];
  running = true;
  const bar = $<HTMLProgressElement>("progress");
  bar.hidden = false;
  bar.max = list.length;
  const failed: string[] = [];
  let next = 0, done = 0;
  // a few at a time: decoding scans is off the main thread
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let it = list[next++]; it; it = list[next++]) {
      try {
        await check(it);
      } catch (e) {
        failed.push(it.name);
        console.error(it.name, e);
      }
      bar.value = ++done;
      if (done % 100 === 0) await post("results.json", JSON.stringify(results));
    }
  }));
  await post("results.json", JSON.stringify(results));
  bar.hidden = true;
  running = false;
  draw();
  if (failed.length) $("summary").textContent += ` · failed: ${failed.join(", ")}`;
  return failed;
}

// --- list ------------------------------------------------------------------------------------

const val = (id: string) => $<HTMLSelectElement>(id).value;
function shown(): Item[] {
  const q = val("q").toLowerCase(), set = val("set"), type = val("type"), show = val("show"), sort = val("sort");
  const list = items.filter((it) =>
    (!q || it.name.toLowerCase().includes(q)) && (!set || it.rec.set === set) && (!type || it.rec.types.includes(type)) &&
    (show === "all" || (show === "saved" ? saved.has(it.name) : show === "unreviewed" ? !marks[it.name] : marks[it.name] === show)));
  if (sort === "name") return list.sort((a, b) => a.name.localeCompare(b.name));
  const s = (it: Item) => results[it.name]?.[sort as Key] ?? -1;
  return list.sort((a, b) => s(b) - s(a));
}

const nums = (r?: Result) => (r ? `text ${r.text.toFixed(0)} · title ${r.title.toFixed(0)} · types ${r.types.toFixed(0)} · frame ${r.frame.toFixed(1)}` : "not checked yet");

function draw(): void {
  const list = shown();
  const view = val("view");
  $("grid").replaceChildren(...list.map((it) => {
    const b = document.createElement("button");
    b.type = "button";
    const r = results[it.name];
    const land = !!landscapeType(it.rec.types);
    b.className = `card ${land ? "land" : ""} ${marks[it.name] ? `mark-${marks[it.name]}` : ""}`;
    const pic = document.createElement("div");
    pic.className = `pic ${view}`;
    if (r) pic.style.backgroundImage = `url("/research/out/dash/${encodeURIComponent(it.name).replace(/'/g, "%27")}.jpg?${r.at}")`;
    const name = Object.assign(document.createElement("b"), { textContent: it.name + (saved.has(it.name) ? " (hand-corrected)" : "") });
    b.append(pic, name, Object.assign(document.createElement("span"), { className: "nums", textContent: nums(r) }));
    b.addEventListener("click", () => void open(it));
    return b;
  }));
  const rs = list.flatMap((it) => results[it.name] ?? []);
  const med = (k: Key) => rs.map((r) => r[k]).sort((a, b) => a - b)[rs.length >> 1] ?? 0;
  $("summary").textContent = `${list.length} cards, ${rs.length} checked` + (rs.length ? ` · typical mismatch: text ${med("text").toFixed(0)}%, title ${med("title").toFixed(0)}%, types ${med("types").toFixed(0)}%, frame color ${med("frame").toFixed(1)}/255` : "");
}

// --- one card --------------------------------------------------------------------------------

const dlg = $<HTMLDialogElement>("detail");
const canvas = $<HTMLCanvasElement>("d-canvas");
let cur: { it: Item; ours: HTMLCanvasElement; scan: HTMLCanvasElement } | null = null;
let at = 0.5, flick = false;

function paint(): void {
  if (!cur) return;
  const { ours, scan } = cur, mode = val("d-mode"), W = ours.width, H = ours.height;
  canvas.width = mode === "side" ? W * 2 + 20 : W;
  canvas.height = H;
  const g = canvas.getContext("2d")!;
  if (mode === "diff") g.drawImage(difference(ours, scan), 0, 0);
  else if (mode === "flicker") g.drawImage(flick ? scan : ours, 0, 0);
  else {
    g.drawImage(ours, 0, 0);
    if (mode === "side") g.drawImage(scan, W + 20, 0);
    else {
      const x = Math.round(W * at);
      if (x < W) g.drawImage(scan, x, 0, W - x, H, x, 0, W - x, H);
      g.fillStyle = "#f0f";
      g.fillRect(x - 1, 0, 2, H);
    }
  }
}

function drawMarks(): void {
  for (const k of ["good", "bad"] as const) $(k).setAttribute("aria-pressed", String(!!cur && marks[cur.it.name] === k));
}

async function open(it: Item): Promise<void> {
  $("d-name").textContent = it.name;
  $("d-scores").textContent = nums(results[it.name]);
  $<HTMLAnchorElement>("d-edit").href = `/?ref=${encodeURIComponent(it.name)}`;
  if (!dlg.open) dlg.showModal();
  try {
    cur = { it, ...(await pair(it)) };
  } catch (e) {
    $("d-scores").textContent = String(e);
    return;
  }
  drawMarks();
  paint();
}

const step = (d: number) => {
  const list = shown(), i = list.findIndex((x) => x.name === cur?.it.name);
  const it = list[i + d];
  if (it) void open(it);
};
async function mark(k: "good" | "bad"): Promise<void> {
  if (!cur) return;
  if (marks[cur.it.name] === k) delete marks[cur.it.name];
  else marks[cur.it.name] = k;
  drawMarks();
  await fetch("/dev/card?name=_marks", { method: "POST", body: JSON.stringify(marks) });
}

canvas.addEventListener("pointermove", (e) => {
  if (val("d-mode") !== "wipe") return;
  const r = canvas.getBoundingClientRect();
  at = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
  paint();
});
$("d-mode").addEventListener("change", paint);
$("prev").addEventListener("click", () => step(-1));
$("next").addEventListener("click", () => step(1));
$("good").addEventListener("click", () => void mark("good"));
$("bad").addEventListener("click", () => void mark("bad"));
$("close").addEventListener("click", () => dlg.close());
dlg.addEventListener("close", () => { cur = null; draw(); });
addEventListener("keydown", (e) => {
  if (!dlg.open || e.target instanceof HTMLSelectElement) return;
  if (e.key === "ArrowLeft") step(-1);
  else if (e.key === "ArrowRight") step(1);
  else if (e.key === "c") void mark("good");
  else if (e.key === "w") void mark("bad");
  else if (e.key === " " && val("d-mode") === "flicker") { flick = true; paint(); } else return;
  e.preventDefault();
});
addEventListener("keyup", (e) => { if (e.key === " ") { flick = false; paint(); } });

const options = (id: string, all: string, values: string[]) => $(id).append(new Option(all, ""), ...[...new Set(values)].sort().map((v) => new Option(v[0]!.toUpperCase() + v.slice(1).replace(/-/g, " "), v)));
options("set", "All sets", items.map((i) => i.rec.set));
options("type", "All types", items.flatMap((i) => i.rec.types));
for (const id of ["set", "type", "show", "sort", "view"]) $(id).addEventListener("change", draw);
$("q").addEventListener("input", draw);
$("run").addEventListener("click", () => void checkMany(items));
$("fit").addEventListener("click", () => void fitTitles(shown()).then(() => fitMany(shown())).then((n) => { $("summary").textContent = `Matched the text layout of ${n} cards; checking…`; return checkMany(shown()); }));
$("run-shown").addEventListener("click", () => void checkMany(shown()));
draw();
Object.assign(window, { __dash: { items, results, checkMany, check, pair, score, px, difference, fit, fitCard, fits, fitMany, titles, fitTitles } });
