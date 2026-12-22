import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32 as nodeCrc } from "node:zlib";
import { expect, it } from "vitest";
import { crc32, uniqueNames, Zip } from "./zip";

it("computes checksums like zlib", () => {
  const bytes = new TextEncoder().encode("Moon Queen — 123456789");
  expect(crc32(bytes)).toBe(nodeCrc(bytes));
});

it("writes a file other programs can read", async () => {
  const zip = new Zip(new Date(2026, 11, 21, 13, 30));
  await zip.add("Café.png", new Blob(["first"]));
  await zip.add("B.png", new Blob([new Uint8Array(70_000).fill(7)]));
  const dir = mkdtempSync(join(tmpdir(), "dcg-zip-"));
  try {
    const file = join(dir, "a.zip");
    writeFileSync(file, new Uint8Array(await zip.finish().arrayBuffer()));
    // bsdtar comes with Windows and macOS; it checks every checksum
    const list = execFileSync(process.platform === "win32" ? "C:/Windows/System32/tar.exe" : "tar", ["-xOf", file, "B.png"], { maxBuffer: 1e6 });
    expect(list.length).toBe(70_000);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

it("gives cards with the same name different files", () => {
  expect(uniqueNames(["Moon", "moon", "Sun", "Moon"], ".png")).toEqual(["Moon.png", "moon (2).png", "Sun.png", "Moon (3).png"]);
});
