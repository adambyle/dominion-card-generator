import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32 as nodeCrc } from "node:zlib";
import { expect, it } from "vitest";
import { crc32, uniqueNames, unzip, Zip } from "./zip";

// bsdtar comes with Windows and macOS; it checks every checksum. Linux has another tar, which can't read ZIP files:
// there it is in the package libarchive-tools
const TAR = process.platform === "win32" ? "C:/Windows/System32/tar.exe" : "bsdtar";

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
    const list = execFileSync(TAR, ["-xOf", file, "B.png"], { maxBuffer: 1e6 });
    expect(list.length).toBe(70_000);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

it("reads a ZIP another program made, compressed and in folders", async () => {
  const dir = mkdtempSync(join(tmpdir(), "dcg-zip-"));
  try {
    for (const d of ["x", "__MACOSX"]) mkdirSync(join(dir, d));
    writeFileSync(join(dir, "x", "a.txt"), "moon ".repeat(2000));
    writeFileSync(join(dir, "__MACOSX", "._a.txt"), "no");
    execFileSync(TAR, ["-a", "-cf", "a.zip", "x", "__MACOSX"], { cwd: dir });
    const files = await unzip(new Blob([readFileSync(join(dir, "a.zip"))]));
    expect(files.map((f) => f.name)).toEqual(["x/a.txt"]);
    expect(await files[0]!.blob.text()).toBe("moon ".repeat(2000));
  } finally {
    rmSync(dir, { recursive: true });
  }
  await expect(unzip(new Blob(["not a zip at all, but long enough to look"]))).rejects.toThrow(/damaged/);
});

it("gives cards with the same name different files", () => {
  expect(uniqueNames(["Moon", "moon", "Sun", "Moon"], ".png")).toEqual(["Moon.png", "moon (2).png", "Sun.png", "Moon (3).png"]);
});
