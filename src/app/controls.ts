// The properties pane's controls. The pane describes what it wants to show as plain data on every
// change; controls that stay the same are updated in place, so a drag or a half-typed number isn't
// interrupted. A value the user set (`own`) is marked, with a button that makes it automatic again.

import type { Choice, Command } from "../usage/catalog";
import { command, count } from "../usage/count";
import { choiceOf, REMARKS, settingOf } from "../usage/names";
import { h, icon, iconButton } from "./ui";

interface Base {
  id: string;
  label: string;
  title?: string;
  /** The user set this value; `reset` makes it automatic again. */
  own?: boolean;
  reset?: () => void;
}
export type Control =
  | (Base & { type: "number"; value: number; min: number; max: number; step: number; /** With a slider under it. */ slider?: boolean; set: (v: number) => void })
  | (Base & { type: "select"; value: string; options: [value: string, label: string][]; set: (v: string) => void })
  | (Base & { type: "segments"; value: string; options: [value: string, label: string][]; set: (v: string) => void })
  | { id: string; type: "buttons"; buttons: PaneButton[] }
  | (Base & { type: "text"; value: string; placeholder?: string; set: (v: string) => void })
  /** A value that a menu of its own chooses. `color`: what it looks like. */
  | (Base & { type: "pick"; value: string; color?: string; open: (at: HTMLElement) => void })
  /** "#rrggbb", or "" for no color. */
  | (Base & { type: "color"; value: string; set: (v: string) => void })
  /** Colors to pick from ("#rrggbb"). */
  | { id: string; type: "swatches"; value: string; options: [value: string, label: string][]; set: (v: string) => void }
  | { id: string; type: "bars"; items: [label: string, count: number][] }
  /** Remarks, each with something to do about it: a change of words (`was`, `now`) or a text. */
  | { id: string; type: "hints"; items: HintItem[] }
  | { id: string; type: "note"; text: string; warn?: boolean }
  /** A picture on a surface like a card's; "" while there is none. */
  | { id: string; type: "picture"; src: string; alt: string; /** A side of a card, in its shape. */ card?: "portrait" | "landscape" | "mat"; /** What a click does. */ on?: () => void; title?: string }
  | { id: string; type: "entry"; placeholder: string; button: string; submit: (v: string) => void };

/** It opens a menu, or is a command: `does` is its name in the usage statistics. */
export type PaneButton = { label: string; title: string; danger?: boolean; on: (button: HTMLElement) => void } & ({ menu: true; does?: undefined } | { menu?: undefined; does: Command });

export interface HintItem {
  text?: string;
  was?: string;
  now?: string;
  button?: string;
  title?: string;
  on?: () => void;
  ignore?: () => void;
}

export interface Section {
  title: string;
  controls: Control[];
  /** Settings that few cards need: folded away, unless one of them is set by hand. */
  more?: { label: string; controls: Control[] };
}

type Options = [value: string, label: string][];
/** In a menu of icons: adds one. */
const ADD = "+";

/** The set icon: none, one of the user's own or a real set's, and which one that is. */
export function iconControls(o: { id: string; title: string; value: string; custom: Options; real: Options; set: (v: string) => void; add: () => void }): Control[] {
  const kind = !o.value ? "" : o.real.some(([k]) => k === o.value) ? "dominion" : "custom";
  return [
    {
      id: o.id, type: "select", label: "Set icon", title: o.title, value: kind, options: [["", "None"], ["custom", "Custom icon"], ["dominion", "Dominion icon"]],
      set: (v) => (v === "dominion" ? o.set(o.real[0]![0]) : !v ? o.set("") : o.custom.length ? o.set(o.custom.at(-1)![0]) : o.add()),
    },
    ...(kind === "custom" ? [{ id: `${o.id}.custom`, type: "select" as const, label: "Custom icon", title: "Icon from this set", value: o.value, options: [...o.custom, [ADD, "Add icon…"]] as Options, set: (v: string) => (v === ADD ? o.add() : o.set(v)) }] : []),
    ...(kind === "dominion" ? [{ id: `${o.id}.dominion`, type: "select" as const, label: "Dominion icon", title: "Icon of a Dominion set", value: o.value, options: o.real, set: o.set }] : []),
  ];
}

