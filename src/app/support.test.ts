import { expect, it } from "vitest";
import { supportText } from "./support";

const text = (paid: number, carried = 0) => supportText({ cost: 500, paid, carried, link: "" });
it("says what the server costs and how much is covered", () => {
  expect(text(0)).toEqual(["Server expenses this month: $5.00", "$0.00 covered"]);
  expect(text(-100)[1]).toBe("$0.00 covered");
  expect(text(100, 28)[1]).toBe("$1.28 covered");
  expect(text(0, 900)[1]).toBe("$9.00 covered");
});
