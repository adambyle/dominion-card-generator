// Text as outlines, for SVG and PDF: the card is drawn as always, but its text, the rules between
// paragraphs and the × of a value are written down as shapes instead of being painted. What is left on
// the canvas is the picture they lie on.
//
// Text that can't be an outline is painted after all: letters the card fonts don't have (the browser
// takes them from another font), and text that something is drawn over.

import type { Font } from "opentype.js";
import { FONT_BASE } from "../assets/paths";
import { FONT_FILES } from "../render/fonts";

/** A filled shape: SVG path commands, in the card's pixels. All coordinates are absolute. */
export interface Shape {
  color: string;
  path: PathStep[];
}
export type PathStep = ["M" | "L", number, number] | ["C", number, number, number, number, number, number] | ["Z"];

/** The card fonts by family, weight and style, read when first needed. */
let fonts: Promise<Map<string, Font>> | null = null;
const keyOf = (family: string, weight: string, italic: boolean) => `${family} ${weight}${italic ? " italic" : ""}`;

export function loadOutlines(): Promise<Map<string, Font>> {
  fonts ??= import("opentype.js").then(async ({ parse }) => new Map(await Promise.all(FONT_FILES.map(async ([family, file, d]) => {
    const r = await fetch(`${FONT_BASE}/${encodeURIComponent(file)}`);
    if (!r.ok) throw new Error(`Couldn't load the font ${file}.`);
    return [keyOf(family, d.weight!, d.style === "italic"), parse(await r.arrayBuffer())] as const;
  }))));
  fonts.catch(() => (fonts = null)); // try again next time
  return fonts;
}

/** The font of a canvas font string as this app writes them: `italic 700 80px "DCG Times"`. */
export function parseFont(font: string): { key: string; size: number } | null {
  const m = /^(italic )?(?:(\d+|bold|normal) )?([\d.]+)px "?([^"]+?)"?$/.exec(font);
  if (!m) return null;
  const weight = m[2] === "bold" ? "700" : !m[2] || m[2] === "normal" ? "400" : m[2];
  return { key: keyOf(m[4]!, weight, !!m[1]), size: +m[3]! };
}

interface Box { x0: number; y0: number; x1: number; y1: number }
interface Item extends Shape { box: Box; paint(): void }

const boxOfPath = (path: PathStep[]): Box => {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const s of path) {
    for (let i = 1; i < s.length; i += 2) {
      const x = s[i] as number, y = s[i + 1] as number;
      b.x0 = Math.min(b.x0, x), b.y0 = Math.min(b.y0, y), b.x1 = Math.max(b.x1, x), b.y1 = Math.max(b.y1, y);
    }
  }
  return b;
};

