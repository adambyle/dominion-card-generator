// Starts the app and ties its parts together: the library (sets, cards, art), the editor on the
// card, the renderer, and the panes around it.

import { landscapePlates, loadFonts, loadFormats, loadIcons, loadOverlays, loadPlates, loadShadowFrame, loadSymbols } from "./assets/browser";
import { showDisclosure } from "./app/about";
import { offerSupport, showSupport } from "./app/support";
import { backFromGoogle, setAccountActions, showAccount, showLogin } from "./app/account";
import { ControlPane } from "./app/controls";
import { download, fileName, pickFiles, pickImage, remember, saveSetFile } from "./app/files";
import { makeIcon } from "./app/icons";
import { inspect, setScroll, showArrow, type RandomizerActions } from "./app/inspector";
import { Sidebar } from "./app/sidebar";
import { openPalette, type Entry } from "./app/palette";
import { face } from "./app/faces";
import { askPrint } from "./app/print";
import { saveImages } from "./app/images";
import { collage } from "./app/collage";
import { backKind as kindOfBack, DOMINION_BACKS, printScope, setScopes, savePrint, type BackKind } from "./app/sides";
import { Places, type Place } from "./app/places";
import { PrintPage, StylePage, type PileRow, type StylePart } from "./app/setpage";
import { inspectSet } from "./app/setpane";
import { showSets, showTrash, trashName, type SharedWithMe } from "./app/setlist";
import { showShare, type Allowed, type LinkSharing } from "./app/share";
import { Panes } from "./app/panes";
import { splitter } from "./app/splitter";
import { keepColors, putColors, setActionColor, setColor, type AnyColor, type ColorSlot } from "./editor/cardcolors";
import { simpleLook, Tuner } from "./app/tuner";
import { cardsText, editMenu, cardPartMenu, fileMenu, insertMenu, pickSymbol, rulesEditMenu, rulesInsertMenu, type MenuActions } from "./app/menus";
import { RulesPage, type SymbolPicture } from "./app/rulespage";
import { askExport, isImage, type ImageFormat } from "./app/export";
import { helpMenu, showExportGuide, showHelp, showPrintGuide } from "./app/help";
import { askOldFile, getPictures, showLost, type Lost } from "./app/oldcards";
import { Overview, THUMB, type Tab } from "./app/overview";
import { CloudPage, type PictureRow } from "./app/cloudpage";
import { Views, VIEWS, type View } from "./app/views";
import { h, showPage, askChoice, askList, askText, icon, dismissMenu, menuBar, openMenu, progress, toast, canUndoToast, undoToast, type MenuItem } from "./app/ui";
import { loadPrefs, showPreferences } from "./app/preferences";
import { pref } from "./editor/prefs";
import { START_ROOM, StartWindow, wasStarted } from "./app/start";
import { Viewport } from "./app/viewport";
import { uniqueNames, unzip, Zip } from "./app/zip";
import { makeApi } from "./cloud/api";
import { needsShrinking, shrinkPicture } from "./cloud/picture";
import { picturesIn } from "./cloud/records";
import { Cloud, type SetStorage } from "./cloud/sync";
import { changesOf } from "./editor/changes";
import { Editor, type EditorHost, type SymbolChoice } from "./editor/editor";
import { addOutside, recordIn, type History } from "./editor/history";
import { colorOf, initials, oncePerName, showBadges } from "./app/people";
import { CUTS } from "./render/shapes";
import { cardTypes, colorsShown, colorTypes, cutOf, isShadow, lies, newDoc, ownIconId, ownIconKey, ownSymbolsOf, shadowPlace, shadowText, shapeOf, shownTypes, type EditorDoc, type SetStyle } from "./editor/model";
import { wordingHints } from "./editor/wording";
import { checkCard } from "./library/check";
import { cleanDoc } from "./library/clean";
import { memoryStore, openStore } from "./library/db";
import { mention, partnerOf, scrollName, type Partner } from "./library/partners";
import { KNOWN_TYPES, loadRealCards, startFrom, type RealCard } from "./library/realcards";
import { readOldCards, type OldCards } from "./library/oldcards";
import { allCredits, autoRandomizer, pileIn, randomizerIn, sayPile, topArt, unnamed } from "./library/randomizer";
import { copiesInGame, copiesOf, SIZES, usualCopies } from "./library/sheet";
import { arrange } from "./library/stats";
import { applyDefaults, byFolder, byName, cardName, Library, picturesOf, sameType, setPictures, symbolKey, TRASH_DAYS, withoutNew, type Bundle, type CardRecord, type SetRecord, type TrashRecord, type VersionRecord } from "./library/library";
import { cardsIn, readCards, readSetFiles, takeIn, takeVersions, writeCards, writeSetFiles, type NamedFile, type ReadCard, type SetFiles } from "./library/cardfile";
import { RULES_MOST, symbolsInRules } from "./library/ruletext";
import { CARD_FILE_EXT, importSet, readCardsFile, readSetFile, writeCardsFile, SET_FILE_EXT, writeSetFile } from "./library/setfile";
import { drawDoc, drawnSize } from "./editor/draw";
import type { Resources } from "./render/card";
import type { FormatResources } from "./render/formats";
import { CARD_H, CARD_W, PlateCompositor } from "./render/plates";
import type { ColorName } from "./render/colors";
import type { RenderInfo } from "./render/info";
import { isOwnColor, ownColorKey, type OwnColor } from "./render/recolor";
import { numeralSize, SYMBOL_ASPECT } from "./text/layout";
import { isOwnSym, numbered, type OwnSym, type Sym } from "./text/markup";
import { drawSymbol, ownSymbol } from "./text/paint";
import type { Command, Value } from "./usage/catalog";
import { command, count, countOnce, failing, finish, firstEdit, loggedIn, startCounting, viewing } from "./usage/count";
import { formatOf } from "./usage/names";
import { shapeOfLibrary, shapeOfSet } from "./usage/shape";
import { drawScaled } from "./render/scale";
import { renderShadowBack } from "./render/shadow";
import { LANDSCAPE_LOOKS, type LandscapeResources, type LandscapeType } from "./render/landscape";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>("card");
const ctx = canvas.getContext("2d")!;
const stage = $("stage");

type Art = ImageBitmap | HTMLCanvasElement;
let res: Resources;
let landRes: LandscapeResources;
let formats: FormatResources;
let lib: Library;
let cloud: Cloud;
let editor: Editor;
let viewport: Viewport;
const startWindow = new StartWindow(() => makeStartRoom());
/** The card moves over for the Getting started window, which isn't shown in Rules. */
function makeStartRoom(): void {
  viewport.aside = startWindow.isOpen && !rulesOpen ? START_ROOM : 0;
  viewport.layout();
}
/** From the menu; it is beside the card, so the other views make way. */
const showStart = () => {
  showView("card");
  startWindow.open();
};
let sidebar: Sidebar;
let pane: ControlPane;
let overview: Overview;
let views: Views;
let places: Places | null = null;
let rules: RulesPage;
/** The rules about the open card are beside it. */
let rulesOpen = false;
/** Open while the user adjusts one of the set's colors. */
let tuner: Tuner | null = null;

let openId = "";
let versions: VersionRecord[] = [];
/** Undo steps of the cards opened in this visit. */
const histories = new Map<string, History>();
/** Dev tools show real cards: those are never saved, and bring their own art. */
let detached = false;
let devArt: Art | undefined;
/** The art on the card as last drawn. */
let shownArt: Art | undefined;
/** The picture of the open card that isn't in this browser. */
let awayArt = "";
let afterRender: ((ctx: CanvasRenderingContext2D, info: RenderInfo) => void) | null = null;

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** Runs something the user asked for; a failure is shown, not swallowed. */
function run(p: Promise<unknown>): void {
  p.catch((e: unknown) => {
    console.error(e);
    toast(errorText(e));
  });
}

// --- art -----------------------------------------------------------------------------------------

/** Decoded art and icons of the last few cards. */
const bitmaps = new Map<string, Promise<ImageBitmap | undefined>>();

function artFor(id: string): Promise<ImageBitmap | undefined> {
  let p = bitmaps.get(id);
  if (!p) p = lib.art(id).then((b) => (b ? createImageBitmap(b) : undefined)).catch(() => undefined);
  bitmaps.delete(id);
  bitmaps.set(id, p); // most recently used last
  if (bitmaps.size > 10) bitmaps.delete(bitmaps.keys().next().value!);
  return p;
}

/** Pictures of cards that are here already have just come. */
function picturesCame(): void {
  bitmaps.clear();
  symbolPictures.clear();
  for (const [id, url] of urls) if (!url) urls.delete(id);
  picturesSeen++;
  drawnIssues = new WeakMap();
  overview.redraw();
  void render();
  refresh();
}

const nameOfFile = (f: File, or: string) => f.name.replace(/\.[^.]*$/, "").trim() || or;

/** Adds a set icon of the user's own to the set, and puts it on the card, or makes it the set's when that was
 *  asked for. */
async function addIcon(to: "card" | "set" | "list"): Promise<void> {
  const file = await pickImage(), card = openId;
  if (!file) return;
  const id = await lib.addArt(await makeIcon(file));
  count("own", "icon");
  await lib.addIcon(setOf(card), { id, name: nameOfFile(file, "Your icon") });
  if (to === "set") await setSetIcon(ownIconKey(id));
  else if (to === "card" && openId === card) editor.change("Set icon", (d) => (d.icon = ownIconKey(id)));
  refresh();
}

async function removeIcon(key: string): Promise<void> {
  const setId = setOf(), was = lib.set(setId)?.icons ?? [];
  await lib.updateSet(setId, { icons: was.filter((i) => ownIconKey(i.id) !== key) });
  refresh();
  toast("Icon removed from the set", { label: "Undo", on: () => run(lib.updateSet(setId, { icons: was }).then(refresh)) });
}

const NOT_IMAGE = "This browser can't open that file as an image.";
async function checkImage(blob: Blob): Promise<void> {
  try {
    (await createImageBitmap(blob)).close();
  } catch {
    throw new Error(NOT_IMAGE);
  }
}

async function setArt(blob: Blob, how: Value<"art">): Promise<void> {
  const card = openId;
  await checkImage(blob);
  const id = await lib.addArt(blob);
  if (openId !== card) return; // another card was opened meanwhile
  endTuning();
  devArt = undefined;
  count("art", how);
  editor.change(editor.doc.art ? "Replace art" : "Add art", (d) => (d.art = { id }));
}

/** Loads art from a link. The site must allow it (CORS), or the PNG download would break. */
async function setArtFromUrl(url: string): Promise<void> {
  let blob: Blob;
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    blob = await r.blob();
  } catch {
    throw new Error("Couldn't load that link (the site may block access). Download the image and use the file instead.");
  }
  await setArt(blob, "link");
}

/** A new card for each image (dropped or pasted in the overview). */
async function cardsFromImages(files: File[], how: Value<"art">): Promise<void> {
  const setId = setOf(), ids: string[] = [], good: File[] = [];
  for (const f of files) if (await checkImage(f).then(() => true, () => false)) good.push(f);
  if (!good.length) throw new Error(NOT_IMAGE);
  const bad = files.length - good.length;
  for (const f of good) {
    ids.push((await lib.addCard(setId, { ...emptyCard(setId), art: { id: await lib.addArt(f) } })).id);
  }
  count("art", how);
  selectCards(ids);
  const made = ids.length === 1 ? "Created a card with this art" : `Created ${ids.length} cards with this art`;
  toast(bad ? `${made}. ${bad} ${bad === 1 ? "file can't be opened as an image" : "files can't be opened as images"} this browser can open.` : made, { label: "Undo", on: () => run(deleteCards(ids, false)) });
}

const imagesIn = (files: Iterable<File>) => [...files].filter((f) => f.type.startsWith("image/"));

function pasteArt(data: DataTransfer): boolean {
  const files = imagesIn(data.files);
  if (files.length) {
    run(overview.isOpen ? cardsFromImages(files, "paste") : setArt(files[0]!, "paste"));
    return true;
  }
  if (overview.isOpen) return false;
  const link = data.getData("text/plain").trim();
  if (!editor.artActive || !/^(https?|data):\S+$/.test(link)) return false;
  run(setArtFromUrl(link));
  return true;
}

/** Paste from a menu. Not every browser lets a page read the clipboard; the keys always work. */
async function pasteFromMenu(): Promise<void> {
  let image: Blob | undefined, text = "";
  try {
    for (const it of await navigator.clipboard.read()) {
      const type = it.types.find((t) => t.startsWith("image/"));
      if (type) image ??= await it.getType(type);
      if (it.types.includes("text/plain")) text ||= await (await it.getType("text/plain")).text();
    }
  } catch (e) {
    console.error(e);
    return toast("The browser blocked pasting from the menu. Press Ctrl+V instead.");
  }
  if (rules.active && text) return rules.pasteText(text);
  if (editor.st && text) return editor.pasteText(text);
  if (image) return overview.isOpen ? cardsFromImages([new File([image], "Pasted image", { type: image.type })], "paste") : setArt(image, "paste");
  if (editor.artActive && /^(https?|data):\S+$/.test(text.trim())) return setArtFromUrl(text.trim());
  toast(text ? "Click a text on the card first, then paste" : "Nothing to paste");
}

// --- rendering -------------------------------------------------------------------------------------

let rendering: Promise<void> | null = null;
let dirty = false;

/** Draws a document into a canvas, which gets the size of the card. */
async function paint(target: CanvasRenderingContext2D, doc: EditorDoc, art: Art | undefined, style: SetStyle, onSize?: () => void): Promise<RenderInfo> {
  await needSymbols(ownSymbolsOf(doc));
  const [w, h] = drawnSize(doc);
  if (target.canvas.width !== w || target.canvas.height !== h) {
    target.canvas.width = w;
    target.canvas.height = h;
    onSize?.();
  }
  return drawDoc(target, doc, style, { portrait: res, landscape: landRes, formats }, art);
}

/** A card of the library, drawn apart from the open one. */
async function draw(doc: EditorDoc, style = styleOf(), before?: (ctx: CanvasRenderingContext2D) => void): Promise<HTMLCanvasElement> {
  const c = document.createElement("canvas");
  before?.(c.getContext("2d")!);
  const art = doc.art ? await artFor(doc.art.id) : undefined;
  const info = await paint(c.getContext("2d")!, doc, art, style);
  drawnIssues.set(doc, checkCard(doc, { info, art }).map((i) => i.text));
  return c;
}

let shadowFrame: Promise<ImageBitmap> | undefined;
/** The back of a Shadow card, without the black margin, like `draw`. */
async function drawShadowBack(doc: EditorDoc): Promise<HTMLCanvasElement> {
  shadowFrame ??= loadShadowFrame().catch((e) => {
    shadowFrame = undefined; // tried again next time
    throw e;
  });
  const [frame, art] = await Promise.all([shadowFrame, doc.art && artFor(doc.art.id)]);
  const c = h("canvas", { width: CARD_W, height: CARD_H });
  renderShadowBack(c.getContext("2d")!, frame, art, shadowPlace(doc), shadowText(doc));
  return c;
}

async function drawThumb(doc: EditorDoc, into: HTMLCanvasElement): Promise<void> {
  const full = await draw(doc);
  const k = THUMB / Math.max(full.width, full.height);
  into.width = Math.round(full.width * k);
  into.height = Math.round(full.height * k);
  const g = into.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  drawScaled(g, full, 0, 0, into.width, into.height);
  full.width = 0; // gives its memory back at once
}

/** Draws the card; resolves when the canvas shows the latest document. */
function render(): Promise<void> {
  dirty = true;
  scheduleSave();
  rendering ??= (async () => {
    try {
      while (dirty) {
        dirty = false;
        const { art: ref } = editor.doc;
        const art = devArt ?? (ref ? await artFor(ref.id) : undefined);
        if (dirty) continue;
        const info = await paint(ctx, editor.doc, art, styleOf(), () => viewport.layout());
        shownArt = art;
        awayArt = ref && !art ? ref.id : "";
        afterRender?.(ctx, info);
        editor.setInfo(info);
      }
    } catch (e) {
      console.error(e);
      count("error", "draw");
      toast(`Couldn't draw the card: ${errorText(e)}`);
    } finally {
      rendering = null;
    }
  })();
  return rendering;
}

async function cardImage(): Promise<Blob> {
  await render();
  return png(canvas);
}

function png(c: HTMLCanvasElement): Promise<Blob> {
  return new Promise((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error("Couldn't make the image."))), "image/png"));
}

async function copyImage(ids = shownIds()): Promise<void> {
  if (ids.length !== 1) return toast("Select one card to copy its image");
  await copyPicture(overview.isOpen || ids[0] !== openId ? flush().then(() => draw(lib.card(ids[0]!)!.doc)).then(png) : cardImage());
  finish();
  toast("Card image copied");
}

async function copyPicture(image: Promise<Blob>): Promise<void> {
  try {
    // the promise goes in directly: the browser wants the copy to start with the click
    await navigator.clipboard.write([new ClipboardItem({ "image/png": image })]);
  } catch (e) {
    console.error(e);
    count("error", "copy");
    await image; // if that is what failed, its own message
    throw new Error("The browser blocked copying. Use Export instead.");
  }
}

const picturesAre = (n: number) => (n === 1 ? "1 picture isn’t" : `${n} pictures aren’t`);
/** Asks before a set or some of its cards are drawn or saved without pictures that aren't in this browser. */
async function goOnWithout(setId: string, ids?: readonly string[]): Promise<boolean> {
  let lack = await lib.lacking(setId);
  if (ids && lack.length) {
    const shown = new Set(ids.flatMap((id) => picturesOf(lib.card(id)!.doc)));
    lack = lack.filter((p) => shown.has(p));
  }
  return !lack.length || !!(await askChoice("Continue without all pictures?", `${picturesAre(lack.length)} in this browser. ${lack.length === 1 ? "Its place stays" : "Their places stay"} empty. See the Cloud view of the set.`, [{ label: "Continue", value: "yes", primary: true }]));
}

