// Drag handles that resize the panes. Sizes are CSS variables on the page, remembered between visits.

const PREF = "dcg.sizes";

interface Split {
  /** The CSS variable, and the element whose size it sets. */
  name: string;
  pane: HTMLElement;
  label: string;
  axis: "x" | "y";
  /** 1 when dragging right / down makes the pane larger, else -1. */
  dir: 1 | -1;
  min: number;
  max: () => number;
}

const load = (): Record<string, number> => {
  try {
    return (JSON.parse(localStorage.getItem(PREF) ?? "{}") ?? {}) as Record<string, number>;
  } catch {
    return {};
  }
};

/** Makes `handle` resize a pane: drag, arrow keys, or double-click for the usual size. */
export function splitter(handle: HTMLElement, s: Split): void {
  const style = document.documentElement.style;
  const size = () => {
    const r = s.pane.getBoundingClientRect();
    return Math.round(s.axis === "x" ? r.width : r.height);
  };
  const set = (v: number | null) => {
    const all = load();
    if (v === null) {
      delete all[s.name];
      style.removeProperty(s.name);
    } else {
      all[s.name] = Math.round(Math.max(s.min, Math.min(s.max(), v)));
      style.setProperty(s.name, `${all[s.name]}px`);
    }
    localStorage.setItem(PREF, JSON.stringify(all));
  };
  const saved = load()[s.name];
  if (typeof saved === "number") set(saved);

  handle.classList.add("splitter", s.axis);
  handle.tabIndex = 0;
  handle.title = "Drag to resize, double-click for the usual size";
  handle.setAttribute("role", "separator");
  handle.setAttribute("aria-label", s.label);
  handle.setAttribute("aria-orientation", s.axis === "x" ? "vertical" : "horizontal");
  handle.addEventListener("dblclick", () => set(null));
  handle.addEventListener("keydown", (e) => {
    const step = { ArrowLeft: -16, ArrowUp: -16, ArrowRight: 16, ArrowDown: 16 }[e.key];
    if (!step) return;
    e.preventDefault();
    set(size() + step * s.dir);
  });
  handle.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const at = (p: PointerEvent) => (s.axis === "x" ? p.clientX : p.clientY);
    const from = at(e), start = size();
    handle.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => {
      if (at(m) !== from) set(start + (at(m) - from) * s.dir);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("lostpointercapture", () => handle.removeEventListener("pointermove", move), { once: true });
  });
}
