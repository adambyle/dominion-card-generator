import { expect, it } from "vitest";
import { supportText } from "./support";

const text = (paid: number, carried = 0) => supportText({ cost: 500, paid, carried, link: "" }).join(" ");
it("says how much is covered, and thanks for it", () => {
  expect(text(0)).toBe("The server costs $5.00 this month. $0.00 covered this month. If you like the app, you can help.");
  expect(text(-100)).toContain("$0.00 covered this month. If");
  expect(text(100, 28)).toBe("The server costs $5.00 this month. $1.28 covered this month. Thanks so much! If you like the app, you can help with the rest.");
});
it("says when nothing is needed", () => {
  expect(text(499)).not.toContain("No more support");
  expect(text(500)).toContain("$5.00 covered this month. Thanks so much! No more support is needed.");
  expect(text(0, 900)).toContain("No more support is needed");
});
