// The card's size on screen: fitted to the window, or zoomed and scrolled. Ctrl+wheel zooms at the
// pointer; the middle button, or Space while nothing is being typed, drags the view.

const MIN = 0.1, MAX = 3;
/** Room around the card: the symbol toolbar sits on the right. */
const PAD_X = 60, PAD_Y = 28;

export class Viewport {
  zoom: number | "fit" = "fit";
  /** Room to keep free on the left of the card, for a window beside it. */
  aside = 0;
  private space = false;

  constructor(
    private readonly stage: HTMLElement,
    private readonly canvas: HTMLCanvasElement,
    /** Editing text: Space is a character. */
    private readonly typing: () => boolean,
    private readonly onLayout: () => void,
  ) {
    new ResizeObserver(() => this.layout()).observe(stage);
    stage.addEventListener("scroll", () => this.onLayout());
    stage.addEventListener("wheel", (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      this.set(this.scale * Math.exp(-Math.max(-100, Math.min(100, e.deltaY)) * 0.0025), e.clientX, e.clientY);
    }, { passive: false });
    const free = (e: KeyboardEvent) => !this.typing() && !(e.target as HTMLElement).isContentEditable && !(e.target as HTMLElement).closest?.("input, select, button, dialog, #overview");
    document.addEventListener("keydown", (e) => {
      if (e.code !== "Space" || !free(e)) return;
      e.preventDefault();
      this.space = true;
      stage.classList.add("pan");
    });
    const release = () => {
      this.space = false;
      stage.classList.remove("pan");
    };
    document.addEventListener("keyup", (e) => {
      if (e.code === "Space") release();
    });
    window.addEventListener("blur", release);
    stage.addEventListener("pointerdown", (e) => {
      if (e.button !== 1 && !(e.button === 0 && this.space)) return;
      e.preventDefault();
      e.stopPropagation();
      let { clientX: x, clientY: y } = e;
      stage.setPointerCapture(e.pointerId);
      const move = (m: PointerEvent) => {
        stage.scrollBy(x - m.clientX, y - m.clientY);
        ({ clientX: x, clientY: y } = m);
      };
      stage.addEventListener("pointermove", move);
      stage.addEventListener("lostpointercapture", () => stage.removeEventListener("pointermove", move), { once: true });
    }, true);
  }

  private get fitScale(): number {
    const w = this.stage.clientWidth - 2 * PAD_X, h = this.stage.clientHeight - 2 * PAD_Y;
    return Math.max(0.05, Math.min(w / this.canvas.width, h / this.canvas.height));
  }

  /** Screen pixels per card pixel. */
  get scale(): number {
    return this.zoom === "fit" ? this.fitScale : this.zoom;
  }

  /** Changes the zoom, keeping the given point (default: the middle of the view) in place. */
  set(zoom: number | "fit", x?: number, y?: number): void {
    const s = this.stage.getBoundingClientRect();
    const [px, py] = [x ?? s.left + s.width / 2, y ?? s.top + s.height / 2];
    const a = this.canvas.getBoundingClientRect();
    const [fx, fy] = [(px - a.left) / a.width, (py - a.top) / a.height];
    this.zoom = zoom === "fit" ? zoom : Math.min(MAX, Math.max(MIN, zoom));
    this.layout();
    if (zoom === "fit") return;
    const b = this.canvas.getBoundingClientRect();
    this.stage.scrollBy(b.left + fx * b.width - px, b.top + fy * b.height - py);
  }

  step(dir: 1 | -1): void {
    this.set(this.scale * (dir > 0 ? 1.25 : 0.8));
  }

  /** Narrows the view from the left when the room beside the card is less than `aside`. */
  private keepAside(): void {
    const { left, width } = this.stage.getBoundingClientRect();
    let border = 0;
    if (this.aside && width > this.aside + 2 * PAD_X + 100) {
      const fit = Math.min((width - 2 * PAD_X) / this.canvas.width, (this.stage.clientHeight - 2 * PAD_Y) / this.canvas.height);
      const card = this.canvas.width * (this.zoom === "fit" ? fit : this.zoom);
      const room = Math.max(0, (width - card) / 2 - PAD_X);
      const shift = innerWidth / 2 - (left + width / 2);
      const beside = (width - card) / 2 + Math.max(-room, Math.min(room, shift));
      if (beside < this.aside) border = this.zoom === "fit" ? Math.max(0, this.aside - PAD_X) : this.aside;
    }
    this.stage.style.borderLeftWidth = `${border}px`;
  }

  layout(): void {
    this.stage.classList.toggle("fit", this.zoom === "fit");
    this.keepAside();
    const s = this.scale;
    this.canvas.style.width = `${Math.round(this.canvas.width * s)}px`;
    this.canvas.style.height = `${Math.round(this.canvas.height * s)}px`;
    // in the middle of the window rather than of the room between the panes, so the card stays where it
    // is when they are hidden or resized; as far as there is room for that
    const wrap = this.canvas.parentElement!;
    const r = this.stage.getBoundingClientRect();
    const room = Math.max(0, (this.stage.clientWidth - wrap.offsetWidth) / 2);
    const shift = innerWidth / 2 - (r.left + this.stage.clientLeft + this.stage.clientWidth / 2);
    wrap.style.left = `${Math.round(Math.max(-room, Math.min(room, shift)))}px`;
    this.onLayout();
  }
}
