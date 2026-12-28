// The strip above the work area: what is shown there, always in the same place. The open card, the rules about it, or all cards of
// the set, how they look, how many there are and their backs, or where the set is kept.

import type { Tab } from "./overview";
import { h } from "./ui";

export type View = "card" | "rules" | Tab;
export const VIEWS: [View, string, string][] = [
  ["card", "Card", "Edit the open card (Ctrl+G switches to all cards and back)"],
  ["rules", "Rules", "Rules and hints about the open card and the whole set, which aren't printed on the cards"],
  ["cards", "All cards", "See, select and reorder the cards of the set (Ctrl+G)"],
  ["style", "Style", "The set's colors, symbols and icons"],
  ["print", "Print", "How many of each card there are, and what is on the backs"],
  ["cloud", "Cloud", "Keep the set in the cloud, with or without its pictures"],
];

export class Views {
  private readonly buttons = new Map<View, HTMLButtonElement>();

  /** `go` shows another view. */
  constructor(root: HTMLElement, go: (v: View) => void) {
    const bar = h("div", { className: "tabs" }, ...VIEWS.map(([v, label, title]) => {
      const b = h("button", { title, onclick: () => go(v) }, label);
      b.setAttribute("role", "tab");
      this.buttons.set(v, b);
      return b;
    }));
    bar.setAttribute("role", "tablist");
    bar.setAttribute("aria-label", "View");
    bar.addEventListener("keydown", (e) => {
      const dir = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0, all = [...this.buttons.values()].filter((b) => !b.hidden);
      if (!dir) return;
      all[(all.indexOf(e.target as HTMLButtonElement) + dir + all.length) % all.length]!.focus();
      e.preventDefault();
    });
    root.prepend(bar);
  }

  /** The Cloud view is only there where there are accounts. */
  cloud(on: boolean): void {
    this.buttons.get("cloud")!.hidden = !on;
  }

  show(now: View): void {
    for (const [v, b] of this.buttons) b.setAttribute("aria-selected", String(v === now));
  }
}
