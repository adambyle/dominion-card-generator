// The text editor: goes through the views of the app, and a click on any text opens it for rewording. What is saved goes straight into
// the source files (plugin.ts). The app runs untouched in a frame; see docs/dev-tools.md.

import { Matcher, sayAgain, type Match } from "./match";
import { asSource, wordsOf, type Catalog, type Change, type Edit, type Entry, type Part } from "./shared";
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

let now: Catalog, then: Entry[] = [], matcher = new Matcher([]), byId = new Map<string, Entry>(), changes = new Map<string, Change>();
/** What a text of the page in the frame is today. Rewording keeps the number of a text, unless a value with texts in it was left out. */
let today: (e: Entry) => Entry | null = (e) => e;
let counts = new Map<string, number>();

const all = () => now.files.flatMap((f) => f.entries);
function take(c: Catalog): void {
  now = c;
  byId = new Map(all().map((e) => [e.id, e]));
  changes = new Map(c.changes.map((x) => [x.id, x]));
  const size = new Map(c.files.map((f) => [f.file, f.entries.length]));
  today = (e) => (size.get(e.file) === counts.get(e.file) ? (byId.get(e.id) ?? null) : null);
  $("commit").textContent = c.open.length ? "Commit changes" : "Nothing to commit";
  $<HTMLButtonElement>("commit").disabled = !c.open.length;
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

/** Texts that some view has shown, over all visits. */
const seen = new Set<string>(JSON.parse(localStorage.getItem("texts.seen") ?? "[]") as string[]);
const visited = new Set<string>(JSON.parse(localStorage.getItem("texts.visited") ?? "[]") as string[]);
// a text is remembered by its words, as its number changes with the file
const seenKey = (e: Entry) => `${e.file}:${wordsOf(e.parts)}`;
const isSeen = (e: Entry) => seen.has(seenKey(e));
let keeping = 0;
function keep(): void {
  clearTimeout(keeping);
  keeping = window.setTimeout(() => {
    localStorage.setItem("texts.seen", JSON.stringify([...seen]));
    localStorage.setItem("texts.visited", JSON.stringify([...visited]));
  }, 500);
}

// --- what is on the screen ---------------------------------------------------------------------------------------

const ATTRS: Record<string, string> = { title: "Tooltip", placeholder: "Placeholder", "aria-label": "Name for screen readers", alt: "Picture description", "data-hint": "Placeholder", content: "For search engines and previews of links" };
/** Texts of the page that were reworded since it was loaded, as they were matched. */
const reworded = new WeakMap<Node, Map<string, Match[]>>();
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
  return reworded.get(node)?.get(attr) ?? here(matcher.find(at(node, attr)));
}
/** Puts today's words where the page still has the old ones. */
function refresh(node: Node, attr = ""): void {
  const ms = matches(node, attr);
  if (!ms.length) return;
  for (const m of ms) seen.add(seenKey(today(m.entry) ?? m.entry));
  if (!changed) return;
  const m = ms.find((x) => {
    const t = today(x.entry);
    return t && t.parts !== x.entry.parts && asSource(t.parts) !== asSource(x.entry.parts);
  });
  if (!m) return;
  const text = sayAgain(m, then, today);
  if (text === null || text === at(node, attr)) return;
  const old = reworded.get(node) ?? new Map<string, Match[]>();
  reworded.set(node, old.set(attr, ms));
  if (attr) (node as Element).setAttribute(attr, text);
  else (node as Text).data = text;
}
function* texts(root: Node): Generator<Text> {
  if (root.nodeType === 3) yield root as Text;
  if (root.nodeType !== 1) return;
  const w = root.ownerDocument!.createTreeWalker(root, 4);
  for (let n = w.nextNode(); n; n = w.nextNode()) if (!/^(SCRIPT|STYLE)$/.test(n.parentElement!.tagName) && n.nodeValue!.trim()) yield n as Text;
}
const withAttrs = `:is(${Object.keys(ATTRS).map((a) => `[${a}]`).join()})`;
function look(root: Node): void {
  for (const t of texts(root)) refresh(t);
  if (root.nodeType !== 1) return;
  // what is folded away has texts too
  for (const d of (root as Element).querySelectorAll<HTMLDetailsElement>("details:not([open])")) d.open = true;
  for (const e of [root as Element, ...(root as Element).querySelectorAll(withAttrs)]) for (const a of Object.keys(ATTRS)) if (e.hasAttribute(a)) refresh(e, a);
}
function watch(doc: Document): void {
  look(doc.documentElement);
  const O = (doc.defaultView as unknown as { MutationObserver: typeof MutationObserver }).MutationObserver;
  new O((ms) => {
    for (const m of ms) {
      if (m.type === "characterData" || m.type === "attributes") {
        const attr = m.attributeName ?? "", old = reworded.get(m.target)?.get(attr);
        // the app wrote something else there
        if (old && at(m.target, attr) !== sayAgain(old[0]!, then, today)) reworded.get(m.target)!.delete(attr);
        refresh(m.target, attr);
      } else m.addedNodes.forEach(look);
    }
    keep();
  }).observe(doc.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: Object.keys(ATTRS) });
  keep();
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