/** Makes the context write its text down. `finish` gives the shapes and makes the context normal again. */
export function recordText(ctx: CanvasRenderingContext2D, fonts: ReadonlyMap<string, Font>): { finish(): Shape[] } {
  let items: Item[] = [];
  const real = CanvasRenderingContext2D.prototype;

  const map = (m: DOMMatrix) => (x: number, y: number): [number, number] => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];
  /** Notes a shape, and how to paint it later if something covers it. */
  const note = (path: PathStep[], paint: () => void) => {
    if (!path.length) return;
    const m = ctx.getTransform(), { font, fillStyle, textAlign, textBaseline } = ctx;
    items.push({
      color: String(fillStyle), path, box: boxOfPath(path),
      paint: () => {
        ctx.save();
        ctx.setTransform(m);
        // what covers it may be a symbol with its shadow set already
        Object.assign(ctx, { font, fillStyle, textAlign, textBaseline, shadowColor: "transparent" });
        paint();
        ctx.restore();
      },
    });
  };
  const polygon = (points: [number, number][]): PathStep[] => {
    const at = map(ctx.getTransform());
    return [...points.map(([x, y], i): PathStep => [i ? "L" : "M", ...at(x, y)]), ["Z"]];
  };

  ctx.fillText = (text: string, x: number, y: number) => {
    const f = parseFont(ctx.font), font = f && fonts.get(f.key);
    if (!font || [...text].some((c) => !/\s/.test(c) && !font.charToGlyphIndex(c))) return real.fillText.call(ctx, text, x, y);
    const width = ctx.measureText(text).width, left = ctx.textAlign === "center" ? x - width / 2 : ctx.textAlign === "right" ? x - width : x;
    const at = map(ctx.getTransform()), path: PathStep[] = [];
    // each letter where the browser puts it, so that spacing and kerning are exactly the drawn ones
    const letters = [...text];
    let before = "";
    for (const c of letters) {
      const x0 = left + ctx.measureText(before + c).width - ctx.measureText(c).width;
      before += c;
      if (/\s/.test(c)) continue;
      let from: [number, number] = [0, 0];
      for (const s of font.charToGlyph(c).getPath(x0, y, f.size).commands) {
        if (s.type === "Z") path.push(["Z"]);
        else if (s.type === "C") path.push(["C", ...at(s.x1, s.y1), ...at(s.x2, s.y2), ...at(s.x, s.y)]);
        else if (s.type === "Q") {
          // PDF has no quadratic curves
          const third = (a: number, b: number) => a + ((b - a) * 2) / 3;
          path.push(["C", ...at(third(from[0], s.x1), third(from[1], s.y1)), ...at(third(s.x, s.x1), third(s.y, s.y1)), ...at(s.x, s.y)]);
        } else path.push([s.type, ...at(s.x, s.y)]);
        if (s.type !== "Z") from = [s.x, s.y];
      }
    }
    note(path, () => real.fillText.call(ctx, text, x, y));
  };

  ctx.fillRect = (x: number, y: number, w: number, h: number) => {
    if (w >= ctx.canvas.width && h >= ctx.canvas.height) return real.fillRect.call(ctx, x, y, w, h); // the card's background
    note(polygon([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]), () => real.fillRect.call(ctx, x, y, w, h));
  };

  // the × is stroked: each line becomes a thin rectangle
  let lines: [number, number, number, number][] = [], pen: [number, number] = [0, 0];
  ctx.beginPath = () => {
    lines = [];
    real.beginPath.call(ctx);
  };
  ctx.moveTo = (x: number, y: number) => {
    pen = [x, y];
    real.moveTo.call(ctx, x, y);
  };
  ctx.lineTo = (x: number, y: number) => {
    lines.push([...pen, x, y]);
    pen = [x, y];
    real.lineTo.call(ctx, x, y);
  };
  ctx.stroke = () => {
    const w = ctx.lineWidth / 2;
    for (const [x0, y0, x1, y1] of lines) {
      const d = Math.hypot(x1 - x0, y1 - y0), nx = (-(y1 - y0) / d) * w, ny = ((x1 - x0) / d) * w;
      const corners: [number, number][] = [[x0 + nx, y0 + ny], [x1 + nx, y1 + ny], [x1 - nx, y1 - ny], [x0 - nx, y0 - ny]];
      note(polygon(corners), () => {
        real.beginPath.call(ctx);
        corners.forEach(([x, y], i) => (i ? real.lineTo : real.moveTo).call(ctx, x, y));
        (real.fill as () => void).call(ctx);
      });
    }
  };

  ctx.drawImage = ((...a: [CanvasImageSource, ...number[]]) => {
    const [x, y, w, h] = a.length > 5 ? a.slice(5) as number[] : [a[1], a[2], a[3] ?? 0, a[4] ?? 0] as number[];
    if (items.length && w && h) {
      const at = map(ctx.getTransform());
      // symbols are round: the corners of their pictures cover nothing
      const [ex, ey] = [0.1 * w, 0.1 * h];
      const b = boxOfPath([[x! + ex, y! + ey], [x! + w - ex, y! + ey], [x! + ex, y! + h - ey], [x! + w - ex, y! + h - ey]].map(([p, q]): PathStep => ["L", ...at(p!, q!)]));
      const covered = (i: Item) => i.box.x0 < b.x1 && i.box.x1 > b.x0 && i.box.y0 < b.y1 && i.box.y1 > b.y0;
      for (const i of items) if (covered(i)) i.paint();
      items = items.filter((i) => !covered(i));
    }
    (real.drawImage as (...p: unknown[]) => void).apply(ctx, a);
  }) as typeof ctx.drawImage;

  return {
    finish() {
      for (const k of ["fillText", "fillRect", "beginPath", "moveTo", "lineTo", "stroke", "drawImage"] as const) delete (ctx as Partial<CanvasRenderingContext2D>)[k];
      // one path per color, in order
      const out: Shape[] = [];
      for (const { color, path } of items) {
        if (out.at(-1)?.color === color) out.at(-1)!.path.push(...path);
        else out.push({ color, path: [...path] });
      }
      return out;
    },
  };
}

const n = (v: number) => String(+v.toFixed(2));
const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** An SVG picture of a card: the image of everything but the text (as a data address), and the text over it. */
export function writeSvg(title: string, width: number, height: number, image: string, shapes: readonly Shape[]): string {
  const paths = shapes.map(({ color, path }) => `<path fill="${escape(color)}" d="${path.map(([c, ...v]) => c + v.map((x) => n(x as number)).join(" ")).join("")}"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<title>${escape(title)}</title>
<image width="${width}" height="${height}" xlink:href="${image}"/>
${paths.join("\n")}
</svg>
`;
}
