// The Cloud view of the set: whether it is in the cloud, whether its pictures are too, and what it takes up.

import type { SetStorage } from "../cloud/sync";
import { Table, thumb } from "./setpage";
import { h } from "./ui";

export interface PictureRow {
  id: string;
  /** Where the set shows it: cards by name, or "Set icon" and the like. */
  uses: string[];
  /** A card to open. */
  card?: string;
  /** Its size in bytes, 0 when nobody can say. */
  bytes: number;
  here: boolean;
  there: boolean;
}

export interface CloudPageState {
  name: string;
  /** Its owner, when that is another user. */
  owner?: string;
  /** Not in the cloud; there; or there, but nobody is logged in here. */
  state: "local" | "cloud" | "login";
  loggedIn: boolean;
  /** How it is saved, in words. */
  saved: string;
  withPictures: boolean;
  /** What the set is made of; null until that is known. */
  pictures: PictureRow[] | null;
  /** What the server says; null when there is no answer (yet). */
  storage: SetStorage | null;
}

export interface CloudPageActions {
  picture(id: string): string;
  keep(): void;
  release(): void;
  /** Gives up editing another user's set. */
  leave(): void;
  logIn(): void;
  setPictures(on: boolean): void;
  openFile(): void;
  openCard(id: string): void;
}

export const sizeText = (bytes: number): string => (bytes >= 1e6 ? `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB` : `${Math.ceil(bytes / 1000)} KB`);
const count = (n: number) => (n === 1 ? "1 picture" : `${n} pictures`);

export class CloudPage {
  private readonly title = h("h2");
  private readonly about = h("p");
  private readonly buttons = h("div", { className: "free" });
  private readonly box = h("input", { type: "checkbox" });
  private readonly note = h("p");
  private readonly lacking = h("div", { className: "free" });
  private readonly meter = h("meter", {});
  private readonly sizes = h("p");
  private readonly table = new Table("list pictures", ["", "Picture of", "Where", "Size"]);
  private readonly storage = h("div", { className: "group" }, h("header", {}, h("h2", {}, "Storage")), this.sizes, this.meter, this.table.el);
  readonly el: HTMLElement;
  private act!: CloudPageActions;
  private drawn = "";

  constructor() {
    this.box.addEventListener("change", () => {
      const on = this.box.checked;
      this.box.checked = !on; // until it is so
      this.act.setPictures(on);
    });
    this.meter.setAttribute("aria-label", "Account storage");
    this.el = h("div", { className: "set-page cloud" },
      h("div", { className: "group" }, h("header", {}, this.title), this.about, this.buttons),
      h("div", { className: "group" }, h("header", {}, h("h2", {}, "Pictures")), h("label", { className: "check-row" }, this.box, "Store pictures in the cloud"), this.note, this.lacking),
      this.storage);
  }

  show(s: CloudPageState, act: CloudPageActions): void {
    this.act = act;
    const { pictures, storage } = s, away = pictures?.filter((p) => !p.here).length ?? 0;
    if (this.drawn !== (this.drawn = JSON.stringify([s, away]))) {
      this.title.textContent = s.state === "local" ? `${s.name} is only in this browser` : s.owner ? `${s.name} belongs to ${s.owner}` : `${s.name} is in the cloud`;
      this.about.textContent = s.state === "local" ? `Cloud sets can be edited from any computer and recovered if this browser loses its data.${s.loggedIn ? "" : " Requires a free account."}`
        : s.state === "login" ? "Log in to save your changes to the cloud." : s.owner ? `${s.saved}. Changes are visible to everyone who edits the set. Only ${s.owner} can share or delete it.` : `${s.saved}. Changes appear on your other computers when the set is opened there.`;
      const b = (label: string, on: () => void, primary = false) => h("button", { className: primary ? "primary" : "", onclick: on }, label);
      this.buttons.replaceChildren(s.state === "local" ? b("Save to cloud", () => this.act.keep(), true) : s.state === "login" ? b("Log in", () => this.act.logIn(), true) : s.owner ? b("Leave set…", () => this.act.leave()) : b("Remove from cloud…", () => this.act.release()));
      this.box.checked = s.withPictures;
      this.box.disabled = s.state === "login" || !!s.owner;
      this.note.textContent = s.withPictures ? "Art, icons, symbols, and backs are available on all your computers."
        : "Only the cards are in the cloud. Pictures stay in the browser where they were added. On other computers, their places are empty.";
      this.lacking.hidden = !away;
      this.lacking.replaceChildren(h("span", { className: "warn" }, `${count(away)} of this set ${away === 1 ? "isn’t" : "aren’t"} in this browser. ${s.withPictures && s.state === "cloud" ? "Open the set in the browser that has them, or open a set file that contains them." : "Save the set to a file in the browser that has them, then open the file here."}`),
        b("Open a set file…", () => this.act.openFile()));
      const sum = pictures?.reduce((n, p) => n + p.bytes, 0) ?? 0;
      this.meter.hidden = !storage;
      if (storage) {
        const there = storage.pictures.reduce((n, p) => n + p.bytes, 0);
        [this.meter.max, this.meter.high, this.meter.value] = [storage.quota, storage.quota * 0.9, storage.usage.bytes];
        this.sizes.textContent = `This set uses ${sizeText(storage.cards + there)} of cloud storage${there ? ` (${sizeText(storage.cards)} for cards, ${sizeText(there)} for ${count(storage.pictures.length)})` : ""}. All your sets use ${sizeText(storage.usage.bytes)} of ${sizeText(storage.quota)}.`;
      } else if (s.owner) this.sizes.textContent = pictures ? `Its pictures use ${sizeText(sum)} in this browser. In the cloud, the set counts toward the storage of ${s.owner}.` : "";
      else if (s.state === "cloud") this.sizes.textContent = pictures ? "Cloud contents are currently unavailable. Pictures of the set:" : "";
      else this.sizes.textContent = pictures ? `Its pictures use ${sizeText(sum)} in this browser.` : "";
      this.storage.hidden = !pictures;
    }
    const rows = [...(pictures ?? [])].sort((a, b) => b.bytes - a.bytes);
    this.table.show([rows, rows.map((r) => act.picture(r.id))], () => rows.map((r) => {
      const uses = r.uses.slice(0, 3).join(", ") + (r.uses.length > 3 ? ` and ${r.uses.length - 3} more` : ""), { card } = r;
      return [
        thumb(act.picture(r.id)), card ? h("button", { className: "link", title: "Edit this card", data: { key: `o${r.id}` }, onclick: () => this.act.openCard(card) }, uses) : uses,
        s.state === "cloud" && !storage ? (r.here ? "Here" : "Not here") : r.here ? (r.there ? "Here and in the cloud" : "In this browser") : r.there ? "In the cloud" : "In another browser", r.bytes ? sizeText(r.bytes) : "",
      ];
    }));
  }
}
