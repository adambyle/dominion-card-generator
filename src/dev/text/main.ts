// The text editor: goes through the views of the app, and a click on any text opens it for rewording. What is saved goes straight into
// the source files (plugin.ts). The app runs untouched in a frame; see docs/dev-tools.md.

import { Matcher, sayAgain, type Match } from "./match";
import { asSource, codes, wordsOf, type Catalog, type Edit, type Entry, type Part } from "./shared";
import { VIEWS, type Stage } from "./views";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const frame = $<HTMLIFrameElement>("frame"), glass = $("glass"), outline = $("outline"), stage = $("stage"), list = $("list");

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string | null)[]): HTMLElementTagNameMap[K] {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.filter((k) => k !== null));
  return e;
}
const pause = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));
function groupBy<T, K>(items: readonly T[], key: (x: T) => K): Map<K, T[]> {
  const out = new Map<K, T[]>();
  for (const x of items) out.set(key(x), [...(out.get(key(x)) ?? []), x]);
  return out;
}
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function ask<T>(what: string, sent?: unknown): Promise<T> {
  const r = await fetch(`/dev/text/${what}`, { method: sent === undefined ? "GET" : "POST", headers: { "x-text-editor": "1" }, ...(sent === undefined ? {} : { body: JSON.stringify(sent) }) });
  const v = (await r.json().catch(() => ({ message: "The dev server doesn't answer. Is `npm run text` still running?" }))) as T & { message?: string };
  if (!r.ok) throw new Error(v.message);
  return v;
}
const note = (text: string): void => void ($("note").textContent = text);

// --- the texts: as they are now, and as the page in the frame was loaded with ---------------------------------

let now: Catalog, then: Entry[] = [], matcher = new Matcher([]), byId = new Map<string, Entry>(), reworded = new Set<string>();
/** What a text of the page in the frame is today. Rewording keeps the number of a text, unless a value with texts in it was left out. */
let today: (e: Entry) => Entry | null = (e) => e;
let counts = new Map<string, number>();

const all = () => now.files.flatMap((f) => f.entries);
function take(c: Catalog): void {
  now = c;
  byId = new Map(all().map((e) => [e.id, e]));
  reworded = new Set(c.changed);
  const size = new Map(c.files.map((f) => [f.file, f.entries.length]));
  today = (e) => (size.get(e.file) === counts.get(e.file) ? (byId.get(e.id) ?? null) : null);
  drawViews();
}
/** The page in the frame is loaded with the texts as they are now. */
function settle(): void {
  then = all();
  matcher = new Matcher(then);
  counts = new Map(now.files.map((f) => [f.file, f.entries.length]));
  changed = false;
}
let changed = false;

const visited = new Set<string>(JSON.parse(localStorage.getItem("texts.visited") ?? "[]") as string[]);
let keeping = 0;
function keep(): void {
  clearTimeout(keeping);
  keeping = window.setTimeout(() => {
    localStorage.setItem("texts.visited", JSON.stringify([...visited]));
  }, 500);
}

// --- what is on the screen ---------------------------------------------------------------------------------------

const ATTRS = ["title", "placeholder", "data-hint", "aria-label", "alt"];
/** Texts of the page that were reworded since it was loaded, as they were matched. */
const replaced = new WeakMap<Node, Map<string, Match[]>>();
/** Files that the page in the frame has loaded, so that the same words elsewhere don't count. */
let loaded: { files: Set<string>; n: number; from: Performance | null } = { files: new Set(), n: -1, from: null };

function here(ms: Match[]): Match[] {
  const { performance, location } = frame.contentWindow!, n = performance.getEntriesByType("resource").length;
  if (n !== loaded.n || performance !== loaded.from) loaded = { n, from: performance, files: new Set([location.pathname.slice(1) || "index.html", ...performance.getEntriesByType("resource").map((r) => new URL(r.name).pathname.slice(1))]) };
  const of = ms.filter(({ entry: { file } }) => (/^(server|functions)\/|^vite/.test(file) ? true : loaded.files.has(file) || (file === "share.html" && location.pathname.startsWith("/share/"))));
  // words of the interface come before the same ones in code, and what the app says before what the server does
  const prose = of.filter((m) => m.entry.prose), best = prose.length ? prose : of, app = best.filter((m) => !m.entry.file.startsWith("server/"));
  return app.length ? app : best;
}

