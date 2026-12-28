// The page of a shared set (share.html): all its cards, and one of them large with its rules. It works on phones, and doesn't
// load the editor. The link is in its address (address.ts). The link of a set that is shared with one
// person asks for their login.

import { lineElement } from "../app/ruleline";
import { h, icon } from "../app/ui";
import { CloudError, makeApi, type About } from "../cloud/api";
import { CUTS, DRAWN, type Cut } from "../render/shapes";
import { autoBold, cutOf, shapeOf, type Node as TextNode } from "../editor/model";
import { ruleLines } from "../editor/rules";
import { openStore } from "../library/db";
import { cardName, Library } from "../library/library";
import { readRules } from "../library/ruletext";
import { relations } from "../library/partners";
import { drawScaled } from "../render/scale";
import { linkIn } from "./address";
import { copyShared } from "./copy";
import { makeArtist, type Artist } from "./draw";
import { count, startCounting } from "../usage/count";
import { readShared, type SharedSet } from "./load";
import { loginForm } from "./login";

const main = document.getElementById("main")!, link = linkIn(location);

function message(text: string, again?: () => void): void {
  const p = h("p", {}, text);
  p.setAttribute("role", "status");
  main.replaceChildren(h("div", { className: "message" }, p, again ? h("button", { onclick: again }, "Try again") : null));
}

const jpeg = (c: HTMLCanvasElement): Promise<Blob> => new Promise((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error("Couldn’t make the image."))), "image/jpeg", 0.92));

