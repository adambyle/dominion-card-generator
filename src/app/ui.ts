// Small building blocks for the app's own interface: elements, icons, menus, dialogs, messages.

import type { Command, Menu } from "../usage/catalog";
import { command, count } from "../usage/count";

export type Child = globalThis.Node | string | null | false;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { data?: Record<string, string> } = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const { data, ...rest } = props;
  const el = Object.assign(document.createElement(tag), rest);
  if (data) Object.assign(el.dataset, data);
  if (tag === "button" && !("type" in props)) (el as HTMLButtonElement).type = "button";
  el.append(...kids.filter((k): k is globalThis.Node | string => k !== null && k !== false));
  return el;
}

/** 16 × 16 line icons. */
const ICONS = {
  undo: "M5.5 3 2.5 6l3 3M2.5 6H10a3.5 3.5 0 0 1 0 7H6",
  redo: "m10.5 3 3 3-3 3M13.5 6H6a3.5 3.5 0 0 0 0 7h4",
  more: "M3.5 8h.01M8 8h.01M12.5 8h.01",
  plus: "M8 3v10M3 8h10",
  cloud: "M4.5 12.5a3 3 0 0 1-.3-6 4 4 0 0 1 7.6.6 2.7 2.7 0 0 1-.3 5.4z",
  down: "m4.5 6.5 3.5 3.5 3.5-3.5",
  "pane-left": "M2.5 3h11v10h-11zM6.5 3v10",
  "pane-right": "M2.5 3h11v10h-11zM9.5 3v10",
  grid: "M2.5 3h4.5v4.5h-4.5zM9 3h4.5v4.5h-4.5zM2.5 9h4.5v4.5h-4.5zM9 9h4.5v4.5h-4.5z",
  close: "m4.5 4.5 7 7M11.5 4.5l-7 7",
  search: "M7 2.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9M10.3 10.3l3.2 3.2",
  list: "M3 4h.01M3 8h.01M3 12h.01M6 4h7.5M6 8h7.5M6 12h7.5",
  eye: "M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8M8 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4",
  reset: "M3 8a5 5 0 1 0 1.6-3.7M3 2.5v3h3",
};
export type IconName = keyof typeof ICONS;

export function icon(name: IconName): SVGSVGElement {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("class", `icon icon-${name}`);
  svg.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(NS, "path");
  p.setAttribute("d", ICONS[name]);
  svg.append(p);
  return svg;
}

export function iconButton(name: IconName, title: string, on: (b: HTMLButtonElement) => void): HTMLButtonElement {
  const b = h("button", { className: "icon-button", title, onclick: () => on(b) }, icon(name));
  b.setAttribute("aria-label", title);
  return b;
}

const swatch = (color: string): HTMLElement => {
  const i = h("i");
  i.style.background = color;
  return h("span", { className: "swatch wide" }, i);
};

// --- menus -----------------------------------------------------------------------------------------

export type MenuItem =
  /** `id`: its name in the usage statistics, as labels can hold names of sets and cards. */
  | { id: Command; label: string; /** Its color. */ swatch?: string; hint?: string; checked?: boolean; danger?: boolean; disabled?: boolean; on: () => void }
  | "line"
  | { heading: string }
  /** A part that folds open in place. */
  | { folder: string; open: boolean; items: MenuItem[]; fold: (open: boolean) => void }
  /** Pictures side by side. */
  | { row: { id: Command; label: string; src: string; disabled?: boolean; on: () => void }[] }
  /** On or off; the menu stays open, so several can be changed. */
  | { toggle: string; value: () => boolean; on: () => void }
  /** A value with − and +; the menu stays open while it is changed. */
  | { step: string; id: Command; value: () => string; on: (dir: -1 | 1) => void };

let closeMenu: ((restore?: boolean) => void) | null = null;
/** Whether the last thing used was a key: a menu opened with one starts on its first item. */
let keyed = false;
/** Where the keyboard was before the open menu. */
let menuBack: HTMLElement | null = null;

