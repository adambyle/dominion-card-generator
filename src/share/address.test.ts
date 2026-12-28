import { expect, it } from "vitest";
import { linkIn } from "./address";

it("finds the link in new and older addresses", () => {
  const at = (url: string) => linkIn(new URL(url, "https://cards.test"));
  expect(at("/share/ab12")).toBe("ab12");
  expect(at("/share/ab12/")).toBe("ab12");
  expect(at("/share/ab12#other")).toBe("ab12");
  expect(at("/share#ab12")).toBe("ab12");
  expect(at("/share.html#pab12")).toBe("pab12");
  expect(at("/share")).toBe("");
});
