import { expect, it } from "vitest";
import { supportText } from "./support";

const text = (paid: number, carried = 0) => supportText({ cost: 500, paid, carried, link: "" }).join(" ");
it("says how much is covered, and thanks for it", () => {
  expect(text(0)).toBe("Server cost this month: $5.00. $0.00 contributed. If you like the app, you can help.");
  expect(text(-100)).toContain("$0.00 contributed. If");
  expect(text(100, 28)).toBe("Server cost this month: $5.00. $1.28 contributed. Thanks so much! If you like the app, you can help with the rest.");
});
it("says when nothing is needed", () => {
  expect(text(499)).not.toContain("This month is covered");
  expect(text(500)).toContain("$5.00 contributed. Thanks so much! This month is covered.");
  expect(text(0, 900)).toContain("This month is covered");
});