/** The address of a shared set. The server sees the id of a set's link, to name the set in chats, but not that of a single person's. */
const sharedAt = (link: string) => (link.startsWith("p") ? `${new URL(import.meta.env.DEV ? "share.html" : "share", location.href)}#${link}` : `${new URL(`share/${link}`, location.href)}`);
/** The link to a set and the people it is shared with, for the Share window. */
function linkOf(id: string): LinkSharing {
  const path = `sets/${encodeURIComponent(id)}/link`;
  const state = ({ link, people, ...allowed }: { link: string | null; people: { id: string; who: string; edit: boolean }[] } & Allowed) => ({ address: link && sharedAt(link), people: people.map((p) => ({ ...p, address: sharedAt(p.id) })), ...allowed });
  return {
    where: () => (!cloud.user ? "out" : cloud.has(id) ? "cloud" : "here"), noPictures: () => !!lib.set(id)?.noPictures,
    logIn: () => showLogin("Log in or create an account to share sets online.", () => run(shareSet(id))),
    keep: async () => {
      await keepSet(id);
      return cloud.has(id);
    },
    addPictures: () => setCloudPictures(id, true),
    read: async () => state(await cloud.api.call("GET", path)),
    make: async () => {
      await flush();
      await cloud.settle(id); // what was changed last, and all its pictures, are to be there when the link is opened
      return state(await cloud.api.call("POST", path, {}));
    },
    add: async (who, edit) => {
      await flush();
      await cloud.settle(id);
      const now = state(await cloud.api.call("POST", `sets/${encodeURIComponent(id)}/people`, { who, edit }));
      void cloud.look(); // whether others edit it
      return now;
    },
    letEdit: async (person, edit) => {
      await cloud.api.call("POST", `people/${person}`, { edit });
      void cloud.look();
      return state(await cloud.api.call("GET", path));
    },
    remove: async (person) => {
      await cloud.api.call("DELETE", `people/${person}`);
      void cloud.look();
      return state(await cloud.api.call("GET", path));
    },
    allow: async (what) => state(await cloud.api.call("POST", `sets/${encodeURIComponent(id)}/allow`, what)),
    end: () => cloud.api.call("DELETE", path),
    agents: () => cloud.api.call("GET", `sets/${encodeURIComponent(id)}/agents`),
    giveAgents: async (on) => {
      if (on) {
        await flush();
        await cloud.settle(id);
      }
      const now = await cloud.api.call<Awaited<ReturnType<LinkSharing["giveAgents"]>>>(on ? "POST" : "DELETE", `sets/${encodeURIComponent(id)}/agents`);
      void cloud.look(); // it is edited live from now on, or not any more
      return now;
    },
  };
}

/** The Share window, with a set as it is now. */
async function shareSet(setId = setOf()): Promise<void> {
  await flush();
  const looks = styleOf(setId), docs = lib.cardsOf(setId).map((c) => structuredClone(c.doc));
  if (!docs.length) return toast("No cards to share");
  if (!(await goOnWithout(setId))) return;
  showShare({
    ...(cloudOn() && !cloud.ownerOf(setId) ? { link: linkOf(setId) } : {}),
    name: lib.set(setId)!.name, cuts: docs.map(cutOf),
    draw: (i) => draw(docs[i]!, looks), encode: png, copy: copyPicture, more: () => run(exportSet(setId)),
  });
}

/** Saves cards as pictures: one as it is, more in a ZIP file, or as the pages of a PDF. */
async function exportCards(ids: string[], format: ImageFormat = "png"): Promise<void> {
  if (!ids.length) return toast("No cards to export");
  await flush();
  const setId = setOf(ids[0]), many = ids.length > 1;
  // as they are now: editing can go on meanwhile
  const docs = ids.map((id) => structuredClone(lib.card(id)!.doc)), looks = styleOf(setId);
  if (!many && format === "png") {
    download(await png(await draw(docs[0]!, looks)), `${fileName(cardName(docs[0]!), "card")}.png`);
    return finish();
  }
  const p = progress(many ? `Exporting ${docs.length} cards…` : "Exporting the card…");
  let title: string | null;
  try {
    title = await saveImages(docs, lib.set(setId)!.name, format, (doc, before) => draw(doc, looks, before), p.update);
  } finally {
    p.done();
  }
  if (!title) return;
  finish();
  toast(many ? `Exported ${docs.length} cards` : `Exported ${title}`);
}

/** The Print window. It starts with these cards, or without any with the whole set; the other is offered too. */
async function printCards(ids: string[] = []): Promise<void> {
  await flush();
  const set = lib.set(setOf())!, all = lib.cardsOf(set.id).map((c) => c.id), cards = ids.length ? ids : shownIds();
  const some = cards.length > 0 && cards.length < all.length, scopes = [
    ...(some ? [printScope(lib, set.id, cards.length === 1 ? cardName(lib.card(cards[0]!)!.doc) : `${cards.length} selected cards`, cards)] : []),
    ...setScopes(lib, set.id, `Whole set: ${set.name}`),
  ];
  const at = ids.length || !some ? 0 : 1, name = (i: number) => (some && i === 0 && cards.length === 1 ? scopes[i]!.label : set.name);
  if (!(await goOnWithout(set.id, ids.length ? ids : undefined))) return;
  const o = await askPrint(scopes, at);
  if (!o) return;
  const which = scopes.findIndex((x) => x === o.scope), looks = styleOf(), p = progress("Drawing the cards…");
  let saved: boolean;
  try {
    saved = await failing("export", savePrint(lib, o.jobs, o.options, name(which), {
      card: (doc) => draw(doc, looks), shadowBack: drawShadowBack, picture: artFor, noBack: "The picture of a card back is missing. Choose it again in the Print view.",
    }, p.update));
  } finally {
    p.done();
  }
  if (!saved) return;
  finish();
  toast(o.options.way === "home" ? "Sheets saved. Print them at 100% size." : "Pictures saved", { label: "Printing guide", on: showPrintGuide });
}

/** What Print means now: the open card, the cards selected in the Gallery (the set when it's one or none), or the set. */
const printShown = () => printCards(!overview.isOpen ? [openId] : overview.tab === "cards" && overview.ids.length > 1 ? overview.ids : []);

// --- checking a set ------------------------------------------------------------------------------------

/** What was found on cards when they were drawn, by their saved document (a new object after each change). */
let drawnIssues = new WeakMap<EditorDoc, string[]>();
/** The set whose check is on show. */
let checked = "";
let checking = false;

function foundIn(setId: string): { id: string; name: string; problems: string[] }[] | null {
  if (checked !== setId) return null;
  const cards = lib.cardsOf(setId), names = cards.map((c) => cardName(c.doc));
  return cards.map((c, i) => {
    const n = wordingHints(c.doc).length;
    const twin = plainTitle(c.doc) && names.indexOf(names[i]!) !== names.lastIndexOf(names[i]!) && pref("check-twins");
    return {
      id: c.id, name: names[i]!,
      problems: [...(drawnIssues.get(c.doc) ?? []), ...(n ? [`${n} wording ${n === 1 ? "suggestion" : "suggestions"}`] : []), ...(twin ? ["Another card has this title"] : [])],
    };
  }).filter((f) => f.problems.length);
}
const plainTitle = (doc: EditorDoc) => cardName(doc) !== cardName(newDoc());

/** Draws the cards of the checked set that weren't looked at since they changed. */
async function checkSet(): Promise<void> {
  if (checking) return;
  checking = true;
  try {
    for (;;) {
      const next = overview.isOpen && checked === setOf() ? lib.cardsOf(checked).find((c) => !drawnIssues.has(c.doc)) : undefined;
      if (!next) return;
      const { doc } = next;
      drawnIssues.set(doc, []); // also when it fails: trying again would fail again
      (await draw(doc)).width = 0;
      refresh();
      await new Promise((ok) => setTimeout(ok));
    }
  } finally {
    checking = false;
    refresh();
  }
}

// --- saving ----------------------------------------------------------------------------------------

let saveTimer = 0;
let saveState: "saved" | "saving" | "failed" | "off" = "saved";

function scheduleSave(): void {
  if (detached || !openId) return;
  const saved = lib.card(openId);
  if (saved && JSON.stringify(saved.doc) !== JSON.stringify(editor.doc)) saveState = "saving";
  // others see it as it is typed
  const live = !!saved && cloud.isLive(saved.setId);
  if (!live) clearTimeout(saveTimer);
  if (!live || !saveTimer) saveTimer = window.setTimeout(() => void flush(), live ? 120 : 400);
  refresh();
}

/** Saves the open card now, and the color being adjusted. */
async function flush(): Promise<void> {
  clearTimeout(saveTimer);
  saveTimer = 0;
  saveColor();
  if (detached || !openId) return;
  try {
    await lib.saveDoc(openId, editor.doc);
    saveState = keeps ? "saved" : "off";
  } catch (e) {
    console.error(e);
    if (saveState !== "failed") count("error", "save");
    if (replaced) appReplaced();
    else if (saveState !== "failed") toast("Couldn't save. The browser's storage may be full. Save the set to a file.");
    saveState = "failed";
  }
  refresh();
}

/** Another tab has a newer version of the app, which this one can't share the library with. */
let replaced = false;
function appReplaced(): void {
  replaced = true;
  toast("The app was updated in another tab. This tab can no longer save changes.", { label: "Reload", on: () => location.reload() });
}

/** False when the browser gives no storage (some private windows). */
let keeps = true;

// --- own colors ------------------------------------------------------------------------------------

/** How a set's cards look, with the color being adjusted as it is now. */
function styleOf(setId = openId ? setOf() : ""): SetStyle {
  const style = lib.styleOf(setId);
  if (tuner?.setId === setId) style.looks[ownColorKey(tuner.now.id)] = tuner.shown.look;
  return style;
}

/** Writes the color being adjusted to the library if it changed. */
function saveColor(): void {
  if (!tuner) return;
  const { setId, now } = tuner;
  const saved = lib.set(setId)?.colors?.find((c) => c.id === now.id);
  if (lib.set(setId) && JSON.stringify(saved) !== JSON.stringify(now)) run(lib.putColor(setId, now));
}

function tune(color: OwnColor, isNew: boolean, cancel: () => void): void {
  endTuning();
  editor.clear(); // the pane is the tuner's until it is closed
  const setId = setOf();
  tuner = new Tuner(setId, color, isNew, {
    changed: redrawColor,
    done: endTuning,
    cancel: () => {
      tuner = null;
      cancel();
      void render();
      refresh();
    },
    remove: () => {
      tuner = null;
      run(removeColor(setId, color.id));
    },
  });
  refresh();
}

/** Closes the tuner and keeps the color. */
function endTuning(): void {
  if (!tuner) return;
  saveColor();
  tuner = null;
  void render();
  refresh();
}

/** The card shows the color being adjusted; in the Resources view, a preview does. */
function redrawColor(): void {
  void render();
  void drawPreview();
}

/** Starts to show a color being adjusted. In the Resources view the preview is at the top. */
function showTuning(): void {
  $("overview").scrollTop = 0;
  redrawColor();
}

/** A name no color of the set has yet. */
function freeColorName(want = "Custom color"): string {
  const names = (lib.set(setOf())?.colors ?? []).map((c) => c.name);
  let name = want;
  for (let i = 2; names.includes(name); i++) name = `${want} ${i}`;
  return name;
}

/** A new color for the open card, like the one it has. `type`: it is the color of that type from then on. */
async function newColor(slot: ColorSlot, from: AnyColor, type?: string): Promise<void> {
  const setId = setOf(), card = openId, was = keepColors(editor.doc), typesWere = lib.set(setId)?.typeColors ?? [], name = freeColorName(type);
  const like = isOwnColor(from) ? styleOf().looks[from]! : from in LANDSCAPE_LOOKS ? LANDSCAPE_LOOKS[from as LandscapeType] : await res.compositor.lookOf(from as ColorName);
  if (openId !== card) return;
  const color: OwnColor = { id: crypto.randomUUID(), name, look: simpleLook(like.banner) }, key = ownColorKey(color.id);
  count("own", type ? "type-color" : "color");
  await lib.putColor(setId, color);
  if (type) await lib.updateSet(setId, { typeColors: [...typesWere.filter((t) => !sameType(t.type, type)), { type, color: key }] });
  editor.change("New color", (d) => setColor(d, slot, key, styleOf()));
  tune(color, true, () => {
    editor.change("Cancel new color", (d) => putColors(d, was));
    run(lib.updateSet(setId, { colors: (lib.set(setId)?.colors ?? []).filter((c) => c.id !== color.id), ...(type ? { typeColors: typesWere } : {}) }));
  });
}

async function newTypeColor(slot: ColorSlot, from: AnyColor): Promise<void> {
  const card = openId, own = colorTypes(editor.doc).filter((t) => typesWithoutColor(lib.set(setOf())!, [editor.doc]).includes(t)), name = await askText("Type for the color rule", own.at(-1) ?? "", "Create");
  if (!name || openId !== card) return;
  const type = name[0]!.toUpperCase() + name.slice(1);
  if (lib.set(setOf())?.typeColors?.some((t) => sameType(t.type, type))) return toast(`${type} already has a color`);
  await newColor(slot, from, type);
}

/** Custom types on the cards of the set that it has no color for. */
const typesWithoutColor = (set: SetRecord, docs: readonly EditorDoc[]): string[] =>
  [...new Set(docs.flatMap(colorTypes))].filter((t) => !KNOWN_TYPES.has(t) && !set.typeColors?.some((x) => sameType(x.type, t))).slice(0, 8);

function tuneColor(key: string): void {
  const color = lib.set(setOf())?.colors?.find((c) => ownColorKey(c.id) === key);
  if (!color) return;
  tune(structuredClone(color), false, () => run(lib.putColor(setOf(), color)));
  if (overview.isOpen) showTuning();
}

/** Takes a color out of the set; its cards show their automatic color while it is gone. */
async function removeColor(setId: string, id: string): Promise<void> {
  const was = lib.set(setId)?.colors ?? [], color = was.find((c) => c.id === id);
  if (!color) return;
  const redraw = () => {
    void render();
    refresh();
  };
  await lib.updateSet(setId, { colors: was.filter((c) => c.id !== id) });
  redraw();
  toast(`Deleted ${color.name}`, { label: "Undo", on: () => run(lib.putColor(setId, color).then(redraw)) });
}

/** The documents of the set as they are now. */
const docsNow = () => lib.cardsOf(setOf()).map((c) => (c.id === openId && !detached ? editor.doc : c.doc));
const cardsWith = (key: string) => {
  const style = styleOf();
  return docsNow().filter((d) => colorsShown(d, style).includes(key)).length;
};

// --- what else belongs to the set --------------------------------------------------------------------

/** Changes the set; its cards may look different then. */
async function changeSet(change: Parameters<Library["updateSet"]>[1], setId = setOf()): Promise<void> {
  await lib.updateSet(setId, change);
  void render();
  refresh();
}

/** Pictures of the library shown in the panes, by id. */
const urls = new Map<string, string>();
function pictureUrl(id: string): string {
  if (!urls.has(id)) {
    urls.set(id, "");
    run(lib.art(id).then((b) => {
      if (!b) return;
      urls.set(id, URL.createObjectURL(b));
      refresh();
    }));
  }
  return urls.get(id)!;
}

/** The set's symbols for the menus, once their pictures are loaded. Tells the editor which hold a number. */
function symbolsOf(setId: string): SymbolChoice[] {
  const all = lib.set(setId)?.symbols ?? [];
  for (const s of [...numbered]) if (isOwnSym(s)) numbered.delete(s);
  for (const s of all) if (s.number) numbered.add(symbolKey(s.id));
  return all.map((s) => ({ key: symbolKey(s.id), name: s.name, src: pictureUrl(s.id) })).filter((s) => s.src);
}

/** Loads the pictures of symbols before a card with them is drawn. */
async function needSymbols(keys: OwnSym[]): Promise<void> {
  await Promise.all(keys.map(async (key) => {
    if (res.symbols[key]) return;
    const b = await lib.art(key.slice(4));
    if (b) res.symbols[key] = await createImageBitmap(b);
  }));
}

const symbolPictures = new Map<string, SymbolPicture | null>();
/** A symbol with its number, for the rules about a card. */
function symbolPicture(sym: Sym, value: string): SymbolPicture | null {
  const key = `${sym}|${value}|${isOwnSym(sym) ? styleOf().symbols?.[sym] ?? 1 : ""}`, has = symbolPictures.get(key);
  if (has !== undefined) return has;
  if (isOwnSym(sym) && !res.symbols[sym]) {
    symbolPictures.set(key, null);
    void needSymbols([sym]).then(() => {
      if (!res.symbols[sym]) return; // its picture is gone
      symbolPictures.delete(key);
      refresh();
    });
    return null;
  }
  const { aspect, size } = isOwnSym(sym) ? ownSymbol(res.symbols, styleOf().symbols, sym) : { aspect: SYMBOL_ASPECT[sym], size: 1 };
  const H = 96, c = h("canvas", { width: Math.max(1, Math.round(H * aspect)), height: H });
  drawSymbol(c.getContext("2d")!, res.symbols, sym, value, c.width / 2, H / 2, c.width, H, value ? numeralSize(sym, H) : 0);
  const made = { src: c.toDataURL(), height: 1.45 * size };
  symbolPictures.set(key, made);
  return made;
}

/** Adds a symbol to the set. `use`: puts it where the caret is, or at the end of the card's text. */
async function newSymbol(use = !overview.isOpen): Promise<void> {
  const into = rules.active ? rules : editor;
  const setId = setOf(), card = openId, file = await pickImage();
  if (!file) return;
  const id = await lib.addArt(await makeIcon(file, true)), name = nameOfFile(file, "Symbol"), key = symbolKey(id);
  count("own", "symbol");
  await lib.addSymbol(setId, { id, name });
  if (use && openId === card && !overview.isOpen) {
    await needSymbols([key]);
    into.addSymbol(key);
    toast(`Added ${name} to the set's symbols`, { label: "Adjust", on: () => openStyle("symbols") });
  }
  refresh();
}

async function removeSymbol(id: string): Promise<void> {
  const setId = setOf(), was = lib.set(setId)?.symbols ?? [], name = was.find((s) => s.id === id)?.name;
  await changeSet({ symbols: was.filter((s) => s.id !== id) });
  toast(`Removed ${name} from the set's symbols`, { label: "Undo", on: () => run(changeSet({ symbols: was }, setId)) });
}

/** For new colors, one after the other. */
const NEW_COLORS = ["#5aa39a", "#d98c9a", "#8a73b8", "#a9bf5a", "#7fb2d8", "#e08a3c", "#c4544a", "#8f6b4a"];

/** A new color to adjust in the Resources view, for a type if given. */
async function colorForSet(type?: string): Promise<void> {
  const setId = setOf(), { colors = [], typeColors = [] } = lib.set(setId)!;
  const banner = NEW_COLORS.find((c) => !colors.some((o) => o.look.banner === c)) ?? NEW_COLORS[0]!;
  const color: OwnColor = { id: crypto.randomUUID(), name: freeColorName(type), look: simpleLook(banner) };
  count("own", type ? "type-color" : "color");
  await lib.putColor(setId, color);
  if (type) {
    const entry = { type, color: ownColorKey(color.id) };
    await lib.updateSet(setId, { typeColors: typeColors.some((t) => sameType(t.type, type)) ? typeColors.map((t) => (sameType(t.type, type) ? entry : t)) : [...typeColors, entry] });
  }
  tune(color, true, () => run(changeSet({ colors: (lib.set(setId)?.colors ?? []).filter((c) => c.id !== color.id), ...(type ? { typeColors } : {}) }, setId)));
  showTuning();
}

async function addType(name: string): Promise<void> {
  const type = name[0]!.toUpperCase() + name.slice(1);
  if (lib.set(setOf())?.typeColors?.some((t) => sameType(t.type, type))) return toast(`${type} already has a color`);
  await colorForSet(type);
}

async function removeType(type: string): Promise<void> {
  const setId = setOf(), was = lib.set(setId)?.typeColors ?? [];
  await changeSet({ typeColors: was.filter((t) => t.type !== type) });
  toast(`Color of ${type} reset`, { label: "Undo", on: () => run(changeSet({ typeColors: was }, setId)) });
}