const at = (node: Node, attr = ""): string => (attr ? ((node as Element).getAttribute(attr) ?? "") : (node as Text).data);
function matches(node: Node, attr = ""): Match[] {
  return replaced.get(node)?.get(attr) ?? here(matcher.find(at(node, attr)));
}
/** Puts today's words where the page still has the old ones. */
function refresh(node: Node, attr = ""): void {
  const ms = matches(node, attr);
  if (!ms.length) return;
  if (!changed) return;
  const m = ms.find((x) => {
    const t = today(x.entry);
    return t && t.parts !== x.entry.parts && asSource(t.parts) !== asSource(x.entry.parts);
  });
  if (!m) return;
  const text = sayAgain(m, then, today);
  if (text === null || text === at(node, attr)) return;
  const old = replaced.get(node) ?? new Map<string, Match[]>();
  replaced.set(node, old.set(attr, ms));
  if (attr) (node as Element).setAttribute(attr, text);
  else (node as Text).data = text;
}
function* texts(root: Node): Generator<Text> {
  if (root.nodeType === 3) yield root as Text;
  if (root.nodeType !== 1) return;
  const w = root.ownerDocument!.createTreeWalker(root, 4);
  for (let n = w.nextNode(); n; n = w.nextNode()) if (!/^(SCRIPT|STYLE)$/.test(n.parentElement!.tagName) && n.nodeValue!.trim()) yield n as Text;
}
const withAttrs = `:is(${ATTRS.map((a) => `[${a}]`).join()})`;
function look(root: Node): void {
  for (const t of texts(root)) refresh(t);
  if (root.nodeType !== 1) return;
  // what is folded away has texts too
  for (const d of (root as Element).querySelectorAll<HTMLDetailsElement>("details:not([open])")) d.open = true;
  for (const e of [root as Element, ...(root as Element).querySelectorAll(withAttrs)]) for (const a of ATTRS) if (e.hasAttribute(a)) refresh(e, a);
}
function watch(doc: Document): void {
  look(doc.documentElement);
  const O = (doc.defaultView as unknown as { MutationObserver: typeof MutationObserver }).MutationObserver;
  new O((ms) => {
    for (const m of ms) {
      if (m.type === "characterData" || m.type === "attributes") {
        const attr = m.attributeName ?? "", old = replaced.get(m.target)?.get(attr);
        // the app wrote something else there
        if (old && at(m.target, attr) !== sayAgain(old[0]!, then, today)) replaced.get(m.target)!.delete(attr);
        refresh(m.target, attr);
      } else m.addedNodes.forEach(look);
    }
  }).observe(doc.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}

// --- the views ---------------------------------------------------------------------------------------------------------

let current = -1, opening = 0;

/** Waits for something of the page in the frame. */
async function until<T>(get: () => T | null | undefined | false, what: string, ms = 20_000): Promise<T> {
  for (const end = Date.now() + ms; Date.now() < end; await pause(40)) {
    try {
      const v = get();
      if (v) return v;
    } catch {
      // the page isn't there yet
    }
  }
  throw new Error(`${what} didn't come`);
}
const appOf = () => (frame.contentWindow as unknown as { __dcg?: Stage["app"] & { seed(): Promise<void> } }).__dcg;

async function empty(): Promise<void> {
  frame.src = "about:blank";
  await until(() => frame.contentWindow!.location.href === "about:blank", "An empty page");
}
/** Loads a page in the frame and waits for it. */
async function load(url: string): Promise<void> {
  await empty(); // else an address that differs only behind the # doesn't load
  frame.src = url;
  await until(() => frame.contentWindow!.location.href !== "about:blank" && frame.contentDocument!.readyState === "complete", "The page");
  const win = frame.contentWindow! as Window & typeof globalThis;
  win.performance.setResourceTimingBufferSize(5000); // `here` reads there what was loaded
  // messages at the bottom stay until the next one comes, to give time for reading and rewording them
  const timer = win.setTimeout.bind(win);
  Object.assign(win, { setTimeout: (f: TimerHandler, ms?: number, ...more: unknown[]) => timer(f, typeof f === "function" && (ms ?? 0) >= 3000 && String(f).includes(".remove()") ? 1e8 : ms, ...more) });
}
async function loadApp(): Promise<Stage["app"]> {
  await load("/");
  return until(() => (appOf()?.views && !frame.contentDocument!.body.classList.contains("starting") ? appOf() : null), "The editor");
}

const api = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
  const r = await fetch(`/api/${path}`, { method, ...(method === "GET" ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) }) });
  if (!r.ok) throw new Error(((await r.json()) as { message: string }).message);
  return (await r.json()) as T;
};

