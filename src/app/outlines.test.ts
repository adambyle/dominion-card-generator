import type { Font } from "opentype.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { minionFont, timesFont } from "../render/fonts";
import { parseFont, recordText, writeSvg } from "./outlines";
import { PdfPage, writePdf } from "./pdf";

afterEach(() => void vi.unstubAllGlobals());

describe("outlines", () => {
  it("paints text that a symbol covers without the symbol's shadow", () => {
    const painted: string[] = [];
    class Context {
      font = '400 80px "DCG Times"'; fillStyle = "#000000"; textAlign = "left"; textBaseline = "alphabetic"; shadowColor = "transparent";
      canvas = { width: 1000, height: 1000 };
      private was: string[] = [];
      save() { this.was.push(this.shadowColor); }
      restore() { this.shadowColor = this.was.pop()!; }
      getTransform() { return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }; }
      setTransform() {}
      measureText(s: string) { return { width: 50 * s.length }; }
      fillText(s: string) { painted.push(`${s} ${this.shadowColor}`); }
      drawImage() { painted.push(`picture ${this.shadowColor}`); }
    }
    vi.stubGlobal("CanvasRenderingContext2D", Context);
    const glyph = { getPath: (x: number, y: number) => ({ commands: [{ type: "M", x, y }, { type: "L", x: x + 40, y: y - 40 }, { type: "Z" }] }) };
    const font = { charToGlyphIndex: () => 1, charToGlyph: () => glyph } as unknown as Font;
    const ctx = new Context() as unknown as CanvasRenderingContext2D, text = recordText(ctx, new Map([["DCG Times 400", font]]));
    ctx.fillText("under", 100, 100);
    ctx.fillText("apart", 100, 500);
    ctx.shadowColor = "black";
    ctx.drawImage({} as ImageBitmap, 100, 40, 100, 100);
    expect(painted).toEqual(["under transparent", "picture black"]);
    expect(text.finish()[0]!.path).toHaveLength(15); // the other text is still an outline
  });

  it("reads the app's font strings, also as the canvas writes them back", () => {
    expect(parseFont(timesFont({ size: 82.4, bold: true, italic: true }))).toEqual({ key: "DCG Times 700 italic", size: 82.4 });
    expect(parseFont(timesFont({ size: 60, bold: false, italic: false }))).toEqual({ key: "DCG Times 400", size: 60 });
    expect(parseFont('60px "DCG Times"')).toEqual({ key: "DCG Times 400", size: 60 });
    expect(parseFont('italic bold 60px "DCG Times"')).toEqual({ key: "DCG Times 700 italic", size: 60 });
    expect(parseFont(minionFont(90))).toEqual({ key: "DCG Minion Black 900", size: 90 });
  });

  it("writes an SVG with the text as paths", () => {
    const svg = writeSvg('Cat & "Dog" <1>', 100, 160, "data:image/jpeg;base64,AA", [{ color: "#000000", path: [["M", 1, 2], ["L", 3.456, 4], ["C", 1, 2, 3, 4, 5, -6], ["Z"]] }]);
    expect(svg).toContain('<path fill="#000000" d="M1 2L3.46 4C1 2 3 4 5 -6Z"/>');
    expect(svg).toContain("<title>Cat &#38; &#34;Dog&#34; &#60;1&#62;</title>");
  });

  it("writes shapes into a PDF from the bottom left, in points", async () => {
    const page = new PdfPage(25.4, 50.8);
    page.shapes([{ color: "#ff0000", path: [["M", 0, 0], ["L", 254, 508], ["Z"]] }], 0, 0, 0.1);
    expect(page.ops).toEqual(["1 0 0 rg", "0 144 m", "72 0 l", "h", "f"]);
    expect(await writePdf([page], []).text()).toContain("/MediaBox [0 0 72 144]");
  });
});