/** Changes the set's icon, on the cards that have the one it had as well. */
async function setSetIcon(icon: string): Promise<void> {
  await flush();
  const setId = setOf(), { icon: was = "", ...rest } = lib.set(setId)!.defaults ?? {};
  if (icon === was) return;
  const put = (v: string) => changeSet({ defaults: { ...rest, ...(v ? { icon: v } : {}) } }, setId);
  await put(icon);
  const ids = lib.cardsOf(setId).filter((c) => c.doc.icon === was).map((c) => c.id);
  const n = await changeCards(ids, "Set icon", (d) => (d.icon = icon));
  refresh();
  if (n) toast(`Changed the icon of ${n === 1 ? "1 card" : `${n} cards`}`, { label: "Undo", on: () => run(put(was).then(() => changeCards(ids, "Undo the set icon", (d) => (d.icon = was))).then(refresh)) });
}

// --- backs -----------------------------------------------------------------------------------------

async function pickBack(): Promise<string | null> {
  const file = await pickImage();
  if (!file) return null;
  await checkImage(file);
  count("own", "back");
  return lib.addArt(file);
}

async function chooseSetBack(side: "portrait" | "landscape"): Promise<void> {
  const setId = setOf(), id = await pickBack();
  if (id) await changeSet({ backs: { ...lib.set(setId)?.backs, [side]: id } }, setId);
}

async function removeSetBack(side: "portrait" | "landscape"): Promise<void> {
  const setId = setOf(), was = lib.set(setId)?.backs, { [side]: _, ...backs } = was ?? {};
  await changeSet({ backs: Object.keys(backs).length ? backs : undefined });
  toast("Dominion back restored", { label: "Undo", on: () => run(changeSet({ backs: was }, setId)) });
}

const BACK_NAMES: Record<BackKind, string> = {
  none: "None", shadow: "Shadow", dominion: "Dominion", set: "Custom (set-wide)", own: "Custom (this card)", self: "Double-sided (self)", card: "Double-sided (other card)", randomizer: "Randomizer",
};
const docOf = (id: string) => (id === openId ? editor.doc : lib.card(id)!.doc);

const backKind = (id: string): BackKind => kindOfBack(lib, id, docOf(id));

/** The usual number of a card, and what its back is called; null and the name of its front for a card that is the
 *  back of another. */
function pileOf(id: string): { usualCopies: number | null; back: string; frontName?: string } {
  const c = lib.card(id), front = c && lib.frontOf(id);
  if (!c || detached) return { usualCopies: 10, back: BACK_NAMES.dominion };
  if (front) return { usualCopies: null, back: BACK_NAMES.card, frontName: cardName(front.doc) };
  const set = lib.set(c.setId)!, doc = docOf(id);
  return { usualCopies: usualCopies({ ...c, doc }, lib.cardsOf(c.setId).map((x) => (x.id === id ? { ...x, doc } : x)), set.counts), back: BACK_NAMES[backKind(id)] };
}

/** Small pictures of whole cards, black margin included, as a back has it too. */
const cardPictures = new Map<string, { key: string; url: string }>();
let picturing = Promise.resolve();
/** The address of a card's picture, "" until it is drawn; or of its Shadow back. */
function cardPicture(id: string, shadow = false): string {
  const { doc } = lib.card(id)!, at = shadow ? `shadow:${id}` : id, was = cardPictures.get(at);
  const key = JSON.stringify(shadow ? [doc.art?.id, shadowPlace(doc), shadowText(doc)] : [doc, lookOf(doc)]);
  if (was?.key === key) return was.url;
  const now = { key, url: was?.url ?? "" };
  cardPictures.set(at, now);
  picturing = picturing.then(async () => {
    if (cardPictures.get(at) !== now) return; // it has changed again
    const cut = cutOf(doc), { w, h: high } = SIZES[cut], k = THUMB / Math.max(w, high), c = h("canvas", { width: Math.round(w * k), height: Math.round(high * k) });
    drawScaled(c.getContext("2d")!, face(await (shadow ? drawShadowBack(doc) : draw(doc)), { drawing: true, cut, bleed: 0 }), 0, 0, c.width, c.height);
    const old = now.url;
    now.url = URL.createObjectURL(await png(c));
    if (old) URL.revokeObjectURL(old);
    refresh();
  }).catch(console.error);
  return now.url;
}

/** The picture of the set's back, or of the usual one. */
function setBackSrc(side: "portrait" | "landscape", setId = setOf()): string {
  const own = lib.set(setId)?.backs?.[side];
  return own ? pictureUrl(own) : DOMINION_BACKS[side];
}

/** The picture of a card's other side; "" until it is drawn or loaded. */
function backSrc(id: string): string {
  const kind = backKind(id), doc = docOf(id), side = lies(doc);
  if (kind === "none") return "";
  if (kind === "card") return cardPicture((lib.reverseOf(id) ?? lib.frontOf(id))!.id);
  if (kind === "self") return cardPicture(id);
  if (kind === "shadow") return cardPicture(id, true);
  return kind === "own" ? pictureUrl(doc.back!) : kind === "set" ? setBackSrc(side, lib.card(id)!.setId) : DOMINION_BACKS[kind === "randomizer" ? kind : side];
}

/** The two sides in the window, until their pictures are there. */
let sides: (() => void) | null = null;
/** Shows the front and back of a card next to each other. */
async function showSides(id: string): Promise<void> {
  await flush();
  const at = lib.frontOf(id)?.id ?? id, other = lib.reverseOf(at), name = cardName(lib.card(at)!.doc);
  const side = (label: string) => {
    const img = h("img", { alt: label });
    return { img, el: h("figure", {}, img, h("figcaption", {}, label)) };
  };
  const front = side(other ? `Front: ${name}` : "Front"), back = side(`Back: ${other ? cardName(other.doc) : BACK_NAMES[backKind(at)]}`);
  sides = () => {
    if (!lib.card(at)) return;
    for (const [{ img }, src] of [[front, cardPicture(at)], [back, backSrc(at)]] as const) if (src && img.getAttribute("src") !== src) img.src = src;
  };
  sides();
  showPage(name, [h("div", { className: `sides ${cutOf(lib.card(at)!.doc)}` }, front.el, backKind(at) === "none" ? null : back.el)], "sides-page");
  front.el.closest("dialog")!.addEventListener("close", () => (sides = null));
}

/** The back beside the open card, for cards that have one of their own. */
const ghost = h("button", { id: "reverse", hidden: true, onclick: () => {
  const other = lib.reverseOf(openId) ?? lib.frontOf(openId);
  run(other ? editCard(other.id) : showSides(openId));
} }, h("span", {}, "REVERSE"), h("img", { alt: "", draggable: false }));

/** Puts it on the right of the card, or below it, where there is room; else it isn't shown. */
function placeGhost(): void {
  const kind = !openId || detached || overview?.isOpen || !lib.card(openId) ? null : backKind(openId);
  const src = kind === "own" || kind === "card" || kind === "shadow" ? backSrc(openId) : "";
  const card = canvas.getBoundingClientRect(), view = stage.getBoundingClientRect(), { w: wide, h: high } = SIZES[openId && lib.card(openId) ? cutOf(docOf(openId)) : "portrait"], ratio = wide / high;
  // the strip of symbols is right beside the card
  const left = card.right + 62, top = card.bottom + 34;
  const beside = Math.min(view.right - left - 24, card.width * 0.45, 190), below = Math.min(view.bottom - top - 20, card.height * 0.5) * ratio;
  const w = beside >= 80 ? beside : below >= 100 ? below : 0;
  ghost.hidden = !src || !w || card.right > view.right || card.bottom > view.bottom;
  if (ghost.hidden) return;
  const img = ghost.querySelector("img")!, other = lib.reverseOf(openId) ?? lib.frontOf(openId);
  if (img.getAttribute("src") !== src) img.src = src;
  ghost.title = other ? `Edit ${cardName(other.doc)}` : "Show both sides";
  img.style.width = `${Math.round(w)}px`;
  img.style.height = `${Math.round(w / ratio)}px`;
  const right = w === beside;
  ghost.style.left = `${Math.round(right ? left : card.left + (card.width - w) / 2)}px`;
  ghost.style.top = `${Math.round(right ? card.top + (card.height - w / ratio) / 2 - 20 : card.bottom + 14)}px`;
}

/** Puts something on the back of a card: another card, or what `EditorDoc.back` holds. */
async function setBack(id: string, back: { card: string } | string | undefined): Promise<void> {
  await flush();
  const { setId } = lib.card(id)!, other = typeof back === "object" ? back.card : null, was = docOf(id).back;
  const before = lib.cardsOf(setId).map((c) => ({ id: c.id, reverse: lib.reverseOf(c.id)?.id })), paired = !!(lib.reverseOf(id) ?? lib.frontOf(id));
  const link = other !== null && !lib.linked(other).length;
  const put = (value?: string) => changeCards([id], "Back of the card", (d) => {
    if (value) d.back = value;
    else delete d.back;
  });
  const front = lib.frontOf(id);
  if (front) await lib.setReverse(front.id, null);
  await lib.setReverse(id, other);
  await put(typeof back === "string" ? back : undefined);
  refresh();
  if (other === null && !paired) return; // the card's own undo has it
  toast(other ? `${cardName(lib.card(other)!.doc)} is on the back of ${cardName(docOf(id))}` : `${cardName(docOf(id))} is no longer half of a double-sided card`, { label: "Undo", on: () => run((async () => {
    for (const x of before) if (lib.card(x.id) && lib.reverseOf(x.id)?.id !== x.reverse) await lib.setReverse(x.id, null);
    if (link) await lib.unlink(other);
    for (const x of before) if (x.reverse && lib.card(x.id) && !lib.reverseOf(x.id)) await lib.setReverse(x.id, x.reverse);
    await put(was);
    await lib.moveCards(before.map((x) => x.id), setId, 0);
    refresh();
  })()) });
}

function backMenu(id: string, at: HTMLElement): void {
  if (detached) return;
  const { setId } = lib.card(id)!, side = lies(docOf(id)), cut = cutOf(docOf(id)), now = backKind(id), forSet = lib.set(setId)?.backs?.[side], shadow = isShadow(docOf(id)), randomizer = !!docOf(id).randomizer && cut === "portrait";
  const others = lib.cardsOf(setId).filter((x) => x.id !== id && cutOf(x.doc) === cut);
  const on: Record<BackKind, () => unknown> = {
    none: () => setBack(id, undefined),
    shadow: () => setBack(id, undefined),
    randomizer: () => setBack(id, undefined),
    dominion: () => setBack(id, forSet || shadow || randomizer ? "dominion" : undefined),
    set: async () => {
      if (!forSet) {
        const picture = await pickBack();
        if (!picture) return;
        await changeSet({ backs: { ...lib.set(setId)?.backs, [side]: picture } }, setId);
      }
      await setBack(id, shadow ? "set" : undefined);
    },
    own: async () => {
      const picture = await pickBack();
      if (picture) await setBack(id, picture);
    },
    self: () => setBack(id, "self"),
    card: () => openPalette("Choose the card on the back", others.map((x) => ({ ...cardEntry(x.id), id: undefined, on: () => run(setBack(id, { card: x.id })) }))),
  };
  openMenu(at, "back", (Object.keys(BACK_NAMES) as BackKind[]).filter((k) => (randomizer ? ["dominion", "own", "randomizer"].includes(k) : k === "randomizer" ? false : cut === "mat" ? !["shadow", "dominion", "set"].includes(k) : k !== "none" && (k !== "shadow" || shadow))).map((k) => ({ id: `back-${k}`, label: BACK_NAMES[k], checked: k === now, disabled: k === "card" && !others.length, on: () => run(Promise.resolve(on[k]())) })));
}

/** What else decides how a card looks, for the pictures in the views of the set. */
function lookOf(doc: EditorDoc): unknown {
  const style = styleOf();
  return [cardTypes(doc).map((t) => style.types?.[t.toLowerCase()]), colorsShown(doc, style).map((k) => [k, style.looks[k]]), ownSymbolsOf(doc).map((k) => style.symbols?.[k])];
}

let previewing = false, previewAgain = false;
/** In the Resources view: a card with the color being adjusted. */
async function drawPreview(): Promise<void> {
  previewAgain = true;
  if (previewing) return;
  previewing = true;
  try {
    while (previewAgain && tuner && overview.isOpen) {
      previewAgain = false;
      const key = ownColorKey(tuner.now.id), style = styleOf(), docs = docsNow();
      const doc = docs.find((d) => colorsShown(d, style).includes(key)) ?? { ...(docs.find((d) => shapeOf(d) === "portrait") ?? newDoc()), color1: key, color2: "none" as const };
      await drawThumb(doc, stylePage.canvas);
    }
  } finally {
    previewing = false;
  }
}

// --- cards -----------------------------------------------------------------------------------------

const PREF_OPEN = "dcg.open", PREF_PANES = "dcg.panes", MIGRATED = "dcg.migrated";
const setOf = (id = openId) => lib.card(id)?.setId ?? lib.sets[0]!.id;

async function openCard(id: string): Promise<void> {
  const card = lib.card(id);
  if (!card || (id === openId && !detached)) return;
  endTuning();
  editor.setFocus(null);
  await flush();
  const real = detached;
  detached = false;
  devArt = undefined;
  afterRender = null;
  const before = openId;
  openId = id;
  versions = [];
  const old = editor.open({ ...newDoc(), ...structuredClone(card.doc) }, histories.get(id));
  if (before && !real) histories.set(before, old);
  localStorage.setItem(PREF_OPEN, id);
  cloud.hurry();
  await loadVersions();
  places?.note();
}

async function loadVersions(): Promise<void> {
  const id = openId;
  const list = await lib.versions(id);
  if (id === openId) versions = list;
  refresh();
}

async function openFirst(setId: string): Promise<void> {
  if (cloud.has(setId)) catchUp();
  await openCard((lib.cardsOf(setId)[0] ?? (await lib.addCard(setId, emptyCard(setId)))).id);
}

/** Opens a card to edit it, leaving the overview. */
async function editCard(id: string): Promise<void> {
  await openCard(id);
  closeOverview();
}

/** A new card before anything is typed. */
function emptyCard(setId: string): EditorDoc {
  const doc = lib.blankCard(setId);
  if (!pref("type-colors")) setActionColor(doc, styleOf());
  return doc;
}

async function newCard(): Promise<void> {
  await flush();
  await editCard((await lib.addCard(setOf(), emptyCard(setOf()), openId)).id);
  editor.setFocus({ kind: "field", id: "title" }, { i: 0 });
}

/** A new card that starts out like a real one; an open card that is still empty becomes it. */
async function newFrom(real: RealCard): Promise<void> {
  await flush();
  const setId = setOf(), blank = lib.blankCard(setId), doc = startFrom(real, blank);
  if (!overview.isOpen && !detached && JSON.stringify(cleanDoc(editor.doc)) === JSON.stringify(cleanDoc(emptyCard(setId)))) editor.replace(`Start from ${real.name}`, doc); // nothing on it yet
  else await editCard((await lib.addCard(setId, doc, openId)).id);
  toast(`Started from ${real.name}. All parts can be edited.`);
}

// --- linked cards --------------------------------------------------------------------------------------

/** Makes a card that belongs with the open one: the open one names it, and they are linked. */
const PARTNER_NAMES: Record<Partner, string> = {
  heirloom: "Heirloom", study: "Study", traveller: "next Traveller", pile: "other card of the pile", reverse: "other side", ally: "Ally", artifact: "Artifact", prophecy: "Prophecy", state: "State",
};

async function makePartner(kind: Partner): Promise<void> {
  const from = openId;
  const given = kind === "heirloom" || kind === "study" ? scrollName(editor.doc, kind) : "";
  const name = given || (await askText(`Name the ${PARTNER_NAMES[kind]}`, "", "Create card"));
  if (!name || openId !== from) return;
  const doc = partnerOf(editor.doc, kind, name, lib.blankCard(setOf()));
  const next = structuredClone(editor.doc);
  mention(next, kind, name);
  if (JSON.stringify(next) !== JSON.stringify(editor.doc)) editor.change(kind === "traveller" ? "Lead to the next Traveller" : `Add ${PARTNER_NAMES[kind]}`, (d) => mention(d, kind, name));
  await flush();
  const made = await lib.addCard(setOf(), doc, from);
  if (kind === "reverse") await lib.setReverse(from, made.id);
  else await lib.link(made.id, from);
  await editCard(made.id);
}

/** Makes the Randomizer of the open card's split pile, or opens the one there is. */
async function makeRandomizer(): Promise<void> {
  const from = openId, setId = setOf();
  await flush();
  const there = randomizerIn(lib, from), pile = pileIn(lib, from);
  if (there) return editCard(there.id);
  if (!pile.length) return;
  const made = await lib.addCard(setId, autoRandomizer(lib, from), from);
  await lib.link(made.id, from);
  await editCard(made.id);
}

/** What the pane of a Randomizer can do. */
function randomizerActions(): RandomizerActions | undefined {
  if (detached || !editor.doc.randomizer) return undefined;
  const pile = pileIn(lib, openId), cards = lib.cardsOf(setOf());
  if (!pile.length) return { unnamed: [] };
  return {
    unnamed: unnamed(editor.doc, pile),
    write: () => editor.change("Write the Randomizer again", (d) => Object.assign(d, sayPile(pile, cards, lib.set(setOf())?.counts))),
    collage: () => run(makeCollage(pile)),
    ...(pile[0]!.doc.art ? { top: () => editor.change("Art of the top card", (d) => {
      delete d.art;
      Object.assign(d, topArt(pile));
    }) } : {}),
  };
}

async function makeCollage(pile: readonly CardRecord[]): Promise<void> {
  const card = openId, with_ = pile.filter((c) => c.doc.art);
  // not from the few decoded pictures kept for drawing: a pile can have more
  const arts = (await Promise.all(with_.map(async (c) => {
    const b = await lib.art(c.doc.art!.id);
    return b && { image: await createImageBitmap(b), place: shapeOf(c.doc) === "portrait" ? c.doc.art : undefined };
  }))).filter((a) => !!a);
  if (arts.length < pile.length && arts.length < 2) throw new Error("A collage requires art on at least two cards of the pile.");
  const id = await lib.addArt(await collage(arts));
  for (const a of arts) a.image.close();
  if (openId !== card) return; // another card was opened meanwhile
  editor.change("Collage of the pile's art", (d) => Object.assign(d, { art: { id }, creditLeft: allCredits(with_.map((c) => c.doc)) }));
  if (arts.length < pile.length) toast(`Combined ${arts.length} pictures. ${pile.length - arts.length} of the cards have no art`);
}

async function linkTo(id: string): Promise<void> {
  const from = openId, was = lib.linksOf([id, from]);
  await lib.link(id, from);
  refresh();
  toast(`Linked with ${cardName(lib.card(id)!.doc)}`, { label: "Undo", on: () => run(lib.putLinks(was).then(refresh)) });
}

async function unlinkCard(): Promise<void> {
  const id = openId, was = lib.linksOf([id]);
  if (was.cards.length < 2) return;
  await lib.unlink(id);
  refresh();
  toast("Unlinked the card", { label: "Undo", on: () => run(lib.putLinks(was).then(refresh)) });
}