function drawViews(): void {
  const nav = $("views"), top = nav.scrollTop, groups = groupBy(VIEWS.map((v, i) => ({ v, i })), ({ v }) => v.group);
  const button = (label: string, mark: string, on: () => void, is: boolean) => {
    const b = el("button", { type: "button", onclick: on }, el("span", {}, label), el("span", {}, mark));
    if (is) b.setAttribute("aria-current", "true");
    return b;
  };
  nav.replaceChildren(button("All text", "", showList, current === -1), button("Changes", String(changes.size), showChanges, current === -2),
    ...[...groups].flatMap(([g, vs]) => [el("h2", {}, g), ...vs.map(({ v, i }) => button(v.name, visited.has(`${g}: ${v.name}`) ? "✓" : "", () => void show(i), i === current))]));
  nav.scrollTop = top;
  $<HTMLButtonElement>("back").disabled = current < 1;
  $<HTMLButtonElement>("next").disabled = current >= VIEWS.length - 1;
}

// --- choosing a text on the screen ------------------------------------------------------------------------------------------

function setEditing(on: boolean): void {
  $("edit").setAttribute("aria-pressed", String(on));
  $("use").setAttribute("aria-pressed", String(!on));
  stage.classList.toggle("using", !on);
  if (!on) closeEditor();
}

interface Spot {
  node: Node;
  attr: string;
}
interface Block {
  el: Element;
  flow: Text[];
  attrs: Spot[];
}
const isInline = (e: Element): boolean => {
  const d = e.ownerDocument.defaultView!.getComputedStyle(e).display;
  return (d === "inline" || d === "contents") && !/^(BUTTON|OPTION|SELECT|LABEL)$/.test(e.tagName);
};
/** The paragraph, button or other piece around a point, with its texts. */
function blockAt(x: number, y: number): Block | null {
  const doc = frame.contentDocument;
  let e: Element | null = doc?.elementFromPoint(x, y) ?? null;
  if (!e) return null;
  while (e.parentElement && isInline(e)) e = e.parentElement;
  // a box around other boxes: only what is at the point counts
  for (let n = 0; e && n < 4; n++, e = e.parentElement) {
    const own = [...e.childNodes].some((c) => c.nodeType === 3 && c.nodeValue!.trim()), flow = [...texts(e)];
    const holds = own || flow.length < 6 ? flow : [];
    const attrs = [e, ...e.querySelectorAll(withAttrs)].slice(0, 12).flatMap((node) => Object.keys(ATTRS).filter((a) => node.getAttribute(a)?.trim()).map((attr) => ({ node, attr })));
    if (!holds.some((t) => matches(t).length) && !attrs.some((s) => matches(s.node, s.attr).length)) {
      if (e.closest("button, select, label") && e.parentElement?.closest("button, select, label")) continue;
      return null;
    }
    return { el: e, flow: holds, attrs };
  }
  return null;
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
  const b = blockAt(...inFrame(e));
  if (!b) {
    closeEditor();
    return note(frame.contentDocument?.elementFromPoint(...inFrame(e))?.closest("canvas, [contenteditable]") ? "That is part of the example card, not a text of the app." : "There is no text of the app there.");
  }
  note("");
  const r = frameRect(b.el), f = frame.getBoundingClientRect(), node = b.el.ownerDocument.elementFromPoint(...inFrame(e));
  openEditor({
    title: "Text", near: { left: r.left + f.left, top: r.top + f.top, bottom: r.top + f.top + r.height },
    flow: b.flow.map((t) => ({ shown: at(t), ms: matches(t), main: t.parentElement === node })),
    lines: b.attrs.map(({ node, attr }) => ({ what: ATTRS[attr]!, shown: at(node, attr), ms: matches(node, attr) })).filter((l) => l.ms.length),
  });
});

