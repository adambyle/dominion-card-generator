// The windows about more than one set: all sets with their folders, and what was deleted lately.

import { byFolder, cardName, TRASH_DAYS, type SetRecord, type TrashRecord } from "../library/library";
import { h, iconButton, openMenu, showPage, type MenuItem } from "./ui";

const count = (n: number) => `${n} ${n === 1 ? "card" : "cards"}`;
const day = (t: number) => new Date(t).toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" });

/** A set that somebody else shares with the user. */
export interface SharedWithMe {
  id: string;
  name: string;
  /** Its owner. */
  by: string;
  count: number;
  modified: number;
}

export interface SetListActions {
  sets(): readonly SetRecord[];
  current(): string;
  /** How many cards it has, and when it or one of them was changed. */
  about(id: string): { cards: number; changed: number };
  open(id: string): void;
  /** What can be done with a set. `done` runs after each. */
  menu(id: string, done: () => void): MenuItem[];
  file(id: string, folder: string): Promise<void>;
  renameFolder(name: string): Promise<void>;
  removeFolder(name: string): Promise<void>;
  add(): void;
  deleted(): void;
  inCloud(id: string): boolean;
  /** The owner of a set that the user may edit but that isn't theirs. */
  owner(id: string): string | undefined;
  /** Sets that aren't in this browser: those of the user's account, and those of others that they may edit. */
  elsewhere(): { id: string; name: string; count: number; modified: number; by?: string }[];
  /** Gets one of those and opens it. */
  fetch(id: string): void;
  removeElsewhere(id: string): Promise<void>;
  /** What others share with the user. */
  shared(): Promise<SharedWithMe[]>;
  /** Opens one of those to look at, in a tab of its own. */
  look(id: string): void;
  /** Takes one out of the list. */
  hide(id: string): Promise<void>;
}

export function showSets(act: SetListActions): void {
  const list = h("div", { className: "set-list" }), others = h("div", { className: "set-list" });
  const close = () => list.closest("dialog")!.close();
  let dragged = "";
  const draw = () => {
    if (!list.isConnected && list.childElementCount) return;
    const groups = byFolder(act.sets()), folders = groups.some((g) => g.folder);
    list.replaceChildren(...groups.map((g) => {
      const rows = g.sets.map((s) => {
        const { cards, changed } = act.about(s.id);
        const name = h("button", { className: "name", title: `Open ${s.name}`, onclick: () => { close(); act.open(s.id); } }, h("strong", {}, s.name),
          h("span", { className: "used" }, `${count(cards)}, changed ${day(changed)}${act.owner(s.id) ? `, by ${act.owner(s.id)}` : act.inCloud(s.id) ? ", in the cloud" : ""}`));
        if (s.id === act.current()) name.setAttribute("aria-current", "true");
        const row = h("li", { draggable: true }, name, iconButton("more", `More for ${s.name}`, (b) => openMenu(b, "set", act.menu(s.id, draw))));
        row.addEventListener("contextmenu", (e) => {
          e.preventDefault();
          openMenu({ x: e.clientX, y: e.clientY }, "set", act.menu(s.id, draw));
        });
        row.addEventListener("dragstart", (e) => {
          dragged = s.id;
          e.dataTransfer?.setData("text/plain", s.name);
        });
        row.addEventListener("dragend", () => (dragged = ""));
        return row;
      });
      const box = h("section", {},
        folders ? h("header", {}, h("h3", {}, g.folder || "No folder"), g.folder ? iconButton("more", `More for the folder ${g.folder}`, (b) => openMenu(b, "folder", [
          { id: "rename-folder", label: "Rename folder…", on: () => void act.renameFolder(g.folder).then(draw) },
          { id: "remove-folder", label: "Remove folder, keep its sets", on: () => void act.removeFolder(g.folder).then(draw) },
        ])) : null) : null,
        h("ul", {}, ...rows));
      const over = (on: boolean) => box.classList.toggle("drop", on);
      box.addEventListener("dragover", (e) => {
        if (!dragged) return;
        e.preventDefault();
        over(true);
      });
      box.addEventListener("dragleave", (e) => {
        if (!box.contains(e.relatedTarget as globalThis.Node | null)) over(false);
      });
      box.addEventListener("drop", (e) => {
        over(false);
        if (!dragged) return;
        e.preventDefault();
        const id = dragged;
        dragged = "";
        void act.file(id, g.folder).then(draw);
      });
      return box;
    }));
    const more = act.elsewhere();
    if (more.length) list.append(h("section", {}, h("header", {}, h("h3", {}, "In the cloud, not in this browser")), h("ul", {}, ...more.map((s) => h("li", {},
      h("button", { className: "name", title: `Get ${s.name} and open it`, onclick: () => { close(); act.fetch(s.id); } }, h("strong", {}, s.name), h("span", { className: "used" }, `${count(s.count)}, changed ${day(s.modified)}${s.by ? `, by ${s.by}` : ""}`)),
      iconButton("more", `More for ${s.name}`, (b) => openMenu(b, "set", [s.by ? { id: "leave-set", label: "Leave set…", danger: true, on: () => void act.hide(s.id).then(draw) } : { id: "delete-set", label: "Delete set…", danger: true, on: () => void act.removeElsewhere(s.id).then(draw) }])))))));
  };
  /** Comes a moment later, and not at all without a connection. */
  const drawOthers = () => act.shared().then((sets) => others.replaceChildren(...(sets.length ? [h("section", {}, h("header", {}, h("h3", {}, "Shared with you")), h("ul", {}, ...sets.map((s) => h("li", {},
    h("button", { className: "name", title: `Look at ${s.name} in a new tab`, onclick: () => act.look(s.id) }, h("strong", {}, s.name), h("span", { className: "used" }, `By ${s.by}, ${count(s.count)}, changed ${day(s.modified)}`)),
    iconButton("close", `Take ${s.name} out of this list`, () => void act.hide(s.id).then(drawOthers))))))] : [])), () => {});
  void drawOthers();
  draw();
  showPage("Your sets", [
    list, others,
    h("p", { className: "note" }, "To make a folder, choose Move to folder in a set’s menu. Then you can drag sets from one folder to another."),
    h("div", { className: "tools" },
      h("button", { onclick: () => { close(); act.add(); } }, "New set…"),
      h("button", { onclick: () => { close(); act.deleted(); } }, "Recently deleted…")),
  ], "sets-page");
}

