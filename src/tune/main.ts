// Banner Tuner (dev only, http://localhost:5180/tune.html): tune the bottom-banner color model
// (src/render/banner.ts) against real scans, paint its masks, and adjust the type line.
// Saves into assets/portrait/banner through the dev server (vite.config.ts, POST /dev/banner).

import { bannerPlane, loadBitmap, loadFonts, loadFrameAssets, loadSymbols } from "../assets/browser";
import { docFor, loadCardData, NO_COST, type CardRecord } from "../dev/cards";
import { toCardDoc } from "../editor/model";
import { BANNER_BAND, DEFAULT_MASK, gaussian, type BannerModel, type BannerParams, type BannerTuning } from "../render/banner";
import { clearFrameCache, DEFAULT_LAYOUT, renderCard, type CardDoc, type Resources } from "../render/card";
import { resolveColors, type ColorName } from "../render/colors";
import { CARD_H, CARD_W, FrameCompositor } from "../render/frame";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const BAND_H = BANNER_BAND.y1 - BANNER_BAND.y0;
const DIR = "/assets/portrait/banner";

// zones the numbers ignore: type-line ink, cost coin, set icon (they differ on every card)
const IGNORE = { text: [200, 1795, 1135, 1922], coin: [146, 1857, 82], icon: [1095, 1790, 1240, 1926] } as const;

type View = "ours" | "scan" | "wipe" | "diff" | "side" | "many";
type Overlay = "off" | "tint" | "edge" | "mask";

// --- state ---------------------------------------------------------------------------------------

let res: Resources;
let model: BannerModel;
let fit: Partial<Record<ColorName, BannerParams>> = {};
let byFile = new Map<string, CardRecord>();
let scanFiles: string[] = [];
const typeDefaults = { ...DEFAULT_LAYOUT.type };

let color: ColorName = "duration";
let refs: string[] = [];
let refFile = "";
let doc: CardDoc | null = null;
let art: HTMLCanvasElement | undefined;
let scan: HTMLCanvasElement | null = null; // normalized to CARD_W × CARD_H
let scanBand: Uint8ClampedArray | null = null;
let oursBand: Uint8ClampedArray | null = null;

let view: View = "wipe";
let overlay: Overlay = "off";
let zoom = 1;
let cx = CARD_W / 2;
let cy = 1800;
let wipe = 0.5;
let flicker = false;
let painting = false;

const dirty = { tuning: false, masks: new Set<ColorName>() };
const undo: { color: ColorName; data: Uint8Array }[] = [];

const ours = document.createElement("canvas");
ours.width = CARD_W;
ours.height = CARD_H;
const octx = ours.getContext("2d", { willReadFrequently: true })!;
const diffCanvas = document.createElement("canvas");
diffCanvas.width = CARD_W;
diffCanvas.height = CARD_H;
const overlayCanvas = document.createElement("canvas");
overlayCanvas.width = CARD_W;
overlayCanvas.height = BAND_H;
const many = document.createElement("canvas");
const manyScans = new Map<string, HTMLCanvasElement>();

const screen = $<HTMLCanvasElement>("screen");
const sctx = screen.getContext("2d")!;

// --- helpers -------------------------------------------------------------------------------------

function tuning(): BannerTuning {
  return model.tuning;
}

function params(): BannerParams {
  return tuning().colors[color]!;
}

function markDirty(): void {
  const n = (dirty.tuning ? 1 : 0) + dirty.masks.size;
  $("dirty").textContent = n ? "Unsaved changes" : "";
}

function bandIndex(x: number, y: number): number {
  return (Math.round(y) - BANNER_BAND.y0) * CARD_W + Math.round(x);
}

function inBand(x: number, y: number): boolean {
  return x >= 0 && x < CARD_W && y >= BANNER_BAND.y0 && y < BANNER_BAND.y1;
}

function ignored(x: number, y: number): boolean {
  const [tx0, ty0, tx1, ty1] = IGNORE.text;
  const [ccx, ccy, cr] = IGNORE.coin;
  const [ix0, iy0, ix1, iy1] = IGNORE.icon;
  return (x >= tx0 && x < tx1 && y >= ty0 && y < ty1) || Math.hypot(x - ccx, y - ccy) < cr || (x >= ix0 && x < ix1 && y >= iy0 && y < iy1);
}

function cardColors(rec: CardRecord) {
  return resolveColors(rec.types);
}

function refsFor(c: ColorName): string[] {
  return scanFiles
    .filter((f) => {
      const r = byFile.get(f);
      if (!r || r.types.some((t) => NO_COST.has(t) || t === "Event" || t === "Project")) return false;
      const cc = cardColors(r);
      return cc.banner1 === c && !cc.banner2;
    })
    .sort();
}