/** Closes the open menu, if any, and gives the keyboard back to what had it. */
export const dismissMenu = (): void => closeMenu?.(true);

/** Menus side by side, as in a menu bar: while one is open, pointing at another or ← and → opens that. */
export function menuBar(menus: [button: HTMLElement, name: Menu, items: () => MenuItem[]][]): void {
  document.addEventListener("keydown", () => (keyed = true), true);
  document.addEventListener("pointerdown", () => (keyed = false), true);
  const open = (i: number) => {
    const [button, name, items] = menus[(i + menus.length) % menus.length]!;
    openMenu(button, name, items(), (dir) => open(i + dir));
  };
  menus.forEach(([button], i) => {
    button.setAttribute("aria-haspopup", "menu");
    button.addEventListener("click", () => open(i));
    button.addEventListener("pointerenter", () => {
      if (button.getAttribute("aria-expanded") !== "true" && menus.some(([b]) => b.getAttribute("aria-expanded") === "true")) {
        keyed = false;
        open(i);
      }
    });
  });
}

/** Opens a menu under a button, or at a point. A second click on the same button closes it.
 *  `beside` opens the menu before or after it. */
export function openMenu(at: HTMLElement | { x: number; y: number }, name: Menu, items: MenuItem[], beside?: (dir: -1 | 1) => void): void {
  const again = at instanceof HTMLElement && at.getAttribute("aria-expanded") === "true";
  const from = closeMenu ? menuBack : (document.activeElement as HTMLElement | null);
  closeMenu?.();
  if (again) return;
  const anchor = at instanceof HTMLElement ? at : null;
  count("menu", name);
  const used = (id: Command) => command(id, name, anchor ? "menu" : "right-click");
  const back = (menuBack = from);
  const menu = h("div", { className: "menu", data: { keepFocus: "" } });
  menu.setAttribute("role", "menu");
  menu.tabIndex = -1;
  const add = (it: MenuItem, menu: HTMLElement) => {
    if (it === "line") menu.append(h("hr"));
    else if ("heading" in it) menu.append(h("p", { className: "heading" }, it.heading));
    else if ("folder" in it) {
      const inside = h("div", { className: "folded", hidden: !it.open }), mark = icon("down");
      const b = h("button", { className: "folder" }, h("span", { className: "check" }, mark), h("span", { className: "label" }, it.folder), h("kbd", {}, String(it.items.length)));
      b.setAttribute("role", "menuitem");
      b.setAttribute("aria-expanded", String(it.open));
      b.addEventListener("click", () => {
        inside.hidden = !inside.hidden;
        b.setAttribute("aria-expanded", String(!inside.hidden));
        it.fold(!inside.hidden);
        place();
      });
      for (const x of it.items) add(x, inside);
      menu.append(b, inside);
    }
    else if ("row" in it) {
      menu.append(h("div", { className: "row-items" }, ...it.row.map((r) => {
        const b = h("button", { title: r.label, disabled: !!r.disabled, onclick: () => { close(true); used(r.id); r.on(); } }, h("img", { src: r.src, alt: "", draggable: false }));
        b.setAttribute("aria-label", r.label);
        b.setAttribute("role", "menuitem");
        return b;
      })));
    } else if ("toggle" in it) {
      const check = h("span", { className: "check" });
      const b = h("button", { onclick: () => { it.on(); show(); } }, check, h("span", { className: "label" }, it.toggle));
      const show = () => {
        check.textContent = it.value() ? "✓" : "";
        b.setAttribute("aria-checked", String(it.value()));
      };
      b.setAttribute("role", "menuitemcheckbox");
      show();
      menu.append(b);
    } else if ("step" in it) {
      const value = h("output", {}, it.value());
      const button = (dir: -1 | 1) => {
        const b = h("button", { onclick: () => { used(it.id); it.on(dir); value.textContent = it.value(); } }, dir < 0 ? "−" : "+");
        b.setAttribute("aria-label", `${it.step}: ${dir < 0 ? "smaller" : "larger"}`);
        b.setAttribute("role", "menuitem");
        return b;
      };
      menu.append(h("div", { className: "row-items step" }, h("span", { className: "label" }, it.step), button(-1), value, button(1)));
    } else {
      const b = h("button", { className: it.danger ? "danger" : "", disabled: !!it.disabled, onclick: () => { close(true); used(it.id); it.on(); } },
        h("span", { className: "check" }, it.checked ? "✓" : ""), it.swatch ? swatch(it.swatch) : null, h("span", { className: "label" }, it.label), it.hint ? h("kbd", {}, it.hint) : null);
      b.setAttribute("role", it.checked === undefined ? "menuitem" : "menuitemradio");
      if (it.checked !== undefined) b.setAttribute("aria-checked", String(it.checked));
      menu.append(b);
    }
  };
  // what is outside an open dialog can't be used
  ([...document.querySelectorAll("dialog[open]")].at(-1) ?? document.body).append(menu);
  const r = anchor?.getBoundingClientRect() ?? { left: (at as { x: number }).x, bottom: (at as { y: number }).y, top: (at as { y: number }).y };
  const place = () => {
    const [w, hh] = [menu.offsetWidth, menu.offsetHeight];
    menu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
    menu.style.top = `${r.bottom + 4 + hh > innerHeight - 8 ? Math.max(8, r.top - hh - 4) : r.bottom + 4}px`;
  };
  for (const it of items) add(it, menu);
  place();
  anchor?.setAttribute("aria-expanded", "true");

  const usable = () => [...menu.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")].filter((b) => !b.closest("[hidden]"));
  const outside = (e: PointerEvent) => {
    const t = e.target as globalThis.Node;
    if (!menu.contains(t) && !anchor?.contains(t)) close(true); // what is clicked may take the keyboard after this
  };
  const key = (e: KeyboardEvent) => {
    const buttons = usable(), i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "Escape" || e.key === "Tab") close(true);
    else if (e.key === "ArrowDown") buttons[(i + 1) % buttons.length]?.focus();
    else if (e.key === "ArrowUp") buttons[(i <= 0 ? buttons.length : i) - 1]?.focus();
    else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      const dir = e.key === "ArrowRight" ? 1 : -1;
      const near = buttons[i + dir];
      if (buttons[i]?.closest(".row-items") && near?.closest(".row-items")) near.focus();
      else beside?.(dir);
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const close = (restore: boolean) => {
    closeMenu = null;
    menu.remove();
    anchor?.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", outside, true);
    if (restore) back?.focus({ preventScroll: true });
  };
  closeMenu = (restore = false) => close(restore);
  document.addEventListener("pointerdown", outside, true);
  menu.addEventListener("keydown", key);
  // the item with the keyboard is the one highlighted, and it follows the pointer
  menu.addEventListener("pointermove", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button:not(:disabled)");
    if ((b ?? menu) !== document.activeElement) (b ?? menu).focus({ preventScroll: true });
  });
  menu.addEventListener("pointerleave", () => {
    if (menu.isConnected) menu.focus({ preventScroll: true });
  });
  ((keyed && usable()[0]) || menu).focus({ preventScroll: true });
}