const PREF_MORE = "dcg.more";
/** The folds the user opened (true) or closed (false). */
const folds = (): Record<string, boolean> => {
  try {
    return (JSON.parse(localStorage.getItem(PREF_MORE) ?? "{}") ?? {}) as Record<string, boolean>;
  } catch {
    return {};
  }
};
const allOf = (s: Section): Control[] => [...s.controls, ...(s.more?.controls ?? [])];
const isOwn = (c: Control): boolean => "own" in c && !!c.own;

type Update = (c: Control) => void;

/** The setting that was counted last, and when: dragging a number is one change. */
let lastSetting = { id: "", time: 0 };
function countSetting(id: string, to: Choice): void {
  const name = settingOf(id), now = Date.now(), same = lastSetting.id === id && to === "changed" && now - lastSetting.time < 1500;
  lastSetting = { id, time: now };
  if (name && !same) count("setting", name, to);
}
/** The control, which tells the usage statistics when it is used: which setting, never what a person wrote in it. */
function counted(c: Control): Control {
  if (c.type === "buttons") return { ...c, buttons: c.buttons.map((b) => (b.menu ? b : { ...b, on: (at) => { command(b.does, "pane", "button"); b.on(at); } })) };
  if (c.type === "hints") {
    const does = REMARKS[c.id];
    return { ...c, items: c.items.map((it) => ({
      ...it, ...(it.on ? { on: () => { if (does) command(does, "pane", "button"); it.on!(); } } : {}), ...(it.ignore ? { ignore: () => { command("ignore-suggestion", "pane", "button"); it.ignore!(); } } : {}),
    })) };
  }
  if (!("set" in c)) return c;
  const offered = "options" in c && c.type !== "swatches", { id } = c, reset = "reset" in c ? c.reset : undefined;
  return {
    ...c, set: (v: never) => {
      if ((v as string) !== ADD) countSetting(id, choiceOf(id, v, offered));
      (c.set as (v: never) => void)(v);
    },
    ...(reset ? { reset: () => { countSetting(id, "auto"); reset(); } } : {}),
  } as Control;
}

/** What decides whether the controls must be rebuilt (rather than updated). */
const shape = (s: Section[]) => JSON.stringify(s.map((x) => [x.title, x.controls.length, x.more?.label, allOf(x).map((c) => [
  c.id, c.type, "label" in c ? c.label : 0, "options" in c ? c.options : 0, c.type === "buttons" ? c.buttons.map((b) => b.label) : 0,
])]));

export class ControlPane {
  private shape = "";
  private updates = new Map<string, Update>();
  /** The fold the user is working in: it stays open. */
  private busy = "";

  /** `after` runs once a control has been used. */
  constructor(private readonly root: HTMLElement, private readonly after: () => void) {
    root.classList.add("controls");
    for (const on of ["pointerdown", "focusin"]) {
      document.addEventListener(on, ({ target }) => {
        this.busy = (target instanceof Element && root.contains(target) && target.closest<HTMLElement>("details[open]")?.dataset.more) || "";
      }, true);
    }
  }

  /** Builds the controls anew at the next `show`. */
  reset(): void {
    this.shape = "";
  }

  show(asked: Section[]): void {
    const sections = asked.map((s) => ({ ...s, controls: s.controls.map(counted), ...(s.more ? { more: { ...s.more, controls: s.more.controls.map(counted) } } : {}) }));
    const k = shape(sections);
    if (k !== this.shape) {
      this.shape = k;
      this.updates.clear();
      this.root.replaceChildren(...sections.map((s) => h("section", {}, s.title ? h("h2", {}, s.title) : null, ...s.controls.map((c) => this.build(c)), s.more ? this.fold(s.more) : null)));
    }
    for (const s of sections) for (const c of allOf(s)) this.updates.get(c.id)!(c);
    for (const { more } of sections) if (more) this.root.querySelector(`details[data-more="${more.label}"]`)?.classList.toggle("own", more.controls.some(isOwn));
  }

