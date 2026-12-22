import { landscapePlates, loadFonts, loadIcons, loadOverlays, loadPlates, loadSymbols } from "./assets/browser";
import { Editor } from "./editor/editor";
import { newDoc, noteIds, toCardDoc, type EditorDoc } from "./editor/model";
import { renderCard, type Resources } from "./render/card";
import { CARD_H, CARD_W } from "./render/frame";
import { PlateCompositor } from "./render/plates";
import type { RenderInfo } from "./render/info";
import { LANDSCAPE_H, LANDSCAPE_W, landscapeType, renderLandscape, type LandscapeResources } from "./render/landscape";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>("card");
const ctx = canvas.getContext("2d")!;
const status = $<HTMLParagraphElement>("status");
const wrap = $<HTMLDivElement>("wrap");

const DOC_KEY = "dcg.doc";
const ART_KEY = "dcg.art";

type Art = ImageBitmap | HTMLCanvasElement;
let res: Resources;
let landRes: LandscapeResources;
let art: Art | undefined;
let editor: Editor;
/** Dev tools draw on the card after each render (the hidden compare view). */
let afterRender: ((ctx: CanvasRenderingContext2D, info: RenderInfo) => void) | null = null;

// --- rendering -------------------------------------------------------------------------------

let rendering = false;
let dirty = false;
async function render(): Promise<void> {
  if (rendering) {
    dirty = true;
    return;
  }
  rendering = true;
  try {
    do {
      dirty = false;
      const doc = toCardDoc(editor.doc);
      const land = landscapeType(doc.types);
      const [w, h] = land ? [LANDSCAPE_W, LANDSCAPE_H] : [CARD_W, CARD_H];
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        fitStage();
      }
      const info = land ? await renderLandscape(ctx, doc, landRes, art) : await renderCard(ctx, doc, res, art);
      afterRender?.(ctx, info);
      editor.setInfo(info);
    } while (dirty);
  } catch (e) {
    showError(e);
  } finally {
    rendering = false;
  }
  scheduleSave();
}

/** The card fills the window (with room above it for the context toolbar). */
function fitStage(): void {
  const stage = $("stage");
  const availW = stage.clientWidth - 48;
  const availH = stage.clientHeight - 36 - 40;
  const aspect = canvas.width / canvas.height;
  const w = Math.max(120, Math.floor(Math.min(availW, availH * aspect)));
  canvas.style.width = `${w}px`;
  canvas.style.height = `${Math.round(w / aspect)}px`;
  editor?.draw();
}

// --- saving ------------------------------------------------------------------------------------

let saveTimer = 0;
function scheduleSave(): void {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    try {
      localStorage.setItem(DOC_KEY, JSON.stringify(editor.doc));
    } catch {
      /* storage full or unavailable: the card just isn't remembered */
    }
  }, 400);
}

function loadSaved(): EditorDoc | null {
  try {
    const raw = localStorage.getItem(DOC_KEY);
    const doc = raw ? (JSON.parse(raw) as EditorDoc) : null;
    if (doc?.v !== 1) return null;
    noteIds(doc);
    return { ...newDoc(), ...doc };
  } catch {
    return null;
  }
}

/** Remembers the art across visits (when it fits in storage). */
function storeArt(blob: Blob): void {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const url = String(reader.result);
      if (url.length < 4_500_000) localStorage.setItem(ART_KEY, url);
      else localStorage.removeItem(ART_KEY);
    } catch {
      /* too big to remember */
    }
  };
  reader.readAsDataURL(blob);
}

async function setArtFromFile(f: File): Promise<void> {
  art = await createImageBitmap(f);
  void render();
  storeArt(f);
}

/** Loads art from a link. The site must allow it (CORS), or the PNG download would break. */
async function setArtFromUrl(url: string): Promise<void> {
  let blob: Blob;
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    blob = await r.blob();
  } catch {
    throw new Error("Couldn't load that link (the site may not allow it). Download the image and upload the file instead.");
  }
  try {
    art = await createImageBitmap(blob);
  } catch {
    throw new Error("That link isn't an image.");
  }
  void render();
  storeArt(blob);
}

function clearArt(): void {
  art = undefined;
  try {
    localStorage.removeItem(ART_KEY);
  } catch {
    /* ignore */
  }
  void render();
}

async function loadSavedArt(): Promise<void> {
  try {
    const url = localStorage.getItem(ART_KEY);
    if (url) art = await createImageBitmap(await (await fetch(url)).blob());
  } catch {
    /* ignore */
  }
}

function showError(e: unknown): void {
  status.textContent = `Error: ${e instanceof Error ? e.message : String(e)}`;
  console.error(e);
}

// --- start -------------------------------------------------------------------------------------

async function init(): Promise<void> {
  wrap.classList.add("hidden");
  const [assets, symbols, missing, overlays, icons] = await Promise.all([loadPlates(), loadSymbols(), loadFonts(), loadOverlays(), loadIcons(), loadSavedArt()]);
  res = { compositor: new PlateCompositor(assets), symbols, overlays, icons };
  landRes = { plate: landscapePlates(), symbols, icons };
  if (missing.length) status.textContent = `Missing fonts in fonts/: ${missing.join(", ")}`;

  const fileInput = $<HTMLInputElement>("art");
  editor = new Editor(loadSaved() ?? newDoc(), {
    wrap,
    canvas,
    overlay: $<HTMLCanvasElement>("overlay"),
    boxes: $("boxes"),
    input: $<HTMLTextAreaElement>("input"),
    caret: $("caret"),
    toolbar: $("toolbar"),
    onChange: () => void render(),
    pickArt: () => fileInput.click(),
    artFromUrl: setArtFromUrl,
    artFromFile: setArtFromFile,
    clearArt,
    hasArt: () => !!art,
  });

  fileInput.addEventListener("change", () => {
    const f = fileInput.files?.[0];
    if (f) void setArtFromFile(f);
    fileInput.value = "";
    editor.setArtActive(false);
  });
  $("art-btn").addEventListener("click", () => fileInput.click());
  $("download").addEventListener("click", () => {
    canvas.toBlob((b) => {
      if (!b) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(b);
      a.download = `${toCardDoc(editor.doc).title.trim() || "card"}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
  });
  $("new").addEventListener("click", () => {
    if (!confirm("Reset the card? Everything on it will be cleared.")) return;
    clearArt();
    editor.load(newDoc());
  });
  // drop an image anywhere to use it as art
  window.addEventListener("dragover", (e) => {
    if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
  });
  window.addEventListener("drop", (e) => {
    const f = [...(e.dataTransfer?.files ?? [])].find((x) => x.type.startsWith("image/"));
    if (!f) return;
    e.preventDefault();
    void setArtFromFile(f);
  });
  window.addEventListener("resize", fitStage);

  fitStage();
  await render();
  $("loading").remove();
  wrap.classList.remove("hidden");
  fitStage();

  if (import.meta.env.DEV) {
    const { installDevTools } = await import("./dev/compare");
    await installDevTools({
      editor,
      res,
      landRes,
      canvas,
      getArt: () => art,
      setArt: (a) => (art = a),
      setAfterRender: (f) => (afterRender = f),
      render,
    });
  }
}

init().catch(showError);
