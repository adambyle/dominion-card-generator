// Print sheets: a PDF with cards at the size of real ones, ready to cut.

import type { EditorDoc } from "../editor/model";
import { shapeOf } from "../editor/model";
import type { CardRecord } from "../library/library";
import { CARD_MM, copiesOf, gridFor, PAPERS, perPage, type Paper, type SheetOptions } from "../library/sheet";
import { EncoderPool } from "./encoder";
import { PdfPage, writePdf, type Picture } from "./pdf";
import { h } from "./ui";

/** Printing is hidden for now (the user's decision); true brings back its menu entries and Ctrl+P. */
export const PRINTING: boolean = false;

export interface PrintOptions extends SheetOptions {
  /** Of each card; null = as many as the game would have. */
  copies: number | null;
}

const PREF = "dcg.print";

function remembered(): PrintOptions {
  // paper: Letter in North America, A4 elsewhere
  const or: PrintOptions = { paper: /-(US|CA|MX|PH)$/.test(navigator.language) ? "letter" : "a4", bleed: 0, marks: true, copies: 1 };
  try {
    const v = JSON.parse(localStorage.getItem(PREF) ?? "{}") as Partial<PrintOptions>;
    return {
      paper: v.paper && v.paper in PAPERS ? v.paper : or.paper, bleed: v.bleed === 2 ? 2 : 0, marks: v.marks ?? or.marks,
      copies: v.copies === null ? null : Math.max(1, Math.min(60, Math.round(Number(v.copies)) || 1)),
    };
  } catch {
    return or;
  }
}

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

export function askPrint(cards: readonly CardRecord[], all: readonly CardRecord[]): Promise<PrintOptions | null> {
  const o = remembered();
  const paper = h("select", {}, ...Object.entries(PAPERS).map(([k, p]) => new Option(p.name, k)));
  const game = h("input", { type: "checkbox", checked: o.copies === null });
  const copies = h("input", { type: "number", min: "1", max: "60", value: String(o.copies ?? 1) });
  const bleed = h("input", { type: "checkbox", checked: o.bleed > 0 });
  const marks = h("input", { type: "checkbox", checked: o.marks });
  const sum = h("p", { className: "summary" });
  sum.setAttribute("role", "status");
  paper.value = o.paper;
  const read = (): PrintOptions => ({
    paper: paper.value as Paper, bleed: bleed.checked ? 2 : 0, marks: marks.checked,
    copies: game.checked ? null : Math.max(1, Math.min(60, Math.round(copies.valueAsNumber) || 1)),
  });
  const update = () => {
    const now = read(), n = copiesOf(cards, all, now.copies).reduce((a, b) => a + b, 0), per = perPage(gridFor(now));
    copies.disabled = game.checked;
    sum.textContent = `${count(n, "card")} on ${count(Math.ceil(n / per), "page")}, ${per} to a page`;
  };
  return new Promise((ok) => {
    const form = h("form", { method: "dialog" },
      h("h2", {}, cards.length === 1 ? "Print this card" : `Print ${cards.length} cards`),
      h("div", { className: "fields" },
        h("label", {}, "Paper", paper), h("label", {}, "Copies of each", copies),
        h("label", { className: "check" }, game, "As many as the game has (10, or 12 of a Victory card)"),
        h("label", { className: "check" }, marks, "Cut marks in the margins"),
        h("label", { className: "check" }, bleed, "2 mm of black around each card, for easier cutting")),
      sum,
      h("p", { className: "note" }, "Cards come out at their real size, 59 × 91 mm. Print at 100% or “Actual size”."),
      h("div", { className: "buttons" }, h("button", { type: "submit", value: "ok", className: "primary", autofocus: true }, "Save PDF"), h("button", { onclick: () => d.close("") }, "Cancel")));
    const d = h("dialog", { data: { keepFocus: "" } }, form);
    form.addEventListener("input", update);
    d.addEventListener("close", () => {
      d.remove();
      if (d.returnValue !== "ok") return ok(null);
      const chosen = read();
      localStorage.setItem(PREF, JSON.stringify(chosen));
      ok(chosen);
    });
    document.body.append(d);
    update();
    d.showModal();
  });
}

/** Makes the PDF; null when cancelled. `step` hears of each card, and returns false to stop. */
export async function makeSheets(
  cards: { doc: EditorDoc; copies: number }[], o: SheetOptions, draw: (doc: EditorDoc) => Promise<HTMLCanvasElement>, step: (done: number) => boolean,
): Promise<Blob | null> {
  const pictures: Picture[] = [];
  const pool = new EncoderPool("image/jpeg");
  try {
    const files: { width: number; height: number; file: Promise<Blob> }[] = [];
    for (const [i, { doc }] of cards.entries()) {
      if (!step(i)) return null;
      const c = await draw(doc);
      files.push({ width: c.width, height: c.height, file: (await pool.encode(await createImageBitmap(c))).result });
      c.width = 0; // gives its memory back at once
    }
    for (const { width, height, file } of files) pictures.push({ width, height, data: new Uint8Array(await (await file).arrayBuffer()) });
  } finally {
    pool.close();
  }
  const g = gridFor(o), per = perPage(g), { w, h: high } = CARD_MM;
  const pages: PdfPage[] = [];
  const places = cards.flatMap(({ doc, copies }, i) => Array.from({ length: copies }, () => ({ i, turned: shapeOf(doc) === "landscape" })));
  places.forEach(({ i, turned }, k) => {
    if (k % per === 0) pages.push(new PdfPage(g.w, g.h));
    const page = pages.at(-1)!, x = g.xs[(k % per) % g.xs.length]!, y = g.ys[Math.floor((k % per) / g.xs.length)]!;
    // the picture is a little narrower than a real card, whose black border makes up for it
    const { width, height } = pictures[i]!, pw = turned ? (high * height) / width : (high * width) / height;
    page.box(x - o.bleed, y - o.bleed, w + 2 * o.bleed, high + 2 * o.bleed);
    page.image(i, x + (w - pw) / 2, y, pw, high, turned);
  });
  if (o.marks) {
    const [x0, x1, y0, y1] = [g.xs[0]! - o.bleed, g.xs.at(-1)! + w + o.bleed, g.ys[0]! - o.bleed, g.ys.at(-1)! + high + o.bleed];
    for (const p of pages) {
      for (const x of new Set(g.xs.flatMap((v) => [v, v + w]))) p.line(x, y0 - 3, x, y0 - 0.5), p.line(x, y1 + 0.5, x, y1 + 3);
      for (const y of new Set(g.ys.flatMap((v) => [v, v + high]))) p.line(x0 - 3, y, x0 - 0.5, y), p.line(x1 + 0.5, y, x1 + 3, y);
    }
  }
  return writePdf(pages, pictures);
}
