// A line of the text about a card, as the Rules view and the page of a shared set show it.

import { textOf } from "../editor/edit";
import type { Node as TextNode } from "../editor/model";
import { numeralSize, SYMBOL_ASPECT } from "../text/layout";
import { isOwnSym, type Sym } from "../text/markup";
import { drawSymbol, NUMERAL, ownSymbol, placeNumber, type SymbolImages, type SymbolSizes } from "../text/paint";
import { h } from "./ui";

export interface SymbolPicture {
  src: string;
  /** Compared to the text. */
  height: number;
}

/** A symbol with its number, as it stands in a line. Its picture has to be loaded. */
export function pictureOf(images: SymbolImages, sizes: SymbolSizes | undefined, sym: Sym, value: string): SymbolPicture {
  const { aspect, size } = isOwnSym(sym) ? ownSymbol(images, sizes, sym) : { aspect: SYMBOL_ASPECT[sym], size: 1 };
  const H = 96, w = Math.max(1, Math.round(H * aspect)), c = h("canvas", { width: w, height: H }), g = c.getContext("2d")!, number = value ? numeralSize(sym, H) : 0;
  if (number) {
    // the mark of a cost ("10*") reaches over the edge
    const n = placeNumber(g, value, number, w / 2 + (isOwnSym(sym) ? 0 : w * NUMERAL[sym].dx), H / 2);
    c.width = Math.max(w, Math.ceil(n.x0 + n.advances.at(-1)!));
  }
  if (images[sym]) drawSymbol(g, images, sym, value, w / 2, H / 2, w, H, number);
  return { src: c.toDataURL(), height: 1.45 * size };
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
