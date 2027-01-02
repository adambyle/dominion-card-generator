import { expect, it } from "vitest";
import { cleanSetParts } from "./clean";
import { mergeRules, readRules, renameSymbols, RULES_MOST, symbolsInRules, writeRules } from "./ruletext";

it("rules stay as they are through the text of a set", () => {
  for (const text of ["", "One line", "**Bold** and *italic*\n- a bullet\n- {coin:3}, {coin:4*} and {symbol:abc 2}\n\n\\- no bullet", "Ends with a line\n"]) expect(writeRules(readRules(text))).toBe(text);
});

it("symbols are found and renamed; those without a name go", () => {
  const text = "- {symbol:a 2} {symbol:b}\n{symbol:a}";
  expect(symbolsInRules(text)).toEqual(["own:a", "own:b"]);
  expect(renameSymbols(text, (id) => (id === "a" ? "x" : undefined))).toBe("- {symbol:x 2} \n{symbol:x}");
  expect(symbolsInRules(undefined)).toEqual([]);
});

it("rules changed in two places keep the new lines of both", () => {
  expect(mergeRules("A\nB", "A\nB", "A\nC")).toBe("A\nC");
  expect(mergeRules("A\nB", "A\nB2", "A\nB")).toBe("A\nB2");
  expect(mergeRules("A\nB", "A\nmine\nB", "A\nB\ntheirs")).toBe("A\nmine\nB\ntheirs");
  expect(mergeRules("A\nB", "A", "A\nB\ntheirs")).toBe("A\ntheirs");
  expect(mergeRules(undefined, "mine", "theirs").split("\n").sort()).toEqual(["mine", "theirs"]);
});

it("what isn't a text, or is empty, is no rules; older sets have none", () => {
  expect([cleanSetParts({}, () => true), cleanSetParts({ rules: 3 }, () => true), cleanSetParts({ rules: " \n" }, () => true)].map((s) => s.rules)).toEqual([undefined, undefined, undefined]);
  expect(cleanSetParts({ rules: "x".repeat(RULES_MOST + 5) }, () => true).rules).toHaveLength(RULES_MOST);
});