export interface TrashActions {
  list(): Promise<TrashRecord[]>;
  restore(t: TrashRecord): Promise<void>;
  /** Asks first. False when the user didn't want to. */
  forget(ts: TrashRecord[]): Promise<boolean>;
  /** Deleted sets that only the cloud still has. */
  inCloud(): { id: string; name: string; count: number; deleted: number | null }[];
  restoreInCloud(id: string): Promise<void>;
}

/** "Moonlit Court", "Village", "3 cards"; and what more there is to say about it. */
export function trashName({ bundle: { sets, cards }, from, by }: TrashRecord): [name: string, detail: string] {
  if (sets.length) return [sets[0]!.name, `Set, ${count(cards.length)}`];
  const names = cards.map((c) => cardName(c.doc)), who = by ? `, deleted by ${by}` : "";
  return cards.length === 1 ? [names[0]!, `Card from ${from.name}${who}`] : [count(cards.length), `From ${from.name}${who}: ${names.slice(0, 3).join(", ")}${names.length > 3 ? "…" : ""}`];
}

export async function showTrash(act: TrashActions): Promise<void> {
  const list = h("ul", { className: "set-list trash" });
  const all = h("button", { className: "danger", onclick: () => void act.list().then(act.forget).then(draw) }, "Delete all for good…");
  const draw = async () => {
    const items = await act.list(), there = act.inCloud().filter((s) => !items.some((t) => t.bundle.sets.some((x) => x.id === s.id)));
    all.hidden = !items.length;
    list.replaceChildren(...items.map((t) => {
      const [name, detail] = trashName(t);
      return h("li", {}, h("div", { className: "name" }, h("strong", {}, name), h("span", { className: "used" }, `${detail}. Deleted ${day(t.time)}`)),
        h("button", { title: `Bring back ${name}`, onclick: () => { list.closest("dialog")!.close(); void act.restore(t); } }, "Restore"),
        iconButton("close", `Delete ${name} for good`, () => void act.forget([t]).then(draw)));
    }));
    list.append(...there.map((s) => h("li", {}, h("div", { className: "name" }, h("strong", {}, s.name), h("span", { className: "used" }, `Set in the cloud, ${count(s.count)}. Deleted ${day(s.deleted!)}`)),
      h("button", { title: `Bring back ${s.name}`, onclick: () => { list.closest("dialog")!.close(); void act.restoreInCloud(s.id); } }, "Restore"))));
    if (!items.length && !there.length) list.replaceChildren(h("li", {}, h("p", { className: "note" }, "Nothing here.")));
  };
  await draw();
  showPage("Recently deleted", [
    h("p", { className: "note" }, `Deleted sets and cards stay here for ${TRASH_DAYS} days.`), list, h("div", { className: "tools" }, all),
  ], "sets-page");
}