  private fold({ label, controls }: NonNullable<Section["more"]>): HTMLElement {
    const head = h("summary", {}, icon("down"), label);
    const d = h("details", { className: "more", open: this.busy === label || (folds()[label] ?? controls.some(isOwn)), data: { more: label } }, head, ...controls.map((c) => this.build(c)));
    head.addEventListener("pointerdown", (e) => e.preventDefault()); // the card keeps the keyboard
    head.addEventListener("click", () => localStorage.setItem(PREF_MORE, JSON.stringify({ ...folds(), [label]: !d.open })));
    return d;
  }

  private build(first: Control): HTMLElement {
    let c = first;
    const on = (update: Update) => this.updates.set(first.id, (n) => {
      c = n;
      update(n);
    });
    switch (first.type) {
      case "note": {
        const p = h("p", { className: "note" });
        on((n) => {
          p.textContent = (n as typeof first).text;
          p.classList.toggle("warn", !!(n as typeof first).warn);
        });
        return p;
      }
      case "hints": {
        const list = h("ul", { className: "hints" });
        let drawn = "";
        on((n) => {
          const { items } = n as typeof first;
          if (drawn === (drawn = JSON.stringify(items))) return;
          const use = (i: number, what: "on" | "ignore") => () => {
            (c as typeof first).items[i]![what]!();
            this.after();
          };
          const button = (b: HTMLButtonElement) => {
            b.addEventListener("pointerdown", (e) => e.preventDefault());
            return b;
          };
          list.replaceChildren(...items.map((it, i) => h("li", {},
            it.now === undefined ? h("p", {}, it.text ?? "") : h("p", {}, h("del", {}, it.was ?? ""), " → ", h("ins", {}, it.now)),
            it.on ? button(h("button", { title: it.title ?? "", onclick: use(i, "on") }, it.button ?? "Show")) : null,
            it.ignore ? button(iconButton("close", "Ignore this suggestion on this card", use(i, "ignore"))) : null)));
        });
        return list;
      }
      case "picture": {
        const img = h("img", { alt: first.alt, className: `picture${first.card ? ` card ${first.card}` : ""}`, draggable: false });
        on((n) => {
          const { src } = n as typeof first;
          img.hidden = !src;
          if (src && img.getAttribute("src") !== src) img.src = src;
          if (open) open.hidden = !src;
        });
        const open = first.on ? h("button", { className: "open-picture", title: first.title ?? "", onclick: () => (c as typeof first).on!() }, img) : null;
        return open ?? img;
      }
      case "buttons": {
        const row = h("div", { className: "row buttons" });
        first.buttons.forEach((b, i) => {
          const el = h("button", { title: b.title, className: b.danger ? "danger" : b.menu ? "opens" : "" }, b.label, b.menu ? icon("down") : null);
          el.addEventListener("pointerdown", (e) => e.preventDefault());
          el.addEventListener("click", () => {
            (c as typeof first).buttons[i]!.on(el);
            this.after();
          });
          row.append(el);
        });
        on(() => {});
        return row;
      }
      case "swatches": {
        const buttons = first.options.map(([v, name]) => {
          const b = h("button", { title: name });
          b.style.setProperty("--color", v);
          b.setAttribute("aria-label", name);
          b.addEventListener("pointerdown", (e) => e.preventDefault());
          b.addEventListener("click", () => {
            (c as typeof first).set(v);
            this.after();
          });
          return b;
        });
        on((n) => buttons.forEach((b, i) => b.setAttribute("aria-pressed", String(first.options[i]![0] === (n as typeof first).value))));
        return h("div", { className: "swatches" }, ...buttons);
      }
      case "bars": {
        const table = h("dl", { className: "bars" });
        let drawn = "";
        on((n) => {
          const { items } = n as typeof first;
          if (drawn === (drawn = JSON.stringify(items))) return;
          const max = Math.max(...items.map(([, c]) => c));
          table.replaceChildren(...items.flatMap(([label, c]) => {
            const bar = h("i");
            bar.style.width = `${(100 * c) / max}%`;
            return [h("dt", {}, label), h("dd", {}, bar, h("span", {}, String(c)))];
          }));
        });
        return table;
      }
      case "entry": {
        const input = h("input", { type: "text", placeholder: first.placeholder, spellcheck: false });
        input.setAttribute("aria-label", first.placeholder);
        const submit = (e: Event) => {
          e.preventDefault();
          if (!input.value.trim()) return;
          (c as typeof first).submit(input.value.trim());
          input.value = "";
        };
        on(() => {});
        return h("form", { className: "row entry", onsubmit: submit }, input, h("button", { type: "submit" }, first.button));
      }
      default:
        return this.labelled(first, on, () => c as typeof first);
    }
  }