// --- dialogs ---------------------------------------------------------------------------------------

/** A page of text to read, closed with its button, Esc or a click beside it. */
export function showPage(title: string, body: Child[], className = ""): void {
  const d = h("dialog", { className: `page ${className}`, data: { keepFocus: "" } }, h("form", { method: "dialog" },
    h("h2", { id: "page-title" }, title), ...body,
    h("div", { className: "buttons" }, h("button", { type: "submit", className: "primary", autofocus: true }, "Close"))));
  d.setAttribute("aria-labelledby", "page-title");
  d.addEventListener("pointerdown", (e) => {
    if (e.target !== d) return;
    const r = d.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close(); // the backdrop
  });
  d.addEventListener("close", () => d.remove());
  document.body.append(d);
  d.showModal();
  d.scrollTop = 0;
}

interface DialogButton {
  label: string;
  value: string;
  primary?: boolean;
  danger?: boolean;
}

/** Shows a dialog and resolves with the value of the button pressed (null when dismissed). */
function dialog(title: string, body: Child[], buttons: DialogButton[]): Promise<string | null> {
  return new Promise((ok) => {
    const form = h("form", { method: "dialog" },
      h("h2", {}, title), ...body,
      h("div", { className: "buttons" }, ...buttons.map((b) => h("button", { type: "submit", value: b.value, className: b.danger ? "danger" : b.primary ? "primary" : "", autofocus: !!b.primary }, b.label)),
        h("button", { onclick: () => d.close(""), autofocus: buttons.length > 0 && !buttons.some((b) => b.primary) }, "Cancel")));
    const d = h("dialog", { data: { keepFocus: "" } }, form);
    d.addEventListener("close", () => {
      d.remove();
      ok(d.returnValue || null);
    });
    document.body.append(d);
    d.showModal();
  });
}