function linkMenu(at: HTMLElement | { x: number; y: number }): void {
  if (detached) return;
  const group = lib.linked(openId).map((c) => c.id);
  const others = lib.cardsOf(setOf()).filter((c) => c.id !== openId && !group.includes(c.id));
  const given = scrollName(editor.doc, "heirloom"), study = scrollName(editor.doc, "study");
  const wide = lies(editor.doc) === "landscape"; // has no banner, and is no Traveller
  openMenu(at, "links", [
    { heading: "Create a linked card" },
    { id: "make-heirloom", label: given ? `Heirloom: ${given}` : "Heirloom", disabled: wide, on: () => run(makePartner("heirloom")) },
    { id: "make-traveller", label: "Next Traveller", disabled: wide, on: () => run(makePartner("traveller")) },
    { id: "make-split-pile", label: "Other card of a split pile", on: () => run(makePartner("pile")) },
    { id: "make-randomizer", label: "Randomizer of the split pile", disabled: !pileIn(lib, openId).length, on: () => run(makeRandomizer()) },
    { id: "make-other-side", label: "Other side of this card", disabled: !!(lib.reverseOf(openId) ?? lib.frontOf(openId)), on: () => run(makePartner("reverse")) },
    "line",
    { id: "make-ally", label: "Ally", disabled: wide, on: () => run(makePartner("ally")) },
    { id: "make-artifact", label: "Artifact", on: () => run(makePartner("artifact")) },
    { id: "make-prophecy", label: "Prophecy", disabled: wide, on: () => run(makePartner("prophecy")) },
    { id: "make-state", label: "State", on: () => run(makePartner("state")) }, // Hexes bring them too
    { id: "make-study", label: study ? `Study: ${study}` : "Study", disabled: wide, on: () => run(makePartner("study")) },
    ...(others.length ? ["line", {
      id: "link-card", label: "Link a card of this set…", on: () => openPalette("Choose a card to link", others.map((c) => ({ ...cardEntry(c.id), id: undefined, on: () => run(linkTo(c.id)) }))),
    }] as MenuItem[] : []),
    ...(group.length ? ["line", { id: "unlink-card", label: "Unlink this card", on: () => run(unlinkCard()) }] as MenuItem[] : []),
  ]);
}

// --- quick search --------------------------------------------------------------------------------------

function cardEntry(id: string): Entry {
  const c = lib.card(id)!, doc = id === openId && !detached ? editor.doc : c.doc;
  return { id: "open-card", label: cardName(doc), detail: shownTypes(doc).join(" - "), group: "Cards", on: () => run(editCard(id)) };
}

async function realEntries(group: string): Promise<Entry[]> {
  const { cards, sets } = await loadRealCards();
  return cards.map((c) => ({ label: c.name, detail: `${c.types.join(" - ")}, ${sets[c.set] ?? c.set}`, group, on: () => run(newFrom(c)) }));
}

const chooseReal = () => openPalette("Choose a real card", [], realEntries("Real cards"));

function quickSearch(): void {
  const cur = setOf(), all = overview.isOpen;
  const cmd = (id: Command, label: string, on: () => void, keys?: string, also?: string): Entry => ({ id, label, on, keys, also, group: "Commands" });
  openPalette("Search cards and commands", [
    ...lib.cardsOf(cur).map((c) => cardEntry(c.id)),
    cmd("new-card", "New card", () => run(newCard())),
    cmd("recently-deleted", "Recently deleted…", () => run(openTrash()), undefined, "trash bin restore undo undelete bring back"),
    cmd("start-from-real", "Start from a real card…", chooseReal, undefined, "template copy official new"),
    cmd("switch-view", all ? "Show card" : "Show gallery", toggleOverview, "Ctrl+G", "view overview grid back"),
    cmd("view-rules", "Show rules", () => showView("rules"), undefined, "faq hints notes text view"),
    cmd("view-style", "Show resources", () => run(showTab("style")), undefined, "view colors types symbols icons coins manage"),
    cmd("view-style", "Set icon…", () => openStyle("icon"), undefined, "expansion logo custom"),
    cmd("view-style", "Colors of types…", () => openStyle("types"), undefined, "custom own type color"),
    cmd("view-style", "Symbols of the set…", () => openStyle("symbols"), undefined, "custom own edit size manage"),
    cmd("view-print", "Show print view", () => run(showTab("print")), undefined, "view print piles count number double-sided back"),
    ...(cloudOn() ? [cmd("view-cloud", "Show cloud storage", () => run(showTab("cloud")), undefined, "view online sync backup account pictures space")] : []),
    cmd("new-symbol", "New symbol…", () => run(newSymbol()), undefined, "custom coin inline icon"),
    ...(all ? [] : [
      cmd("dividing-line", "Insert dividing line", () => editor.addRule(), undefined, "separator horizontal rule divider ---"),
      cmd("copy-image", "Copy image", () => run(copyImage()), "Ctrl+Shift+C", "clipboard"),
      cmd("print", "Print this card", () => run(printCards([openId])), "Ctrl+P", "pdf sheet paper"),
      cmd("export", "Export card…", () => run(exportAs([openId])), "Ctrl+Shift+E", "save download image png svg pdf vector json zip text source git share editable single"),
      cmd("save-version", "Save a version…", () => run(saveVersion()), undefined, "history draft"),
      cmd("move-card", "Move card to another set…", () => moveCardsTo([openId])),
      cmd("duplicate-card", "Duplicate card", () => run(duplicateCards([openId])), undefined, "copy"),
      cmd("delete-card", "Delete card", () => run(deleteCards([openId])), undefined, "remove"),
      ...(shapeOf(editor.doc) === "portrait" ? [
        cmd("make-heirloom", "Create Heirloom", () => run(makePartner("heirloom")), undefined, "link"),
        cmd("make-study", "Create Study", () => run(makePartner("study")), undefined, "link learning"),
        cmd("make-ally", "Create Ally", () => run(makePartner("ally")), undefined, "link liaison favor"),
        cmd("make-prophecy", "Create Prophecy", () => run(makePartner("prophecy")), undefined, "link omen sun"),
        cmd("make-traveller", "Create next Traveller", () => run(makePartner("traveller")), undefined, "link upgrade"),
        cmd("heirloom-scroll", "Add Heirloom banner", () => setScroll(editor, "heirloom"), undefined, "scroll yellow band insert"),
        cmd("study-banner", "Add Study banner", () => setScroll(editor, "study"), undefined, "scroll purple band insert learning"),
        cmd("traveller-arrow", "Add Traveller arrow", () => showArrow(editor, true), undefined, "insert upgrade"),
      ] : []),
      cmd("make-artifact", "Create Artifact", () => run(makePartner("artifact")), undefined, "link"),
      cmd("make-state", "Create State", () => run(makePartner("state")), undefined, "link"),
      cmd("make-split-pile", "Create another card of a split pile", () => run(makePartner("pile")), undefined, "link"),
      ...(pileIn(lib, openId).length ? [cmd("make-randomizer", "Create Randomizer of the split pile", () => run(makeRandomizer()), undefined, "link blue back")] : []),
      cmd("make-other-side", "Create other side of this card", () => run(makePartner("reverse")), undefined, "double-sided back link state"),
    ]),
    cmd("print", "Print set", () => run(printCards()), all ? "Ctrl+P" : undefined, "pdf sheets paper"),
    cmd("sort-set", "Sort cards…", () => run(chooseSort()), undefined, "order arrange name cost type"),
    cmd("preferences", "Preferences…", () => showPreferences(recheck), undefined, "settings options shortcuts automatic checks"),
    cmd("manage-sets", "Manage sets and folders…", manageSets, undefined, "your sets rename list"),
    cmd("rename-set", "Rename set…", () => run(renameSet(cur))),
    cmd("duplicate-set", "Duplicate set", () => run(duplicateSet(cur)), undefined, "copy"),
    cmd("file-set", "Move set to folder…", () => run(fileSet(cur)), undefined, "group organize"),
    cloud.ownerOf(cur) ? cmd("leave-set", "Leave set…", () => run(leaveSet(cur)), undefined, "remove delete") : cmd("delete-set", "Delete set…", () => run(deleteSet(cur)), undefined, "remove"),
    cmd("share-set", "Share set…", () => run(shareSet()), undefined, "gallery galleries images copy clipboard discord reddit social post"),
    cmd("export", "Export set…", () => run(exportSet()), undefined, "all images png svg pdf vector zip download json text git editable single"),
    cmd("check-set", "Check all cards", () => run(startCheck()), undefined, "problems wording missing"),
    cmd("save-set", "Save set to file", () => run(saveSet(false)), "Ctrl+S", "backup"),
    cmd("open-file", "Open set or card file…", () => run(openFiles()), "Ctrl+O", "import load json zip"),
    cmd("import-old", "Import from shardofhonor’s generator…", () => run(importOld()), undefined, "old shard of honor favorites json open load"),
    cmd("new-set", "New set…", () => run(newSet()), undefined, "expansion collection"),
    cmd("getting-started", "Getting started", showStart, undefined, "help tips"),
    cmd("how-to", "How to use the editor", showHelp, undefined, "help shortcuts keyboard"),
    cmd("export-guide", "Export guide", showExportGuide, undefined, "help formats files json git"),
    cmd("print-guide", "Printing guide", showPrintGuide, undefined, "help paper sleeves printing service"),
    cmd("panes", "Show or hide panes", togglePanes, "Ctrl+\\"),
    cmd("cards-pane", "Show or hide left pane", () => panes.toggle("left"), undefined, "left side list versions history collapse"),
    cmd("properties-pane", "Show or hide right pane", () => panes.toggle("right"), undefined, "right side settings collapse"),
    ...lib.sets.filter((s) => s.id !== cur).map((s): Entry => ({ id: "open-set", label: s.name, detail: "Open set", group: "Sets", on: () => run(openFirst(s.id)) })),
    ...lib.sets.filter((s) => s.id !== cur).flatMap((s) => lib.cardsOf(s.id).map((c): Entry => ({ ...cardEntry(c.id), detail: `in ${s.name}`, group: "Cards of other sets" }))),
  ], realEntries("Start from a real card"));
}

async function startCheck(): Promise<void> {
  await showTab("cards");
  checked = setOf();
  refresh();
  await checkSet();
}

async function duplicateCards(ids: string[]): Promise<void> {
  await flush();
  const made: string[] = [];
  for (const id of ids) made.push((await lib.addCard(setOf(id), lib.card(id)!.doc, id)).id);
  if (overview.isOpen) selectCards(made);
  else await openCard(made[0]!);
  toast(`Duplicated ${nameOf(ids)}`, { label: "Undo", on: () => run((async () => {
    if (made.includes(openId) && lib.card(ids[0]!)) await openCard(ids[0]!);
    await deleteCards(made, false);
  })()) });
}

/** The name of a card, or how many there are. */
const nameOf = (ids: readonly string[]) => (ids.length === 1 ? cardName(lib.card(ids[0]!)!.doc) : `${ids.length} cards`);

/** Before cards leave the set: opens the nearest one that stays. When none does, it makes an empty card
 *  and returns its id. */
async function stepAside(ids: string[]): Promise<string | null> {
  if (!ids.includes(openId)) return null;
  const setId = setOf(), list = lib.cardsOf(setId), at = list.findIndex((c) => c.id === openId);
  const stays = (c: { id: string }) => !ids.includes(c.id);
  const next = list.slice(at).find(stays) ?? list.slice(0, at).reverse().find(stays);
  const made = next ? null : (await lib.addCard(setId, emptyCard(setId))).id;
  await openCard(next?.id ?? made!);
  return made;
}

/** When the cards are back: opens the first in place of the empty card made by `stepAside`, which goes
 *  unless something was put on it. */
async function stepBack(made: string | null, ids: string[]): Promise<void> {
  if (!made || !lib.card(made)) return;
  if (openId === made) await openCard(ids[0]!);
  const { doc, setId } = lib.card(made)!;
  if (made !== openId && JSON.stringify(cleanDoc(doc)) === JSON.stringify(cleanDoc(emptyCard(setId)))) await lib.deleteCards([made]);
}

async function deleteCards(ids: string[], tell = true): Promise<void> {
  await flush();
  ids = ids.filter((id) => lib.card(id));
  if (!ids.length) return;
  const name = nameOf(ids);
  const made = await stepAside(ids);
  const gone = tell ? await lib.trashCards(ids) : (await lib.deleteCards(ids), null);
  refresh();
  if (overview.isOpen) requestAnimationFrame(() => overview.focus());
  if (gone) toast(`Deleted ${name}`, { label: "Undo", on: () => run(restore(gone, made)) });
}

/** Brings back deleted cards or a set, and shows them. `made`: the empty card that was put in their place. */
async function restore(t: TrashRecord, made: string | null = null): Promise<void> {
  await flush();
  const back = await lib.restore(t.id, setOf());
  if (!back) throw new Error("That item no longer exists.");
  const { setId, cards } = back;
  // it was deleted in the cloud too
  if (t.bundle.sets.some((s) => s.id === setId) && cloud.user && !cloud.has(setId) && cloud.sets.some((s) => s.id === setId && s.deleted)) run(cloud.keep(setId));
  await stepBack(made, cards);
  if (overview.isOpen) {
    if (setId !== setOf()) await openFirst(setId);
    if (!t.bundle.sets.length) selectCards(cards);
  } else if (t.bundle.sets.length) await openFirst(setId);
  else await openCard(cards[0]!);
  refresh();
}

const openTrash = () => showTrash({
  inCloud: () => cloud.sets.filter((s) => s.deleted && !lib.set(s.id)),
  restoreInCloud: async (id) => run(cloud.restore(id).then(() => openFirst(id)).then(() => toast(`Restored ${lib.set(id)!.name}`))),
  list: () => lib.trash(),
  restore: async (t) => run(restore(t).then(() => toast(`Restored ${trashName(t)[0]}`))),
  forget: async (ts) => {
    const what = ts.length === 1 ? trashName(ts[0]!)[0] : `all ${ts.length} items`;
    if (!ts.length || !(await askChoice(`Delete ${what} permanently?`, "This can't be undone.", [{ label: "Delete permanently", value: "yes", danger: true }]))) return false;
    await lib.forget(ts.map((t) => t.id));
    return true;
  },
});

/** Asks which set the cards should go to. */
function moveCardsTo(ids: string[]): void {
  const sets = byFolder(lib.sets.filter((s) => s.id !== setOf(ids[0]))).flatMap((g) => g.sets), group = `Move ${nameOf(ids)} to`;
  openPalette("Choose a set", [
    ...sets.map((s) => ({ label: s.name, detail: s.folder ?? "", group, on: () => run(moveToSet(ids, s.id)) })),
    { label: "New set…", also: "make create", group, on: () => run(moveToNewSet(ids)) },
  ]);
}

/** Puts cards at another place in their set. */
async function reorder(ids: string[], index: number): Promise<void> {
  await flush();
  const setId = setOf(ids[0]), order = () => lib.cardsOf(setId).map((c) => c.id), before = order();
  await lib.moveCards(ids, setId, index);
  refresh();
  if (order().join() !== before.join()) toast(`Moved ${nameOf(ids)}`, { label: "Undo", on: () => run(lib.moveCards(before, setId, 0).then(refresh)) });
}

/** Everything that can be done with cards, the same in every menu. `keys`: the shortcuts act on these cards. */
function cardItems(ids: string[], keys: boolean): MenuItem[] {
  const what = cardsText(ids.length || 1), one = ids.length === 1 ? ids[0]! : null, none = !ids.length;
  const open = one === openId && !overview.isOpen;
  const hint = (k: string) => (keys ? k : undefined);
  return [
    ...(one && !open ? [{ id: "open-card", label: "Open card", hint: overview.isOpen ? hint("Enter") : undefined, on: () => run(editCard(one)) }, "line"] satisfies MenuItem[] : []),
    { id: "duplicate-card", label: `Duplicate ${what}`, disabled: none, on: () => run(duplicateCards(ids)) },
    { id: "move-card", label: `Move ${what} to another set…`, disabled: none, on: () => moveCardsTo(ids) },
    ...(open ? [{ id: "linked-cards" as const, label: "Linked cards…", on: () => linkMenu($("menu-card")) }, { id: "save-version" as const, label: "Save a version…", on: () => run(saveVersion()) }] : []),
    "line",
    ...(one || none ? [{ id: "copy-image" as const, label: "Copy card image", hint: hint("Ctrl+Shift+C"), disabled: none, on: () => run(copyImage(ids)) }] : []),
    { id: "export", label: "Export…", hint: hint("Ctrl+Shift+E"), disabled: none, on: () => run(exportAs(ids)) },
    { id: "print", label: "Print…", hint: hint("Ctrl+P"), disabled: none, on: () => run(printCards(ids)) },
    "line",
    { id: "delete-card", label: `Delete ${what}`, hint: overview.isOpen ? hint("Del") : undefined, danger: true, disabled: none, on: () => run(deleteCards(ids)) },
  ];
}
const cardMenu = (ids: string[], at: { x: number; y: number }) => openMenu(at, "card", cardItems(ids, ids.join() === shownIds().join()));

/** For a right-click beside the cards. */
function listMenu(at: { x: number; y: number }): void {
  openMenu(at, "beside-cards", [
    { id: "new-card", label: "New card", on: () => run(newCard()) },
    { id: "start-from-real", label: "Start from a real card…", on: chooseReal },
    "line",
    sortItem(),
    ...(overview.isOpen ? [{ id: "select-all", label: "Select all", hint: "Ctrl+A", on: () => overview.selectAll() }] satisfies MenuItem[] : []),
  ]);
}

const sortItem = (): MenuItem => ({ id: "sort-set", label: "Sort cards…", disabled: lib.cardsOf(setOf()).length < 2, on: () => run(chooseSort()) });

async function chooseSort(): Promise<void> {
  const orders: [Parameters<typeof arrange>[1], string][] = [["name", "Name"], ["cost", "Cost"], ["type", "Type"], ["added", "Date added"]];
  const by = await askList("Sort cards by", orders.map(([value, label]) => ({ value, label })));
  const order = orders.find(([value]) => value === by);
  if (order) await sortSet(order[0], order[1].toLowerCase());
}

/** Puts the set's cards in a new order, once: cards added later go where they are put. */
async function sortSet(by: Parameters<typeof arrange>[1], name: string): Promise<void> {
  await flush();
  const setId = setOf(), before = lib.cardsOf(setId).map((c) => c.id);
  const after = arrange(lib.cardsOf(setId), by).map((c) => c.id);
  if (after.join() === before.join()) return toast(`Cards are already sorted by ${name}`);
  await lib.moveCards(after, setId, 0);
  refresh();
  toast(`Cards sorted by ${name}`, { label: "Undo", on: () => run(lib.moveCards(before, setId, 0).then(refresh)) });
}

