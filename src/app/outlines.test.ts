import { describe, expect, it } from "vitest";
import { minionFont, timesFont } from "../render/fonts";
import { parseFont, writeSvg } from "./outlines";
import { PdfPage, writePdf } from "./pdf";

describe("outlines", () => {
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