async function loadScanCanvas(file: string): Promise<HTMLCanvasElement> {
  const bmp = await loadBitmap(`/research/ref/${encodeURIComponent(file)}`);
  const c = document.createElement("canvas");
  c.width = CARD_W;
  c.height = CARD_H;
  c.getContext("2d")!.drawImage(bmp, 0, 0, CARD_W, CARD_H);
  return c;
}

// --- rendering -----------------------------------------------------------------------------------

let renderQueued = false;
let rendering = false;

function requestRender(): void {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => void renderOurs());
}

async function renderOurs(): Promise<void> {
  renderQueued = false;
  if (rendering) {
    requestRender();
    return;
  }
  rendering = true;
  try {
    if (doc) {
      clearFrameCache();
      await renderCard(octx, doc, res, art);
      oursBand = octx.getImageData(0, BANNER_BAND.y0, CARD_W, BAND_H).data;
      if (scan) {
        const d = diffCanvas.getContext("2d")!;
        d.globalCompositeOperation = "copy";
        d.drawImage(ours, 0, 0);
        d.globalCompositeOperation = "difference";
        d.drawImage(scan, 0, 0);
        d.globalCompositeOperation = "source-over";
      }
      buildOverlay();
      if (view === "many") buildMany();
      scheduleStats();
    }
  } finally {
    rendering = false;
  }
  draw();
}

function buildOverlay(): void {
  const g = overlayCanvas.getContext("2d")!;
  const img = g.createImageData(CARD_W, BAND_H);
  const d = img.data;
  if (overlay !== "off") {
    const m = model.mask(color);
    for (let i = 0; i < m.length; i++) {
      const v = m[i]!;
      const p = i * 4;
      if (overlay === "tint") {
        d[p] = 255; d[p + 1] = 0; d[p + 2] = 255; d[p + 3] = Math.round((1 - v) * 150);
      } else if (overlay === "mask") {
        d[p] = d[p + 1] = d[p + 2] = Math.round(v * 255); d[p + 3] = 255;
      } else {
        const x = i % CARD_W;
        const inside = v >= 0.5;
        const nb = [i - 1, i + 1, i - CARD_W, i + CARD_W].some((j) => j >= 0 && j < m.length && Math.abs((j % CARD_W) - x) <= 1 && m[j]! >= 0.5 !== inside);
        if (nb && inside) { d[p] = 255; d[p + 1] = 0; d[p + 2] = 255; d[p + 3] = 255; }
      }
    }
  }
  g.putImageData(img, 0, 0);
}

async function buildMany(): Promise<void> {
  const pad = 14;
  const rows = [null, ...refs];
  many.width = CARD_W;
  many.height = rows.length * (BAND_H + pad);
  const g = many.getContext("2d")!;
  g.fillStyle = "#0d0d0e";
  g.fillRect(0, 0, many.width, many.height);
  const missing = refs.filter((f) => !manyScans.has(f));
  rows.forEach((f, i) => {
    const y = i * (BAND_H + pad);
    const src = f ? manyScans.get(f) : ours;
    if (src) g.drawImage(src, 0, BANNER_BAND.y0, CARD_W, BAND_H, 0, y, CARD_W, BAND_H);
    g.fillStyle = "#fff";
    g.font = "600 22px system-ui";
    g.fillText(f ? f.replace(/\.jpg$/, "") : "OURS", 8, y + 24);
  });
  if (missing.length) {
    for (const f of missing) manyScans.set(f, await loadScanCanvas(f));
    void buildMany().then(draw);
  }
}