// --- rewording ------------------------------------------------------------------------------------------------------------------

interface Piece {
  shown: string;
  ms: Match[];
  main?: boolean;
}
interface Asked {
  title: string;
  near: { left: number; top: number; bottom: number };
  flow: Piece[];
  lines: (Piece & { what: string })[];
}
interface Field {
  entry: Entry;
  box: HTMLElement;
  /** The same words in other places, which can go along. */
  also: { entry: Entry; tick: HTMLInputElement }[];
}
let panel: { box: HTMLElement; save(): Promise<void> } | null = null;
function closeEditor(): void {
  panel?.box.remove();
  panel = null;
}

/** A text to type in, with the values that the code fills in as gray blocks. */
function field(entry: Entry, values: readonly string[]): HTMLElement {
  const box = el("span", { className: "field", contentEditable: "true", spellcheck: true });
  let n = 0;
  for (const p of entry.parts) {
    if (typeof p === "string") {
      box.append(p);
      continue;
    }
    const chip = el("span", { className: "value", contentEditable: "false", title: `Filled in by the code: ${p.code}` }, values[n]?.trim() || short(p.code));
    chip.dataset.n = String(n++);
    box.append(chip);
  }
  box.addEventListener("paste", (e) => {
    e.preventDefault();
    document.execCommand("insertText", false, e.clipboardData!.getData("text/plain").replace(/\s*\n\s*/g, wordsOf(entry.parts).includes("\n") ? "\n" : " "));
  });
  box.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    if (wordsOf(entry.parts).includes("\n")) document.execCommand("insertText", false, "\n");
  });
  return box;
}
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

/** Texts written for other cases of the same thing, and those within the values. */
function cases(shown: readonly Entry[]): Entry[] {
  const out = new Set<Entry>();
  for (const e of shown) {
    const same = now.files.find((f) => f.file === e.file)!.entries;
    for (const x of same) if (!shown.includes(x) && (x.root === e.root || (x.start > e.start && x.end < e.end)) && (x.prose || x.start > e.start)) out.add(x);
  }
  return [...out];
}

