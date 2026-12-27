import { expect, it } from "vitest";
import { supportText } from "./support";

const text = (paid: number, carried = 0) => supportText({ cost: 500, paid, carried, link: "" });
it("says what is missing", () => {
  expect(text(0)).toContain("costs $5.00 this month. Nothing has been contributed yet.");
  expect(text(-100)).toContain("Nothing has been contributed yet.");
  expect(text(100, 28)).toContain("About $1.28 of that");
  expect(text(499)).toContain("help with the rest");
});
it("says when nothing is needed", () => {
  expect(text(500)).toContain("No support is needed");
  expect(text(0, 900)).toContain("No support is needed");
});
