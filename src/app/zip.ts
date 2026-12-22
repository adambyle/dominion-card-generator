// Writes and reads ZIP files. Files go in as they are: PNG images don't get smaller. Those made by other
// programs are read too.

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = TABLE[(c ^ b) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Little-endian numbers: [bytes, value] pairs. */
function record(...fields: [size: 2 | 4, value: number][]): Uint8Array<ArrayBuffer> {
  const v = new DataView(new ArrayBuffer(fields.reduce((n, [size]) => n + size, 0)));
  let at = 0;
  for (const [size, value] of fields) {
    if (size === 2) v.setUint16(at, value, true);
    else v.setUint32(at, value, true);
    at += size;
  }
  return new Uint8Array(v.buffer);
}

const UTF8 = 0x0800, VERSION = 20;

export class Zip {
  private readonly parts: BlobPart[] = [];
  private readonly index: BlobPart[] = [];
  private at = 0;
  private indexSize = 0;
  private count = 0;
  private readonly time: number;
  private readonly date: number;

  constructor(now = new Date()) {
    this.time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    this.date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  }

  async add(name: string, blob: Blob): Promise<void> {
    const file = new TextEncoder().encode(name);
    const crc = crc32(new Uint8Array(await blob.arrayBuffer()));
    const facts: [2 | 4, number][] = [[2, UTF8], [2, 0], [2, this.time], [2, this.date], [4, crc], [4, blob.size], [4, blob.size], [2, file.length], [2, 0]];
    this.parts.push(record([4, 0x04034b50], [2, VERSION], ...facts), file, blob);
    this.index.push(record([4, 0x02014b50], [2, VERSION], [2, VERSION], ...facts, [2, 0], [2, 0], [2, 0], [4, 0], [4, this.at]), file);
    this.at += 30 + file.length + blob.size;
    this.indexSize += 46 + file.length;
    this.count++;
  }

  finish(): Blob {
    const end = record([4, 0x06054b50], [2, 0], [2, 0], [2, this.count], [2, this.count], [4, this.indexSize], [4, this.at], [2, 0]);
    return new Blob([...this.parts, ...this.index, end], { type: "application/zip" });
  }
}

/** The files in a ZIP, without folders and what macOS adds. */
export async function unzip(zip: Blob): Promise<{ name: string; blob: Blob }[]> {
  const bad = new Error("That ZIP file is damaged, or of a kind this app can't read.");
  const v = new DataView(await zip.arrayBuffer());
  let end = v.byteLength - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw bad;
  const out: { name: string; blob: Blob }[] = [];
  try {
    let at = v.getUint32(end + 16, true);
    for (let n = v.getUint16(end + 10, true); n > 0; n--) {
      if (v.getUint32(at, true) !== 0x02014b50) throw bad;
      const method = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true), from = v.getUint32(at + 42, true);
      const [nameLen, extra, comment] = [28, 30, 32].map((o) => v.getUint16(at + o, true)) as [number, number, number];
      const name = new TextDecoder().decode(new Uint8Array(v.buffer, at + 46, nameLen));
      at += 46 + nameLen + extra + comment;
      if (/\/$|(^|\/)(__MACOSX\/|\._)/.test(name)) continue;
      const start = from + 30 + v.getUint16(from + 26, true) + v.getUint16(from + 28, true);
      if (v.getUint16(from + 6, true) & 1 || (method !== 0 && method !== 8)) throw bad;
      const data = new Blob([new Uint8Array(v.buffer, start, size)]);
      out.push({ name, blob: method === 0 ? data : await new Response(data.stream().pipeThrough(new DecompressionStream("deflate-raw"))).blob() });
    }
  } catch (e) {
    console.error(e);
    throw bad;
  }
  return out;
}

/** Different names for all files ("Moon.png", "Moon (2).png"), also where case doesn't count. */
export function uniqueNames(names: readonly string[], ext: string): string[] {
  const used = new Set<string>();
  return names.map((n) => {
    let name = n + ext;
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${n} (${i})${ext}`;
    used.add(name.toLowerCase());
    return name;
  });
}
