// Looks a card over before it is shared: what is missing, and what will look wrong.

import { cardTypes, isEmpty, plain, shapeOf, type EditorDoc, type FieldId } from "../editor/model";
import type { RenderInfo } from "../render/info";
import { NO_COST } from "./realcards";

export interface Issue {
  text: string;
  /** The part of the card it is about. */
  at?: FieldId | "text" | "art";
}

/** Card pixels per inch at print size: the card's picture is 91 mm high, or wide. */
const DPI = 2016 / (91 / 25.4);
/** Below this a picture looks soft at the size of a real card. */
const MIN_DPI = 200;

/** What a card still needs, as names of parts. */
export function missing(doc: EditorDoc): { name: string; at: Issue["at"] }[] {
  const types = cardTypes(doc);
  const out: { name: string; at: Issue["at"] }[] = [];
  const need = (ok: boolean, name: string, at: Issue["at"]) => void (ok || out.push({ name, at }));
  need(!!plain(doc.title).trim(), "title", "title");
  need(types.length > 0, "types", "types");
  need(doc.cost.length > 0 || types.some((t) => NO_COST.has(t)), "cost", "cost");
  need(doc.elements.some((e) => e.kind !== "rule" && !isEmpty(e)), "text", "text");
  need(!!doc.art, "art", "art");
  if (doc.art) need(!!plain(doc.creditLeft).trim(), "illustration credit", "creditLeft");
  return out;
}

const textOf = (doc: EditorDoc) => doc.elements.map((e) => plain(e.nodes)).join("\n");

/** `drawn`: how the card came out and the size of its art; without it only the words are checked. */
export function checkCard(doc: EditorDoc, drawn?: { info: RenderInfo; art?: { width: number; height: number } }): Issue[] {
  const out: Issue[] = [];
  const gone = missing(doc);
  if (gone.length) out.push({ text: `Missing: ${gone.map((g) => g.name).join(", ")}`, at: gone[0]!.at });

  const types = cardTypes(doc);
  if (shapeOf(doc) === "portrait" && types.length) {
    const text = textOf(doc);
    const needs = (type: string, re: RegExp, why: string) => void (!types.includes(type) && re.test(text) && out.push({ text: `Is it ${type === "Duration" ? "a" : "an"} ${type}? ${why}`, at: "types" }));
    needs("Duration", /^(?!.*(?:discard|this turn)).*\bAt the start of your next turn\b/m, "It does something on your next turn.");
    needs("Attack", /\bEach other player (?:(?:with [^.]*? )?discards|gains a Curse)\b/i, "It hurts the other players.");
    if (!types.includes("Reaction") && /\breveal this from your hand\b/.test(text)) out.push({ text: "Is it a Reaction? It can be revealed from your hand.", at: "types" });
  }
  if (!drawn) return out;
  const { info, art } = drawn;
  if (info.text.layout && !info.text.layout.fits) out.push({ text: "The text doesn't fit its box", at: "text" });
  if (art && info.picture) {
    const { rect } = info.picture;
    const dpi = (DPI * art.width) / (rect.x1 - rect.x0);
    if (dpi < MIN_DPI) out.push({ text: `The art is small and will look blurry (${art.width} pixels wide; ${Math.ceil((art.width * 300) / dpi / 50) * 50} is sharp)`, at: "art" });
  }
  return out;
}