function openEditor(a: Asked): void {
  closeEditor();
  const fields: Field[] = [], error = el("p", { className: "wrong" });
  error.setAttribute("role", "alert");
  const make = (p: Piece): HTMLElement => {
    const e = p.ms.map((m) => ({ now: today(m.entry), values: m.values })).filter((m) => m.now) as { now: Entry; values: string[] }[], first = e[0];
    if (!first) return el("span", { className: "fixed", title: "Not a text of the app" }, p.shown);
    const old = fields.find((f) => f.entry === first.now);
    if (old) return el("span", { className: "fixed" }, p.shown);
    const box = field(first.now, first.values);
    fields.push({ entry: first.now, box, also: e.slice(1).map((m) => ({ entry: m.now, tick: el("input", { type: "checkbox", checked: true }) })) });
    return box;
  };
  const flow = a.flow.length ? el("div", { className: "flow" }) : null, boxes = new Map<Piece, HTMLElement>();
  for (const p of a.flow) {
    const b = make(p);
    boxes.set(p, b);
    flow!.append(b);
  }
  const line = (what: string, b: HTMLElement) => el("div", { className: "line" }, el("small", {}, what), b);
  const lines = a.lines.map((l) => ({ l, before: fields.length, b: make(l) })).filter(({ b }) => b.classList.contains("field")).map(({ l, b }) => line(l.what, b));
  const other = cases(fields.map((f) => f.entry)).slice(0, 40).map((entry) => {
    const box = field(entry, []);
    fields.push({ entry, box, also: [] });
    return line("", box);
  });
  if (!fields.length) return note("That text can't be found in the files any more. Reload the view.");
  const also = fields.flatMap((f) => f.also.map(({ entry, tick }) => el("label", { className: "also" }, tick, `“${wordsOf(entry.parts).replaceAll("\0", "…").slice(0, 60)}” in ${entry.file}:${entry.line}`)));

  const save = async (): Promise<void> => {
    const edits: Edit[] = [];
    for (const f of fields) {
      const parts = typed(f);
      if (JSON.stringify(parts) === JSON.stringify(numbered(f.entry.parts))) continue;
      for (const e of [f.entry, ...f.also.filter((x) => x.tick.checked).map((x) => x.entry)]) if (!edits.some((x) => x.id === e.id)) edits.push({ id: e.id, was: asSource(e.parts), parts });
    }
    if (!edits.length) return closeEditor();
    try {
      const c = await ask<Catalog>("save", { edits });
      const files = [...new Set(edits.map((e) => e.id.split("#")[0]))];
      after(c);
      closeEditor();
      note(`Saved in ${files.join(", ")}`);
    } catch (e) {
      error.textContent = errorText(e);
    }
  };
  const first = fields[0]!.entry, box = el("section", { id: "editor" },
    el("h2", {}, `${first.file}:${first.line}`), flow, ...lines,
    ...(other.length ? [el("h3", {}, "In other cases it says"), ...other] : []),
    ...(also.length ? [el("h3", {}, "The same words are also here. Change them too?"), ...also] : []),
    el("div", { className: "end" }, el("button", { type: "button", className: "primary", title: "Ctrl+Enter", onclick: () => void save() }, "Save"), el("button", { type: "button", title: "Esc", onclick: closeEditor }, "Cancel"), error));
  box.setAttribute("aria-label", "Edit the text");
  document.body.append(box);
  const h = box.offsetHeight, w = box.offsetWidth;
  box.style.left = `${Math.max(12, Math.min(a.near.left, innerWidth - w - 12))}px`;
  box.style.top = `${a.near.bottom + 10 + h < innerHeight - 12 ? a.near.bottom + 10 : a.near.top - 10 - h > 12 ? a.near.top - 10 - h : Math.max(12, innerHeight - h - 12)}px`;
  panel = { box, save };
  const main = [...boxes].find(([p, b]) => p.main && b.classList.contains("field"))?.[1] ?? fields[0]!.box;
  main.focus();
  getSelection()?.selectAllChildren(main);
  getSelection()?.collapseToEnd();
}

/** After something was written to the files. */
function after(c: Catalog): void {
  take(c);
  changed = true;
  if (!stage.hidden && frame.contentDocument?.documentElement) look(frame.contentDocument.documentElement);
  if (current === -1) drawList();
  if (current === -2) drawChanges();
}

// --- all text, and what was changed ----------------------------------------------------------------------------------------------

const filter = { text: "", unseen: false, code: false };
/** Opens a page of the text editor itself instead of a view. */
function own(which: -1 | -2, title: string): void {
  opening++;
  current = which;
  closeEditor();
  stage.hidden = true;
  list.hidden = false;
  list.scrollTop = 0;
  location.hash = which === -1 ? "all" : "changes";
  $("where").textContent = title;
  note("");
  drawViews();
}
const words = (parts: readonly Part[]): (Node | string)[] => parts.map((p) => (typeof p === "string" ? p : el("span", { className: "value", title: p.code }, short(p.code))));
const openHere = (e: MouseEvent, es: Entry[]) => {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
  // the list shows the texts of now, not of the page in the frame
  const was = today;
  today = (x) => x;
  openEditor({ title: "Text", near: r, flow: es.map((entry) => ({ shown: "", ms: [{ entry, values: [] }] })), lines: [] });
  today = was;
};