function draw(): void {
  const dpr = window.devicePixelRatio || 1;
  const W = screen.clientWidth, H = screen.clientHeight;
  if (screen.width !== Math.round(W * dpr) || screen.height !== Math.round(H * dpr)) {
    screen.width = Math.round(W * dpr);
    screen.height = Math.round(H * dpr);
  }
  const g = sctx;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = "#0d0d0e";
  g.fillRect(0, 0, screen.width, screen.height);
  g.imageSmoothingEnabled = zoom < 1;
  g.imageSmoothingQuality = "high";

  const place = (oy = 0, ph = H) => g.setTransform(dpr * zoom, 0, 0, dpr * zoom, dpr * (W / 2 - cx * zoom), dpr * (oy + ph / 2 - cy * zoom));
  const card = (src: CanvasImageSource) => g.drawImage(src, 0, 0);
  const shown: View = flicker && scan ? "scan" : view;

  if (shown === "many") {
    place();
    g.drawImage(many, 0, 0);
    return;
  }
  if (shown === "side") {
    for (const [i, src] of [ours, scan ?? ours].entries()) {
      g.save();
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.beginPath();
      g.rect(0, (i * H * dpr) / 2, W * dpr, (H * dpr) / 2);
      g.clip();
      place(i * (H / 2), H / 2);
      card(src);
      if (i === 0) drawOverlay();
      g.restore();
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = "#e08a3c";
    g.fillRect(0, (H * dpr) / 2 - dpr, W * dpr, 2 * dpr);
    drawBrush();
    return;
  }
  place();
  if (shown === "ours") card(ours);
  else if (shown === "scan") card(scan ?? ours);
  else if (shown === "diff") {
    g.filter = "brightness(3)";
    card(diffCanvas);
    g.filter = "none";
  } else {
    card(ours);
    if (scan) {
      const sx = (W * wipe - (W / 2 - cx * zoom)) / zoom; // card x at the wipe line
      g.save();
      g.beginPath();
      g.rect(sx, 0, CARD_W, CARD_H);
      g.clip();
      card(scan);
      g.restore();
      g.fillStyle = "#e08a3c";
      g.fillRect(sx - 1 / zoom, 0, 2 / zoom, CARD_H);
    }
  }
  if (shown !== "scan") drawOverlay();
  drawBrush();

  function drawOverlay() {
    if (overlay === "off") return;
    const s = g.imageSmoothingEnabled;
    g.imageSmoothingEnabled = false;
    g.drawImage(overlayCanvas, 0, BANNER_BAND.y0);
    g.imageSmoothingEnabled = s;
  }
}

let mouse: { x: number; y: number } | null = null; // card coords

function drawBrush(): void {
  if (!painting || !mouse || view === "many") return;
  const dpr = window.devicePixelRatio || 1;
  const W = screen.clientWidth, H = screen.clientHeight;
  const sideOffset = view === "side" ? -H / 4 : 0;
  const x = (mouse.x - cx) * zoom + W / 2;
  const y = (mouse.y - cy) * zoom + H / 2 + sideOffset;
  const r = brushSize() * zoom;
  const g = sctx;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.lineWidth = 1.5;
  g.strokeStyle = "#000";
  g.beginPath();
  g.arc(x, y, r + 1, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = "#fff";
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.stroke();
  const h = brushHard();
  if (h < 1 && r * h > 2) {
    g.setLineDash([3, 3]);
    g.beginPath();
    g.arc(x, y, r * h, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
  }
}

// --- numbers -------------------------------------------------------------------------------------

let statsTimer = 0;
function scheduleStats(): void {
  clearTimeout(statsTimer);
  statsTimer = window.setTimeout(updateStats, 120);
}

function updateStats(): void {
  const table = $("stats");
  if (!oursBand || !scanBand) {
    table.innerHTML = "<tr><td>No scan</td></tr>";
    return;
  }
  const m = model.mask(color);
  const lumO = new Float32Array(m.length), lumS = new Float32Array(m.length);
  for (let i = 0; i < m.length; i++) {
    const p = i * 4;
    lumO[i] = oursBand[p]! * 0.299 + oursBand[p + 1]! * 0.587 + oursBand[p + 2]! * 0.114;
    lumS[i] = scanBand[p]! * 0.299 + scanBand[p + 1]! * 0.587 + scanBand[p + 2]! * 0.114;
  }
  const bo = gaussian(lumO, CARD_W, BAND_H, 3), bs = gaussian(lumS, CARD_W, BAND_H, 3);
  const acc = { n: 0, d: 0, o: [0, 0, 0], s: [0, 0, 0], satO: 0, satS: 0, lO: 0, lS: 0, tO: 0, tS: 0 };
  for (let i = 0; i < m.length; i++) {
    if (m[i]! < 0.9) continue;
    const x = i % CARD_W, y = BANNER_BAND.y0 + Math.floor(i / CARD_W);
    if (ignored(x, y)) continue;
    const p = i * 4;
    acc.n++;
    let mxO = 0, mnO = 255, mxS = 0, mnS = 255;
    for (let c = 0; c < 3; c++) {
      const o = oursBand[p + c]!, s = scanBand[p + c]!;
      acc.d += Math.abs(o - s) / 3;
      acc.o[c]! += o;
      acc.s[c]! += s;
      mxO = Math.max(mxO, o); mnO = Math.min(mnO, o); mxS = Math.max(mxS, s); mnS = Math.min(mnS, s);
    }
    acc.satO += mxO ? (mxO - mnO) / mxO : 0;
    acc.satS += mxS ? (mxS - mnS) / mxS : 0;
    acc.lO += lumO[i]!;
    acc.lS += lumS[i]!;
    acc.tO += (lumO[i]! - bo[i]!) ** 2;
    acc.tS += (lumS[i]! - bs[i]!) ** 2;
  }
  const n = Math.max(1, acc.n);
  const rgb = (a: number[]) => a.map((v) => Math.round(v / n));
  const sw = (a: number[]) => `<span class="swatch" style="background:rgb(${a.join(",")})"></span>${a.join(", ")}`;
  const f = (v: number, d = 1) => v.toFixed(d);
  table.innerHTML = `
    <tr><th></th><th>Ours</th><th>Scan</th></tr>
    <tr><td>Mean color</td><td>${sw(rgb(acc.o))}</td><td>${sw(rgb(acc.s))}</td></tr>
    <tr><td>Brightness</td><td>${f(acc.lO / n)}</td><td>${f(acc.lS / n)}</td></tr>
    <tr><td>Saturation</td><td>${f((100 * acc.satO) / n)}%</td><td>${f((100 * acc.satS) / n)}%</td></tr>
    <tr><td>Texture contrast</td><td>${f(Math.sqrt(acc.tO / n), 2)}</td><td>${f(Math.sqrt(acc.tS / n), 2)}</td></tr>
    <tr><td>Mean difference</td><td colspan="2">${f(acc.d / n)} / 255 over ${acc.n.toLocaleString()} px</td></tr>`;
}

// --- controls ------------------------------------------------------------------------------------

interface SliderSpec {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  get(): number;
  set(v: number): void;
  reset(): number | undefined;
  title?: string;
}

function slider(parent: HTMLElement, s: SliderSpec): void {
  const row = document.createElement("div");
  row.className = "row";
  row.title = s.title ?? "";
  const label = document.createElement("label");
  label.textContent = s.label;
  const range = document.createElement("input");
  range.type = "range";
  Object.assign(range, { min: String(s.min), max: String(s.max), step: String(s.step) });
  const num = document.createElement("input");
  num.type = "number";
  Object.assign(num, { min: String(s.min), max: String(s.max), step: String(s.step) });
  const reset = document.createElement("button");
  reset.className = "reset";
  reset.textContent = "↺";
  reset.title = "Reset to the fitted / default value";
  const decimals = Math.max(0, -Math.floor(Math.log10(s.step) + 1e-9));
  const show = () => {
    const v = s.get();
    range.value = String(v);
    num.value = v.toFixed(decimals);
    const r = s.reset();
    reset.classList.toggle("changed", r !== undefined && Math.abs(r - v) > s.step / 2);
  };
  const apply = (v: number) => {
    if (!Number.isFinite(v)) return;
    s.set(v);
    show();
    changed();
  };
  range.addEventListener("input", () => apply(+range.value));
  num.addEventListener("change", () => apply(+num.value));
  reset.addEventListener("click", () => {
    const r = s.reset();
    if (r !== undefined) apply(r);
  });
  row.append(label, range, num, reset);
  parent.append(row);
  show();
}

function select(parent: HTMLElement, label: string, options: [string, string][], get: () => string, set: (v: string) => void, title = ""): void {
  const row = document.createElement("div");
  row.className = "row";
  row.title = title;
  const l = document.createElement("label");
  l.textContent = label;
  const sel = document.createElement("select");
  for (const [v, t] of options) sel.add(new Option(t, v));
  sel.value = get();
  sel.style.gridColumn = "2 / 4";
  sel.addEventListener("change", () => {
    set(sel.value);
    changed();
  });
  row.append(l, sel);
  parent.append(row);
}

const hex = (c: number[]) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

function changed(): void {
  dirty.tuning = true;
  markDirty();
  requestRender();
}

function buildControls(): void {
  const box = $("controls");
  box.innerHTML = "";
  const p = params();
  const f = fit[color];
  const head = (t: string, note?: string) => {
    const h = document.createElement("h2");
    h.textContent = t;
    box.append(h);
    if (note) {
      const n = document.createElement("p");
      n.className = "note";
      n.textContent = note;
      box.append(n);
    }
  };

  head(`${color} banner`);
  const hasOwn = !!model.assets.textures[color];
  select(box, "Texture", [["own", `${color}'s own (from its scans)`], ["action", "Action frame"]].filter(([v]) => v === "action" || hasOwn) as [string, string][],
    () => p.texture, (v) => {
      p.texture = v as BannerParams["texture"];
    }, "Which parchment texture the banner is made from");
  select(box, "Blend", [["multiply", "Multiply"], ["color", "Color"], ["overlay", "Overlay"]], () => p.mode, (v) => {
    p.mode = v as BannerParams["mode"];
  }, "How the tint color combines with the texture");

  const crow = document.createElement("div");
  crow.className = "row colorrow";
  const cl = document.createElement("label");
  cl.textContent = "Tint color";
  const ci = document.createElement("input");
  ci.type = "color";
  ci.value = hex(p.color);
  const ct = document.createElement("input");
  ct.type = "text";
  ct.value = p.color.join(",");
  ct.style.width = "64px";
  ct.style.padding = "2px 4px";
  const cr = document.createElement("button");
  cr.className = "reset";
  cr.textContent = "↺";
  const showColor = () => {
    ci.value = hex(p.color);
    ct.value = p.color.join(",");
    cr.classList.toggle("changed", !!f && f.color.some((v, i) => v !== p.color[i]));
  };
  ci.addEventListener("input", () => {
    p.color = [1, 3, 5].map((i) => parseInt(ci.value.slice(i, i + 2), 16)) as BannerParams["color"];
    showColor();
    changed();
  });
  ct.addEventListener("change", () => {
    const v = ct.value.split(/[ ,]+/).map(Number);
    if (v.length === 3 && v.every((x) => x >= 0 && x <= 255)) p.color = v as BannerParams["color"];
    showColor();
    changed();
  });
  cr.addEventListener("click", () => {
    if (f) p.color = [...f.color];
    showColor();
    changed();
  });
  crow.append(cl, ci, ct, cr);
  box.append(crow);
  showColor();

  const P = (key: keyof BannerParams, label: string, min: number, max: number, step: number, title: string) =>
    slider(box, {
      key, label, min, max, step, title,
      get: () => p[key] as number,
      set: (v) => ((p[key] as number) = v),
      reset: () => (f ? (f[key] as number) : undefined),
    });
  P("black", "Black point", 0, 200, 1, "Texture brightness that maps to black (levels)");
  P("white", "White point", 50, 255, 1, "Texture brightness that maps to full tint (levels)");
  P("gamma", "Gamma", 0.3, 3, 0.01, "Midtones: above 1 darker, below 1 lighter");
  P("detail", "Texture", 0, 4, 0.05, "Contrast of the fine texture (1 = as extracted)");
  P("saturation", "Saturation", 0, 3, 0.01, "1 = the tint as is");
  P("amount", "Amount", 0, 1, 0.01, "Opacity of the banner over the plain frame");
  P("shadow", "Shadow guard", 0, 255, 1, "Texture brightness below which pixels stay neutral (0 = off)");
  P("shadowSoft", "Guard softness", 1, 80, 1, "How gradually the shadow guard fades in");
  const rb = document.createElement("div");
  rb.className = "buttons";
  const all = document.createElement("button");
  all.textContent = `Reset ${color} to fit`;
  all.addEventListener("click", () => {
    if (!f) return;
    tuning().colors[color] = structuredClone(f);
    buildControls();
    changed();
  });
  rb.append(all);
  box.append(rb);

  head("Mask (all colors)", "Grow / shrink and soften every color's mask. For local fixes, paint the mask.");
  const m = (tuning().mask ??= { ...DEFAULT_MASK });
  slider(box, { key: "grow", label: "Grow", min: -6, max: 6, step: 1, title: "px: positive grows the mask, negative shrinks it",
    get: () => m.grow, set: (v) => (m.grow = v), reset: () => DEFAULT_MASK.grow });
  slider(box, { key: "feather", label: "Feather", min: 0, max: 4, step: 0.1, title: "px: softens the mask edge",
    get: () => m.feather, set: (v) => (m.feather = v), reset: () => DEFAULT_MASK.feather });

  head("Type line (all cards)", "Centered at X; shrinks to fit the max width. Spaces around dashes drop only when the spaced line is too wide.");
  const T = (key: keyof typeof typeDefaults, label: string, min: number, max: number, step: number, title: string) =>
    slider(box, {
      key, label, min, max, step, title,
      get: () => tuning().typeLine?.[key] ?? typeDefaults[key],
      set: (v) => ((tuning().typeLine ??= {})[key] = v),
      reset: () => typeDefaults[key],
    });
  T("size", "Size", 60, 100, 0.5, "Font size in card px before shrinking");
  T("x", "Center X", 560, 760, 1, "Horizontal center (the cost coin pushes it right when wider)");
  T("baseline", "Baseline", 1850, 1905, 0.5, "Baseline y");
  T("maxWidth", "Max width", 700, 1000, 1, "Widest the type line may be before spaces drop / it shrinks");
}

// --- painting ------------------------------------------------------------------------------------

const brushSize = () => +$<HTMLInputElement>("bsize").value;
const brushHard = () => +$<HTMLInputElement>("bhard").value;
const brushStr = () => +$<HTMLInputElement>("bstr").value;

function rawMask(): Uint8Array | null {
  return model.assets.masks[color] ?? null;
}

function stamp(x: number, y: number, add: boolean): void {
  const raw = rawMask();
  if (!raw) return;
  const r = brushSize(), h = brushHard(), s = brushStr();
  const target = add ? 255 : 0;
  const x0 = Math.max(0, Math.floor(x - r)), x1 = Math.min(CARD_W - 1, Math.ceil(x + r));
  const y0 = Math.max(BANNER_BAND.y0, Math.floor(y - r)), y1 = Math.min(BANNER_BAND.y1 - 1, Math.ceil(y + r));
  for (let yy = y0; yy <= y1; yy++) {
    for (let xx = x0; xx <= x1; xx++) {
      const d = Math.hypot(xx - x, yy - y);
      if (d > r) continue;
      const inner = r * h;
      let k = d <= inner ? 1 : 1 - (d - inner) / Math.max(1e-6, r - inner);
      k = k * k * (3 - 2 * k) * s;
      const i = bandIndex(xx, yy);
      raw[i] = Math.round(raw[i]! + (target - raw[i]!) * k);
    }
  }
}

function maskEdited(): void {
  model.invalidateMask(color);
  dirty.masks.add(color);
  markDirty();
  requestRender();
}

async function maskPng(m: Uint8Array): Promise<Blob> {
  const c = document.createElement("canvas");
  c.width = CARD_W;
  c.height = BAND_H;
  const g = c.getContext("2d")!;
  const img = g.createImageData(CARD_W, BAND_H);
  for (let i = 0; i < m.length; i++) {
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = m[i]!;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return new Promise((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error("PNG encode failed"))), "image/png"));
}

async function save(): Promise<void> {
  const post = async (file: string, body: Blob | string) => {
    const r = await fetch(`/dev/banner?file=${encodeURIComponent(file)}`, { method: "POST", body });
    if (!r.ok) throw new Error(`${file}: ${r.status} ${await r.text()}`);
  };
  $("dirty").textContent = "Saving…";
  try {
    await post("tuning.json", JSON.stringify(tuning(), null, 2) + "\n");
    for (const c of dirty.masks) {
      const m = model.assets.masks[c];
      if (m) await post(`mask_${c}.png`, await maskPng(m));
    }
    dirty.tuning = false;
    dirty.masks.clear();
    $("dirty").textContent = "Saved";
    setTimeout(markDirty, 1500);
  } catch (e) {
    $("dirty").textContent = `Save failed: ${e instanceof Error ? e.message : e}`;
  }
}

// --- card / color selection ----------------------------------------------------------------------

async function setRef(file: string): Promise<void> {
  refFile = file;
  $<HTMLSelectElement>("ref").value = file;
  const rec = byFile.get(file);
  scan = await loadScanCanvas(file);
  scanBand = scan.getContext("2d")!.getImageData(0, BANNER_BAND.y0, CARD_W, BAND_H).data;
  const win = { x0: 60, y0: 205, x1: 1197, y1: 1062 };
  art = document.createElement("canvas");
  art.width = win.x1 - win.x0;
  art.height = win.y1 - win.y0;
  art.getContext("2d")!.drawImage(scan, win.x0, win.y0, art.width, art.height, 0, 0, art.width, art.height);
  doc = rec ? toCardDoc(docFor(rec)) : null;
  try {
    localStorage.setItem("tune.ref", file);
  } catch { /* ignore */ }
  requestRender();
}

async function setColor(c: ColorName): Promise<void> {
  color = c;
  $<HTMLSelectElement>("color").value = c;
  refs = refsFor(c);
  const sel = $<HTMLSelectElement>("ref");
  sel.innerHTML = "";
  for (const f of refs) sel.add(new Option(f.replace(/\.jpg$/, ""), f));
  buildControls();
  let want = c === "duration" && refs.includes("Merchant Ship.jpg") ? "Merchant Ship.jpg" : (refs[0] ?? "");
  try {
    const saved = localStorage.getItem("tune.ref");
    if (saved && refs.includes(saved)) want = saved;
  } catch { /* ignore */ }
  if (want) await setRef(want);
  try {
    localStorage.setItem("tune.color", c);
  } catch { /* ignore */ }
}

function setView(v: View): void {
  view = v;
  for (const b of document.querySelectorAll<HTMLButtonElement>("#modes button")) b.classList.toggle("on", b.dataset.view === v);
  $("wipe").style.visibility = v === "wipe" ? "visible" : "hidden";
  if (v === "many") {
    void buildMany().then(draw);
    cy = (1 + refs.length) * (BAND_H + 14) < screen.clientHeight / zoom ? ((1 + refs.length) * (BAND_H + 14)) / 2 : screen.clientHeight / zoom / 2;
  } else if (cy > CARD_H) cy = 1800;
  draw();
}

function setZoom(z: number, at?: { sx: number; sy: number }): void {
  z = Math.min(16, Math.max(0.2, z));
  if (at) {
    // keep the card point under the cursor fixed
    const W = screen.clientWidth, H = screen.clientHeight;
    const px = cx + (at.sx - W / 2) / zoom, py = cy + (at.sy - H / 2) / zoom;
    cx = px - (at.sx - W / 2) / z;
    cy = py - (at.sy - H / 2) / z;
  }
  zoom = z;
  for (const b of document.querySelectorAll<HTMLButtonElement>("#zooms button")) b.classList.toggle("on", +b.dataset.zoom! === z);
  draw();
}

// --- input ---------------------------------------------------------------------------------------

function cardPoint(e: PointerEvent | WheelEvent): { x: number; y: number } {
  const r = screen.getBoundingClientRect();
  const W = r.width, H = r.height;
  let sy = e.clientY - r.top;
  if (view === "side") sy = sy < H / 2 ? sy + H / 4 : sy - H / 4;
  return { x: cx + (e.clientX - r.left - W / 2) / zoom, y: cy + (sy - H / 2) / zoom };
}

function setPainting(on: boolean): void {
  painting = on;
  $("paint").classList.toggle("on", on);
  $("brush").hidden = !on;
  screen.classList.toggle("painting", on);
  if (on && overlay === "off") {
    overlay = "edge";
    $<HTMLSelectElement>("overlay").value = overlay;
    buildOverlay();
  }
  draw();
}

function readout(p: { x: number; y: number }): void {
  const el = $("cursor");
  if (view === "many" || !inBand(p.x, p.y)) {
    el.textContent = view === "many" ? "" : `x ${Math.round(p.x)}  y ${Math.round(p.y)}`;
    return;
  }
  const i = bandIndex(p.x, p.y);
  const raw = rawMask();
  const m = model.mask(color)[i] ?? 0;
  const px = (b: Uint8ClampedArray | null) => (b ? `${b[i * 4]},${b[i * 4 + 1]},${b[i * 4 + 2]}` : "–");
  el.textContent = `x ${Math.round(p.x)}  y ${Math.round(p.y)}   mask ${raw ? raw[i] : "–"} → ${Math.round(m * 255)}   ours ${px(oursBand)}   scan ${px(scanBand)}`;
}

function installInput(): void {
  let drag: { x: number; y: number; cx: number; cy: number } | null = null;
  let stroke: { add: boolean; last: { x: number; y: number } } | null = null;

  screen.addEventListener("contextmenu", (e) => e.preventDefault());
  screen.addEventListener("pointerdown", (e) => {
    screen.setPointerCapture(e.pointerId);
    const p = cardPoint(e);
    if (painting && view !== "many" && (e.button === 0 || e.button === 2) && rawMask()) {
      const raw = rawMask()!;
      undo.push({ color, data: raw.slice() });
      if (undo.length > 40) undo.shift();
      stroke = { add: e.button === 0 && !e.altKey, last: p };
      stamp(p.x, p.y, stroke.add);
      maskEdited();
      return;
    }
    drag = { x: e.clientX, y: e.clientY, cx, cy };
    screen.classList.add("dragging");
  });
  screen.addEventListener("pointermove", (e) => {
    const p = cardPoint(e);
    mouse = p;
    readout(p);
    if (stroke) {
      const step = Math.max(1, brushSize() / 4);
      const d = Math.hypot(p.x - stroke.last.x, p.y - stroke.last.y);
      for (let t = step; t <= d; t += step) {
        const k = t / d;
        stamp(stroke.last.x + (p.x - stroke.last.x) * k, stroke.last.y + (p.y - stroke.last.y) * k, stroke.add);
      }
      if (d >= step) stroke.last = p;
      maskEdited();
      return;
    }
    if (drag) {
      cx = drag.cx - (e.clientX - drag.x) / zoom;
      cy = drag.cy - (e.clientY - drag.y) / zoom;
    }
    draw();
  });
  const end = () => {
    drag = null;
    stroke = null;
    screen.classList.remove("dragging");
  };
  screen.addEventListener("pointerup", end);
  screen.addEventListener("pointercancel", end);
  screen.addEventListener("pointerleave", () => {
    mouse = null;
    draw();
  });
  screen.addEventListener("wheel", (e) => {
    e.preventDefault();
    const r = screen.getBoundingClientRect();
    setZoom(zoom * Math.pow(1.0015, -e.deltaY), { sx: e.clientX - r.left, sy: e.clientY - r.top });
  }, { passive: false });

  window.addEventListener("keydown", (e) => {
    const t = e.target as HTMLElement;
    const typing = t instanceof HTMLInputElement && (t.type === "text" || t.type === "number");
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      void save();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      const u = undo.pop();
      if (u) {
        model.assets.masks[u.color] = u.data;
        if (u.color === color) maskEdited();
        else model.invalidateMask(u.color);
      }
      return;
    }
    if (typing || t instanceof HTMLSelectElement) return;
    if (e.key === " ") {
      e.preventDefault();
      if (!flicker) {
        flicker = true;
        draw();
      }
    } else if (e.key >= "1" && e.key <= "6") setView((["ours", "scan", "wipe", "diff", "side", "many"] as View[])[+e.key - 1]!);
    else if (e.key.toLowerCase() === "m") {
      const order: Overlay[] = ["off", "tint", "edge", "mask"];
      overlay = order[(order.indexOf(overlay) + 1) % order.length]!;
      $<HTMLSelectElement>("overlay").value = overlay;
      buildOverlay();
      draw();
    } else if (e.key.toLowerCase() === "p") setPainting(!painting);
    else if (e.key === "[" || e.key === "]") {
      const s = $<HTMLInputElement>("bsize");
      s.value = String(Math.max(1, Math.min(80, +s.value + (e.key === "]" ? 2 : -2))));
      $("bsizev").textContent = s.value;
      draw();
    } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      const i = refs.indexOf(refFile);
      const n = refs[(i + (e.key === "ArrowRight" ? 1 : -1) + refs.length) % refs.length];
      if (n) void setRef(n);
    }
  });
  window.addEventListener("keyup", (e) => {
    if (e.key === " " && flicker) {
      flicker = false;
      draw();
    }
  });
  window.addEventListener("resize", draw);
  window.addEventListener("beforeunload", (e) => {
    if (dirty.tuning || dirty.masks.size) e.preventDefault();
  });

  for (const b of document.querySelectorAll<HTMLButtonElement>("#modes button")) b.addEventListener("click", () => setView(b.dataset.view as View));
  for (const b of document.querySelectorAll<HTMLButtonElement>("#zooms button")) b.addEventListener("click", () => setZoom(+b.dataset.zoom!));
  $<HTMLInputElement>("wipe").addEventListener("input", (e) => {
    wipe = +(e.target as HTMLInputElement).value;
    draw();
  });
  $<HTMLSelectElement>("overlay").addEventListener("change", (e) => {
    overlay = (e.target as HTMLSelectElement).value as Overlay;
    buildOverlay();
    draw();
  });
  $<HTMLSelectElement>("color").addEventListener("change", (e) => void setColor((e.target as HTMLSelectElement).value as ColorName));
  $<HTMLSelectElement>("ref").addEventListener("change", (e) => void setRef((e.target as HTMLSelectElement).value));
  $("paint").addEventListener("click", () => setPainting(!painting));
  $("save").addEventListener("click", () => void save());
  $("revert").addEventListener("click", () => {
    if (!(dirty.tuning || dirty.masks.size) || confirm("Drop unsaved changes and reload from disk?")) {
      dirty.tuning = false;
      dirty.masks.clear();
      location.reload();
    }
  });
  $("undo").addEventListener("click", () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true })));
  $("automask").addEventListener("click", async () => {
    const auto = await bannerPlane(`${DIR}/mask_${color}.auto.png?${Date.now()}`);
    if (!auto) return alert(`No mask_${color}.auto.png`);
    const raw = rawMask();
    if (raw) undo.push({ color, data: raw.slice() });
    model.assets.masks[color] = auto;
    maskEdited();
  });
  for (const [id, out] of [["bsize", "bsizev"], ["bhard", "bhardv"], ["bstr", "bstrv"]]) {
    $<HTMLInputElement>(id!).addEventListener("input", (e) => {
      $(out!).textContent = (e.target as HTMLInputElement).value;
      draw();
    });
  }
}

