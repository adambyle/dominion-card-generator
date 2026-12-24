// Writes PDF files of JPEG pictures, rectangles, lines and filled shapes: what cards and print sheets
// need, and no more.
// Lengths are in millimeters, from the top left.

import type { Shape } from "./outlines";

export interface Picture {
  /** JPEG bytes (RGB). */
  data: Uint8Array;
  width: number;
  height: number;
}

const PT = 72 / 25.4;
const n = (v: number) => String(+v.toFixed(3));
/** The colors text has: #rrggbb, as a canvas gives them. */
const rgb = (hex: string) => [1, 3, 5].map((i) => n((parseInt(hex.slice(i, i + 2), 16) || 0) / 255)).join(" ");

export class PdfPage {
  readonly ops: string[] = [];
  readonly pictures = new Set<number>();
  constructor(readonly w: number, readonly h: number) {}

  /** Fills a rectangle with black. */
  box(x: number, y: number, w: number, h: number): void {
    this.ops.push(`0 g ${n(x * PT)} ${n((this.h - y - h) * PT)} ${n(w * PT)} ${n(h * PT)} re f`);
  }

  /** Fills shapes, whose pixels are `k` mm large, from the point x, y. */
  shapes(shapes: readonly Shape[], x: number, y: number, k: number): void {
    const at = (v: number, i: number) => n(i % 2 ? (this.h - y - v * k) * PT : (x + v * k) * PT);
    const op = { M: "m", L: "l", C: "c", Z: "h" };
    for (const { color, path } of shapes) {
      this.ops.push(`${rgb(color)} rg`, ...path.map(([c, ...v]) => [...v.map((p, i) => at(p as number, i)), op[c]].join(" ")), "f");
    }
  }

  line(x0: number, y0: number, x1: number, y1: number): void {
    this.ops.push(`0.25 w 0 G ${n(x0 * PT)} ${n((this.h - y0) * PT)} m ${n(x1 * PT)} ${n((this.h - y1) * PT)} l S`);
  }

  /** Puts a picture (its index in the file) into a rectangle, on its side with `turn`:
   *  its top to the right (1) or to the left (-1). */
  image(i: number, x: number, y: number, w: number, h: number, turn: 0 | 1 | -1 = 0): void {
    this.pictures.add(i);
    const [X, Y, W, H] = [x * PT, (this.h - y - h) * PT, w * PT, h * PT];
    const m = turn === 1 ? [0, -H, W, 0, X, Y + H] : turn ? [0, H, -W, 0, X + W, Y] : [W, 0, 0, H, X, Y];
    this.ops.push(`q ${m.map(n).join(" ")} cm /P${i} Do Q`);
  }
}

export function writePdf(pages: readonly PdfPage[], pictures: readonly Picture[]): Blob {
  const parts: BlobPart[] = [];
  const offsets: number[] = [];
  let at = 0;
  const bytes = new TextEncoder();
  const add = (p: string | Uint8Array) => {
    const b = typeof p === "string" ? bytes.encode(p) : p;
    parts.push(b as Uint8Array<ArrayBuffer>);
    at += b.length;
  };
  const object = (id: number, dict: string, stream?: string | Uint8Array) => {
    offsets[id] = at;
    add(`${id} 0 obj\n${dict}\n`);
    if (stream !== undefined) {
      add("stream\n");
      add(stream);
      add("\nendstream\n");
    }
    add("endobj\n");
  };
  // 1 catalog, 2 page tree, then the pictures, then each page and what is on it
  const pic = (i: number) => 3 + i, page = (i: number) => 3 + pictures.length + 2 * i;
  add("%PDF-1.4\n");
  add(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])); // marks the file as binary
  object(1, "<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>");
  object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${page(i)} 0 R`).join(" ")}] >>`);
  pictures.forEach((p, i) => object(pic(i), `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.data.length} >>`, p.data));
  pages.forEach((p, i) => {
    const ops = p.ops.join("\n");
    object(page(i), `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(p.w * PT)} ${n(p.h * PT)}] /Contents ${page(i) + 1} 0 R /Resources << /XObject << ${[...p.pictures].map((k) => `/P${k} ${pic(k)} 0 R`).join(" ")} >> >> >>`);
    object(page(i) + 1, `<< /Length ${bytes.encode(ops).length} >>`, ops);
  });
  const table = at, count = offsets.length;
  add(`xref\n0 ${count}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`);
  add(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`);
  return new Blob(parts, { type: "application/pdf" });
}