/** The example library, and a made-up account when the view needs one. Made once for both, as it takes some seconds. */
let made: "out" | "in" | null = null;
async function prepare(as: "out" | "in"): Promise<void> {
  if (made === as) return;
  note("Making the example cards…");
  made = null;
  const { name, key } = await ask<{ name: string; key: string }>("reset", {});
  await fetch("/api/logout", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  // everything of the app in this browser at this address, which only the text editor uses
  await empty();
  for (const { name: db } of await indexedDB.databases()) await new Promise((ok) => (indexedDB.deleteDatabase(db!).onsuccess = ok));
  for (const k of Object.keys(localStorage)) if (k.startsWith("dcg.")) localStorage.removeItem(k);
  localStorage.setItem("dcg.started", "1");
  let app = await loadApp(), broke: unknown;
  void appOf()!.seed().catch((e: unknown) => (broke = e)); // it ends with a reload
  Object.assign(frame.contentWindow!, { mark: true });
  await until(() => broke || !("mark" in frame.contentWindow!), "The example library", 60_000);
  if (broke) throw broke;
  if (as === "in") {
    await until(() => appOf()?.views, "The editor");
    await api("POST", "login", { name, key, human: "" });
    app = await loadApp();
    await until(() => app.views.cloudUser(), "The account");
    const set = app.lib.sets.find((s) => s.name === "Moonlit Court")!;
    note("Saving the example cards to the server…");
    const asked = until(() => frame.contentDocument!.querySelector<HTMLButtonElement>("dialog button.primary"), "A question", 5000).then((b) => b.click(), () => {});
    await app.views.keepSet(set.id);
    await asked;
    const path = `sets/${encodeURIComponent(set.id)}`;
    await api("POST", `${path}/link`, {});
    await api("POST", `${path}/people`, { who: "Robin", edit: true });
    await api("POST", `${path}/people`, { who: "kim@example.com", edit: false });
    await api("POST", `${path}/agents`, {});
  }
  made = as;
}

function stageNow(): Stage {
  const win = frame.contentWindow!, doc = frame.contentDocument!, app = appOf()!;
  const wait = (selector: string, n = 0) => until(() => doc.querySelectorAll<HTMLElement>(selector)[n], `“${selector}”`, 8000);
  const set = async (name: string) => app.lib.sets.find((s) => s.name === name)!.id;
  const named = (title: string) => app.lib.sets.flatMap((s) => app.lib.cardsOf(s.id)).find((c) => c.doc.title.map((x) => (x.t === "c" ? x.c : "")).join("") === title);
  return {
    win, doc, app, set, pause, api, wait: (s) => wait(s),
    click: async (selector, n) => (await wait(selector, n)).click(),
    type: async (selector, text, n) => {
      const i = (await wait(selector, n)) as HTMLInputElement;
      i.value = text;
      i.dispatchEvent(new (win as Window & typeof globalThis).Event("input", { bubbles: true }));
    },
    right: async (selector, n) => {
      const e = await wait(selector, n), r = e.getBoundingClientRect();
      e.dispatchEvent(new (win as Window & typeof globalThis).MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 10, clientY: r.top + 10 }));
    },
    card: async (title) => {
      const c = named(title);
      if (!c) throw new Error(`There is no example card “${title}”`);
      await app.views.openCard(c.id);
      return c.id;
    },
  };
}

