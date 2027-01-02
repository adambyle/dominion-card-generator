// The Share window: a link to the open set, or pictures of it to paste into a chat or a post. A page can put one picture on the
// clipboard: Chrome refuses several ("Support for multiple ClipboardItems is not implemented"), and drops files added in
// a copy event. So several are copied one after the other, each with its own press.

import type { Cut } from "../render/shapes";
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
  /** Shares the set with a user, by name or email address, once everything is saved: to look at, or to edit. */
  add(who: string, edit: boolean): Promise<LinkState>;
  /** Says whether a person may edit it. */
  letEdit(person: string, edit: boolean): Promise<LinkState>;
  remove(person: string): Promise<LinkState>;
  /** Changes what viewers are offered. */
  allow(what: Partial<Allowed>): Promise<LinkState>;
  end(): Promise<void>;
  agents(): Promise<AgentState>;
  /** Gives the set to the user's agents, once everything is saved, or takes it back. */
  giveAgents(on: boolean): Promise<AgentState>;
}

export interface AgentState {
  /** The user's agents have the set. */
  given: boolean;
  /** What an agent has to be told to connect. */
  address: string;
  /** The names of those that are connected. */
  agents: string[];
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
  /** The people it is shared with, each with a link that works for them alone. */
  people: { id: string; who: string; edit: boolean; address: string }[];
}

export interface Shared {
  /** Absent where there are no accounts. */
  link?: LinkSharing;
  /** The name of the set. */
  name: string;
  /** What each card is cut to. */
  cuts: readonly Cut[];
  /** Draws a card at its full size. */
  draw(card: number): Promise<HTMLCanvasElement>;
  encode(c: HTMLCanvasElement): Promise<Blob>;
  /** Puts a picture on the clipboard. Has to be called right in the click. */
  copy(image: Promise<Blob>): Promise<void>;
  /** Opens the Export window instead. */
  more(): void;
}

/** The ways that need the set to be in the cloud. */
type Online = "link" | "people" | "agents";

/** What a picture that is no longer wanted ends with. */
class Stopped extends Error {}
const isOnline = (what: string): what is Online => what === "link" || what === "people" || what === "agents";

