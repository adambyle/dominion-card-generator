// Which files hold text that people read, and what to call them.

import { readdirSync, readFileSync } from "node:fs";
import { findInCode, findInHtml, findInText } from "./catalog.ts";
import type { Found } from "./shared.ts";

const list = (dir: string): string[] => (readdirSync(dir, { recursive: true }) as string[]).map((f) => `${dir}/${f.replaceAll("\\", "/")}`);

/** All of them. Of what agents read, the guide, the rules and the rulings are left out: other people wrote those. */
export function textFiles(): string[] {
  const code = ["src", "server", "functions"].flatMap(list).filter((f) => f.endsWith(".ts") && !/\.(test|d)\.ts$|^src\/dev\/|^server\/testing\.ts$/.test(f)).sort();
  const pages = readdirSync(".").filter((f) => f.endsWith(".html") && !/^(dashboard|text)\.html$/.test(f)).sort();
  return [...pages, "vite.config.ts", ...code, "server/skill/skill.txt", "server/skill/roles.txt", "README.md", ...list("docs").filter((f) => f.endsWith(".md")).sort()];
}

export function findIn(file: string, src = readFileSync(file, "utf8")): Found {
  if (file.endsWith(".html")) return findInHtml(file, src);
  if (/\.(md|txt)$/.test(file)) return findInText(file, src);
  if (file !== "vite.config.ts") return findInCode(file, src);
  // only the page for addresses that don't exist
  const from = src.indexOf("<!doctype html>"), to = src.indexOf("</html>", from);
  return from < 0 ? { entries: [], compared: [] } : findInHtml(file, src, from, to);
}

const DATA = /^src\/(render|text|usage)\/|^src\/editor\/(languages|wording|model|shortcuts)|^src\/library\/(realcards|clean|sheet|partners|randomizer)|^server\/(stats|names)/;
/** The lists of text, in order. */
export function groupOf(file: string): string {
  if (/\.md$/.test(file)) return "Documentation";
  if (/\.txt$|^server\/(mcp|edit|knowledge|looked|uploads|rpc|drawing|usage)\.ts$|^src\/library\/patch\.ts$/.test(file)) return "What agents read";
  if (DATA.test(file)) return "Words on cards";
  if (/^(server|functions)\//.test(file)) return "Emails and server messages";
  if (file.startsWith("src/admin/") || file === "admin.html") return "Admin page";
  return file.endsWith(".html") || file === "vite.config.ts" ? "Pages" : "The app";
}
