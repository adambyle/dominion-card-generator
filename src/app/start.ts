// The Getting started window beside the card: there until it is closed, then only from the Help menu.

import { ASSET_BASE } from "../assets/paths";
import { count } from "../usage/count";
import { showHelp } from "./help";
import { h, iconButton } from "./ui";

const PREF = "dcg.started";
/** Its width in style.css, and the room around it. */
const WIDTH = 240,
  GAP = 12;
/** Room it needs on the left of the card. */
export const START_ROOM = WIDTH + 2 * GAP;

const key = (text: string) => h("kbd", {}, text);
const symbol = (name: string, alt: string) =>
  h("img", { src: `${ASSET_BASE}/symbols/${name}.png`, alt, draggable: false });

export const wasStarted = (): boolean => localStorage.getItem(PREF) !== null;

export class StartWindow {
  private el: HTMLElement | null = null;

  /** `onToggle`: it was opened or closed, so the room it takes has changed. */
  constructor(private readonly onToggle: () => void) {}

  get isOpen(): boolean {
    return !!this.el;
  }

  open(): void {
    if (this.el) return;
    count("help", "start");
    const link = h(
      "button",
      { className: "link", onclick: showHelp },
      "How to use the editor",
    );
    this.el = h(
      "section",
      { id: "start", data: { keepFocus: "" } },
      h(
        "header",
        {},
        h("h2", { id: "start-title" }, "Getting started"),
        iconButton("close", "Close", () => this.close()),
      ),
      h(
        "ul",
        {},
        h(
          "li",
          {},
          "Use ",
          key("$"),
          " and ",
          key("VP"),
          " to create symbols like ",
          symbol("coin", "a coin"),
          " and ",
          symbol("vp", "a victory point shield"),
          ".",
        ),
        h(
          "li",
          {},
          "Use ",
          key("Shift+Enter"),
          " to control line breaks. Pressing ",
          key("Enter"),
          " by itself will create a new paragraph with space between paragraphs.",
        ),
        h("li", {}, "Use ", key("---"), " to create a dividing line."),
        h(
          "li",
          {},
          "Most formatting, layout, and coloring is controlled automatically, but you can fine tune in the right-side pane.",
        ),
      ),
      h("p", {}, "See ", link, " for more details."),
    );
    this.el.setAttribute("aria-labelledby", "start-title");
    // what is being typed on the card goes on
    for (const b of this.el.querySelectorAll("button"))
      b.addEventListener("pointerdown", (e) => e.preventDefault());
    document.body.append(this.el);
    this.onToggle();
  }

  close(): void {
    this.el?.remove();
    this.el = null;
    localStorage.setItem(PREF, "1");
    this.onToggle();
  }

  /** Beside the card, or at the edge of the view when the card is wider. */
  place(card: DOMRect, stage: DOMRect): void {
    if (!this.el) return;
    this.el.style.left = `${Math.round(Math.max(stage.left + GAP, card.left - GAP - WIDTH))}px`;
    this.el.style.top = `${Math.round(Math.max(stage.top + GAP, Math.min(card.top, stage.top + 28)))}px`;
  }
}
