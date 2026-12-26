// A line of the text about a card, as the Rules view and the page of a shared set show it.

import { textOf } from "../editor/edit";
import type { Node as TextNode } from "../editor/model";
import { h } from "./ui";

export interface SymbolPicture {
  src: string;
  /** Compared to the text. */
  height: number;
}

/** `on`: its number is being typed. */
export function lineElement(bullet: boolean, parts: readonly { n: TextNode; b: boolean; on?: boolean; pic: SymbolPicture | null }[]): HTMLElement {
  const el = h("div", { className: bullet ? "bullet" : "" });
  let run = "", now = { b: false, i: false };
  const flush = () => {
    if (!run) return;
    let part: Node = document.createTextNode(run);
    if (now.i) part = h("i", {}, part);
    if (now.b) part = h("b", {}, part);
    el.append(part);
    run = "";
  };
  for (const { n, b, on, pic } of parts) {
    const next = { b, i: !!n.i };
    if (n.t === "s" || next.b !== now.b || next.i !== now.i) flush();
    now = next;
    if (n.t === "c") {
      run += n.c;
      continue;
    }
    const img = h("img", { src: pic?.src ?? "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1' height='1'/%3E", alt: textOf([n]) || "symbol", draggable: false, className: on ? "on" : "" });
    img.style.height = `${pic?.height ?? 1}em`;
    el.append(img);
  }
  flush();
  if (!parts.length) el.append(h("br"));
  return el;
}