async function moveToSet(ids: string[], setId: string): Promise<void> {
  await flush();
  const from = setOf(ids[0]);
  const order = lib.cardsOf(from).map((c) => c.id);
  ids = lib.withLinked(ids);
  const made = await stepAside(ids); // stay in the set being worked on
  await lib.takeLooks(ids.map((id) => lib.card(id)!.doc), lib.set(from)!, setId);
  await lib.moveCards(ids, setId);
  refresh();
  toast(`Moved ${nameOf(ids)} to ${lib.set(setId)!.name}`, { label: "Undo", on: () => run(lib.moveCards(order, from, 0).then(() => stepBack(made, ids)).then(refresh)) });
}

/** Changes several cards; each gets it as an undo step of its own. */
async function changeCards(ids: string[], label: string, edit: (d: EditorDoc) => void): Promise<number> {
  await flush();
  let n = 0;
  for (const id of ids) {
    const card = lib.card(id);
    if (!card) continue;
    const before = card.doc, next = structuredClone(before);
    edit(next);
    if (JSON.stringify(next) === JSON.stringify(before)) continue;
    n++;
    if (id === openId && !detached) editor.change(label, (d) => edit(d));
    else {
      histories.set(id, recordIn(histories.get(id), label, before));
      await lib.saveDoc(id, next);
    }
  }
  await flush();
  return n;
}

async function useDefaults(ids = lib.cardsOf(setOf()).map((c) => c.id)): Promise<void> {
  const d = lib.set(setOf())?.defaults;
  await flush();
  const before = new Map(ids.map((id) => [id, structuredClone(lib.card(id)!.doc)]));
  const n = await changeCards(ids, "Use set defaults", (doc) => applyDefaults(doc, d));
  if (!n) return toast("These cards already use them");
  // only what this changed goes back, so later edits stay
  const keys = Object.keys(d!) as ("icon" | "creditLeft" | "creditRight" | "level")[];
  toast(`Changed ${n} ${n === 1 ? "card" : "cards"}`, { label: "Undo", on: () => run((async () => {
    for (const [id, old] of before) {
      await changeCards([id], "Undo the set's defaults", (doc) => Object.assign(doc, Object.fromEntries(keys.map((k) => [k, structuredClone(old[k])]))));
    }
  })()) });
}

// --- overview ----------------------------------------------------------------------------------------

/** Selects cards in the overview, and shows the first once they are there. */
function selectCards(ids: string[]): void {
  overview.show(setOf(), lib.cardsOf(setOf()));
  overview.select(ids, ids[0]);
  overview.focus();
}

async function openOverview(tab: Tab = "cards"): Promise<void> {
  showRules(false);
  endTuning();
  editor.clear();
  await flush();
  overview.open(openId, tab);
  document.body.classList.add("overview");
  overview.show(setOf(), lib.cardsOf(setOf()));
  overview.focus();
  refresh();
  places?.note();
}

/** Shows a view of the set. */
async function showTab(tab: Tab): Promise<void> {
  if (!overview.isOpen) return openOverview(tab);
  overview.go(tab);
}

/** Shows the Resources view at one of its parts. */
function openStyle(part: StylePart): void {
  run((async () => {
    endTuning();
    pane.reset(); // a menu this was chosen from shows its own value again
    await showTab("style");
    await new Promise(requestAnimationFrame); // refresh fills it in the next frame
    if (part !== "icon") return stylePage.goTo(part);
    panes.set("right", true);
    $("inspector").querySelector("select")?.focus();
  })());
}

function closeOverview(): void {
  if (!overview.isOpen) return;
  endTuning();
  overview.close();
  document.body.classList.remove("overview");
  refresh();
  places?.note();
}

function showRules(on: boolean): void {
  rulesOpen = on;
  $("rules").hidden = !on;
  document.body.classList.toggle("rules", on);
  makeStartRoom();
  places?.note();
}

/** Back or forward to a card or view. False if it is gone. */
async function goTo({ view, card, set }: Place): Promise<boolean> {
  const ofSet = view !== "card" && view !== "rules";
  const id = !ofSet || lib.card(card)?.setId === set ? card : lib.cardsOf(set)[0]?.id;
  if (!id || !lib.card(id)) return false;
  dismissMenu();
  if (!ofSet || setOf() !== set) await openCard(id);
  if (ofSet) await showTab(view === "cloud" && !cloudOn() ? "cards" : view);
  else {
    showRules(view === "rules");
    closeOverview();
    refresh();
  }
  return true;
}

/** Another view in the strip above. Back at the card, the one selected among all cards opens. */
function showView(v: View): void {
  if (v !== "card" && v !== "rules") return run(showTab(v));
  showRules(v === "rules");
  refresh();
  if (overview.isOpen) run(overview.ids.length === 1 ? editCard(overview.ids[0]!) : Promise.resolve(closeOverview()));
}
const toggleOverview = () => showView(overview.isOpen ? "card" : "cards");

// --- versions ----------------------------------------------------------------------------------------

async function saveVersion(): Promise<void> {
  if (detached) return; // a real card shown for comparison
  editor.setFocus(null);
  const [id, doc] = [openId, structuredClone(editor.doc)];
  const name = await askText("Version name", `Version ${versions.length + 1}`, "Save version");
  if (!name) return;
  await lib.addVersion(id, name, doc);
  await loadVersions();
}

async function restoreVersion(v: VersionRecord): Promise<void> {
  if (detached) return; // a real card shown for comparison
  endTuning();
  editor.setFocus(null);
  const now = JSON.stringify(cleanDoc(editor.doc));
  const same = (d: EditorDoc) => JSON.stringify(cleanDoc(d)) === now;
  if (same(v.doc)) return toast(`The card is already identical to ${v.name}`);
  // undo only lasts for this visit, so work that has no name yet is kept as a version
  if (!versions.some((x) => same(x.doc))) await lib.addVersion(v.cardId, `Before ${v.name}`, editor.doc);
  if (openId !== v.cardId) return;
  editor.replace(`Restore ${v.name}`, v.doc);
  await loadVersions();
}

function versionMenu(v: VersionRecord, at: HTMLElement): void {
  openMenu(at, "version", [
    { id: "restore-version", label: "Restore", on: () => run(restoreVersion(v)) },
    { id: "version-to-card", label: "Create new card from version", on: () => run(flush().then(() => lib.addCard(setOf(v.cardId), v.doc, v.cardId)).then((c) => editCard(c.id))) },
    {
      id: "rename-version", label: "Rename", on: () => run(askText("Rename version", v.name, "Rename").then(async (name) => {
        if (name) await lib.renameVersion(v, name).then(loadVersions);
      })),
    },
    "line",
    {
      id: "delete-version", label: "Delete", danger: true, on: () => run(lib.deleteVersion(v.id).then(loadVersions).then(() => {
        toast(`Deleted ${v.name}`, { label: "Undo", on: () => run(lib.putVersion(v).then(loadVersions)) });
      })),
    },
  ]);
}

// --- sets and files ------------------------------------------------------------------------------------

function setMenu(at: HTMLElement): void {
  const cur = setOf(), seen = JSON.parse(localStorage.getItem(PREF_FOLDERS) ?? "[]") as string[];
  openMenu(at, "sets", [
    ...byFolder(lib.sets).flatMap(({ folder, sets }): MenuItem[] => {
      const items = sets.map((s): MenuItem => ({ id: "open-set" as const, label: s.name, checked: s.id === cur, ...(cloud.has(s.id) ? { hint: ownerHint(cloud.ownerOf(s.id)) ?? "Cloud" } : {}), on: () => { if (s.id !== cur) run(openFirst(s.id)); } }));
      if (!folder) return items;
      return [{
        folder, items, open: seen.includes(folder) || sets.some((s) => s.id === cur), fold: (open) => {
          const now = (JSON.parse(localStorage.getItem(PREF_FOLDERS) ?? "[]") as string[]).filter((f) => f !== folder);
          localStorage.setItem(PREF_FOLDERS, JSON.stringify(open ? [...now, folder] : now));
        },
      }];
    }),
    ...(cloud.elsewhere.length ? [{ heading: "Only in the cloud" }, ...[...cloud.elsewhere].sort(byName).map((s): MenuItem => ({ id: "fetch-set" as const, label: s.name, hint: ownerHint(s.by), on: () => run(fetchSet(s.via ?? s.id)) }))] : []),
    "line",
    { id: "new-set", label: "New set…", on: () => run(newSet()) },
    { id: "manage-sets", label: "Manage sets and folders…", on: manageSets },
  ]);
}
const ownerHint = (by?: string) => (by ? `By ${by}` : undefined);
/** The folders that are open in the menu of sets. */
const PREF_FOLDERS = "dcg.folders";

/** Everything that can be done with a set, the same in every menu. `done`: for the list of sets, runs after each. */
function setItems(id: string, done?: () => void): MenuItem[] {
  const cur = id === setOf() && !done, theirs = cloud.ownerOf(id);
  const act = (f: () => Promise<unknown>) => () => run(f().then(done));
  return [
    { id: "rename-set", label: "Rename set…", on: act(() => renameSet(id)) },
    { id: "duplicate-set", label: "Duplicate set", on: act(() => duplicateSet(id)) },
    { id: "file-set", label: "Move set to folder…", on: act(() => fileSet(id)) },
    ...(!cloudOn() || theirs ? [] : cloud.has(id) ? [{ id: "release-set" as const, label: "Remove from cloud…", disabled: !cloud.user, on: act(() => releaseSet(id)) }] : [{ id: "keep-set" as const, label: "Save to cloud", on: act(() => keepSet(id)) }]),
    "line",
    ...(cur ? [sortItem(), { id: "check-set", label: "Check all cards", on: () => run(startCheck()) }, "line",
      { id: "view-style", label: "Set icon…", on: () => openStyle("icon") }, { id: "view-style", label: "Colors of types…", on: () => openStyle("types") }, { id: "view-style", label: "Symbols…", on: () => openStyle("symbols") }, "line"] satisfies MenuItem[] : []),
    // for the open set, that is in the File menu
    ...(cur ? [] : [{ id: "save-set" as const, label: "Save set to file", on: act(() => saveSet(false, id)) }]),
    { id: "share-set", label: "Share set…", on: act(() => shareSet(id)) },
    { id: "export", label: "Export set…", on: act(() => exportSet(id)) },
    "line",
    theirs ? { id: "leave-set", label: "Leave set…", danger: true, disabled: !cloud.user, on: act(() => leaveSet(id)) } : { id: "delete-set", label: "Delete set…", danger: true, on: act(() => deleteSet(id)) },
  ];
}

const manageSets = () => showSets({
  inCloud: (id) => cloud.has(id), owner: (id) => cloud.ownerOf(id), elsewhere: () => [...cloud.elsewhere].sort(byName).map((s) => ({ ...s, id: s.via ?? s.id })), fetch: (id) => run(fetchSet(id)),
  shared: async () => (cloud.user ? (await cloud.api.call<{ sets: SharedWithMe[] }>("GET", "shared/mine")).sets : []), look: (id) => void window.open(sharedAt(id), "_blank"),
  hide: async (id) => {
    await cloud.api.call("DELETE", `shared/${id}`);
    await cloud.look();
  },
  removeElsewhere: async (id) => {
    const { name } = cloud.sets.find((s) => s.id === id)!;
    if (await askChoice(`Delete ${name}?`, `This set is only in the cloud. It can be restored for ${TRASH_DAYS} days (File → Recently deleted).`, [{ label: "Delete set", value: "yes", danger: true }])) await cloud.removeThere(id).catch((e: unknown) => toast(errorText(e)));
  },
  sets: () => lib.sets, current: () => setOf(),
  about: (id) => {
    const cards = lib.cardsOf(id);
    return { cards: cards.length, changed: Math.max(lib.set(id)!.modified, ...cards.map((c) => c.modified)) };
  },
  open: (id) => { if (id !== setOf()) run(openFirst(id)); },
  menu: (id, done) => [{ heading: lib.set(id)!.name }, ...setItems(id, done)],
  file: (id, folder) => putInFolder(id, folder),
  renameFolder: async (name) => {
    const next = await askText("Rename folder", name, "Rename");
    if (next) await lib.renameFolder(name, next);
  },
  removeFolder: (name) => lib.renameFolder(name, ""),
  add: () => run(newSet()), deleted: () => run(openTrash()),
});

async function renameSet(id: string): Promise<void> {
  const name = await askText("Rename set", lib.set(id)!.name, "Rename");
  if (!name) return;
  await lib.updateSet(id, { name });
  refresh();
}

async function duplicateSet(id: string): Promise<void> {
  await flush();
  const { name } = lib.set(id)!, made = await lib.duplicateSet(id);
  // from the list of sets the open one stays
  if (!document.querySelector("dialog[open]")) await openFirst(made.id);
  refresh();
  toast(`Duplicated ${name}`);
}

const putInFolder = (id: string, folder: string) => lib.updateSet(id, { folder: folder || undefined });

async function fileSet(id: string): Promise<void> {
  const { name, folder = "" } = lib.set(id)!, folders = byFolder(lib.sets).map((g) => g.folder).filter(Boolean);
  const NEW = " new"; // no folder's name starts with a space
  const pick = folders.length
    ? await askList(`Move ${name} to a folder`, [...folders.map((f) => ({ label: f, value: `/${f}`, checked: f === folder })), { label: "No folder", value: "/", checked: !folder }, { label: "New folder…", value: NEW }])
    : NEW;
  if (!pick) return;
  const to = pick === NEW ? await askText("Folder name", "", "Move set") : pick.slice(1);
  if (to === null || to === folder) return;
  await putInFolder(id, to);
  if (!document.querySelector("dialog[open]")) toast(to ? `Moved ${name} to ${to}` : `Removed ${name} from its folder`, { label: "Undo", on: () => run(putInFolder(id, folder)) });
}

async function moveToNewSet(ids: string[]): Promise<void> {
  const name = await askText("Set name", "", "Create set");
  if (name) await moveToSet(ids, (await lib.addSet(name)).id);
}

async function newSet(): Promise<void> {
  const name = await askText("Set name", "", "Create set");
  if (name) await openFirst((await lib.addSet(name)).id);
}

async function deleteSet(id: string): Promise<void> {
  const { name } = lib.set(id)!, n = lib.cardsOf(id).length;
  if (!(await askChoice(`Delete ${name}?`, `${n === 1 ? "Its card is" : `Its ${n} cards are`} also deleted${cloud.has(id) ? ", here and in the cloud, and its link stops working" : ""}.${await whoLoses(id)} The set can be restored for ${TRASH_DAYS} days (File → Recently deleted).`, [{ label: "Delete set", value: "yes", danger: true }]))) return;
  await flush();
  if (!lib.set(id)) return; // deleted in another tab meanwhile
  if (id === setOf()) await openFirst((lib.sets.find((s) => s.id !== id) ?? (await lib.addSet("My cards"))).id);
  const gone = await lib.trashSet(id);
  refresh();
  if (!document.querySelector("dialog[open]")) toast(`Deleted ${name}`, { label: "Undo", on: () => run(restore(gone)) });
}

// --- the cloud ----------------------------------------------------------------------------------------

/** Whether this copy of the app has accounts. */
const cloudOn = () => !!cloud.about && !cloud.about.off;

function makeCloud(): void {
  cloud = new Cloud(lib, makeApi(), {
    fresh: async () => {
      await flush();
      await syncTabs();
    },
    applied: async (label) => {
      channel?.postMessage("changed");
      await syncTabs(label);
    },
    came: async (w) => {
      await showCloud(() => lib.receive(w));
      channel?.postMessage("changed");
    },
    held: typingHere,
    changed: refresh,
    conflicts: (ids) => {
      count("cloud", "conflict");
      void loadVersions();
      const one = lib.card(ids[0]!);
      toast(ids.length === 1 ? `${one ? cardName(one.doc) : "A card"} was also changed on another computer. Your change was saved as a version.` : `${ids.length} cards were also changed on another computer. Your changes were saved as versions.`);
    },
    removed: (name) => toast(`${name} was deleted from the cloud on another computer. It can be restored from File → Recently deleted.`),
    ended: (name, by, copy) => {
      if (copy) toast(`You can no longer edit ${name} by ${by}. Your last changes were saved in a new set.`, { label: "Open set", on: () => run(openFirst(copy.id)) });
      else toast(`You can no longer edit ${name} by ${by}.`, { label: "OK", on: () => {} });
    },
    versions: () => void loadVersions(),
    pictures: () => {
      channel?.postMessage("pictures");
      picturesCame();
    },
    shrink: shrinkPicture,
  });
  setAccountActions({
    api: cloud.api, about: () => {
      if (!cloud.about || cloud.about.off) throw new Error("No connection to the server.");
      return cloud.about;
    },
    entered: async () => {
      channel?.postMessage("account");
      await cloud.enter();
      void cloud.sync(); // the window doesn't wait for it
    },
    updated: () => cloud.enter(),
    leaving: async () => {
      const names: string[] = [];
      for (const s of lib.sets) {
        if (!s.noPictures || !cloud.has(s.id)) continue;
        const all = new Set([...lib.cardsOf(s.id).flatMap((c) => picturesOf(c.doc)), ...setPictures(s)]);
        if ((await lib.lacking(s.id)).length < all.size) names.push(s.name);
      }
      return names.length ? ` The pictures of ${names.join(", ")} aren’t in the cloud and are also deleted from this browser. To keep them, save ${names.length === 1 ? "the set" : "each set"} to a file first.` : "";
    },
    leave: async () => {
      endTuning();
      await cloud.leave();
      channel?.postMessage("account");
    },
    deleted: async () => {
      await cloud.orphan();
      channel?.postMessage("account");
    },
    downloadAll,
  });
}

let toldAt = 0;
/** One person at a time types in a line. */
function typingHere(who: string): void {
  if (Date.now() - toldAt < 3000) return;
  toldAt = Date.now();
  toast(`${who} is typing here.`);
}

let caughtUp = 0;
/** Gets what changed on other computers, but not more often than makes sense. */
function catchUp(): void {
  if (detached || Date.now() - caughtUp < 15_000) return;
  caughtUp = Date.now();
  void cloud.sync();
}

async function keepSet(id: string): Promise<void> {
  const { name } = lib.set(id)!;
  if (!cloud.user) return showLogin(`Log in or create an account to save ${name} to the cloud.`, () => run(keepSet(id)));
  await flush();
  if (!lib.set(id)!.noPictures && !(await smallerIsFine(id))) return;
  toast(`Saving ${name} to the cloud…`);
  await failing("cloud", cloud.keep(id));
  count("cloud", "keep-set");
  toast(`${name} saved to the cloud`);
}

/** Asks when pictures of a set are too large to go to the cloud as they are. */
async function smallerIsFine(id: string): Promise<boolean> {
  let large = 0;
  for (const p of picturesIn(JSON.stringify([lib.set(id), lib.cardsOf(id).map((c) => c.doc)]))) {
    const blob = await lib.art(p);
    if (blob && needsShrinking(blob)) large++;
  }
  return !large || !!(await askChoice(`Save the pictures of ${lib.set(id)!.name} to the cloud?`, `${large === 1 ? "One picture exceeds" : `${large} pictures exceed`} the size limit of the cloud and will be reduced, also on your cards here. This doesn’t affect print quality.`, [{ label: "Save to cloud", value: "yes", primary: true }]));
}

