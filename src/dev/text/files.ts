// Which files hold text that people read, and what to call them.

import { readdirSync, readFileSync } from "node:fs";
import { findInCode, findInHtml } from "./catalog.ts";
import type { Found } from "./shared.ts";

const list = (dir: string): string[] => (readdirSync(dir, { recursive: true }) as string[]).map((f) => `${dir}/${f.replaceAll("\\", "/")}`);

/** Files in the order of the list of all text. Agents read what the last ones say; it is never on the screen. */
export function textFiles(): string[] {
  const code = ["src", "server", "functions"].flatMap(list).filter((f) => f.endsWith(".ts") && !/\.(test|d)\.ts$|^src\/dev\/|^server\/testing\.ts$/.test(f)).sort();
  const pages = readdirSync(".").filter((f) => f.endsWith(".html") && !/^(dashboard|text)\.html$/.test(f)).sort();
  return [...pages, "vite.config.ts", ...code.filter((f) => f === "src/main.ts"), ...code.filter((f) => f !== "src/main.ts")];
}

export function findIn(file: string, src = readFileSync(file, "utf8")): Found {
  if (file.endsWith(".html")) return findInHtml(file, src);
  if (file !== "vite.config.ts") return findInCode(file, src);
  // only the page for addresses that don't exist
  const from = src.indexOf("<!doctype html>"), to = src.indexOf("</html>", from);
  return from < 0 ? { entries: [], compared: [] } : findInHtml(file, src, from, to);
}

const DATA = /^src\/(render|text|usage)\/|^src\/editor\/(languages|wording|model)|^src\/library\/(realcards|clean|sheet)|^server\/(stats|names)/;
/** Where the list of all text puts a file. */
export function groupOf(file: string): string {
  if (/^server\/(mcp|edit|knowledge|looked|uploads|rpc|drawing|usage)\.ts$|^src\/library\/patch\.ts$/.test(file)) return "Read by agents";
  if (DATA.test(file)) return "Words of the game, and words the code looks for";
  if (/^(server|functions)\//.test(file)) return "Answers of the server, and emails";
  if (file.startsWith("src/admin/") || file === "admin.html") return "Admin page";
  return file.endsWith(".html") || file === "vite.config.ts" ? "Pages" : "The app";
}