function show(shared: SharedSet, artist: Artist): void {
  const cut = (i: number) => cutOf(cards[i]!.doc);
  /** For the styles. */
  const across = (c: Cut) => (c === "mat" ? " wide mat" : c === "landscape" ? " wide" : "");
  // landscapes come after the others, then mats, and the arrows go through the cards as they are on the page
  const cards = [...shared.cards].sort((a, b) => CUTS.indexOf(cutOf(a.doc)) - CUTS.indexOf(cutOf(b.doc)));
  const small = new Map<number, string>(), seen = new Set<number>(), failed = new Set<number>();
  /** What each card is linked with, by its place on the page. */
  const linked = cards.map((c) => relations(c, shared.cards).map(({ what, cards: list }) => ({ what, at: list.map((x) => cards.indexOf(x)) })));
  /** The open card, and its picture once it is drawn. */
  let open = -1, large = "", drawing = false, over = false;

  const fail = (e: unknown): void => {
    console.error(e);
    if (!(e instanceof CloudError) || e.code === "offline" || over) return;
    over = true; // the link has ended
    dialog.close();
    message(e.message);
  };
  /** Draws what is waiting: the open card first, then those in view. */
  const draw = async (): Promise<void> => {
    if (drawing) return;
    drawing = true;
    for (let i: number | undefined; !over; ) {
      const big = open >= 0 && !large;
      const waiting = (list: Iterable<number>) => [...list].filter((x) => !small.has(x) && !failed.has(x)).sort((a, b) => a - b)[0];
      i = big ? open : waiting(open >= 0 ? linked[open]!.flatMap((r) => r.at) : []) ?? waiting(seen);
      if (i === undefined) break;
      try {
        const full = await artist.card(cards[i]!.doc);
        if (big) {
          const url = URL.createObjectURL(await jpeg(full));
          if (open === i) picture.src = large = url;
          else URL.revokeObjectURL(url);
        }
        if (!small.has(i)) {
          const img = tiles[i]!, w = Math.round(Math.max(120, img.clientWidth) * Math.min(2, devicePixelRatio || 1)), c = h("canvas", { width: w, height: Math.round((w * full.height) / full.width) });
          drawScaled(c.getContext("2d")!, full, 0, 0, c.width, c.height);
          small.set(i, URL.createObjectURL(await jpeg(c)));
          c.width = 0;
          img.append(h("img", { src: small.get(i)!, alt: "", draggable: false }));
          thumbs.get(i)?.append(h("img", { src: small.get(i)!, alt: "", draggable: false }));
        }
        full.width = 0; // gives its memory back at once
      } catch (e) {
        failed.add(i);
        if (big) large = "failed";
        fail(e);
      }
    }
    drawing = false;
  };

  const tiles = cards.map((c, i) => h("button", { className: "tile", onclick: () => {
    history.pushState({ card: i }, "");
    openCard(i);
  } }, h("span", {}, cardName(c.doc))));
  // a line leads from a card to the next one it is linked with, and the words below say what they are to each other
  const cells = tiles.map((t, i) => {
    const text = linked[i]!.map(({ what, at }) => `${what}${what.endsWith("with") ? "" : ":"} ${at.map((x) => cardName(cards[x]!.doc)).join(", ")}`).join("; ");
    const next = !!cards[i + 1] && cut(i) === cut(i + 1) && linked[i]!.some((r) => r.at.includes(i + 1));
    return h("div", { className: next ? "cell link-next" : "cell" }, t, text ? h("p", { className: "links muted", title: text }, text) : null);
  });
  const look = new IntersectionObserver((list) => {
    for (const x of list) {
      const i = tiles.indexOf(x.target as HTMLButtonElement);
      if (x.isIntersecting) seen.add(i);
      else {
        seen.delete(i);
        failed.delete(i); // tried again when it comes back
      }
    }
    void draw();
  }, { rootMargin: "400px" });

  // --- one card, large ---
  const picture = h("img", { className: "card" }), rules = h("div", { className: "rules" }), links = h("div", { className: "linked" }), about = h("div", { className: "about" }, rules, links);
  const place = h("output"), side = h("div", { className: "open" }, h("div", { className: "picture" }, picture), about);
  /** The small pictures of the cards linked with the open one. */
  const thumbs = new Map<number, HTMLElement>();
  const showLinks = (i: number): void => {
    thumbs.clear();
    links.hidden = !linked[i]!.length;
    links.replaceChildren(...linked[i]!.map(({ what, at }) => h("section", {}, h("h2", {}, what), h("div", { className: "row" }, ...at.map((x) => {
      const pic = h("span", { className: `thumb${across(cut(x))}` }, small.has(x) ? h("img", { src: small.get(x)!, alt: "", draggable: false }) : null);
      thumbs.set(x, pic);
      failed.delete(x);
      return h("button", { onclick: () => step(x - open) }, pic, h("span", {}, cardName(cards[x]!.doc)));
    })))));
  };
  const button = (name: string, title: string, face: "close" | "down", on: () => void) => {
    const b = h("button", { className: name, title, onclick: on }, icon(face));
    b.setAttribute("aria-label", title);
    return b;
  };
  const step = (by: number) => {
    if (!cards[open + by]) return;
    history.replaceState({ card: open + by }, "");
    openCard(open + by);
  };
  const back = button("back", "Previous card", "down", () => step(-1)), next = button("next", "Next card", "down", () => step(1));
  const dialog = h("dialog", { className: "large" }, h("div", { className: "bar" }, button("close", "Close", "close", () => history.back()), back, place, next), side);
  dialog.addEventListener("cancel", (e) => {
    e.preventDefault();
    history.back();
  });
  dialog.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") step(-1);
    else if (e.key === "ArrowRight") step(1);
  });
  let from: Touch | null = null;
  picture.addEventListener("touchstart", (e) => (from = e.touches.length === 1 ? e.touches[0]! : null), { passive: true });
  picture.addEventListener("touchend", (e) => {
    const to = e.changedTouches[0], start = from;
    from = null;
    // moving around in an enlarged card isn't a swipe
    if (!to || !start || e.touches.length || (visualViewport?.scale ?? 1) > 1.05) return;
    const [dx, dy] = [to.clientX - start.clientX, to.clientY - start.clientY];
    if (Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) step(dx < 0 ? 1 : -1);
  }, { passive: true });

  const drop = () => {
    if (large.startsWith("blob:")) URL.revokeObjectURL(large);
    large = "";
  };
  const openCard = (i: number): void => {
    drop();
    open = i;
    failed.delete(i);
    const { doc } = cards[i]!, nodes = doc.rules ?? [], name = cardName(doc);
    dialog.setAttribute("aria-label", name);
    side.className = `open${across(cut(i))}`;
    [picture.width, picture.height] = DRAWN[shapeOf(doc)];
    picture.alt = name;
    if (small.has(i)) picture.src = small.get(i)!;
    else picture.removeAttribute("src");
    place.textContent = `${i + 1} of ${cards.length}`;
    back.disabled = i === 0;
    next.disabled = i === cards.length - 1;
    rules.hidden = !nodes.length;
    rules.replaceChildren();
    if (nodes.length) void showRules(i);
    showLinks(i);
    about.hidden = rules.hidden && links.hidden;
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    void draw();
  };
  const linesOf = (nodes: TextNode[]): Promise<HTMLElement[]> => {
    const bold = autoBold(nodes);
    return Promise.all(ruleLines(nodes).map(async (l) => lineElement(l.bullet, await Promise.all(l.nodes.map(async (n, k) => ({
      n, b: n.b ?? bold[l.start + k]!, pic: n.t === "s" ? await artist.symbol(n.s, n.v).catch(() => null) : null,
    }))))));
  };
  const showRules = async (i: number): Promise<void> => {
    const lines = await linesOf(cards[i]!.doc.rules!);
    if (open === i) rules.replaceChildren(...lines);
  };
  // the browser's back button closes the card, and forward opens it again
  const follow = () => {
    const i = (history.state as { card?: number } | null)?.card;
    if (over) return;
    if (i !== undefined && cards[i]) return openCard(i);
    const was = open;
    open = -1;
    drop();
    dialog.close();
    if (was >= 0) tiles[was]!.focus();
  };
  window.addEventListener("popstate", follow);

  // the set's own rules, above its cards
  const text = readRules(shared.set.rules), said = h("div", { className: "rules" }), ofSet = text.length ? h("details", { className: "set-rules", open: true }, h("summary", {}, "Rules of the set"), said) : null;
  if (ofSet) void linesOf(text).then((lines) => said.replaceChildren(...lines));

  const n = cards.length, group = (of: Cut) => {
    const list = cells.filter((_, i) => cut(i) === of);
    return list.length ? h("div", { className: `cards${across(of)}` }, ...list) : null;
  };
  main.replaceChildren(h("header", {}, h("h1", {}, shared.set.name), h("p", { className: "muted" }, `${n === 1 ? "1 card" : `${n} cards`} by ${shared.by}`), n ? offers(shared, artist) : null), ...[ofSet].filter((x) => x !== null), ...CUTS.map(group).filter((x) => x !== null), dialog);
  document.title = `${shared.set.name} - Dominion Card Generator`;
  for (const t of tiles) look.observe(t);
  follow(); // after a reload with a card open
}

