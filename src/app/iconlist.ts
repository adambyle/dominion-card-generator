// The set icons the user uploaded, with pictures: rename them, or delete the ones that aren't needed.

import type { OwnIcon } from "../library/library";
import { h, showPage } from "./ui";

export interface IconListActions {
  picture(id: string): Promise<Blob | undefined>;
  /** How many cards of the set have it. */
  used(id: string): number;
  /** Asks for a new name; null = it stays. */
  rename(icon: OwnIcon): Promise<string | null>;
  /** The icons that are left, in order. */
  save(icons: OwnIcon[]): void;
}

export function showIcons(icons: readonly OwnIcon[], act: IconListActions): void {
  const all = icons.map((i) => ({ ...i, gone: false }));
  const save = () => act.save(all.filter((i) => !i.gone).map(({ id, name }) => ({ id, name })));
  const urls: string[] = [];
  const list = h("ul", { className: "icon-list" }, ...all.map((it) => {
    const img = h("img", { alt: "" });
    void act.picture(it.id).then((b) => {
      if (!b || !img.isConnected) return;
      urls.push((img.src = URL.createObjectURL(b)));
    });
    const n = act.used(it.id);
    const name = h("span", { className: "name" });
    const rename = h("button", { type: "button", title: "Rename this icon" }, "Rename");
    const del = h("button", { type: "button" });
    const row = h("li", {}, img, h("div", {}, name, h("span", { className: "used" }, n === 0 ? "Not on any card" : n === 1 ? "On 1 card" : `On ${n} cards`)), rename, del);
    const draw = () => {
      name.textContent = it.name;
      row.classList.toggle("gone", it.gone);
      rename.disabled = it.gone;
      del.textContent = it.gone ? "Undo" : "Delete";
      del.className = it.gone ? "" : "danger";
      del.setAttribute("aria-label", `${it.gone ? "Put back" : "Delete"} ${it.name}`);
    };
    rename.addEventListener("click", async () => {
      const next = await act.rename(it);
      if (!next) return;
      it.name = next;
      save();
      draw();
    });
    del.addEventListener("click", () => {
      it.gone = !it.gone;
      save();
      draw();
    });
    draw();
    return row;
  }));
  showPage("Custom set icons", [list, h("p", { className: "note" }, "Cards that have a deleted icon keep it until you give them another one.")], "icons-page");
  list.closest("dialog")!.addEventListener("close", () => urls.forEach((u) => URL.revokeObjectURL(u)));
}
