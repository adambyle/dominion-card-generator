// What the cloud keeps of a set, in one form for the app and the server (server/sets.ts): the set's own document, and one
// for each card. The order of the cards is in the set's document, so moving a card changes nothing but that.

import { cleanDoc, cleanSetParts, type SetParts } from "../library/clean";
import type { EditorDoc } from "../editor/model";
import type { CardRecord, SetRecord } from "../library/library";

export interface CloudSet extends SetParts {
  name: string;
  created: number;
  /** Card ids. A card that is missing here comes last. */
  order: string[];
  /** Its pictures stay in the browsers they are in. */
  noPictures?: true;
}

export interface CloudCard {
  doc: EditorDoc;
  link?: string;
  reverse?: string;
  created: number;
  modified: number;
}

type Raw = Record<string, unknown>;
const isRaw = (v: unknown): v is Raw => !!v && typeof v === "object" && !Array.isArray(v);
const time = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
export const isId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 64;

export function cleanCloudSet(v: unknown): CloudSet | null {
  if (!isRaw(v)) return null;
  return {
    name: typeof v.name === "string" && v.name ? v.name.slice(0, 200) : "Untitled set", created: time(v.created),
    ...cleanSetParts(v, (id) => PICTURE.test(id)),
    order: [...new Set((Array.isArray(v.order) ? v.order : []).filter(isId))],
    ...(v.noPictures === true ? { noPictures: true as const } : {}),
  };
}

export function cleanCloudCard(v: unknown): CloudCard | null {
  const doc = isRaw(v) ? cleanDoc(v.doc) : null;
  if (!isRaw(v) || !doc) return null;
  return { doc, ...(isId(v.link) ? { link: v.link } : {}), ...(isId(v.reverse) ? { reverse: v.reverse } : {}), created: time(v.created), modified: time(v.modified) };
}

export const cardToCloud = ({ doc, link, reverse, created, modified }: CardRecord): CloudCard => ({ doc, ...(link ? { link } : {}), ...(reverse ? { reverse } : {}), created, modified });
export const setToCloud = (s: SetRecord, order: string[]): CloudSet => ({ name: s.name, created: s.created, ...cleanSetParts({ ...s }, () => true), order, ...(s.noPictures ? { noPictures: true as const } : {}) });

const PICTURE = /^[0-9a-f]{64}$/;
/** The pictures a document in JSON refers to: their ids are SHA-256 sums, which nothing else in it looks like. */
export const picturesIn = (json: string): string[] => [...new Set(json.match(/(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])/g) ?? [])];