function drawList(): void {
  const query = filter.text.toLowerCase(), groups = groupBy(now.files, (f) => f.group);
  const order = ["Pages", "The app", "Answers of the server, and emails", "Admin page", "Read by agents", "Words of the game, and words the code looks for"];
  let shown = 0;
  const parts = order.flatMap((g) => {
    const files = (groups.get(g) ?? []).flatMap((f) => {
      // words within the values of a text are edited with it
      const within = (e: Entry) => f.entries.some((x) => x !== e && x.prose && x.start < e.start && x.end > e.end);
      const kept = f.entries.filter((e) => (filter.code || e.prose || isSeen(e)) && !within(e));
      const rows = [...groupBy(kept, (e) => e.block).values()].filter((es) => {
        if (filter.unseen && es.some(isSeen)) return false;
        return !query || es.some((e) => asSource(e.parts).toLowerCase().includes(query)) || es.map((e) => wordsOf(e.parts)).join("").toLowerCase().includes(query);
      });
      shown += rows.length;
      return rows.length ? [el("h3", {}, f.file), ...rows.map((es) => el("div", { className: "row" }, el("small", {}, es[0]!.what), el("button", { type: "button", className: "words", onclick: (e) => openHere(e, es) }, ...es.flatMap((e) => words(e.parts))), el("small", {}, String(es[0]!.line))))] : [];
    });
    return files.length ? [el("h2", {}, g), ...files] : [];
  });
  list.querySelector(".rows")!.replaceChildren(...(shown ? parts : [el("p", {}, "No text fits that.")]));
  list.querySelector("output")!.textContent = `${shown} texts`;
}
function showList(): void {
  own(-1, "All text");
  const tick = (key: "unseen" | "code", label: string) => el("label", {}, el("input", { type: "checkbox", checked: filter[key], onchange: (e) => {
    filter[key] = (e.target as HTMLInputElement).checked;
    drawList();
  } }), label);
  const search = el("input", { type: "search", placeholder: "Find a text", value: filter.text, oninput: () => {
    filter.text = search.value;
    drawList();
  } });
  search.setAttribute("aria-label", "Find a text");
  list.replaceChildren(el("div", { className: "find" }, search, tick("unseen", "Only texts that no view has shown yet"), tick("code", "Also what looks like code"), el("output")), el("div", { className: "rows" }));
  drawList();
}

function drawChanges(): void {
  const rows = [...changes.values()].flatMap((c) => {
    const e = byId.get(c.id);
    if (!e) return [];
    return [el("div", { className: "row" }, el("small", {}, `${e.file}:${e.line}`),
      el("div", {}, el("del", {}, ...words(c.before)), el("br"), el("button", { type: "button", className: "words", onclick: (x) => openHere(x, [e]) }, ...words(e.parts))),
      el("button", { type: "button", onclick: () => void ask<Catalog>("undo", { id: c.id }).then(after, (x: unknown) => note(errorText(x))) }, "Undo"),
      c.mentions.length ? el("p", { className: "warn" }, `The old words are still in ${c.mentions.join(", ")}`) : null)];
  });
  list.replaceChildren(el("p", {}, rows.length ? `${rows.length === 1 ? "1 text differs" : `${rows.length} texts differ`} from where ${now.branch} left master. ${now.open.length ? "Not all of it is committed." : "All of it is committed."}` : "Nothing is changed yet."), ...rows);
}
function showChanges(): void {
  own(-2, "Changes");
  drawChanges();
}

// --- starting ------------------------------------------------------------------------------------------------------------------------

$("back").addEventListener("click", () => void show(current - 1));
$("next").addEventListener("click", () => void show(Math.max(0, current + 1)));
$("again").addEventListener("click", () => void show(current));
$("edit").addEventListener("click", () => setEditing(true));
$("use").addEventListener("click", () => setEditing(false));
// menus and what is selected in the app stay as they are
for (const e of [glass, ...document.querySelectorAll(".switch button")]) e.addEventListener("mousedown", (x) => x.preventDefault());
$("commit").addEventListener("click", () => {
  note("Committing…");
  void ask<Catalog>("commit", {}).then((c) => {
    after(c);
    note(`Committed to ${c.branch}`);
  }, (e: unknown) => note(errorText(e)));
});
window.addEventListener("keydown", (e) => {
  if (panel && e.key === "Escape") closeEditor();
  else if (panel && e.key === "Enter" && (e.ctrlKey || e.metaKey)) void panel.save();
  else if (e.altKey && (e.key === "PageDown" || e.key === "PageUp")) void show(Math.max(0, current + (e.key === "PageDown" ? 1 : -1)));
  else return;
  e.preventDefault();
});
window.addEventListener("unhandledrejection", (e) => note(errorText(e.reason)));

Object.assign(window, { __texts: { views: VIEWS, show, seen: () => all().filter((e) => e.prose && isSeen(e)).length, unseen: () => all().filter((e) => e.prose && !isSeen(e)), note: () => $("note").textContent } });
setEditing(true);
take(await ask<Catalog>("catalog"));
settle();
const wanted = decodeURIComponent(location.hash.slice(1)), first = VIEWS.findIndex((v) => `${v.group}: ${v.name}` === wanted);
if (wanted === "all") showList();
else if (wanted === "changes") showChanges();
else void show(Math.max(0, first));
