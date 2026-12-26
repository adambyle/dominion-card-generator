// The Share window: a link to the open set, or pictures of it to paste into a chat or a post. A page can put one picture on the
// clipboard: Chrome refuses several ("Support for multiple ClipboardItems is not implemented"), and drops files added in
// a copy event. So several are copied one after the other, each with its own press.

import { drawScaled } from "../render/scale";
import { galleries, MOST, readTiling, writeTiling, type Gallery } from "./gallery";
import type { More } from "../usage/catalog";
import { count as tell, finish } from "../usage/count";
import { h, iconButton } from "./ui";

const PREF = "dcg.gallery";

/** What the link part needs (server/shares.ts). The set has to be in the cloud. */
export interface LinkSharing {
  /** `out`: nobody is logged in; `here`: the set is only in this browser. */
  where(): "out" | "here" | "cloud";
  /** The set is in the cloud without its pictures. */
  noPictures(): boolean;
  /** Asks for the login, and opens this window again after it. */
  logIn(): void;
  /** Puts the set in the cloud. False when the user decided otherwise. */
  keep(): Promise<boolean>;
  /** Puts its pictures there too. */
  addPictures(): Promise<void>;
  read(): Promise<LinkState>;
  /** Makes the link, once everything is saved. */
  make(): Promise<LinkState>;
  /** Changes what viewers are offered. */
  allow(what: Partial<Allowed>): Promise<LinkState>;
  end(): Promise<void>;
}

/** What the viewers of a link are offered. */
export interface Allowed {
  /** A copy of the set. */
  copy: boolean;
  /** To export and print it. */
  export: boolean;
}

export interface LinkState extends Allowed {
  /** Null when the set has no link. */
  address: string | null;
}

export interface Shared {
  /** Absent where there are no accounts. */
  link?: LinkSharing;
  /** The name of the set. */
  name: string;
  /** For each card, whether it is a landscape. */
  lands: readonly boolean[];
  /** Draws a card at its full size. */
  draw(card: number): Promise<HTMLCanvasElement>;
  encode(c: HTMLCanvasElement): Promise<Blob>;
  /** Puts a picture on the clipboard. Has to be called right in the click. */
  copy(image: Promise<Blob>): Promise<void>;
  /** Opens the Export window instead. */
  more(): void;
}

/** What a picture that is no longer wanted ends with. */
class Stopped extends Error {}