export async function askText(title: string, value: string, button: string): Promise<string | null> {
  const input = h("input", { type: "text", value, maxLength: 80, required: true, autofocus: true });
  input.setAttribute("aria-label", title);
  const r = dialog(title, [input], [{ label: button, value: "ok", primary: true }]);
  input.select();
  return (await r) === "ok" ? input.value.trim() || null : null;
}

export function askChoice(title: string, text: string, buttons: DialogButton[]): Promise<string | null> {
  return dialog(title, [h("p", {}, text)], buttons);
}

/** One of a list, each a button (null when dismissed). */
export function askList(title: string, items: { label: string; value: string; checked?: boolean }[]): Promise<string | null> {
  return dialog(title, [h("div", { className: "choices" }, ...items.map((i) => {
    const b = h("button", { type: "submit", value: i.value, autofocus: !!i.checked }, h("span", { className: "check" }, i.checked ? "✓" : ""), i.label);
    if (i.checked) b.setAttribute("aria-current", "true");
    return b;
  }))], []);
}

// --- messages --------------------------------------------------------------------------------------

let toastTimer = 0;
export const canUndoToast = (): boolean => document.querySelector(".toast button")?.textContent === "Undo";
/** Undoes what the message on screen offers to undo (Ctrl+Z where there is no card to undo in). */
export function undoToast(): void {
  const b = document.querySelector<HTMLButtonElement>(".toast button");
  if (b?.textContent === "Undo") b.click();
}

/** A message that stays while something long runs. `update` returns false once it was cancelled. */
export function progress(text: string): { update(text: string): boolean; done(): void } {
  let running = true;
  toast(text, { label: "Cancel", on: () => (running = false) });
  clearTimeout(toastTimer);
  const t = document.querySelector(".toast")!;
  t.querySelector(".icon-button")!.remove(); // it stays until it is done or cancelled
  return {
    update: (s) => {
      if (running && t.isConnected) t.firstElementChild!.textContent = s;
      return running;
    },
    done: () => t.remove(),
  };
}

/** A short message at the bottom, optionally with something to do about it. */
export function toast(text: string, action?: { label: string; on: () => void }): void {
  document.querySelector(".toast")?.remove();
  clearTimeout(toastTimer);
  const t = h("div", { className: "toast", data: { keepFocus: "" } }, h("span", {}, text));
  t.setAttribute("role", "status");
  const x = iconButton("close", "Dismiss", () => t.remove());
  if (action) t.append(h("button", { onclick: () => { t.remove(); action.on(); } }, action.label));
  t.append(x);
  document.body.append(t);
  toastTimer = window.setTimeout(() => t.remove(), action ? 9000 : Math.max(3500, text.length * 70)); // long ones take longer to read
}