/** What the owner allows. It makes sense where the editor and a printer are: not on a phone. */
function offers(shared: SharedSet, artist: Artist): HTMLElement | null {
  if (!shared.edit && !shared.copy && !shared.export) return null;
  const said = h("p", { className: "muted" }), button = h("button", { onclick: () => void copy() }, "Copy to my sets");
  said.setAttribute("role", "status");
  const saves: HTMLButtonElement[] = [];
  const save = (how: "export" | "print", label: string) => {
    const b = h("button", { onclick: async () => {
      for (const x of saves) x.disabled = true; // one at a time: each draws all the cards
      said.textContent = "";
      try {
        const { saveShared } = await import("./save");
        await saveShared(shared, artist, how);
      } catch (e) {
        console.error(e);
        said.textContent = e instanceof Error && !(e instanceof TypeError) ? e.message : "That didn’t work. Check your connection and try again.";
      }
      for (const x of saves) x.disabled = false;
    } }, label);
    saves.push(b);
    return b;
  };
  const copy = async () => {
    button.disabled = true;
    said.textContent = "Copying…";
    try {
      const lib = new Library(await openStore());
      const id = await copyShared(shared, lib);
      localStorage.setItem("dcg.open", lib.cardsOf(id)[0]!.id);
      if ("BroadcastChannel" in window) new BroadcastChannel("dcg").postMessage("changed"); // the editor in another tab
      count("share", "copy-set");
      button.hidden = true;
      said.replaceChildren("The set is in this browser now, as your own. ", h("a", { href: "./" }, "Open it in the editor"));
    } catch (e) {
      console.error(e);
      button.disabled = false;
      said.textContent = e instanceof CloudError ? e.message : "The set couldn’t be saved in this browser.";
    }
  };
  // the editor finds the set by the same id (`openShared` in src/main.ts)
  const edit = shared.edit ? h("button", { onclick: () => (location.href = `./#edit=${link}`) }, "Edit this set") : null;
  const what = [shared.edit ? "edit the set" : "", shared.copy ? "copy the set and change it" : "", shared.export ? "export or print the cards" : ""].filter(Boolean).join(", or to ");
  return h("div", { className: "offers" },
    h("div", { className: "computer" }, edit, shared.copy ? button : null, ...(shared.export ? [save("export", "Export…"), save("print", "Print…")] : []), said),
    h("p", { className: "phone muted" }, `Open this link on a computer to ${what}.`));
}

/** For a set that is shared with one person. */
async function logIn(why: string): Promise<void> {
  const api = makeApi(), about = await api.call<About>("GET", "me").catch(() => null);
  main.replaceChildren(loginForm(api, why, about && !about.off && about.google ? () => (location.href = `/api/google/start?share=${link}`) : null, "open this link again", start));
}

async function start(): Promise<void> {
  message("Loading the cards…");
  try {
    const shared = await readShared(link);
    show(shared, await makeArtist(shared));
  } catch (e) {
    if (e instanceof CloudError && e.code === "login") return logIn(e.message);
    console.error(e);
    const final = e instanceof CloudError && e.code !== "offline" && e.code !== "error";
    message(e instanceof CloudError ? e.message : "The cards couldn’t be loaded.", final ? undefined : () => void start());
  }
}
window.addEventListener("hashchange", () => location.reload()); // another link in the same tab
startCounting("share");
void start();