/** Whether the pictures of a set are in the cloud with it. For a set that isn't there, that counts once it is. */
async function setCloudPictures(id: string, on: boolean): Promise<void> {
  const { name } = lib.set(id)!;
  await flush();
  if (cloud.has(id)) {
    if (on ? !(await smallerIsFine(id)) : !(await askChoice(`Remove the pictures of ${name} from the cloud?`, `They are deleted from the cloud and stay in this browser, and in others that already have them. Sharing by link or with people ends.${await whoLoses(id)} New pictures are only visible in the browser where they are added. If a browser loses its data, its pictures are lost, so save the set to a file regularly.`, [{ label: "Delete from the cloud", value: "yes", danger: true }]))) return;
    toast(on ? `Saving the pictures of ${name} to the cloud…` : `Removing the pictures of ${name} from the cloud…`);
    await failing("cloud", cloud.setPictures(id, on));
    toast(on ? `Pictures of ${name} saved to the cloud` : `Pictures of ${name} removed from the cloud`);
  } else await lib.updateSet(id, { noPictures: on ? undefined : true });
  count("cloud", on ? "pictures-on" : "pictures-off");
  refresh();
}

async function releaseSet(id: string): Promise<void> {
  const { name } = lib.set(id)!, away = (await lib.lacking(id)).length;
  if (!(await askChoice(`Remove ${name} from the cloud?`, `The set is deleted from the cloud and from your other computers, and stays in this browser. Sharing by link or with people ends.${await whoLoses(id)}${away ? ` ${picturesAre(away)} here. Transfer ${away === 1 ? "it" : "them"} with a set file first.` : ""}`, [{ label: "Delete from the cloud", value: "yes", danger: true }]))) return;
  await failing("cloud", cloud.release(id));
  count("cloud", "release-set");
  toast(`${name} removed from the cloud`);
}

/** Names those who can edit a set and won't be able to when it leaves the cloud. */
async function whoLoses(id: string): Promise<string> {
  if (!cloud.user || cloud.ownerOf(id) || !cloud.together(id)) return "";
  const r = await cloud.api.call<{ people: { who: string; edit: boolean }[] }>("GET", `sets/${encodeURIComponent(id)}/link`).catch(() => null);
  const names = r?.people.filter((p) => p.edit).map((p) => p.who) ?? [];
  return names.length ? ` ${new Intl.ListFormat("en").format(names)} can no longer edit it.` : "";
}

/** Gives up editing a set of another user. */
async function leaveSet(id: string): Promise<void> {
  const { name } = lib.set(id)!, by = cloud.ownerOf(id)!;
  if (!(await askChoice(`Leave ${name}?`, `You can no longer edit the set unless ${by} shares it with you again. The set itself doesn’t change.`, [{ label: "Leave set", value: "yes", danger: true }]))) return;
  await flush();
  await failing("cloud", cloud.quit(id));
  count("cloud", "leave-set");
  if (!lib.set(id)) toast(`You left ${name}`);
}

/** Opens a set that somebody lets the user edit, from its page (src/share/main.ts). */
async function openShared(via: string): Promise<void> {
  if (!cloud.user) return showLogin("Log in to edit this set.", () => run(openShared(via)));
  const id = lib.sets.find((s) => cloud.viaOf(s.id) === via)?.id;
  if (id) await openFirst(id);
  else await fetchSet(via);
  count("cloud", "open-shared");
}

/** `which`: its id, or the grant that lets the user edit another's set. */
async function fetchSet(which: string): Promise<void> {
  toast(`Downloading ${cloud.elsewhere.find((s) => (s.via ?? s.id) === which)?.name ?? "the set"} from the cloud…`);
  await openFirst(await failing("cloud", cloud.download(which)));
  document.querySelector(".toast")?.remove();
}

async function downloadAll(): Promise<void> {
  await flush();
  const there = cloud.sets.filter((s) => !s.deleted);
  if (!there.length) throw new Error("No sets in the cloud.");
  toast("Downloading your sets…");
  for (const s of cloud.elsewhere) if (!s.via) await cloud.download(s.id);
  const names = uniqueNames(there.map((s) => fileName(s.name, "Set")), SET_FILE_EXT);
  const files: NamedFile[] = [];
  for (const [i, s] of there.entries()) if (lib.set(s.id)) files.push({ name: names[i]!, blob: await writeSetFile(lib, s.id) });
  await downloadFiles(files, "My sets");
  let away = 0;
  for (const s of there) away += (await lib.lacking(s.id)).length;
  if (away) toast(`${picturesAre(away)} in this browser, so the files don’t include ${away === 1 ? "it" : "them"}.`, { label: "OK", on: () => {} });
}

const showAccountNow = () => {
  const u = cloud.user;
  if (u) run(showAccount(u));
  else showLogin("", (joined) => {
    const id = setOf();
    if (joined && !cloud.has(id)) toast(`Welcome, ${cloud.user?.name}. Your sets are still only in this browser.`, { label: `Save ${lib.set(id)!.name} to cloud`, on: () => run(keepSet(id)) });
  });
};

/** How the open set is saved, in words. */
function saveText(setId: string): { text: string; warn?: boolean; title?: string } {
  if (detached) return { text: "Not saved (comparison)" };
  if (saveState !== "saved") return { text: { saving: "Saving…", failed: "Not saved", off: "Not saved in this browser" }[saveState], warn: saveState !== "saving" };
  const state = cloud.stateOf(setId);
  if (state === "login" && cloudOn()) return { text: "Log in to save to the cloud", warn: true };
  if (state === "waiting" && cloud.problem?.code === "full") return { text: "Cloud storage full", warn: true, title: cloud.problem.message };
  if (state === "waiting" && cloud.problem && cloud.lacksPictures(setId)) return { text: "Pictures not in the cloud yet", warn: true, title: cloud.problem.message };
  if (state === "login" || (state === "waiting" && cloud.problem)) return { text: "Not saved to the cloud yet", warn: true, title: cloud.problem?.message ?? "No connection to the server" };
  return { text: state === "waiting" || state === "saving" ? "Saving to the cloud…" : "Saved" };
}

async function saveSet(ask: boolean, id = setOf()): Promise<void> {
  const { name } = lib.set(id)!;
  const saved = await failing("save", saveSetFile(lib.store, id, name, async () => {
    await flush();
    return writeSetFile(lib, id);
  }, ask));
  if (!saved) return;
  count("file", "save-set");
  finish();
  await lib.updateSet(id, { filed: Date.now() });
  const away = await lib.lacking(id, true);
  if (away.length) toast(`Saved ${name} to a file, but ${picturesAre(away.length)} in this browser, so the file doesn’t include ${away.length === 1 ? "it" : "them"}.`, { label: "Cloud view", on: () => run(openFirst(id).then(() => showTab("cloud"))) });
  else toast(`Saved ${name} to a file`);
}

async function openFiles(): Promise<void> {
  const picked = await pickFiles();
  if (!picked.length) return;
  const sets = picked.filter((p) => isSetFile(p.file));
  if (sets.length) return addSets(sets.map((p) => ({ name: p.file.name, add: () => addSetFile(p.file, p.handle) })));
  if (!picked.some((p) => isCardFile(p.file))) throw new Error("Choose a set or card file (.dcgset, .dcgcard, .json, or .zip).");
  await failing("open-file", addCardFiles(picked.map((p) => p.file)));
}

async function importOld(): Promise<void> {
  if (await askOldFile()) await openFiles();
}

const isSetFile = (f: File) => f.name.toLowerCase().endsWith(SET_FILE_EXT);
const PICTURE = /\.(png|jpe?g|webp|gif|avif|bmp|svg)$/i;
const isCardFile = (f: File) => /\.(json|zip|dcgcard)$/i.test(f.name);

/** The Export window. It starts with these cards, or without any with the whole set; the other is offered too. */
async function exportAs(ids: string[], setId = setOf(ids[0])): Promise<void> {
  const { name } = lib.set(setId)!, all = lib.cardsOf(setId).map((c) => c.id);
  // for a set: the card that is open in it, or the ones selected
  const cards = ids.length ? ids : setId === setOf() ? shownIds() : [];
  const scopes = [
    ...(cards.length ? [{ label: cards.length === 1 ? cardName(lib.card(cards[0]!)!.doc) : `${cards.length} selected cards`, count: cards.length, set: false }] : []),
    { label: `Whole set: ${name} (${all.length === 1 ? "1 card" : `${all.length} cards`})`, count: all.length, set: true },
  ];
  const o = await askExport(scopes, ids.length ? 0 : scopes.length - 1);
  if (!o) return;
  const { format } = o, whole = scopes[o.scope]!.set, what = whole ? all : cards;
  await flush();
  if (!(await goOnWithout(setId, whole ? undefined : what))) return;
  count("export", format, whole ? "set" : what.length === 1 ? "card" : "cards");
  await failing("export", isImage(format) ? exportCards(what, format) : exportFiles(setId, whole, what, format));
}

async function exportFiles(setId: string, whole: boolean, what: string[], format: "single" | "editable"): Promise<void> {
  const { name } = lib.set(setId)!;
  await flush();
  const one = !whole && what.length === 1 ? cardName(lib.card(what[0]!)!.doc) : "", file = whole ? name : one || `${name} cards`;
  if (format === "single") download(await (whole ? writeSetFile(lib, setId) : writeCardsFile(lib, what)), fileName(file, whole ? "Card set" : "Cards") + (whole ? SET_FILE_EXT : CARD_FILE_EXT));
  else await downloadFiles(await (whole ? writeSetFiles(lib, setId) : writeCards(lib, what.map((id) => lib.card(id)!))), file);
  finish();
  toast(`Exported ${whole ? name : one || `${what.length} cards`}`);
}

const exportSet = (id = setOf()) => exportAs([], id);

/** Editable files: one as it is, more in a ZIP file. */
async function downloadFiles(files: NamedFile[], name: string): Promise<void> {
  if (files.length === 1) return download(files[0]!.blob, files[0]!.name);
  const zip = new Zip();
  for (const f of files) await zip.add(f.name, f.blob);
  download(zip.finish(), `${fileName(name, "Cards")} (editable).zip`);
}

/** Opens card files, and the pictures chosen with them, into the set; or the sets, if there are any among them. */
async function addCardFiles(files: File[]): Promise<void> {
  endTuning();
  await flush();
  const all: NamedFile[] = [];
  const exact: ReadCard[] = [];
  const old: OldCards = { cards: [], left: [] };
  const sets: { name: string; add: () => Promise<boolean> }[] = [];
  for (const f of files) {
    if (f.name.toLowerCase().endsWith(CARD_FILE_EXT)) {
      exact.push(...cardsIn(await readCardsFile(await f.text())));
      continue;
    }
    const zipped = /\.zip$/i.test(f.name), inside: NamedFile[] = [];
    for (const x of zipped ? await unzip(f) : [{ name: f.name, blob: f }]) {
      const from = /\.json$/i.test(x.name) ? readOldCards(await x.blob.text()) : null;
      if (from) {
        old.cards.push(...from.cards);
        old.left.push(...from.left);
        continue;
      }
      // a damaged picture is told as missing
      if (!PICTURE.test(x.name) || (await checkImage(x.blob).then(() => true, () => false))) inside.push(x);
    }
    const set = zipped ? await readSetFiles(inside) : null; // each ZIP can be a set
    if (set) sets.push({ name: f.name, add: () => addSet(set) });
    else all.push(...inside);
  }
  const set = await readSetFiles(all);
  if (set) sets.push({ name: set.name, add: () => addSet(set) });
  if (sets.length) return addSets(sets);
  const reads = [...exact, ...(await readCards(all)), ...old.cards.map((c) => c.read)];
  if (!reads.length) throw new Error(old.left.length ? "That file only contains double cards, pile markers, or mats, which can't be imported." : "No cards found in that file.");
  let without: Lost[] = [];
  if (old.cards.length) {
    const p = progress("Loading pictures…");
    try {
      const l = await getPictures(old.cards, (n, of) => p.update(`Loading pictures: ${n} of ${of}…`));
      if (!l) return;
      without = l;
    } finally {
      p.done();
    }
  }
  const known = (r: ReadCard) => (r.id ? lib.card(r.id) : undefined);
  const twins = reads.filter(known);
  let replace = false;
  if (twins.length) {
    const one = twins.length === 1;
    const pick = await askChoice(one ? `${cardName(known(twins[0]!)!.doc)} is already in your library` : `${twins.length} of these cards are already in your library`,
      `Replace ${one ? "it" : "them"} with the ${one ? "version" : "versions"} in this file, or keep both.`, [
        { label: "Replace", value: "replace" }, { label: "Keep both", value: "copy", primary: true },
      ]);
    if (!pick) return;
    replace = pick === "replace";
  }
  const setId = setOf(), wasSet = structuredClone(lib.set(setId)!), made: string[] = [], changed: string[] = [], lost: string[] = [], links = new Map<string, string>(), placed = new Map<string, string>();
  for (const r of reads) {
    const old = replace ? known(r) : undefined;
    const { doc, missing } = await takeIn(lib, old?.setId ?? setId, r, old?.doc);
    if (old) {
      changed.push(old.id);
      if (old.id === openId && !detached) editor.replace("Replace from file", doc);
      else await changeCards([old.id], "Replace from file", (d) => {
        for (const k of Object.keys(d)) delete (d as unknown as Record<string, unknown>)[k];
        Object.assign(d, doc);
      });
      if (!(doc.art || !r.art) || (r.icon && !doc.icon)) lost.push(...missing);
    } else {
      const { id } = await lib.addCard(setId, doc, made.at(-1) ?? openId, r.id && !lib.card(r.id) ? r.id : undefined);
      made.push(id);
      lost.push(...missing);
      if (r.id) placed.set(r.id, id);
      if (r.link && links.has(r.link)) await lib.link(id, links.get(r.link)!);
      else if (r.link) links.set(r.link, id);
    }
    await takeVersions(lib, lib.card(old?.id ?? made.at(-1)!)!, r);
  }
  for (const r of reads) {
    const [front, back] = [placed.get(r.id ?? ""), placed.get(r.reverse ?? "")];
    if (front && back) await lib.setReverse(front, back);
  }
  await flush();
  count("file", old.cards.length ? "import-old" : "open-card");
  const ids = [...made, ...changed];
  if (ids.length === 1) await editCard(ids[0]!);
  else if (made.length) {
    if (!overview.isOpen) await openOverview();
    selectCards(made);
  }
  refresh();
  const what = ids.length === 1 ? cardName(lib.card(ids[0]!)!.doc) : `${ids.length} cards`;
  await loadVersions();
  if (old.cards.length && showLost(old.cards.length, old, without)) return;
  if (lost.length) return toastLost(what, lost);
  toast(changed.length && !made.length ? `Replaced ${what}` : `Opened ${what}`, changed.length ? undefined : { label: "Undo", on: () => run((async () => {
    await deleteCards(made, false);
    const now = lib.set(setId);
    if (now) await changeSet(withoutNew(wasSet, now, lib.cardsOf(setId).map((c) => c.doc)), setId);
  })()) });
}

const toastLost = (what: string, lost: string[]) =>
  toast(`Opened ${what} without ${lost.length === 1 ? lost[0]! : `${lost.length} pictures`}. Open the text files together with their pictures to include them.`, { label: "OK", on: () => {} });

/** Opens one set after the other; one that can't be read doesn't stop the rest. */
const addSets = (sets: Parameters<typeof openSets>[0]): Promise<void> => failing("open-file", openSets(sets));
async function openSets(sets: { name: string; add: () => Promise<boolean> }[]): Promise<void> {
  if (sets.length === 1) return void (await sets[0]!.add());
  let n = 0;
  const failed: string[] = [];
  for (const { name, add } of sets) {
    try {
      if (await add()) n++;
    } catch (e) {
      count("error", "open-file");
      console.error(e);
      failed.push(`Couldn't open ${name}: ${errorText(e)}`);
    }
  }
  const text = [...(n ? [`Opened ${n} ${n === 1 ? "set" : "sets"}`] : []), ...failed].join(". ");
  if (text) toast(text);
}

/** False when the user cancelled. */
async function addSetFile(file: File, handle?: FileSystemFileHandle): Promise<boolean> {
  const text = await file.text(), first = await readSetFile(text), { id, name } = first.bundle.sets[0]!;
  return addSet({ id, name, read: async ({ asCopy }) => ({ read: asCopy ? await readSetFile(text, true) : first, missing: [] }) }, handle);
}

/** Adds a set from files, or puts it in place of the one it is in the library already. */
async function addSet({ id, read: make }: SetFiles, handle?: FileSystemFileHandle): Promise<boolean> {
  endTuning();
  await flush();
  let old: Bundle | null = null, gone: TrashRecord | null = null;
  let copy = false;
  const there = lib.set(id) ? undefined : cloud.elsewhere.find((s) => s.id === id);
  if (lib.set(id) || there) {
    const { name } = lib.set(id) ?? there!, synced = !!there || cloud.has(id);
    // pictures that stayed in another browser: the file may be there to bring them
    const lack = there ? [] : await lib.lacking(id, true), art = lack.length ? (await make({})).read.art : new Map<string, Blob>(), bring = lack.filter((p) => art.has(p));
    const pick = await askChoice(there ? `${name} is in your cloud` : `${name} is already in your library`, `Replace it with the version in this file${there?.by || cloud.together(id) ? ", here and for everyone who edits the set" : synced ? ", here and on all your computers" : ""}, or keep both.${bring.length ? ` You can also add only ${bring.length === 1 ? "a picture that is" : `${bring.length} pictures that are`} missing here, without changing the cards.` : ""}`, [
      ...(bring.length ? [{ label: "Add pictures", value: "pictures", primary: true }] : []), { label: "Replace", value: "replace" }, { label: "Keep both", value: "copy", primary: !bring.length },
    ]);
    if (!pick) return false;
    if (pick === "pictures") {
      for (const p of bring) await lib.addArt(art.get(p)!);
      channel?.postMessage("pictures");
      picturesCame();
      void cloud.offer(id);
      toast(`Added ${bring.length === 1 ? "1 picture" : `${bring.length} pictures`} to ${name}`);
      return true;
    }
    copy = pick === "copy";
    if (there && !copy) await failing("cloud", cloud.download(there.via ?? id)); // then it is replaced as any other
    if (!copy) old = await lib.bundle(id);
  }
  const { read, missing } = await make({ asCopy: copy, ...(old ? { old: lib } : {}) });
  if (copy) read.bundle.sets[0]!.name += " (copy)";
  const leave = async () => {
    // leave the set while its cards are swapped
    editor.setFocus(null);
    openId = "";
    histories.clear();
    gone = await lib.trashSet(id);
  };
  // where a set is kept isn't in the file
  const { folder, noPictures } = lib.set(id) ?? {};
  if (old) Object.assign(read.bundle.sets[0]!, folder && { folder }, noPictures && { noPictures });
  const settle = async () => { if (gone) await lib.forget([gone.id]); };
  const waiting = setTimeout(() => toast("Waiting for the cloud to finish saving…"), 1500);
  await cloud.still(async () => {
    clearTimeout(waiting);
    try {
      await importSet(lib, read, old ? leave : undefined);
    } catch (e) {
      if (old && !openId) {
        await lib.addBundle(old); // the set as it was
        await settle();
        await openFirst(id);
      }
      throw e;
    }
  });
  count("file", "open-set");
  const set = read.bundle.sets[0]!;
  if (handle && !copy) await remember(lib.store, set.id, handle);
  await openFirst(set.id);
  if (old) void cloud.offer(set.id); // it may have pictures that the cloud lacks
  const away = (await lib.lacking(set.id)).length;
  if (!old) {
    if (missing.length) toastLost(set.name, missing);
    else if (away) toast(`Opened ${set.name}, but ${picturesAre(away)} in the file or in this browser.`, { label: "OK", on: () => {} });
    else toast(`Opened ${set.name}`);
    return true;
  }
  const before = old;
  toast(`Replaced ${set.name}${away ? `, but ${picturesAre(away)} in the file or in this browser` : ""}`, {
    label: "Undo", on: () => run((async () => {
      endTuning();
      await flush(); // another set may be open by now
      openId = "";
      histories.clear();
      await cloud.still(async () => {
        await lib.deleteSet(id);
        await lib.addBundle(before);
      });
      await settle();
      await openFirst(id);
    })()),
  });
  return true;
}

