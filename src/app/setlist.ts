// The windows about more than one set: all sets with their folders, and what was deleted lately.

import { byFolder, cardName, TRASH_DAYS, type SetRecord, type TrashRecord } from "../library/library";
import { h, iconButton, openMenu, showPage, type MenuItem } from "./ui";

const count = (n: number) => `${n} ${n === 1 ? "card" : "cards"}`;
const day = (t: number) => new Date(t).toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" });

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
}

export function showSets(act: SetListActions): void {
  const list = h("div", { className: "set-list" });
  const close = () => list.closest("dialog")!.close();
  let dragged = "";
  const draw = () => {
    if (!list.isConnected && list.childElementCount) return;
    const groups = byFolder(act.sets()), folders = groups.some((g) => g.folder);
    list.replaceChildren(...groups.map((g) => {
      const rows = g.sets.map((s) => {
        const { cards, changed } = act.about(s.id);
        const name = h("button", { className: "name", title: `Open ${s.name}`, onclick: () => { close(); act.open(s.id); } }, h("strong", {}, s.name),
          h("span", { className: "used" }, `${count(cards)}, changed ${day(changed)}`));
        if (s.id === act.current()) name.setAttribute("aria-current", "true");
        const row = h("li", { draggable: true }, name, iconButton("more", `More for ${s.name}`, (b) => openMenu(b, act.menu(s.id, draw))));
        row.addEventListener("contextmenu", (e) => {
          e.preventDefault();
          openMenu({ x: e.clientX, y: e.clientY }, act.menu(s.id, draw));
        });
        row.addEventListener("dragstart", (e) => {
          dragged = s.id;
          e.dataTransfer?.setData("text/plain", s.name);
        });
        row.addEventListener("dragend", () => (dragged = ""));
        return row;
      });
      const box = h("section", {},
        folders ? h("header", {}, h("h3", {}, g.folder || "No folder"), g.folder ? iconButton("more", `More for the folder ${g.folder}`, (b) => openMenu(b, [
          { label: "Rename folder…", on: () => void act.renameFolder(g.folder).then(draw) },
          { label: "Remove folder, keep its sets", on: () => void act.removeFolder(g.folder).then(draw) },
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
  };
  draw();
  showPage("Your sets", [
    list,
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
}

/** "Moonlit Court", "Village", "3 cards"; and what more there is to say about it. */
export function trashName({ bundle: { sets, cards }, from }: TrashRecord): [name: string, detail: string] {
  if (sets.length) return [sets[0]!.name, `Set, ${count(cards.length)}`];
  const names = cards.map((c) => cardName(c.doc));
  return cards.length === 1 ? [names[0]!, `Card from ${from.name}`] : [count(cards.length), `From ${from.name}: ${names.slice(0, 3).join(", ")}${names.length > 3 ? "…" : ""}`];
}

export async function showTrash(act: TrashActions): Promise<void> {
  const list = h("ul", { className: "set-list trash" });
  const all = h("button", { className: "danger", onclick: () => void act.list().then(act.forget).then(draw) }, "Delete all for good…");
  const draw = async () => {
    const items = await act.list();
    all.hidden = !items.length;
    list.replaceChildren(...items.map((t) => {
      const [name, detail] = trashName(t);
      return h("li", {}, h("div", { className: "name" }, h("strong", {}, name), h("span", { className: "used" }, `${detail}. Deleted ${day(t.time)}`)),
        h("button", { title: `Bring back ${name}`, onclick: () => { list.closest("dialog")!.close(); void act.restore(t); } }, "Restore"),
        iconButton("close", `Delete ${name} for good`, () => void act.forget([t]).then(draw)));
    }));
    if (!items.length) list.replaceChildren(h("li", {}, h("p", { className: "note" }, "Nothing here.")));
  };
  await draw();
  showPage("Recently deleted", [
    h("p", { className: "note" }, `Deleted sets and cards stay here for ${TRASH_DAYS} days.`), list, h("div", { className: "tools" }, all),
  ], "sets-page");
}
