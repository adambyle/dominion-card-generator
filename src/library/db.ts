// Where the library is kept: IndexedDB in the browser, or plain memory (tests, and browsers that
// refuse storage). Writes are grouped, so a set and its cards are saved together or not at all.

export const STORES = ["sets", "cards", "versions", "blobs", "handles", "trash", "cloud"] as const;
export type StoreName = (typeof STORES)[number];

export interface Write {
  put?: [store: StoreName, record: { id: string }][];
  del?: [store: StoreName, id: string][];
}

export interface Store {
  all<T>(store: StoreName): Promise<T[]>;
  get<T>(store: StoreName, id: string): Promise<T | undefined>;
  has(store: StoreName, id: string): Promise<boolean>;
  write(w: Write): Promise<void>;
}

const done = <T>(r: IDBRequest<T>) => new Promise<T>((ok, fail) => {
  r.onsuccess = () => ok(r.result);
  r.onerror = () => fail(r.error);
});

/** `replaced`: another tab opened a newer version of the app, and this one can't save any more. */
export async function openStore(replaced: () => void = () => {}, name = "dcg"): Promise<Store> {
  const open = indexedDB.open(name, 3); // 2 added "trash", 3 "cloud"
  open.onupgradeneeded = () => {
    for (const s of STORES) if (!open.result.objectStoreNames.contains(s)) open.result.createObjectStore(s, { keyPath: "id" });
  };
  const db = await done(open);
  // another tab with a newer version of the app may need to upgrade
  db.onversionchange = () => {
    db.close();
    replaced();
  };
  const read = (s: StoreName) => db.transaction(s).objectStore(s);
  return {
    all: <T>(s: StoreName) => done(read(s).getAll()) as Promise<T[]>,
    get: <T>(s: StoreName, id: string) => done(read(s).get(id)) as Promise<T | undefined>,
    has: async (s, id) => (await done(read(s).count(id))) > 0,
    write: ({ put = [], del = [] }) => new Promise<void>((ok, fail) => {
      const names = [...new Set([...put, ...del].map(([s]) => s))];
      if (!names.length) return ok();
      const tx = db.transaction(names, "readwrite");
      tx.oncomplete = () => ok();
      tx.onerror = tx.onabort = () => fail(tx.error);
      for (const [s, r] of put) tx.objectStore(s).put(r);
      for (const [s, id] of del) tx.objectStore(s).delete(id);
    }),
  };
}

export function memoryStore(): Store {
  const data = new Map(STORES.map((s) => [s, new Map<string, unknown>()]));
  return {
    all: async <T>(s: StoreName) => [...data.get(s)!.values()] as T[],
    get: async <T>(s: StoreName, id: string) => data.get(s)!.get(id) as T | undefined,
    has: async (s, id) => data.get(s)!.has(id),
    write: async ({ put = [], del = [] }) => {
      for (const [s, r] of put) data.get(s)!.set(r.id, r);
      for (const [s, id] of del) data.get(s)!.delete(id);
    },
  };
}