async function show(i: number): Promise<void> {
  const v = VIEWS[i], turn = ++opening;
  if (!v) return;
  current = i;
  closeEditor();
  outline.hidden = list.hidden = true;
  stage.hidden = false;
  location.hash = encodeURIComponent(`${v.group}: ${v.name}`);
  drawViews();
  $("where").textContent = v.name;
  note("");
  stage.classList.add("loading");
  try {
    await prepare(v.as);
    if (turn !== opening) return;
    settle();
    const url = typeof v.page === "function" ? await v.page({ api }) : v.page;
    if (url) await load(url);
    else {
      const app = await loadApp();
      if (v.as === "in") await until(() => app.views.cloudUser(), "The account");
    }
    if (turn !== opening) return;
    watch(frame.contentDocument!);
    if (v.go) await v.go(stageNow());
    if (turn !== opening) return;
    note("");
    visited.add(`${v.group}: ${v.name}`);
    keep();
    drawViews();
  } catch (e) {
    console.error(e);
    if (turn === opening) note(`This view didn't open all the way: ${errorText(e)}`);
  } finally {
    if (turn === opening) stage.classList.remove("loading");
  }
}

const LISTS = ["The app", "Pages", "Emails and server messages", "What agents read", "Words on cards", "Admin page", "Documentation"];
/** The list of texts that is open instead of a view: a group, or what was typed into the search. */
let listed = "";

function drawViews(): void {
  const nav = $("views"), groups = groupBy(VIEWS.map((v, i) => ({ v, i })), ({ v }) => v.group);
  const button = (label: string, done: boolean, on: () => void, is: boolean) => {
    const b = el("button", { type: "button", onclick: on }, el("span", {}, label), el("span", {}, done ? "✓" : ""));
    if (is) b.setAttribute("aria-current", "true");
    return b;
  };
  // only the group that is in use is open
  nav.replaceChildren(...[...groups].map(([g, vs]) => el("details", { open: vs.some(({ i }) => i === current) }, el("summary", {}, g),
    ...vs.map(({ v, i }) => button(v.name, visited.has(`${g}: ${v.name}`), () => void show(i), i === current)))),
  el("h2", {}, "All text, as lists"), ...LISTS.map((g) => button(g, false, () => showList(g), current < 0 && listed === g)));
  nav.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" });
  $<HTMLButtonElement>("back").disabled = current < 1;
  $<HTMLButtonElement>("next").disabled = current >= VIEWS.length - 1;
}

// --- choosing a text on the screen ------------------------------------------------------------------------------------------

interface Block {
  el: Element;
  flow: Text[];
  /** What it says when the mouse rests on it, or while it is empty. */
  tips: { node: Element; attr: string }[];
}
const isInline = (e: Element): boolean => {
  const d = e.ownerDocument.defaultView!.getComputedStyle(e).display;
  return (d === "inline" || d === "contents") && !/^(BUTTON|OPTION|SELECT|LABEL)$/.test(e.tagName);
};
const around = (e: Element): Element => (e.parentElement && isInline(e) ? around(e.parentElement) : e);
/** The paragraph, button or other piece around a point, with its texts. */
function blockAt(x: number, y: number): Block | null {
  const doc = frame.contentDocument;
  let e: Element | null = doc?.elementFromPoint(x, y) ?? null;
  if (!e) return null;
  e = around(e);
  const at = doc!.elementFromPoint(x, y)!, tips = ["title", "placeholder", "data-hint"].flatMap((attr) => {
    const node = at.closest(`[${attr}]`);
    return node && matches(node, attr).length ? [{ node, attr }] : [];
  });
  // a box around other boxes: only what is at the point counts
  for (let n = 0; e && n < 4; n++, e = e.parentElement) {
    const holds = [...texts(e)].filter((t) => around(t.parentElement!) === e);
    if (holds.some((t) => matches(t).length)) return { el: e, flow: holds, tips };
    if (!e.closest("button, select, label") || !e.parentElement?.closest("button, select, label")) break;
  }
  return tips[0] ? { el: tips[0].node, flow: [], tips } : null;
}
const inFrame = (e: MouseEvent): [number, number] => {
  const r = frame.getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top];
};
function frameRect(e: Element): { left: number; top: number; width: number; height: number } {
  const { left, top, width, height } = e.getBoundingClientRect();
  return { left, top, width, height };
}
glass.addEventListener("mousemove", (e) => {
  const b = blockAt(...inFrame(e));
  glass.classList.toggle("on", !!b);
  outline.hidden = !b;
  if (b) {
    const r = frameRect(b.el);
    Object.assign(outline.style, { left: `${r.left - 3}px`, top: `${r.top - 3}px`, width: `${r.width + 6}px`, height: `${r.height + 6}px` });
  }
});
glass.addEventListener("mouseleave", () => (outline.hidden = true));
glass.addEventListener("wheel", (e) => {
  const [x, y] = inFrame(e);
  let t = frame.contentDocument?.elementFromPoint(x, y) ?? null;
  while (t && !(t.scrollHeight > t.clientHeight + 1 && /auto|scroll/.test(t.ownerDocument.defaultView!.getComputedStyle(t).overflowY))) t = t.parentElement;
  (t ?? frame.contentDocument?.scrollingElement)?.scrollBy(0, e.deltaY);
  outline.hidden = true;
}, { passive: true });
glass.addEventListener("click", (e) => {
  if (panel) return void panel.save(); // a click beside the panel is enough
  const b = blockAt(...inFrame(e));
  if (!b) return note(frame.contentDocument?.elementFromPoint(...inFrame(e))?.closest("canvas, [contenteditable]") ? "That is part of the example card." : "");
  note("");
  const r = frameRect(b.el), f = frame.getBoundingClientRect(), node = b.el.ownerDocument.elementFromPoint(...inFrame(e));
  openEditor({ left: r.left + f.left, top: r.top + f.top, bottom: r.top + f.top + r.height },
    b.flow.map((t) => ({ shown: at(t), ms: matches(t), main: t.parentElement === node })), b.tips.map(({ node, attr }) => ({ shown: at(node, attr), ms: matches(node, attr), what: attr === "title" ? "Tooltip" : "While empty" })));
});