// --- the panes -------------------------------------------------------------------------------------------

const stylePage = new StylePage(), printPage = new PrintPage(), cloudPage = new CloudPage();

/** Goes up when pictures arrive. */
let picturesSeen = 0;
/** What the Cloud view shows was looked up for this state of the set (`key`). */
let cloudFacts: { key: string; setId: string; pictures: PictureRow[]; storage: SetStorage | null } | null = null, cloudAsked = "";

async function lookUpCloud(key: string, set: SetRecord): Promise<void> {
  const uses = new Map<string, { names: string[]; card?: string }>();
  const add = (id: string | undefined, name: string, card?: string) => {
    if (!id) return;
    const u = uses.get(id) ?? uses.set(id, { names: [] }).get(id)!;
    if (!u.names.includes(name)) u.names.push(name);
    if (card) u.card ??= card;
  };
  for (const i of set.icons ?? []) add(i.id, `Set icon ${i.name}`);
  for (const x of set.symbols ?? []) add(x.id, `Symbol ${x.name}`);
  add(set.backs?.portrait, "Back of the cards");
  add(set.backs?.landscape, "Back of landscapes");
  for (const p of setPictures(set)) if (!uses.has(p)) add(p, "Set icon");
  const own = new Set(uses.keys()); // the cards show those too
  for (const c of lib.cardsOf(set.id)) for (const p of picturesOf(c.doc)) if (!own.has(p)) add(p, cardName(c.doc), c.id);
  const storage = cloud.user && cloud.has(set.id) && !cloud.ownerOf(set.id) ? await cloud.storage(set.id).catch(() => null) : null;
  const there = new Map(storage?.pictures.map((p) => [p.id, p.bytes]));
  const pictures: PictureRow[] = [];
  for (const [id, { names, card }] of uses) {
    const blob = await lib.art(id);
    pictures.push({ id, uses: names, ...(card ? { card } : {}), bytes: there.get(id) ?? blob?.size ?? 0, here: !!blob, there: there.has(id) });
  }
  if (cloudAsked !== key) return; // it has changed since
  cloudFacts = { key, setId: set.id, pictures, storage };
  refresh();
  if (!storage && cloud.user && cloud.has(set.id) && !cloud.ownerOf(set.id)) setTimeout(() => { // no answer: it asks again while it is on show
    if (cloudAsked !== key) return;
    cloudAsked = "";
    refresh();
  }, 10_000);
}

function showCloudPage(set: SetRecord, cards: CardRecord[]): void {
  const inCloud = cloud.has(set.id), state = cloud.stateOf(set.id);
  const key = JSON.stringify([set.id, set.modified, !!set.noPictures, cards.length, Math.max(0, ...cards.map((c) => c.modified)), inCloud, state === "saved", cloud.user?.id, picturesSeen]);
  if (cloudAsked !== key) {
    cloudAsked = key;
    run(lookUpCloud(key, set));
  }
  const facts = cloudFacts?.setId === set.id ? cloudFacts : null;
  cloudPage.show({
    name: set.name, ...(cloud.ownerOf(set.id) ? { owner: cloud.ownerOf(set.id) } : {}), state: !inCloud ? "local" : cloud.user ? "cloud" : "login", loggedIn: !!cloud.user, saved: saveText(set.id).text.replace("…", ""), withPictures: !set.noPictures,
    pictures: facts?.pictures ?? null, storage: inCloud ? facts?.storage ?? null : null,
  }, {
    picture: pictureUrl, keep: () => run(keepSet(set.id)), release: () => run(releaseSet(set.id)), leave: () => run(leaveSet(set.id)), logIn: () => showLogin(), setPictures: (on) => run(setCloudPictures(set.id, on)),
    openFile: () => run(openFiles()), openCard: (id) => run(editCard(id)),
  });
}

/** The view of the set that is on show, and the pane beside it. */
function showSetPage(set: SetRecord): void {
  const cards = lib.cardsOf(set.id), { tab } = overview, docs = cards.map((c) => c.doc);
  views.show(tab);
  const count = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
  if (tab === "style") {
    overview.note = "";
    const style = styleOf(), shown = docs.map((d) => colorsShown(d, style)), types = docs.map(colorTypes);
    stylePage.show({
      set, tuning: tuner?.now.id,
      uses: {
        color: (key) => shown.filter((k) => k.includes(key)).length, type: (t) => types.filter((ts) => ts.some((x) => sameType(x, t))).length,
        symbol: (id) => docs.filter((d) => ownSymbolsOf(d).includes(symbolKey(id))).length + Number(symbolsInRules(set.rules).includes(symbolKey(id))), icon: (id) => docs.filter((d) => d.icon === ownIconKey(id)).length,
      },
      freeTypes: typesWithoutColor(set, docs),
    }, {
      picture: pictureUrl, newColor: () => run(colorForSet()), tuneColor: (id) => tuneColor(ownColorKey(id)),
      removeColor: (id) => {
        if (tuner?.now.id === id) endTuning();
        run(removeColor(set.id, id));
      },
      addType: (t) => run(addType(t)), newTypeColor: (t) => run(colorForSet(t)), removeType: (t) => run(removeType(t)), setTypeColors: (typeColors) => run(changeSet({ typeColors })),
      addSymbol: () => run(newSymbol(false)), removeSymbol: (id) => run(removeSymbol(id)),
      setSymbol: (s) => run(changeSet({ symbols: set.symbols!.map((x) => (x.id === s.id ? s : x)) })),
      addIcon: () => run(addIcon("list")), renameIcon: (id, name) => run(changeSet({ icons: set.icons!.map((i) => (i.id === id ? { id, name } : i)) })), removeIcon: (id) => run(removeIcon(ownIconKey(id))),
    });
  } else if (tab === "print") {
    const copies = copiesOf(cards, cards, null, set.counts), cuts = cards.map((c) => cutOf(c.doc));
    const [tall, wide, mats] = CUTS.map((x) => copies.reduce((n, k, i) => n + (cuts[i] === x && !docs[i]!.randomizer ? k : 0), 0)) as [number, number, number], randomizers = copies.reduce((n, k, i) => n + (docs[i]!.randomizer ? k : 0), 0);
    overview.note = [...(tall + wide || !mats ? [`${count(tall + wide, "card")} total${wide ? ` (${tall} portrait, ${count(wide, "landscape")})` : ""}`] : []), ...(mats ? [count(mats, "mat")] : []), ...(randomizers ? [count(randomizers, "Randomizer")] : [])].join("; ");
    printPage.show(cards.map((c, i): PileRow => {
      const { usualCopies: usual, back, frontName } = pileOf(c.id), other = lib.reverseOf(c.id);
      return { id: c.id, name: cardName(c.doc), types: shownTypes(c.doc).join(" - "), copies: usual === null ? null : copies[i]!, own: c.doc.copies !== undefined, back, note: frontName ? `Back of ${frontName}` : other ? `${cardName(other.doc)} on the back` : "" };
    }), {
      open: (id) => run(editCard(id)), backMenu, preview: (id) => run(showSides(id)),
      setCopies: (id, n) => run(changeCards([id], n === null ? "Automatic copies" : "Copies", (d) => {
        if (n === null) delete d.copies;
        else d.copies = n;
      }).then(refresh)),
    });
  } else if (tab === "cloud") {
    overview.note = "";
    showCloudPage(set, cards);
  }
  overview.show(set.id, cards);
  if (tuner) return;
  const { types: _, ...counts } = set.counts ?? {}, ownTypes = new Map<string, number>();
  for (const d of tab === "print" ? docs : []) for (const t of cardTypes(d)) if (!KNOWN_TYPES.has(t) && ![...ownTypes.keys()].some((k) => sameType(k, t))) ownTypes.set(t, copiesInGame(d, 1, counts));
  pane.show(inspectSet(tab, set, ownTypes, cards, lib.iconsFor(set.id, set.defaults?.icon ?? ""), {
    setDefaults: (defaults) => run(changeSet({ defaults })),
    setIcon: (icon) => run(setSetIcon(icon)),
    addIcon: () => {
      run(addIcon("set"));
      pane.reset(); // the menu shows the icon in use again
      refresh();
    },
    setCounts: (counts) => run(changeSet({ counts: Object.keys(counts).length ? counts : undefined })),
    backSrc: (side) => setBackSrc(side),
    chooseBack: (side) => run(chooseSetBack(side)),
    removeBack: (side) => run(removeSetBack(side)),
    useDefaults: (ids) => run(useDefaults(ids)),
    open: (id) => run(editCard(id)),
    found: foundIn(set.id), checking, check: () => run(startCheck()),
  }));
  if (checked === set.id && !checking && cards.some((c) => !drawnIssues.has(c.doc))) run(checkSet());
}

/** For the usage statistics: which part of the card was changed, and which tweaks were used. */
function onStep(step: string, part: Parameters<EditorHost["onStep"]>[1]): void {
  if (detached) return;
  const at = part && typeof part === "object" ? (part.kind === "el" ? "text" : part.id) : part;
  if (at) {
    count("edit", at === "cornerLeft" || at === "cornerRight" ? "corner" : at === "creditLeft" || at === "creditRight" ? "credits" : at === "heirloom" ? "scroll" : at);
  }
  if (firstEdit()) {
    const set = lib.set(setOf());
    if (set) for (const [k, v] of Object.entries(shapeOfSet(set, lib.cardsOf(set.id)))) count("set", k as Value<"set">, v);
    for (const [k, v] of Object.entries(shapeOfLibrary(lib.sets, lib.sets.reduce((n, s) => n + lib.cardsOf(s.id).length, 0)))) count("library", k as Value<"library">, v);
  }
  const format = formatOf(step);
  if (format) count("format", ...format);
}

let refreshing = 0;
/** Updates everything around the card, once per frame. */
function refresh(): void {
  refreshing ||= requestAnimationFrame(() => {
    refreshing = 0;
    if (!editor || !lib.card(openId)) return; // its set was just deleted: another card is about to open
    if (tuner && editor.active) endTuning(); // a part of the card was chosen: the pane and undo are the card's again
    const setId = setOf(), own = rules.undoing ?? tuner;
    const steps = editor.steps();
    sidebar.show({ setName: lib.set(setId)?.name ?? "", inCloud: !cloudOn() || detached ? null : !cloud.has(setId) ? "nothing" : lib.set(setId)?.noPictures ? "cards" : "all", cards: lib.cardsOf(setId), openId, doc: editor.doc, versions, style: styleOf(), steps, picked: overview.isOpen ? overview.ids : null, peopleOn });
    const all = overview.isOpen;
    if (all) showSetPage(lib.set(setId)!);
    else views.show(rulesOpen ? "rules" : "card");
    viewing(all ? overview.tab : rulesOpen ? "rules" : "card");
    loggedIn(!!cloud.user);
    if (cloud.problem?.code === "full") countOnce("cloud", "quota-full");
    if (tuner) pane.show(tuner.sections(cardsWith(ownColorKey(tuner.now.id)), lies(editor.doc) === "landscape"));
    else if (!all) pane.show(inspect(editor, {
      pickArt, linkArt: (u) => run(setArtFromUrl(u)),
      icons: lib.iconsFor(setId, editor.doc.icon), addIcon: () => run(addIcon("card")),
      colors: lib.set(setId)?.colors ?? [], typeColors: lib.set(setId)?.typeColors ?? [], freeTypes: () => typesWithoutColor(lib.set(setId)!, docsNow()), style: styleOf(), tuneColor,
      ...pileOf(openId), backSrc: detached ? "" : backSrc(openId), shadowBack: !detached && backKind(openId) === "shadow", showSides: () => run(showSides(openId)), backMenu: (at) => backMenu(openId, at),
      linked: detached ? [] : lib.linked(openId).filter((c) => c.id !== openId).map((c) => ({ id: c.id, name: cardName(c.doc) })), openCard: (id) => run(editCard(id)), linkMenu, randomizer: randomizerActions(),
      art: shownArt, artAway: !detached && !!awayArt && editor.doc.art?.id === awayArt,
      redraw: refresh,
      newColor: (slot, from, type) => run(newColor(slot, from, type)), newTypeColor: (slot, from) => run(newTypeColor(slot, from)),
    }));
    placeGhost();
    sides?.();
    editor.ownSymbols = symbolsOf(setId);
    if (rulesOpen) rules.show(openId);
    const name = all ? lib.set(setId)!.name : cardName(editor.doc);
    $("name").textContent = name;
    $("zoom").hidden = all;
    $<HTMLButtonElement>("copy").disabled = all && overview.ids.length !== 1;
    const { text, warn = false, title = "" } = saveText(setId);
    $("saved").textContent = text;
    $("saved").title = title;
    $("saved").classList.toggle("warn", warn);
    const on = cloudOn();
    views.cloud(on);
    $("account").hidden = !on;
    $("account").textContent = cloud.user?.name ?? "Log in";
    $("account").title = cloud.user ? "Your account" : "Log in for access to cloud features";
    // where the user is, for the others, and where they are
    if (!document.hidden) cloud.here(detached ? null : setId, all ? {} : { card: openId, ...(rulesOpen || tuner ? {} : editor.place) }, document.hasFocus());
    showPeople(setId);
    $("zoom-label").textContent = `${Math.round(viewport.scale * 100)}%`;
    $<HTMLButtonElement>("undo").disabled = own ? !own.canUndo : all || !steps.at;
    $<HTMLButtonElement>("redo").disabled = own ? !own.canRedo : all || steps.at >= steps.changes.length;
    document.title = `${name} - Dominion Generator`;
  });
}

/** Who else has the open set open. */
const others = () => (detached ? [] : cloud.peopleIn(setOf()));
const peopleOn = (card: string) => oncePerName(others().filter((p) => p.at.card === card));

function showPeople(setId: string): void {
  // one's own other computer isn't company, though it shows on the card
  const there = oncePerName(others()).filter((p) => p.name !== cloud.user?.name), names = new Map(lib.cardsOf(setId).map((c) => [c.id, cardName(c.doc)]));
  $("together").hidden = !there.length;
  showBadges($("together").querySelector<HTMLElement>(".people")!, there, (p) => {
    const on = p.at.card && names.get(p.at.card);
    return on ? `${p.name} is on ${on}` : `${p.name} has the set open`;
  });
  editor.showOthers(others().filter((p) => p.at.card === openId).map((p) => ({ at: p.at, initials: initials(p.name), color: colorOf(p) })));
}

/** What the top bar exports: the open card, or the cards selected in the overview. */
const shownIds = (): string[] => (overview.isOpen ? overview.ids : [openId]);
const exportShown = () => exportAs(shownIds());

/** Windows with room for one pane at a time. */
const narrow = matchMedia("(max-width: 899px)");
const panes = new Panes(localStorage.getItem(PREF_PANES), narrow.matches, (s) => localStorage.setItem(PREF_PANES, s), showPanes);
narrow.addEventListener("change", () => panes.resized(narrow.matches));
const togglePanes = () => panes.toggleAll();
function showPanes(): void {
  for (const p of ["left", "right"] as const) {
    const on = panes.shows(p), b = $(`pane-${p}`), title = `${on ? "Hide" : "Show"} ${p} pane`;
    document.body.classList.toggle(`no-${p}`, !on);
    b.title = title;
    b.setAttribute("aria-label", title);
    b.setAttribute("aria-expanded", String(on));
  }
}

const artInput = $<HTMLInputElement>("art");
const pickArt = () => artInput.click();

/** `off`: there is no card to zoom. */
function zoomItems(off = false): MenuItem[] {
  return ([
    { id: "zoom-fit", label: "Fit", hint: "Ctrl+0", checked: viewport.zoom === "fit", on: () => viewport.set("fit") },
    ...[0.5, 1, 2].map((z): MenuItem => ({ id: "zoom-to", label: `${z * 100}%`, hint: z === 1 ? "Ctrl+1" : undefined, checked: viewport.zoom === z, on: () => viewport.set(z) })),
    "line",
    { id: "zoom-in", label: "Zoom in", hint: "Ctrl+=", on: () => viewport.step(1) },
    { id: "zoom-out", label: "Zoom out", hint: "Ctrl+-", on: () => viewport.step(-1) },
  ] satisfies MenuItem[]).map((it) => (typeof it === "object" ? { ...it, disabled: off } : it));
}

/** What the window shows: the views, the panes, and how large the card is. */
function viewMenu(): MenuItem[] {
  const all = overview.isOpen, now: View = all ? overview.tab : rulesOpen ? "rules" : "card", grid = all ? "card" : "cards";
  return [
    ...VIEWS.filter(([v]) => v !== "cloud" || cloudOn()).map(([v, label]): MenuItem => ({ id: v === "card" || v === "cards" ? "switch-view" : `view-${v}`, label, hint: v === grid ? "Ctrl+G" : undefined, checked: v === now, on: () => showView(v) })),
    "line",
    { id: "cards-pane", label: "Left pane", checked: panes.shows("left"), on: () => panes.toggle("left") },
    { id: "properties-pane", label: "Right pane", checked: panes.shows("right") && now !== "rules", disabled: now === "rules", on: () => panes.toggle("right") },
    { id: "panes", label: panes.any ? "Hide panes" : "Show panes", hint: "Ctrl+\\", on: togglePanes },
    "line",
    ...zoomItems(all),
  ];
}

/** Undo steps of the color while one is adjusted, of the set's rules while they are written, else of the card. */
const undo = () => (rules.undoing ?? tuner ?? editor).undo();
const redo = () => (rules.undoing ?? tuner ?? editor).redo();

function menuActions(): MenuActions {
  const steps = editor.steps(), own = rules.undoing ?? tuner;
  return {
    undo, redo, canUndo: own ? own.canUndo : steps.at > 0, canRedo: own ? own.canRedo : steps.at < steps.changes.length,
    copy: (cut) => run((rules.active ? rules : editor).copyText(cut)), paste: () => run(pasteFromMenu()), pickArt, newSymbol: () => run(newSymbol()), openStyle,
    newCard: () => run(newCard()), startFromReal: chooseReal, card: cardItems([openId], true),
  };
}

