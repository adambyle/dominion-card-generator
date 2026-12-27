// Where the user has been in the editor, as entries of the browser's own history. So the side buttons of a mouse, Alt+← and →
// and the browser's buttons all go back and forward between cards and views, and never leave the page by accident.

import type { View } from "./views";

export interface Place {
  view: View;
  /** The open card; what a view of the set shows doesn't depend on it. */
  card: string;
  set: string;
}
interface Entry {
  /** Counts the entries, to tell back from forward. */
  n: number;
  place: Place;
}

const ofCard = (p: Place): boolean => p.view === "card" || p.view === "rules";
export const samePlace = (a: Place, b: Place): boolean => a.view === b.view && (ofCard(a) ? a.card === b.card : a.set === b.set);

export interface PlacesHost {
  /** Null while there is none to come back to. */
  now(): Place | null;
  /** False if it is gone. */
  go(p: Place): Promise<boolean>;
  /** Whether its card or set is still there. */
  exists(p: Place): boolean;
  /** A window is open that has to be answered first. */
  blocked(): boolean;
}

export class Places {
  private n = 0;
  private at: Place | null = null;
  private timer = 0;
  private wanted: Entry | null = null;
  private busy = false;
  /** The next move only takes one back that wasn't allowed. */
  private undoing = false;

  constructor(private readonly host: PlacesHost, private readonly history: Pick<History, "state" | "pushState" | "replaceState" | "go"> = window.history) {}

  /** From now on places are noted. After a reload the entries from before still work. */
  start(): void {
    this.at = this.host.now();
    if (!this.at) return;
    this.n = (this.history.state as Entry | null)?.n ?? 0;
    this.history.replaceState({ n: this.n, place: this.at }, "");
  }

  /** The card or view may have changed. Looks once all that belongs to the change is done. */
  note(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.look()) as unknown as number;
  }

  look(): void {
    const now = this.host.now();
    if (!this.at || !now || this.busy || samePlace(now, this.at)) return;
    // nobody can go back to a card that was just deleted
    if (this.host.exists(this.at)) this.history.pushState({ n: ++this.n, place: now }, "");
    else this.history.replaceState({ n: this.n, place: now }, "");
    this.at = now;
  }

  /** The browser went to an entry. */
  async follow(state: unknown): Promise<void> {
    const to = state as Entry | null;
    if (!to?.place || !this.at) return;
    if (this.undoing) {
      this.undoing = false;
      return;
    }
    if (this.host.blocked()) {
      if (to.n === this.n) return;
      this.undoing = true;
      return this.history.go(this.n - to.n);
    }
    this.wanted = to;
    if (this.busy) return;
    this.busy = true;
    try {
      while (this.wanted) {
        const { n, place }: Entry = this.wanted, dir = n < this.n ? -1 : 1;
        this.wanted = null;
        this.n = n;
        if (await this.host.go(place)) this.at = this.host.now() ?? place;
        else if (n > 0 || dir > 0) this.history.go(dir); // on to the next one that is still there
      }
    } finally {
      this.busy = false;
    }
  }
}