  private labelled(first: Extract<Control, { label: string }>, on: (u: Update) => void, cur: () => Extract<Control, { label: string }>): HTMLElement {
    const id = `ctl-${first.id}`;
    const label = h("label", { htmlFor: id, title: first.title ?? "" }, first.label);
    const reset = iconButton("reset", "Reset to automatic", () => {
      cur().reset?.();
      this.after();
    });
    const row = h("div", { className: "row" }, label);
    const common = (c: typeof first) => {
      row.classList.toggle("own", !!c.own);
      reset.classList.toggle("hidden", !c.own || !c.reset);
    };

    if (first.type === "number") {
      const input = h("input", { id, type: "text", inputMode: "decimal", className: "num" });
      const digits = Math.max(0, Math.ceil(-Math.log10(first.step)));
      const show = (v: number) => String(+v.toFixed(digits));
      const get = () => cur() as typeof first;
      const set = (v: number) => {
        const c = get();
        const next = +Math.min(c.max, Math.max(c.min, v)).toFixed(digits);
        if (show(next) !== show(c.value)) c.set(next);
        else input.value = show(c.value);
      };
      const commit = () => {
        const v = parseFloat(input.value.replace(",", "."));
        if (Number.isFinite(v) && input.value !== show(get().value)) set(v);
        else input.value = show(get().value);
      };
      const slider = first.slider ? h("input", { type: "range", min: String(first.min), max: String(first.max), step: String(first.step), title: first.title ?? "" }) : null;
      slider?.setAttribute("aria-label", first.label);
      slider?.addEventListener("input", () => set(+slider.value));
      input.addEventListener("focus", () => input.select());
      input.addEventListener("blur", commit);
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          commit();
          this.after();
        } else if (e.key === "Escape") {
          input.value = show(get().value);
          this.after();
        } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          commit();
          set(get().value + (e.key === "ArrowUp" ? 1 : -1) * get().step * (e.shiftKey ? 10 : 1));
          input.value = show(get().value);
        } else return;
        e.preventDefault();
      });
      // drag the label sideways to change the number
      let dragged = false;
      label.classList.add("scrub");
      label.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        const x = e.clientX, start = get().value;
        label.setPointerCapture(e.pointerId);
        dragged = false;
        const move = (m: PointerEvent) => {
          const steps = Math.round((m.clientX - x) / 3);
          dragged ||= steps !== 0;
          if (dragged) set(start + steps * get().step);
        };
        label.addEventListener("pointermove", move);
        label.addEventListener("lostpointercapture", () => {
          label.removeEventListener("pointermove", move);
          if (dragged) this.after();
        }, { once: true });
      });
      // a plain click still goes to the number field
      label.addEventListener("click", (e) => {
        if (dragged) e.preventDefault();
      });
      on((c) => {
        const n = c as typeof first;
        common(n);
        if (document.activeElement !== input) input.value = show(n.value);
        if (slider) slider.value = String(n.value);
      });
      row.append(reset, input);
      if (slider) return h("div", { className: "slide" }, row, slider);
    } else if (first.type === "color") {
      // the browser's own picker (with an eyedropper in Chrome and Edge), and the value to type or paste
      const picker = h("input", { type: "color", title: first.title ?? "" });
      const input = h("input", { id, type: "text", className: "hex", maxLength: 9, placeholder: "Auto", spellcheck: false });
      picker.setAttribute("aria-label", `Pick: ${first.label}`);
      const get = () => cur() as typeof first;
      picker.addEventListener("input", () => get().set(picker.value));
      const commit = () => {
        const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(input.value.trim());
        if (m) {
          const v = m[1]!.length === 3 ? [...m[1]!].map((c) => c + c).join("") : m[1]!;
          const next = `#${v.toLowerCase()}`;
          if (next !== get().value) get().set(next);
        } else input.value = get().value;
      };
      input.addEventListener("focus", () => input.select());
      input.addEventListener("blur", commit);
      input.addEventListener("keydown", (e) => {
        if (e.key === "Escape") input.value = get().value;
        else if (e.key !== "Enter") return;
        commit();
        e.preventDefault();
        this.after();
      });
      on((c) => {
        const n = c as typeof first;
        common(n);
        picker.classList.toggle("none", !n.value);
        if (n.value && picker.value !== n.value) picker.value = n.value;
        if (document.activeElement !== input) input.value = n.value;
      });
      row.append(reset, input, picker);
    } else if (first.type === "text") {
      const input = h("input", { id, type: "text", placeholder: first.placeholder ?? "", maxLength: 120, spellcheck: false });
      const get = () => cur() as typeof first;
      const commit = () => {
        const v = input.value.trim();
        if (v !== get().value) get().set(v);
        input.value = get().value;
      };
      input.addEventListener("change", commit);
      input.addEventListener("keydown", (e) => {
        if (e.key === "Escape") input.value = get().value;
        else if (e.key !== "Enter") return;
        e.preventDefault();
        input.blur();
        this.after();
      });
      on((c) => {
        common(c as typeof first);
        if (document.activeElement !== input) input.value = (c as typeof first).value;
      });
      row.append(input);
    } else if (first.type === "pick") {
      const text = h("span"), chip = h("i"), b = h("button", { id, className: "opens pick" }, h("span", { className: "swatch wide" }, chip), text, icon("down"));
      b.setAttribute("aria-haspopup", "menu");
      b.addEventListener("click", () => (cur() as typeof first).open(b));
      on((c) => {
        const n = c as typeof first;
        common(n);
        text.textContent = n.value;
        chip.style.background = n.color ?? "";
      });
      row.append(reset, b);
    } else if (first.type === "select") {
      const sel = h("select", { id }, ...first.options.map(([v, t]) => new Option(t, v)));
      sel.addEventListener("change", () => {
        (cur() as typeof first).set(sel.value);
        this.after();
      });
      on((c) => {
        common(c as typeof first);
        sel.value = (c as typeof first).value;
      });
      row.append(reset, sel);
    } else {
      const group = h("div", { className: "segments", id });
      group.setAttribute("role", "group");
      group.setAttribute("aria-label", first.label);
      const buttons = first.options.map(([v, t]) => {
        const b = h("button", {}, t);
        b.addEventListener("pointerdown", (e) => e.preventDefault());
        b.addEventListener("click", () => {
          (cur() as typeof first).set(v);
          this.after();
        });
        group.append(b);
        return [v, b] as const;
      });
      on((c) => {
        common(c as typeof first);
        for (const [v, b] of buttons) b.setAttribute("aria-pressed", String(v === (c as typeof first).value));
      });
      row.append(reset, group);
    }
    return row;
  }
}