const fileMenuNow = (): MenuItem[] => fileMenu({
  newCard: () => run(newCard()), startFromReal: chooseReal, newSet: () => run(newSet()),
  open: () => run(openFiles()), importOld: () => run(importOld()), save: (ask) => run(saveSet(ask)),
  share: () => run(shareSet()), exportAs: () => run(exportShown()),
  print: () => run(printShown()),
  deleted: () => run(openTrash()),
});

/** The Edit menu of the overview acts on the selected cards. */
function editMenuNow(): MenuItem[] {
  if (rules.active) return rulesEditMenu(rules, menuActions());
  if (!overview.isOpen) return editMenu(editor, menuActions());
  const { ids } = overview, none = !ids.length;
  return [
    { id: "undo", label: "Undo", hint: "Ctrl+Z", disabled: !canUndoToast(), on: undoToast },
    "line",
    { id: "select-all", label: "Select all", hint: "Ctrl+A", on: () => overview.selectAll() },
    { id: "duplicate-card", label: `Duplicate ${cardsText(ids.length || 1)}`, disabled: none, on: () => run(duplicateCards(ids)) },
    { id: "delete-card", label: `Delete ${cardsText(ids.length || 1)}`, hint: "Del", danger: true, disabled: none, on: () => run(deleteCards(ids)) },
  ];
}

/** What the shortcuts are called in the usage statistics. */
const KEYS: Record<string, Command> = {
  s: "save-set", "shift+s": "save-set-as", o: "open-file", "shift+c": "copy-image", "shift+e": "export", "\\": "panes", g: "switch-view", k: "search", p: "print", a: "select-all", z: "undo", "shift+z": "redo", y: "redo",
  "0": "zoom-fit", "1": "zoom-to", "=": "zoom-in", "shift++": "zoom-in", "+": "zoom-in", "-": "zoom-out",
};
/** Shortcuts that work wherever the keyboard is; the editor handles its own first. */
function onKey(e: KeyboardEvent): void {
  if (e.defaultPrevented || e.altKey || !(e.ctrlKey || e.metaKey)) return;
  const k = e.key.toLowerCase();
  if (document.querySelector("dialog[open]")) {
    if (k === "s" || k === "o") e.preventDefault(); // not the browser's own, which are about the page
    return;
  }
  const el = e.target as HTMLElement;
  const typing = el.isContentEditable || el.matches?.('textarea, input:not([type="range"], [type="checkbox"])');
  const field = el.matches?.('input[type="text"]:not(.num)');
  const keys: Record<string, () => void> = {
    s: () => run(saveSet(false)), "shift+s": () => run(saveSet(true)), o: () => run(openFiles()),
    "shift+c": () => run(copyImage()), "shift+e": () => run(exportShown()),
    "\\": togglePanes, g: toggleOverview, k: quickSearch, p: () => run(printShown()),
    ...(overview.isOpen ? {} : {
      "0": () => viewport.set("fit"), "1": () => viewport.set(1),
    "=": () => viewport.step(1), "shift++": () => viewport.step(1), "+": () => viewport.step(1), "-": () => viewport.step(-1),
    }),
    // not all the text of the page
    ...(typing ? {} : { a: () => { if (overview.isOpen && overview.tab === "cards") overview.selectAll(); } }),
    // a text field in a pane keeps its own undo
    ...(field ? {} : overview.isOpen ? { z: () => (tuner ? undo() : undoToast()), ...(tuner ? { "shift+z": redo, y: redo } : {}) } : { z: undo, "shift+z": redo, y: redo }),
  };
  const pressed = (e.shiftKey ? "shift+" : "") + k, f = keys[pressed];
  if (!f) return;
  e.preventDefault();
  dismissMenu();
  command(KEYS[pressed]!, "key", "key");
  f();
}

// --- start ------------------------------------------------------------------------------------------------

/** The library, with the card of the app's first version (one card in localStorage) moved into it. */
const channel = "BroadcastChannel" in window ? new BroadcastChannel("dcg") : null;
async function openLibrary(): Promise<void> {
  const store = await openStore(appReplaced).catch((e: unknown) => {
    console.error(e);
    keeps = false;
    saveState = "off";
    return memoryStore();
  });
  lib = new Library(store, () => {
    channel?.postMessage("changed");
    cloud.noticed();
  });
  makeCloud();
  await lib.load();
  // the same library in another tab: show what it saved
  channel?.addEventListener("message", (e) => run(e.data === "account" ? cloud.enter().then(() => cloud.sync()) : e.data === "pictures" ? Promise.resolve(picturesCame()) : syncTabs().then(() => cloud.reread())));
  if (!lib.sets.length) {
    const set = await lib.addSet("My cards");
    let doc: EditorDoc | null = null;
    if (!localStorage.getItem(MIGRATED)) {
      try {
        doc = cleanDoc(JSON.parse(localStorage.getItem("dcg.doc") ?? "null"));
        const art = localStorage.getItem("dcg.art");
        if (doc && art) doc.art = { id: await lib.addArt(await (await fetch(art)).blob()) };
      } catch (e) {
        console.error(e);
      }
    }
    await lib.addCard(set.id, doc ?? newDoc());
    localStorage.setItem(MIGRATED, "1");
  }
  void lib.collectTrash().then(() => lib.collectArt()).catch(console.error);
}

let syncing: Promise<void> | null = null, syncAgain = false;
/** Shows what somebody else wrote to the library: another tab, or the cloud. Undo leaves that alone, unless the app itself did it:
 *  then `label` is the undo step in the open card. */
function syncTabs(label?: string): Promise<void> {
  if (detached || !openId) return Promise.resolve();
  syncAgain = true;
  // more has changed since it began: it goes round once more
  return (syncing ??= (async () => {
    try {
      while (syncAgain) {
        syncAgain = false;
        await syncOnce(label);
      }
    } finally {
      syncing = null;
    }
  })());
}

let showing: Promise<unknown> = Promise.resolve();
/** Changes the library by `read`, and shows what is different then in the open card. One after the other. */
function showCloud(read: () => Promise<void>, label?: string): Promise<boolean> {
  const p = showing.then(() => showChange(read, label));
  showing = p.catch(() => {});
  return p;
}

async function syncOnce(label?: string): Promise<void> {
  if (!(await showCloud(() => lib.load(), label))) return;
  await loadVersions();
}

/** False when another card was opened meanwhile. */
async function showChange(read: () => Promise<void>, label?: string): Promise<boolean> {
  const id = openId, card = lib.card(id), before = new Map([...histories.keys(), id].map((x) => [x, lib.card(x)?.doc]));
  await read();
  for (const [x, doc] of before) {
    const now = x === openId ? undefined : lib.card(x)?.doc, h = histories.get(x);
    if (doc && now && h && !label) addOutside(h, changesOf(doc, now));
  }
  if (openId !== id) {
    refresh();
    return false;
  }
  const now = lib.card(openId);
  if (!now) {
    openId = "";
    await openFirst((lib.sets[0] ?? (await lib.addSet("My cards"))).id);
  } else if (card && before.get(id) && JSON.stringify(before.get(id)) !== JSON.stringify(now.doc)) {
    if (label && JSON.stringify(before.get(id)) === JSON.stringify(editor.doc)) editor.replace(label, now.doc);
    else editor.outside(before.get(id)!, now.doc);
  }
  void render(); // the set's colors may have changed
  return true;
}

/** What the checks look for has changed. */
function recheck(): void {
  drawnIssues = new WeakMap();
  refresh();
}

/** For the text editor (src/dev/text/views.ts), which goes through all views and windows. Not in the published app. */
const devViews = () => ({
  openCard, showView, startCheck, quickSearch, chooseReal, saveVersion, versionMenu, renameSet, fileSet, newSet, deleteSet, manageSets, openTrash, chooseSort, moveCardsTo, shareSet, exportAs, printCards, keepSet,
  releaseSet, setCloudPictures, leaveSet, showSides, newColor, tuneColor, makePartner, linkMenu, backMenu, cardMenu, listMenu, importOld, showStart, showHelp, showExportGuide, showPrintGuide, backFromGoogle,
  showAccount: showAccountNow, pickSymbol: () => pickSymbol(editor, menuActions()), partMenu: () => openMenu({ x: 420, y: 160 }, "part", cardPartMenu(editor, menuActions())),
  cloudUser: () => cloud.user,
  /** Opens a set of another user, and gives its id. */
  fetchTheirs: async () => {
    const own = lib.sets.find((s) => cloud.ownerOf(s.id));
    if (own) await openFirst(own.id);
    else await fetchSet(cloud.elsewhere.find((s) => s.via)!.via!);
    return setOf();
  },
});
export type DevViews = ReturnType<typeof devViews>;

async function init(): Promise<void> {
  startCounting("app");
  loadPrefs();
  showPanes();
  const [assets, symbols, missing, overlays, icons] = await Promise.all([loadPlates(), loadSymbols(), loadFonts(), loadOverlays(), loadIcons((key) => {
    const id = ownIconId(key);
    return id ? artFor(id) : undefined;
  }), openLibrary()]);
  res = { compositor: new PlateCompositor(assets), symbols, overlays, icons };
  landRes = { plate: landscapePlates(), symbols, icons };
  formats = loadFormats(symbols, icons);

  editor = new Editor(newDoc(), {
    style: styleOf,
    wrap: $("wrap"),
    pickSymbol: () => pickSymbol(editor, menuActions()),
    canvas,
    overlay: $<HTMLCanvasElement>("overlay"),
    boxes: $("boxes"),
    input: $<HTMLTextAreaElement>("input"),
    caret: $("caret"),
    toolbar: $("toolbar"),
    artHint: $("art-hint"),
    stage,
    onChange: () => void render(),
    onState: refresh,
    onStep,
    typist: (part) => cloud.typist(openId, part), taken: typingHere,
    pickArt,
    pasteArt,
    hasArt: () => !!(devArt ?? editor.doc.art), artAway: () => !devArt && !!awayArt && editor.doc.art?.id === awayArt,
    menu: (at) => openMenu(at, "part", cardPartMenu(editor, menuActions())),
  });
  viewport = new Viewport(stage, canvas, () => !!editor.st, () => {
    startWindow.place(canvas.getBoundingClientRect(), stage.getBoundingClientRect());
    placeGhost();
    editor.draw();
    refresh();
  });
  stage.append(ghost);
  pane = new ControlPane($("inspector"), () => editor.refocus());
  sidebar = new Sidebar($("sidebar"), {
    setMenu,
    newCard: () => run(newCard()),
    keep: () => run(keepSet(setOf())), showCloud: () => run(showTab("cloud")),
    listMenu,
    openCard: (id) => run(editCard(id)),
    setActions: (at) => openMenu(at, "set", setItems(setOf())),
    pick: (id, how) => (overview.tab === "cards" ? overview.pick(id, how) : run(editCard(id))),
    cardMenu: (id, at) => {
      if (overview.isOpen && !overview.selected.has(id)) overview.select([id], id);
      cardMenu(overview.isOpen ? overview.ids : [id], at);
    },
    moveCard: (id, i) => run(reorder([id], i)),
    saveVersion: () => run(saveVersion()),
    restoreVersion: (v) => run(restoreVersion(v)),
    versionMenu,
    goTo: (i) => {
      endTuning();
      editor.goTo(i);
    },
  });

  rules = new RulesPage($("rules"), editor, {
    picture: symbolPicture, pickSymbol: () => pickSymbol(rules, menuActions()), changed: refresh,
    ofSet: () => (detached ? null : { id: setOf(), rules: lib.set(setOf())?.rules ?? "" }),
    setRules: (text) => {
      const setId = setOf(), who = cloud?.rulesTypist(setId);
      if (who) return typingHere(who), false;
      if (text.length > RULES_MOST) return toast("The rules of the set have reached the maximum length."), false;
      run(lib.updateSet(setId, { rules: text || undefined }));
      refresh();
      return true;
    },
  });
  views = new Views($("views"), showView);
  overview = new Overview($("overview"), $("views"), { style: stylePage.el, print: printPage.el, cloud: cloudPage.el }, {
    open: (id) => run(editCard(id)),
    close: () => showView("card"),
    menu: cardMenu, listMenu,
    move: (ids, i) => run(reorder(ids, i)),
    remove: (ids) => run(deleteCards(ids)),
    look: lookOf, peopleOn,
    print: () => run(printCards()),
    draw: drawThumb,
    onSelect: refresh,
    onTab: () => {
      endTuning();
      refresh();
      places?.note();
    },
  });

  splitter($("split-left"), { name: "--left", pane: $("sidebar"), label: "Resize left pane", axis: "x", dir: 1, min: 180, max: () => Math.min(480, innerWidth * 0.35) });
  splitter($("split-right"), { name: "--right", pane: $("inspector"), label: "Resize right pane", axis: "x", dir: -1, min: 264, max: () => Math.min(480, innerWidth * 0.35) });
  const click = (id: string, does: Command, on: () => void) => $(id).addEventListener("click", () => {
    command(does, "button", "button");
    on();
  });
  for (const [id, name, on] of [["undo", "undo", undo], ["redo", "redo", redo], ["find", "search", quickSearch]] as const) {
    $(id).append(icon(name));
    click(id, name, on);
    if (id === "undo" || id === "redo") $(id).addEventListener("pointerdown", (e) => rules.undoing && e.preventDefault()); // the set's rules keep the keyboard, and so their undo
  }
  for (const [p, does] of [["left", "cards-pane"], ["right", "properties-pane"]] as const) {
    $(`pane-${p}`).append(icon(`pane-${p}`));
    click(`pane-${p}`, does, () => panes.toggle(p));
  }
  menuBar([[$("menu-file"), "file", fileMenuNow], [$("menu-edit"), "edit", editMenuNow], [$("menu-view"), "view", viewMenu], [$("menu-insert"), "insert", () => (rules.active ? rulesInsertMenu(rules, menuActions()) : insertMenu(editor, menuActions(), !overview.isOpen))], [$("menu-card"), "card", () => cardItems(shownIds(), true)], [$("menu-set"), "set", () => setItems(setOf())], [$("menu-help"), "help", () => helpMenu(quickSearch, showStart)]]);
  click("menu-preferences", "preferences", () => showPreferences(recheck));
  // beside the card
  stage.addEventListener("contextmenu", (e) => {
    if (e.defaultPrevented) return;
    e.preventDefault();
    editor.clear();
    openMenu({ x: e.clientX, y: e.clientY }, "part", cardPartMenu(editor, menuActions()));
  });
  $("zoom").append(icon("down"));
  $("zoom").addEventListener("click", () => openMenu($("zoom"), "zoom", zoomItems()));
  $("account").addEventListener("click", showAccountNow);
  click("disclosure", "disclosure", showDisclosure);
  click("support", "support", () => run(showSupport(cloud.api)));
  void offerSupport($("support"), makeApi());
  click("copy", "copy-image", () => run(copyImage()));
  click("share", "share-set", () => run(shareSet()));
  click("export", "export", () => run(exportShown()));
  for (const b of document.querySelectorAll("#topbar button")) b.addEventListener("pointerdown", (e) => e.preventDefault());

  artInput.addEventListener("change", () => {
    const f = artInput.files?.[0];
    if (f) run(setArt(f, "file"));
    artInput.value = "";
  });
  document.addEventListener("keydown", onKey);
  document.addEventListener("paste", (e) => {
    if (e.defaultPrevented || !e.clipboardData || (e.target as HTMLElement).matches?.("#input, dialog input")) return;
    if (pasteArt(e.clipboardData)) e.preventDefault();
  });
  // drop an image anywhere to use it as art, or a set or card file to open it
  window.addEventListener("dragover", (e) => {
    if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
  });
  window.addEventListener("drop", (e) => {
    const files = [...(e.dataTransfer?.files ?? [])];
    if (!files.length) return;
    e.preventDefault();
    const sets = files.filter(isSetFile);
    const images = imagesIn(files);
    if (sets.length) run(addSets(sets.map((f) => ({ name: f.name, add: () => addSetFile(f) }))));
    else if (files.some(isCardFile)) run(failing("open-file", addCardFiles(files)));
    else if (images.length) run(overview.isOpen ? cardsFromImages(images, "drop") : setArt(images[0]!, "drop"));
    else toast("Drop an image, set file, or card file");
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) void flush().then(() => cloud.hurry());
  });
  window.addEventListener("focus", catchUp);
  window.addEventListener("focus", refresh); // the user is in this window now, for the others
  // where sets can't be edited live, what others change comes after some seconds
  setInterval(() => {
    if (!document.hidden && !detached && openId && cloud.together(setOf()) && !cloud.isLive(setOf())) void cloud.look();
  }, 4000);
  window.addEventListener("online", () => {
    caughtUp = 0;
    catchUp();
  });
  window.addEventListener("pagehide", () => {
    void flush();
    cloud.here(null, {}, false);
  });

  const last = localStorage.getItem(PREF_OPEN) ?? "";
  if (lib.card(last)) await openCard(last);
  else await openFirst(lib.sets[0]!.id);
  await render();
  $("loading").remove();
  document.body.classList.remove("starting");
  viewport.layout();
  const support = location.hash === "#support"; // the link on the about page
  if (support) run(showSupport(cloud.api));
  else if (!wasStarted()) startWindow.open();
  const google = new URLSearchParams(location.search).get("google");
  const shared = /^#edit=(p[0-9a-f]{32})$/.exec(location.hash)?.[1];
  if (google || shared || support) history.replaceState(null, "", location.pathname);
  places = new Places({
    now: () => (detached || !lib.card(openId) ? null : { view: overview.isOpen ? overview.tab : rulesOpen ? "rules" : "card", card: openId, set: setOf() }),
    go: goTo,
    exists: ({ view, card, set }) => (view === "card" || view === "rules" ? !!lib.card(card) : !!lib.set(set)),
    blocked: () => !!document.querySelector("dialog:modal"),
  });
  places.start();
  window.addEventListener("popstate", (e) => run(places!.follow(e.state)));
  run(cloud.start().then(() => {
    if (google && cloudOn()) backFromGoogle(google);
    if (shared && cloudOn()) run(openShared(shared));
  }));
  if (missing.length) toast(`Missing fonts in fonts/: ${missing.join(", ")}`);
  if (innerWidth < 600) toast("This app is designed for computers. It requires a larger screen, a mouse, and a keyboard.", { label: "OK", on: () => {} });
  if (!keeps) toast("This browser window can't store your cards. Save your set to a file before closing it.");
  else void navigator.storage?.persist?.();

  if (import.meta.env.DEV) {
    const { installDevTools } = await import("./dev/compare");
    await installDevTools({
      editor,
      lib,
      res,
      landRes,
      canvas,
      getArt: () => devArt,
      setArt: (a) => (devArt = a),
      setAfterRender: (f) => (afterRender = f),
      detach: async () => {
        await flush();
        detached = true;
      },
      render,
    });
    Object.assign((window as unknown as { __dcg: object }).__dcg, { views: devViews() });
  }
}

init().catch((e: unknown) => {
  console.error(e);
  $("loading").textContent = `Couldn't start: ${errorText(e)}`;
});
