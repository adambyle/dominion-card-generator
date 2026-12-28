import { expect, it } from "vitest";
import { initials, oncePerName } from "./people";

it("makes initials of names", () => {
  expect(["adaedit", "Bob", "ada lovelace", "ada_b.c", "x", "émile-zola", "42nd", "__"].map(initials)).toEqual(["AD", "BO", "AL", "AB", "X", "ÉZ", "42", "__"]);
});

it("shows a person with two computers once", () => {
  const p = (name: string, client: string) => ({ name, client, color: 0, at: {} });
  expect(oncePerName([p("a", "1"), p("b", "2"), p("a", "3")]).map((x) => x.client)).toEqual(["1", "2"]);
});