export function showShare(set: Shared): void {
  tell("share", "open");
  const { link } = set;
  let what: Online | "gallery" | "cards" = link?.where() === "cloud" ? "link" : "gallery", tiling = readTiling(localStorage.getItem(PREF));
  let pages: Gallery[] = [], at = 0, busy = false, open = true;
  /** Goes up when other pictures are wanted. */
  let round = 0;
  const made = new Map<number, Promise<Blob>>();
  const n = set.cuts.length, both = new Set(set.cuts).size > 1;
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

  const say = (text = count() > 1 ? "The clipboard holds one image at a time. Paste each image before copying the next." : "") => (status.textContent = text);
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
    const online = isOnline(what);
    for (const x of [view, status]) x.hidden = online;
    if (linkPart) linkPart.box.hidden = !online;
    if (online) {
      steps.hidden = true;
      clear();
      return linkPart!.show();
    }
    copy.disabled = false;
    made.clear();
    at = 0;
    if (what === "gallery") pages = galleries(set.cuts, tiling);
    say();
    show();
  };

  async function copyNow(): Promise<void> {
    if (isOnline(what)) return linkPart!.go();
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
      say(count() === 1 ? "Image copied" : last ? `Image ${at + 1} copied (last image)` : `Image ${at + 1} copied. Paste it before copying the next.`);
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
  const linkPart = link && makeLinkPart(link, copy, () => (isOnline(what) ? what : null), () => d.close());
  const view = h("div", { className: "preview" }, picture, wait);
  const options = h("fieldset", {},
    link ? kind("link", "Link", "Anyone with the link can view all cards and rules on any device, without an account.") : null,
    link ? kind("people", "People", "Only people you add by username or email address. They can view or edit the set. Requires an account.") : null,
    link ? kind("agents", "Your agents", "Connected AI agents such as Claude. They can read and edit cards, add pictures, and create a link. Sets that agents create are shared with them. A version of each card is saved before it is changed.") : null,
    kind("gallery", `Gallery images${link ? "" : " (recommended)"}`, `Several cards per image.${both ? " Landscapes are in separate images." : ""}`), tiles,
    kind("cards", "Card images", "One full-size image per card."));

  const d = h("dialog", { className: "export-dialog share-dialog", data: { keepFocus: "" } },
    h("h2", { id: "share-title" }, `Share ${set.name}`),
    h("div", { className: "formats" }, options),
    view, steps, status, linkPart?.box ?? null,
    h("div", { className: "buttons" }, copy, h("button", { onclick: () => d.close() }, "Close")),
    h("p", { className: "others" }, "More options: ", h("button", { onclick: () => {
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

/** The parts about the link and about people. The window's blue button does the next step: put the set in the cloud, and its pictures, make the link and copy it, or add a person. */
function makeLinkPart(link: LinkSharing, button: HTMLButtonElement, shown: () => Online | null, close: () => void): { box: HTMLElement; show(): void; go(): Promise<void> } {
  /** Undefined until the server has said. */
  let now: LinkState | undefined, mine: AgentState | undefined, busy = false, note = "";
  const field = h("input", { type: "text", readOnly: true, onfocus: () => field.select() });
  field.setAttribute("aria-label", "Link");
  const say = h("p", { className: "status" });
  say.setAttribute("role", "status");
  const end = h("button", { onclick: () => void doing(async () => {
    await link.end();
    tell("share", "end-link");
    now = undefined;
    await read(); // what a new link starts with
    note = "Link removed";
  }) }, "Remove link");
  const row = h("div", { className: "address" }, field, end);
  const place = h("input", { type: "text", readOnly: true, onfocus: () => place.select() });
  place.setAttribute("aria-label", "Address for agents");
  const takeBack = h("button", { onclick: () => void doing(async () => {
    mine = await link.giveAgents(false);
    tell("share", "take-back");
    note = "Agents can no longer access the set.";
  }) }, "Remove access");
  const agentRow = h("div", { className: "address" }, place, takeBack);
  const who = h("input", { type: "text", placeholder: "Username or email", maxLength: 254, spellcheck: false, name: "dominion-generator-share-with", onkeydown: (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    button.click();
  } });
  who.setAttribute("aria-label", "Username or email");
  who.setAttribute("autocomplete", "off");
  who.setAttribute("autocapitalize", "off");
  const rights = (edit: boolean, label: string, on?: (edit: boolean) => void) => {
    const s = h("select", { onchange: () => on?.(s.value === "edit") }, new Option("Can view", "view", false, !edit), new Option("Can edit", "edit", false, edit));
    s.setAttribute("aria-label", label);
    return s;
  };
  const right = rights(false, "Access");
  const asking = h("div", { className: "address" }, who, right), people = h("ul", { className: "people" });
  const allowing = (what: keyof Allowed, text: string) => {
    const tick = h("input", { type: "checkbox", onchange: () => void doing(async () => (now = await link.allow({ [what]: tick.checked }))) });
    return { what, tick, row: h("label", { className: "allow" }, tick, text) };
  };
  const allowed = [allowing("copy", "Viewers can copy the set and edit their copy"), allowing("export", "Viewers can export and print the cards")];
  const box = h("div", { className: "link" }, row, agentRow, asking, people, ...allowed.map((a) => a.row), say);

  const draw = () => {
    const mode = shown();
    if (!mode) return;
    const where = link.where(), address = now?.address, bare = where === "cloud" && link.noPictures();
    if (mode === "agents") {
      for (const x of [row, asking, people, ...allowed.map((a) => a.row)]) x.hidden = true;
      return drawAgents(where, bare);
    }
    agentRow.hidden = true;
    const list = now?.people ?? [], ready = where === "cloud" && !!now && !bare;
    row.hidden = mode !== "link" || !address;
    asking.hidden = mode !== "people" || !ready;
    who.disabled = right.disabled = busy;
    people.hidden = mode !== "people" || !list.length;
    people.replaceChildren(...list.map((p) => h("li", {}, h("span", {}, p.who),
      Object.assign(rights(p.edit, `Access for ${p.who}`, (edit) => void doing(async () => {
        now = await link.letEdit(p.id, edit);
        if (edit) tell("share", "add-editor");
        note = edit ? `${p.who} can now edit the set. It appears in their set menu.` : `${p.who} can now only view the set.`;
      })), { disabled: busy }),
      h("button", { disabled: busy, title: `Copy link for ${p.who}`, onclick: () => void doing(() => copy(p.address, `Link copied. It only works for ${p.who}.`)) }, "Copy link"),
      h("button", { disabled: busy, title: `Remove access for ${p.who}`, onclick: () => void doing(async () => {
        now = await link.remove(p.id);
        tell("share", "remove-person");
        note = `${p.who} can no longer access the set.`;
      }) }, "Remove"))));
    field.value = address ?? "";
    for (const a of allowed) {
      a.row.hidden = mode === "link" ? !address : !list.length;
      a.tick.disabled = busy;
      if (!busy) a.tick.checked = !!now?.[a.what]; // else it is what the user just chose
    }
    end.disabled = busy;
    button.disabled = busy || (where === "cloud" && !now);
    button.textContent = where === "out" ? "Log in…" : where === "here" ? "Save set to cloud" : mode === "link" && address ? "Copy link" : bare ? "Save pictures to cloud" : mode === "people" ? "Share" : busy && now ? "Creating link…" : "Create link";
    say.textContent = note || (where !== "cloud" ? "Requires the set to be in the cloud." : bare ? `The pictures of this set aren’t in the cloud${address ? ", so viewers see the cards without art." : ". This type of sharing requires them."}` : mode === "people" ? "The set appears in their set menu, or under Manage sets and folders if they can only view it. People who can edit can change and delete cards, but can’t share or delete the set." : address ? "The link shows the current state of the set and your username. It works until you remove it." : "");
  };
  const drawAgents = (where: ReturnType<LinkSharing["where"]>, bare: boolean) => {
    const given = where === "cloud" && !bare && !!mine?.given, names = new Intl.ListFormat("en").format(mine?.agents ?? []);
    agentRow.hidden = !given;
    place.value = mine?.address ?? "";
    takeBack.disabled = busy;
    button.disabled = busy || (where === "cloud" && !mine);
    button.textContent = where === "out" ? "Log in…" : where === "here" ? "Save set to cloud" : bare ? "Save pictures to cloud" : given ? "Copy address" : "Allow access for my agents";
    say.textContent = note || (where !== "cloud" ? "Requires the set to be in the cloud." : bare ? "The pictures of this set aren’t in the cloud. This type of sharing requires them."
      : !mine ? "" : !given ? `${names ? `Connected: ${names}. ` : ""}Agents can only access the sets you choose.`
      : names ? `${names} can edit this set. To connect another agent, use this address.`
      : "No agents connected. In Claude, open the connector settings and add a custom connector with this address. Other agents that support MCP servers also work. You will be asked here to allow access.");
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
    if (link.where() === "cloud") [now, mine] = await Promise.all([link.read(), link.agents()]);
  };
  const copy = async (address = now!.address!, done = "Copied.") => {
    try {
      await navigator.clipboard.writeText(address);
      note = done;
      tell("share", shown() === "agents" ? "copy-address" : "copy-link");
      finish();
    } catch {
      if (shown() === "people") throw new Error("The browser blocked copying.");
      (shown() === "agents" ? place : field).focus();
      note = "Press Ctrl+C to copy it.";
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
        } else if (shown() === "agents" && mine?.given && !link.noPictures()) await copy(mine.address, "Address copied. Add it in the agent.");
        else if (shown() === "link" && now?.address) await copy();
        else if (link.noPictures()) await link.addPictures();
        else if (shown() === "agents") {
          mine = await link.giveAgents(true);
          tell("share", "give-agents");
          finish();
        } else if (shown() === "people") {
          const name = who.value.trim();
          if (!name) throw new Error("Enter a username or email address.");
          const edit = right.value === "edit";
          now = await link.add(name, edit);
          who.value = "";
          // for an address, whether somebody has it isn't told
          note = name.includes("@") ? `Shared with ${name}. Access starts once they confirm this address in an account. You can send them the link.` : `Shared with ${now.people.find((p) => p.who.toLowerCase() === name.toLowerCase())?.who ?? name}.`;
          tell("share", edit ? "add-editor" : "add-person");
          finish();
        }
        else {
          now = await link.make();
          await copy();
          tell("share", "make-link");
        }
      });
    },
  };
}