// --- rewording ------------------------------------------------------------------------------------------------------------------

interface Piece {
  shown: string;
  ms: Match[];
  /** Where the cursor goes. */
  main?: boolean;
  what?: string;
}
interface Field {
  entry: Entry;
  box: HTMLElement;
  /** Where the same words are written again: they change too. */
  also: Entry[];
}
let panel: { box: HTMLElement; save(): Promise<void> } | null = null;
function closeEditor(): void {
  panel?.box.remove();
  panel = null;
}

/** A text to type in. Values that the code fills in are gray blocks, but words within them can be typed in as well. */
function field(entry: Entry, values: readonly string[], fields: Field[]): HTMLElement {
  const box = el("span", { className: "field", contentEditable: "true", spellcheck: true });
  codes(entry.parts).length && box.classList.add("values");
  let n = 0;
  for (const p of entry.parts) {
    if (typeof p === "string") {
      box.append(p);
      continue;
    }
    const value = values[n] ?? "", chip = el("span", { className: "value", contentEditable: "false" });
    const within = value.trim() ? new Matcher(entriesIn(entry.file, p.at)).find(value)[0] : undefined;
    if (within && !fields.some((f) => f.entry === within.entry)) {
      chip.classList.add("open");
      chip.append(field(within.entry, within.values, fields));
    } else chip.append(value.trim() || short(p.code));
    chip.hidden = values[n] !== undefined && !value.trim(); // nothing there in this case
    chip.dataset.n = String(n++);
    box.append(chip);
  }
  fields.push({ entry, box, also: [] });
  box.addEventListener("paste", (e) => {
    e.preventDefault();
    e.stopPropagation();
    document.execCommand("insertText", false, e.clipboardData!.getData("text/plain").replace(/\s*\n\s*/g, " "));
  });
  box.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    e.stopPropagation();
    if (e.shiftKey && wordsOf(entry.parts).includes("\n")) document.execCommand("insertText", false, "\n");
    else void panel?.save();
  });
  return box;
}
const entriesIn = (file: string, [from, to]: readonly [number, number]) => now.files.find((f) => f.file === file)!.entries.filter((e) => e.start >= from && e.end <= to);
const short = (code: string) => (/^[\w.]+$/.test(code) ? code.split(".").at(-1)! : "…");
function typed(f: Field): (string | number)[] {
  const out: (string | number)[] = [];
  const go = (n: Node) => {
    if (n.nodeType === 3) {
      const s = n.nodeValue!;
      if (typeof out.at(-1) === "string") out[out.length - 1] += s;
      else out.push(s);
    } else if ((n as HTMLElement).dataset?.n !== undefined) out.push(Number((n as HTMLElement).dataset.n));
    else if ((n as HTMLElement).tagName !== "BR") n.childNodes.forEach(go);
  };
  f.box.childNodes.forEach(go);
  const old = wordsOf(f.entry.parts), curly = old.includes("’") || (!old.includes("'") && f.entry.file.startsWith("src/"));
  return out.map((p) => (typeof p === "string" ? (curly ? p.replace(/(\p{L})'(?=\p{L})/gu, "$1’") : p).replace(/\u00a0/g, old.includes("\u00a0") ? "\u00a0" : " ") : p));
}
const numbered = (parts: readonly Part[]): (string | number)[] => {
  let n = 0;
  return parts.map((p) => (typeof p === "string" ? p : n++));
};

/** The same words can be written in several places. The one beside a text of the same button or paragraph is meant; if none is, all are. */
function meant(p: Piece, all: readonly Piece[]): { entry: Entry; values: string[] }[] {
  const es = p.ms.flatMap(({ entry, values }) => {
    const e = today(entry);
    return e ? [{ entry: e, values }] : [];
  });
  if (es.length < 2) return es;
  const sure = all.filter((x) => x !== p && x.ms.length === 1).map((x) => x.ms[0]!.entry), near = es.filter(({ entry }) => sure.some((x) => x.file === entry.file && Math.abs(x.line - entry.line) < 3));
  return near.length ? near : es;
}

function openEditor(near: { left: number; top: number; bottom: number }, flow: Piece[], lines: Piece[]): void {
  closeEditor();
  const fields: Field[] = [], error = el("p", { className: "wrong" }), all = [...flow, ...lines];
  error.setAttribute("role", "alert");
  const make = (p: Piece): HTMLElement => {
    const [first, ...rest] = meant(p, all);
    if (!first || fields.some((f) => f.entry === first.entry)) return el("span", { className: "fixed" }, p.shown);
    const box = field(first.entry, first.values, fields);
    fields.at(-1)!.also = rest.map((m) => m.entry);
    return box;
  };
  const boxes = flow.map((p) => ({ p, b: make(p) }));
  const tips = lines.map((p) => ({ p, b: make(p) })).filter(({ b }) => b.classList.contains("field"));
  if (!fields.length) return;

  const save = async (): Promise<void> => {
    const edits: Edit[] = [];
    for (const f of fields) {
      const parts = typed(f);
      if (JSON.stringify(parts) === JSON.stringify(numbered(f.entry.parts))) continue;
      for (const e of [f.entry, ...f.also]) if (!edits.some((x) => x.id === e.id)) edits.push({ id: e.id, was: asSource(e.parts), parts });
    }
    if (!edits.length) return closeEditor();
    await send("save", { edits }, "Saved");
  };
  const send = async (what: string, sent: unknown, done: string) => {
    try {
      after(await ask<Catalog>(what, sent));
      closeEditor();
      note(done);
    } catch (e) {
      error.textContent = errorText(e);
    }
  };
  const ids = fields.flatMap((f) => [f.entry, ...f.also]).map((e) => e.id).filter((id) => reworded.has(id));
  const box = el("section", { id: "editor" },
    ...(boxes.some(({ b }) => b.classList.contains("field")) ? [el("div", { className: "flow" }, ...boxes.map(({ b }) => b))] : []),
    ...tips.flatMap(({ p, b }) => [el("small", {}, p.what!), el("div", { className: "flow" }, b)]),
    el("div", { className: "end" }, el("button", { type: "button", className: "primary", title: "Enter", onclick: () => void save() }, "Save"), el("button", { type: "button", title: "Esc", onclick: closeEditor }, "Cancel"),
      ids.length ? el("button", { type: "button", onclick: () => void send("restore", { ids }, "The original is back") }, "Restore original") : null, error));
  box.setAttribute("aria-label", "Edit the text");
  document.body.append(box);
  const h = box.offsetHeight, w = box.offsetWidth;
  box.style.left = `${Math.max(12, Math.min(near.left, innerWidth - w - 12))}px`;
  box.style.top = `${near.bottom + 10 + h < innerHeight - 12 ? near.bottom + 10 : near.top - 10 - h > 12 ? near.top - 10 - h : Math.max(12, innerHeight - h - 12)}px`;
  panel = { box, save };
  const main = boxes.find(({ p, b }) => p.main && b.classList.contains("field"))?.b ?? fields.at(-1)!.box;
  main.focus();
  getSelection()?.selectAllChildren(main);
  getSelection()?.collapseToEnd();
}

/** After something was written to the files. */
function after(c: Catalog): void {
  take(c);
  changed = true;
  if (!stage.hidden && frame.contentDocument?.documentElement) look(frame.contentDocument.documentElement);
  if (current < 0) drawList();
}

// --- lists of all text -------------------------------------------------------------------------------------------------------------

const words = (parts: readonly Part[]): (Node | string)[] => parts.map((p) => (typeof p === "string" ? p : el("span", { className: "value" }, short(p.code))));
function openHere(e: MouseEvent, es: Entry[]): void {
  // the list shows the texts of now, not of the page in the frame
  const was = today;
  today = (x) => x;
  openEditor((e.currentTarget as HTMLElement).getBoundingClientRect(), es.map((entry) => ({ shown: "", ms: [{ entry, values: [] }] })), []);
  today = was;
}

function drawList(): void {
  const search = $<HTMLInputElement>("search").value.trim().toLowerCase(), said = new Set<string>();
  let left = 600;
  const parts = now.files.filter((f) => search || f.group === listed).flatMap((f) => {
    // on cards are mostly names; only sentences are for rewording
    const kept = f.entries.filter((e) => e.prose && (f.group !== "Words on cards" || wordsOf(e.parts).trim().split(/\s+/).length > 3));
    // a paragraph is one row; words for other cases, and those within a value, have their own
    const paragraph = (e: Entry) => (kept.some((x) => x !== e && x.block === e.block && x.start <= e.start && (x.root === e.root || x.end >= e.end)) ? -e.start : e.block);
    const rows = [...groupBy(kept, paragraph).values()].filter((es) => {
      const all = es.map((e) => wordsOf(e.parts)).join("");
      if ((search && !all.toLowerCase().includes(search)) || said.has(f.file + all) || (search && left-- < 1)) return false;
      return said.add(f.file + all);
    });
    return rows.length ? [el("h3", {}, f.file.replace(/^.*\//, "").replace(/\.\w+$/, "")), ...rows.map((es) => el("button", { type: "button", className: `words${es[0]!.what === "Heading" ? " heading" : ""}`, onclick: (e) => openHere(e, es) }, ...es.flatMap((e) => words(e.parts))))] : [];
  });
  list.replaceChildren(...(parts.length ? parts : [el("p", {}, "No text has these words.")]));
}
function showList(group: string): void {
  opening++;
  current = -1;
  listed = group;
  closeEditor();
  stage.hidden = true;
  list.hidden = false;
  list.scrollTop = 0;
  if (group) $<HTMLInputElement>("search").value = "";
  location.hash = `list-${encodeURIComponent(group)}`;
  $("where").textContent = group || "Search";
  note("");
  drawViews();
  drawList();
}

// --- starting ------------------------------------------------------------------------------------------------------------------------

$("back").addEventListener("click", () => void show(current - 1));
$("next").addEventListener("click", () => void show(Math.max(0, current + 1)));
$("search").addEventListener("input", () => showList(""));
// menus and what is selected in the app stay as they are
glass.addEventListener("mousedown", (x) => x.preventDefault());
list.addEventListener("click", (e) => {
  if (panel && e.target === list) void panel.save();
});
window.addEventListener("keydown", (e) => {
  if (panel && e.key === "Escape") closeEditor();
  else if (e.altKey && (e.key === "PageDown" || e.key === "PageUp")) void show(Math.max(0, current + (e.key === "PageDown" ? 1 : -1)));
  else return;
  e.preventDefault();
});
window.addEventListener("unhandledrejection", (e) => note(errorText(e.reason)));

Object.assign(window, { __texts: { views: VIEWS, show, note: () => $("note").textContent } }); // for trying all views from the console
take(await ask<Catalog>("catalog"));
settle();
const wanted = decodeURIComponent(location.hash.slice(1)), first = VIEWS.findIndex((v) => `${v.group}: ${v.name}` === wanted);
if (wanted.startsWith("list-") && LISTS.includes(wanted.slice(5))) showList(wanted.slice(5));
else void show(Math.max(0, first));