export function showShare(set: Shared): void {
  tell("share", "open");
  const { link } = set;
  let what: "link" | "gallery" | "cards" = link?.where() === "cloud" ? "link" : "gallery", tiling = readTiling(localStorage.getItem(PREF));
  let pages: Gallery[] = [], at = 0, busy = false, open = true;
  /** Goes up when other pictures are wanted. */
  let round = 0;
  const made = new Map<number, Promise<Blob>>();
  const n = set.lands.length, both = set.lands.includes(true) && set.lands.includes(false);
  const count = () => (what === "gallery" ? pages.length : n);

  const gallery = async (g: Gallery, mine: number): Promise<Blob> => {
    const c = h("canvas", { width: g.w, height: g.h }), ctx = c.getContext("2d")!;
    // like the margins of real cards; not clear, which some sites fill with white
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, g.w, g.h);
    ctx.imageSmoothingQuality = "high";
    for (const p of g.places) {
      const card = await set.draw(p.card);
      if (mine !== round || !open) throw new Stopped();
      drawScaled(ctx, card, p.x, p.y, p.w, p.h);
      card.width = 0; // gives its memory back at once
    }
    return set.encode(c);
  };
  const image = (i: number): Promise<Blob> => {
    let p = made.get(i);
    if (!p) {
      p = what === "gallery" ? gallery(pages[i]!, round) : set.draw(i).then(set.encode);
      made.set(i, p);
      p.catch(() => made.get(i) === p && made.delete(i)); // tried again next time
    }
    return p;
  };

  const picture = h("img", { alt: "", draggable: false }), wait = h("p", { className: "wait" }, "Drawing…");
  const place = h("output"), status = h("p", { className: "status" });
  status.setAttribute("role", "status");
  const step = (by: number) => () => {
    if (busy) return;
    at += by;
    say();
    show();
  };
  const back = iconButton("down", "Previous image", step(-1)), next = iconButton("down", "Next image", step(1));
  back.classList.add("back");
  next.classList.add("next");
  const steps = h("div", { className: "steps" }, back, place, next);
  const copy = h("button", { className: "primary", autofocus: true, onclick: () => void copyNow() });

  const say = (text = count() > 1 ? "The clipboard holds one image at a time: copy, paste, then copy the next." : "") => (status.textContent = text);
  const label = () => {
    copy.textContent = busy ? "Copying…" : count() > 1 ? `Copy image ${at + 1} of ${count()}` : "Copy image";
    place.textContent = `${at + 1} of ${count()}`;
    steps.hidden = count() < 2;
    back.disabled = busy || at === 0;
    next.disabled = busy || at === count() - 1;
    options.disabled = busy;
  };
  const clear = () => {
    if (picture.src) URL.revokeObjectURL(picture.src);
    picture.removeAttribute("src");
  };
  /** Shows the picture that is copied next. */
  const show = () => {
    label();
    wait.textContent = "Drawing…";
    wait.hidden = false;
    clear();
    const [i, mine] = [at, round];
    image(i).then((b) => {
      if (!open || i !== at || mine !== round) return;
      clear();
      picture.src = URL.createObjectURL(b);
      picture.alt = what === "gallery" ? `Gallery ${i + 1} of ${count()}` : `Card ${i + 1} of ${count()}`;
      wait.hidden = true;
    }, (e: unknown) => {
      if (e instanceof Stopped || !open || i !== at || mine !== round) return;
      console.error(e);
      wait.textContent = "Couldn’t draw this image.";
    });
  };
  /** Something else is wanted: pictures start at the first. */
  const restart = () => {
    round++;
    for (const x of [view, status]) x.hidden = what === "link";
    if (linkPart) linkPart.box.hidden = what !== "link";
    if (what === "link") {
      steps.hidden = true;
      clear();
      return linkPart!.show();
    }
    copy.disabled = false;
    made.clear();
    at = 0;
    if (what === "gallery") pages = galleries(set.lands, tiling);
    say();
    show();
  };

  async function copyNow(): Promise<void> {
    if (what === "link") return linkPart!.go();
    if (busy) return;
    busy = true;
    label();
    try {
      await set.copy(image(at));
      if (what === "gallery") tell("share", "copy-gallery", `${tiling.rows}x${tiling.columns}` as More<"share">);
      else tell("share", "copy-card");
      finish();
      if (!open) return;
      const last = at === count() - 1;
      say(count() === 1 ? "Copied. Now paste it where you want to share it." : last ? `Copied image ${at + 1}, the last one.` : `Copied image ${at + 1}. Paste it, then copy the next.`);
      busy = false;
      if (last) return label();
      at++;
      show();
    } catch (e) {
      if (!open) return;
      console.error(e);
      busy = false;
      say(e instanceof Error ? e.message : String(e));
      label();
    }
  }

  const number = (key: "rows" | "columns", name: string) => {
    const s = h("select", { onchange: () => {
      tiling = { ...tiling, [key]: s.selectedIndex + 1 };
      localStorage.setItem(PREF, writeTiling(tiling));
      restart();
    } }, ...Array.from({ length: MOST }, (_, i) => new Option(String(i + 1), String(i + 1), false, i + 1 === tiling[key])));
    return h("label", {}, name, s);
  };
  const tiles = h("div", { className: "tiling", hidden: what !== "gallery" }, number("rows", "Rows"), number("columns", "Columns"));
  const kind = (value: typeof what, name: string, text: string) => h("label", {},
    h("input", { type: "radio", name: "share", value, checked: value === what, onchange: () => {
      what = value;
      tiles.hidden = what !== "gallery";
      restart();
    } }),
    h("span", {}, h("strong", {}, name), text));
  const linkPart = link && makeLinkPart(link, copy, () => what === "link", () => d.close());
  const view = h("div", { className: "preview" }, picture, wait);
  const options = h("fieldset", {},
    link ? kind("link", "Link", "Anyone who has it can look at all the cards and their rules, on a phone too, without an account.") : null,
    kind("gallery", `Gallery images${link ? "" : " (recommended)"}`, `The cards side by side, several in each image.${both ? " Landscapes get images of their own." : ""}`), tiles,
    kind("cards", "Card images", "Each card by itself, at full size."));

  const d = h("dialog", { className: "export-dialog share-dialog", data: { keepFocus: "" } },
    h("h2", { id: "share-title" }, `Share ${set.name}`),
    h("div", { className: "formats" }, options),
    view, steps, status, linkPart?.box ?? null,
    h("div", { className: "buttons" }, copy, h("button", { onclick: () => d.close() }, "Close")),
    h("p", { className: "others" }, "Looking for more options? ", h("button", { onclick: () => {
      d.close();
      tell("share", "to-export");
      set.more();
    } }, "Export…")));
  d.setAttribute("aria-labelledby", "share-title");
  d.addEventListener("close", () => {
    open = false;
    clear();
    d.remove();
  });
  restart();
  document.body.append(d);
  d.showModal();
}

