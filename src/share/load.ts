// Gets a shared set from the server (server/shares.ts): the set and its cards at once, its pictures when a card needs them.

import { CloudError, type Fetch } from "../cloud/api";
import { cleanCloudCard, cleanCloudSet, type CloudCard, type CloudSet } from "../cloud/records";
import { backPicture } from "../editor/model";
import { picturesOf, setPictures } from "../library/library";

/** As many as the server puts in one answer. */
const GROUP = 6;

export interface SharedSet {
  /** The owner's username. */
  by: string;
  /** The user may edit it, in the editor. */
  edit: boolean;
  /** The owner lets viewers copy it. */
  copy: boolean;
  /** The owner lets viewers export and print it. */
  export: boolean;
  set: CloudSet;
  cards: (CloudCard & { id: string })[];
  /** Null when it isn't in the cloud. */
  picture(id: string): Promise<Blob | null>;
}

/** Safari has had Promise.withResolvers only since 17.4. */
function waiter(): { promise: Promise<Blob | null>; resolve(b: Blob | null): void; reject(e: unknown): void } {
  let resolve!: (b: Blob | null) => void, reject!: (e: unknown) => void;
  const promise = new Promise<Blob | null>((ok, fail) => ([resolve, reject] = [ok, fail]));
  return { promise, resolve, reject };
}

/** Reads an answer with several pictures: a line of JSON with their sizes, then one after the other. `got` hears of each as
 *  soon as it is whole. */
export async function readPictures(body: ReadableStream<Uint8Array>, got: (id: string, picture: Blob) => void): Promise<void> {
  const reader = body.getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let list = null as { id: string; type: string; bytes: number }[] | null, size = 0;
  const take = (n: number): Uint8Array<ArrayBuffer>[] => {
    const out: Uint8Array<ArrayBuffer>[] = [];
    for (size -= n; n > 0; ) {
      const p = parts[0]!;
      out.push(p.subarray(0, n));
      if (p.length > n) parts[0] = p.subarray(n);
      else parts.shift();
      n -= Math.min(n, p.length);
    }
    return out;
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (value?.length) {
      parts.push(value as Uint8Array<ArrayBuffer>);
      size += value.length;
    }
    if (!list) {
      const last = parts.at(-1)?.indexOf(10) ?? -1;
      if (last >= 0) {
        const line = take(size - parts.at(-1)!.length + last + 1);
        list = JSON.parse(await new Blob(line).text()) as { id: string; type: string; bytes: number }[];
      }
    }
    while (list?.length && size >= list[0]!.bytes) {
      const p = list.shift()!;
      got(p.id, new Blob(take(p.bytes), { type: p.type }));
    }
    if (list && !list.length) return;
    if (done) throw new CloudError("offline", "The connection broke off.");
  }
}

export async function readShared(link: string, send: Fetch = (path, init) => fetch(path, init)): Promise<SharedSet> {
  const get = async (path: string): Promise<Response> => {
    const r = await send(`/api/${path}`, { headers: { "x-share": link }, credentials: link.startsWith("p") ? "same-origin" : "omit" }).catch(() => null);
    if (!r) throw new CloudError("offline", "There is no connection to the server.");
    if (r.ok) return r;
    const e = (await r.json().catch(() => null)) as { code?: string; message?: string } | null;
    throw new CloudError(e?.code ?? "error", e?.message ?? "The server doesn’t answer as it should. Try again later.");
  };

  let set: CloudSet | null = null, by = "", edit = false, copy = false, saving = false;
  const all = new Map<string, CloudCard & { id: string }>();
  for (let after = 0, more = true; more; ) {
    const r = (await (await get(`shared${after ? `?after=${after}` : ""}`)).json()) as { more: boolean; by: string; edit?: boolean; copy: boolean; export: boolean; set: unknown; cards: { id: string; seq: number; doc: unknown }[] };
    set ??= cleanCloudSet(r.set);
    ({ by, copy, export: saving } = r);
    edit = !!r.edit;
    for (const x of r.cards) {
      const card = cleanCloudCard(x.doc);
      if (card) all.set(x.id, { ...card, id: x.id });
    }
    after = r.cards.at(-1)?.seq ?? 0;
    more = r.more && after > 0;
  }
  if (!set) throw new CloudError("error", "This set can’t be read.");
  const cards = [...set.order.flatMap((id) => all.get(id) ?? []), ...[...all.values()].filter((c) => !set.order.includes(c.id))];

  // always the same groups, so that the browser finds them again on the next visit; last, what only a copy of the set needs
  const from = new Map<string, string>();
  for (const { id, doc } of cards) for (const p of picturesOf(doc)) if (p !== backPicture(doc) && !from.has(p)) from.set(p, id);
  for (const { id, doc } of cards) for (const p of picturesOf(doc)) if (!from.has(p)) from.set(p, id);
  for (const p of setPictures(set)) if (!from.has(p)) from.set(p, "");
  const wanted = [...from], groupOf = new Map(wanted.map(([p], i) => [p, Math.floor(i / GROUP)]));
  const groups = new Map<number, Map<string, Promise<Blob | null>>>();
  const load = (n: number): Map<string, Promise<Blob | null>> => {
    const group = wanted.slice(n * GROUP, (n + 1) * GROUP), waiting = new Map(group.map(([p]) => [p, waiter()]));
    const q = new URLSearchParams([...group.map(([p]) => ["picture", p]), ...[...new Set(group.map(([, c]) => c).filter(Boolean))].map((c) => ["card", c])]);
    void get(`shared/pictures?${q}`).then((r) => readPictures(r.body!, (id, b) => waiting.get(id)?.resolve(b))).then(() => {
      for (const w of waiting.values()) w.resolve(null); // those that didn't come
    }, (e: unknown) => {
      groups.delete(n); // tried again when next needed
      for (const w of waiting.values()) w.reject(e);
    });
    const made = new Map([...waiting].map(([p, w]) => [p, w.promise]));
    for (const p of made.values()) p.catch(() => {}); // whoever waits for it hears of it
    groups.set(n, made);
    return made;
  };
  return {
    by, edit, copy, export: saving, set, cards,
    picture: async (id) => {
      const n = groupOf.get(id);
      return n === undefined ? null : (groups.get(n) ?? load(n)).get(id)!;
    },
  };
}
