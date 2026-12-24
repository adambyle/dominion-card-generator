// Files on the user's computer. Chrome and Edge can write back to the same file; elsewhere a save is
// a download.

import type { Store } from "../library/db";
import { CARD_FILE_EXT, SET_FILE_EXT } from "../library/setfile";
import { h } from "./ui";

type Handle = FileSystemFileHandle & {
  queryPermission?(o: { mode: "readwrite" }): Promise<PermissionState>;
  requestPermission?(o: { mode: "readwrite" }): Promise<PermissionState>;
};
interface Pickers {
  showSaveFilePicker?(o: object): Promise<Handle>;
  showOpenFilePicker?(o: object): Promise<Handle[]>;
}
const pickers = globalThis as unknown as Pickers;
const TYPES = [{ description: "Card set", accept: { "application/json": [SET_FILE_EXT] } }];
const PICTURES = [".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif", ".bmp"];
const OPEN_TYPES = [{ description: "Card sets and cards", accept: { "application/json": [SET_FILE_EXT, CARD_FILE_EXT, ".json"], "application/zip": [".zip"], "image/*": PICTURES } }];

/** A name that is safe as a file name. */
export const fileName = (name: string, or: string): string => name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "").replace(/^\.+/, "").trim() || or;

export function download(blob: Blob, name: string): void {
  const a = h("a", { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

const cancelled = (e: unknown) => e instanceof DOMException && e.name === "AbortError";

/** Saves a set to its file, asking where the first time (or with `ask`). False when cancelled. */
export async function saveSetFile(store: Store, setId: string, name: string, make: () => Promise<Blob>, ask: boolean): Promise<boolean> {
  const suggested = fileName(name, "Card set") + SET_FILE_EXT;
  if (!pickers.showSaveFilePicker) {
    download(await make(), suggested);
    return true;
  }
  try {
    let file = ask ? undefined : (await store.get<{ handle: Handle }>("handles", setId))?.handle;
    if (file?.requestPermission && (await file.requestPermission({ mode: "readwrite" })) !== "granted") return false;
    if (!file) {
      file = await pickers.showSaveFilePicker({ suggestedName: suggested, types: TYPES });
      await remember(store, setId, file);
    }
    // the file is only replaced once everything has been written
    const blob = await make();
    const out = await file.createWritable();
    await out.write(blob);
    await out.close();
    return true;
  } catch (e) {
    if (cancelled(e)) return false;
    // the file was moved or deleted: ask again
    if (e instanceof DOMException && e.name === "NotFoundError" && !ask) return saveSetFile(store, setId, name, make, true);
    throw e;
  }
}

/** Links a set to the file it is saved in. */
export async function remember(store: Store, setId: string, handle: FileSystemFileHandle): Promise<void> {
  await store.write({ put: [["handles", { id: setId, handle } as { id: string }]] });
}

/** Asks for one picture. */
export function pickImage(): Promise<File | null> {
  return new Promise((ok) => {
    const input = h("input", { type: "file", accept: "image/*" });
    input.addEventListener("change", () => ok(input.files?.[0] ?? null));
    input.addEventListener("cancel", () => ok(null));
    input.click();
  });
}

/** A set file; or an editable set or card files, with the pictures beside them. */
export async function pickFiles(): Promise<{ file: File; handle?: FileSystemFileHandle }[]> {
  if (pickers.showOpenFilePicker) {
    try {
      const handles = await pickers.showOpenFilePicker({ types: OPEN_TYPES, multiple: true });
      return await Promise.all(handles.map(async (handle) => ({ file: await handle.getFile(), handle })));
    } catch (e) {
      if (cancelled(e)) return [];
      throw e;
    }
  }
  return new Promise((ok) => {
    const input = h("input", { type: "file", accept: [SET_FILE_EXT, CARD_FILE_EXT, ".json", ".zip", ...PICTURES].join(), multiple: true });
    input.addEventListener("change", () => ok([...(input.files ?? [])].map((file) => ({ file }))));
    input.addEventListener("cancel", () => ok([]));
    input.click();
  });
}