/** The part about the link. The window's blue button does the next step: put the set in the cloud, and its pictures, make the link, copy it. */
function makeLinkPart(link: LinkSharing, button: HTMLButtonElement, shown: () => boolean, close: () => void): { box: HTMLElement; show(): void; go(): Promise<void> } {
  /** Undefined until the server has said. */
  let now: LinkState | undefined, busy = false, note = "";
  const field = h("input", { type: "text", readOnly: true, onfocus: () => field.select() });
  field.setAttribute("aria-label", "Link");
  const say = h("p", { className: "status" });
  say.setAttribute("role", "status");
  const end = h("button", { onclick: () => void doing(async () => {
    await link.end();
    tell("share", "end-link");
    now = undefined;
    await read(); // what a new link starts with
    note = "The link doesn’t work any more.";
  }) }, "End link");
  const row = h("div", { className: "address" }, field, end);
  const allowing = (what: keyof Allowed, text: string) => {
    const tick = h("input", { type: "checkbox", onchange: () => void doing(async () => (now = await link.allow({ [what]: tick.checked }))) });
    return { what, tick, row: h("label", { className: "allow" }, tick, text) };
  };
  const allowed = [allowing("copy", "Viewers can copy the set and change their copy"), allowing("export", "Viewers can export and print the cards")];
  const box = h("div", { className: "link" }, row, ...allowed.map((a) => a.row), say);

  const draw = () => {
    if (!shown()) return;
    const where = link.where(), address = now?.address, bare = where === "cloud" && link.noPictures();
    row.hidden = !address;
    field.value = address ?? "";
    for (const a of allowed) {
      a.row.hidden = !address;
      a.tick.disabled = busy;
      if (!busy) a.tick.checked = !!now?.[a.what]; // else it is what the user just chose
    }
    end.disabled = busy;
    button.disabled = busy || (where === "cloud" && !now);
    button.textContent = where === "out" ? "Log in…" : where === "here" ? "Keep the set in the cloud" : address ? "Copy link" : bare ? "Keep its pictures in the cloud" : busy && now ? "Making the link…" : "Make a link";
    say.textContent = note || (where !== "cloud" ? "A set has to be in the cloud to have a link." : bare ? `The pictures of this set aren’t in the cloud${address ? ", so viewers see the cards without art." : ". To share it by link, they have to be."}` : address ? "It always shows the set as it is now, with your username, and works until you end it." : "");
  };
  const doing = async (f: () => Promise<unknown>): Promise<void> => {
    if (busy) return;
    busy = true;
    note = "";
    draw();
    try {
      await f();
    } catch (e) {
      console.error(e);
      note = e instanceof Error ? e.message : String(e);
    }
    busy = false;
    draw();
  };
  const read = async () => {
    if (link.where() === "cloud") now = await link.read();
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(now!.address!);
      note = "Copied.";
      tell("share", "copy-link");
      finish();
    } catch {
      field.focus();
      note = "Press Ctrl+C to copy the link.";
    }
  };
  return {
    box,
    show: () => {
      note = "";
      draw();
      if (!now) void doing(read);
    },
    go: async () => {
      if (link.where() === "out") {
        close();
        return link.logIn();
      }
      await doing(async () => {
        if (link.where() !== "cloud") {
          if (await link.keep()) await read();
        } else if (now?.address) await copy();
        else if (link.noPictures()) await link.addPictures();
        else {
          now = await link.make();
          await copy();
          tell("share", "make-link");
        }
      });
    },
  };
}
