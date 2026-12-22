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
import { toCardDoc } from "../editor/model";
import { alignedScan, docFor, loadCardData, loadReg, applyFit, applyTitle, loadFits, loadTitles, savedDoc, saveDoc, scanArt } from "./cards";
import { renderCard, type Resources } from "../render/card";
import { CARD_H, CARD_W } from "../render/frame";
import type { RenderInfo } from "../render/info";
import { LANDSCAPE_H, LANDSCAPE_W, landscapeType, renderLandscape, type LandscapeResources } from "../render/landscape";
import { loadBitmap } from "../assets/browser";
import { compareText, formatComparison } from "./measure";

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
  const [{ byFile, scans }, reg, fits, titles] = await Promise.all([loadCardData(), loadReg(), loadFits(), loadTitles()]);

  let scan: HTMLCanvasElement | undefined;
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

  /** Loads a scan and its card; the scan's own art window becomes the art. */
  const load = async (name: string) => {
    const file = name.endsWith(".jpg") ? name : `${name}.jpg`;
    scan = alignedScan(await loadBitmap(`/research/ref/${encodeURIComponent(file)}`), reg[file]?.M);
    const rec = byFile.get(file);
    const saved = await savedDoc(file.replace(/\.jpg$/, ""));
    if (saved ?? rec) app.editor.load(saved ?? applyTitle(applyFit(docFor(rec!), fits[file.replace(/\.jpg$/, "")]), titles[file.replace(/\.jpg$/, "")]));
    app.setArt(scanArt(scan));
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
    const pairs: [HTMLCanvasElement, HTMLCanvasElement][] = [];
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

  /** ?ref=…: compare controls, and saving a corrected version that the dashboard uses. */
  const refBar = (name: string) => {
    const bar = document.createElement("div");
    bar.id = "refbar";
    bar.dataset.keepFocus = "";
    const range = Object.assign(document.createElement("input"), { type: "range", min: "0", max: "1", step: "0.005", value: String(amount), title: "Move the comparison" });
    const sel = document.createElement("select");
    for (const [v, t] of [["wipe", "Wipe"], ["blend", "Blend"], ["difference", "Difference"], ["off", "Ours only"]] as const) sel.append(new Option(t, v));
    const update = () => void setMode(sel.value as Mode, Number(range.value));
    range.addEventListener("input", update);
    sel.addEventListener("change", update);
    const msg = document.createElement("span");
    const button = (text: string, title: string, on: () => Promise<string>) => {
      const b = Object.assign(document.createElement("button"), { type: "button", textContent: text, title });
      b.addEventListener("click", () => void on().then((m) => (msg.textContent = m), (e) => (msg.textContent = String(e))));
      return b;
    };
    bar.append(
      sel, range,
      button("Save this version", "Use this text and layout for this card from now on (research/cards)", async () => (await saveDoc(name, app.editor.doc), "Saved")),
      button("Back to card data", "Delete the saved version", async () => {
        if (!confirm(`Discard the saved version of ${name}?`)) return "";
        await saveDoc(name, null);
        await ref(name);
        return "Restored";
      }),
      Object.assign(document.createElement("a"), { href: "/dashboard.html", textContent: "Dashboard" }),
      msg,
    );
    document.body.append(bar);
  };

  Object.assign(window, {
    __dcg: {
      ...app, scans, ref, mode: setMode, compare, renderNow, save, sheet, getScan: () => scan,
      doc: () => app.editor.doc,
    },
  });

  const q = new URLSearchParams(location.search).get("ref");
  if (q) {
    await ref(q);
    refBar(q.replace(/\.jpg$/, ""));
  }
}
