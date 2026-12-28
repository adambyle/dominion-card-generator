// Which of the two panes are shown: the cards on the left, the properties on the right. Each is shown or hidden by itself. In a
// narrow window there is room for one at a time, and they start hidden; on a phone it lies over the card (style.css).

export type Pane = "left" | "right";
type Shown = Record<Pane, boolean>;

/** Kept as "on" (both), "off" (none), or the only one that is shown. */
export const readPanes = (saved: string | null): Shown => ({ left: saved !== "off" && saved !== "right", right: saved !== "off" && saved !== "left" });
export const writePanes = ({ left, right }: Shown): string => (left && right ? "on" : left ? "left" : right ? "right" : "off");

export class Panes {
  private wide: Shown;
  private over: Pane | null = null;

  /** `keep` saves the choice for wide windows; `changed` puts what is shown into effect. */
  constructor(saved: string | null, private isNarrow: boolean, private readonly keep: (saved: string) => void, private readonly changed: () => void) {
    this.wide = readPanes(saved);
  }

  shows(p: Pane): boolean {
    return this.isNarrow ? this.over === p : this.wide[p];
  }
  get any(): boolean {
    return this.shows("left") || this.shows("right");
  }

  set(p: Pane, on: boolean): void {
    if (on === this.shows(p)) return;
    if (this.isNarrow) this.over = on ? p : null;
    else this.setWide({ ...this.wide, [p]: on });
    this.changed();
  }
  toggle(p: Pane): void {
    this.set(p, !this.shows(p));
  }

  /** Hides what is shown, or shows both; in a narrow window the cards. */
  toggleAll(): void {
    const on = !this.any;
    if (this.isNarrow) this.over = on ? "left" : null;
    else this.setWide({ left: on, right: on });
    this.changed();
  }

  /** The window has become narrow, or wide again. */
  resized(narrow: boolean): void {
    this.isNarrow = narrow;
    this.over = null;
    this.changed();
  }

  private setWide(to: Shown): void {
    this.wide = to;
    this.keep(writePanes(to));
  }
}