// --- start ---------------------------------------------------------------------------------------

async function init(): Promise<void> {
  const [assets, symbols, , data, fitJson] = await Promise.all([
    loadFrameAssets(),
    loadSymbols(),
    loadFonts(),
    loadCardData(),
    fetch(`${DIR}/fit.json`).then((r) => (r.ok ? r.json() : {})),
  ]);
  if (!assets.banner) {
    $("loading").textContent = "No assets/portrait/banner/tuning.json — run python tools/extract/banner.py first.";
    return;
  }
  res = { compositor: new FrameCompositor(assets), symbols };
  model = res.compositor.banner!;
  fit = fitJson as typeof fit;
  byFile = data.byFile;
  scanFiles = data.scans;

  const colorSel = $<HTMLSelectElement>("color");
  for (const c of Object.keys(tuning().colors)) colorSel.add(new Option(c, c));
  installInput();
  setView("wipe");
  setZoom(1);
  let start: ColorName = "duration";
  try {
    const saved = localStorage.getItem("tune.color") as ColorName | null;
    if (saved && tuning().colors[saved]) start = saved;
  } catch { /* ignore */ }
  if (!tuning().colors[start]) start = Object.keys(tuning().colors)[0] as ColorName;
  await setColor(start);
  $("loading").remove();
  // debugging handle for the console
  Object.assign(window, { __tune: { model, res, tuning, setColor, setRef, setView, setZoom, draw } });
}

init().catch((e) => {
  $("loading").textContent = `Error: ${e instanceof Error ? e.message : e}`;
  console.error(e);
});
