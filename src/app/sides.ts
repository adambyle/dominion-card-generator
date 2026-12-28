// What is printed of the cards of a library: their fronts, backs and randomizers. For the editor and the page of a shared set.

import { ASSET_BASE } from "../assets/paths";
import type { Cut } from "../render/shapes";
import { cutOf, isShadow, lies, type EditorDoc } from "../editor/model";
import { cardName, type CardRecord, type Library } from "../library/library";
import { autoRandomizer, pileIn, randomizerIn } from "../library/randomizer";
import { kingdomPiles, usualCopies } from "../library/sheet";
import { count } from "../usage/count";
import { face } from "./faces";
import { download, fileName } from "./files";
import { dominionBack, makePrint, RANDOMIZER_BACK, type DrawFace, type Job, type PrintOptions, type Scope } from "./print";

/** What can be on a back: the one of Shadow cards, the usual one, the set's picture, one of the card's own, the card again, or another card. A mat has none, or something of its own. */
export type BackKind = "shadow" | "dominion" | "set" | "own" | "self" | "card" | "none" | "randomizer";

/** `doc`: the card as it is now, when the library doesn't have that yet. */
export function backKind(lib: Library, id: string, doc = lib.card(id)!.doc): BackKind {
  if (lib.reverseOf(id) ?? lib.frontOf(id)) return "card";
  const { back } = doc;
  if (cutOf(doc) === "mat") return back === "self" ? back : back && back !== "set" && back !== "dominion" ? "own" : "none";
  if (back === "self" || back === "dominion") return back;
  if (isRandomizer(doc) && (!back || back === "set")) return "randomizer";
  if (!back && isShadow(doc)) return "shadow";
  return back && back !== "set" ? "own" : lib.set(lib.card(id)!.setId)?.backs?.[lies(doc)] ? "set" : "dominion";
}

/** Has the blue back. One that was made a landscape is a card like others. */
const isRandomizer = (doc: EditorDoc): boolean => !!doc.randomizer && cutOf(doc) === "portrait";

/** Cards to print, with what is on their backs. A card that is the back of another is printed with that one. */
function printJobs(lib: Library, ids: readonly string[]): Job[] {
  const fronts = [...new Set(ids.map((id) => lib.frontOf(id)?.id ?? id))];
  return fronts.map((id): Job => {
    const c = lib.card(id)!, set = lib.set(c.setId), side = lies(c.doc), cut = cutOf(c.doc), kind = backKind(lib, id), picture = kind === "own" ? c.doc.back : set?.backs?.[side];
    return {
      name: cardName(c.doc), cut, copies: c.doc.copies ?? usualCopies(c, lib.cardsOf(c.setId), set?.counts), front: `card:${id}`,
      back: kind === "none" ? "" : kind === "shadow" ? `shadow:${id}` : kind === "card" ? `card:${lib.reverseOf(id)!.id}` : kind === "self" ? `card:${id}` : kind === "dominion" ? dominionBack(side) : kind === "randomizer" ? RANDOMIZER_BACK : `${cut}:${picture}`,
    };
  });
}

/** What the Print window offers for these cards of a set. A pile whose cards are all left out (0 copies) has no randomizer. */
export function printScope(lib: Library, setId: string, label: string, ids: readonly string[]): Scope {
  const made = ids.filter((id) => lib.card(id)!.doc.randomizer), jobs = printJobs(lib, ids.filter((id) => !made.includes(id)));
  // nothing else was chosen: they are what is to be printed
  if (made.length && !jobs.length) return { label, jobs: printJobs(lib, made), randomizers: [] };
  const cards = jobs.filter((j) => j.copies > 0).map((j) => lib.card(j.front.slice(5))!);
  const auto = (c: CardRecord): Job[] => {
    const own = randomizerIn(lib, c.id), split = !own && pileIn(lib, c.id).length > 1;
    if (own) return made.includes(own.id) ? [] : printJobs(lib, [own.id]);
    return [{ name: `${split ? cardName(autoRandomizer(lib, c.id)) : cardName(c.doc)} (randomizer)`, front: `${split ? "pile" : "card"}:${c.id}`, back: RANDOMIZER_BACK, cut: "portrait", copies: 1 }];
  };
  const randomizers = [...kingdomPiles(cards, lib.cardsOf(setId)).flatMap(auto), ...printJobs(lib, made)];
  return { label, jobs, randomizers: randomizers.filter((j) => j.copies > 0) };
}

/** The whole set, and where it has mats as well as cards, either of them alone: they go on different paper. */
export function setScopes(lib: Library, setId: string, label: string): Scope[] {
  const all = lib.cardsOf(setId), mats = all.filter((c) => cutOf(c.doc) === "mat"), ids = (cards: typeof all) => cards.map((c) => c.id);
  return [
    printScope(lib, setId, label, ids(all)),
    ...(mats.length && mats.length < all.length ? [printScope(lib, setId, "Only the cards of the set", ids(all.filter((c) => !mats.includes(c)))), printScope(lib, setId, "Only the mats of the set", ids(mats))] : []),
  ];
}

export interface Drawer {
  card(doc: EditorDoc): Promise<HTMLCanvasElement>;
  shadowBack(doc: EditorDoc): Promise<HTMLCanvasElement>;
  picture(id: string): Promise<ImageBitmap | undefined>;
  /** What to say when the picture of a back is missing. */
  noBack: string;
}

/** Draws the sides that the jobs name, from the cards as they are now: editing can go on meanwhile. */
function sideDrawer(lib: Library, jobs: readonly Job[], by: Drawer): DrawFace {
  const docs = new Map(jobs.flatMap((j) => [j.front, j.back]).filter((s) => /^(card|shadow|pile):/.test(s)).map((s) => {
    const id = s.slice(s.indexOf(":") + 1);
    return [s, s.startsWith("pile:") ? autoRandomizer(lib, id) : structuredClone(lib.card(id)!.doc)] as const;
  }));
  return async (side, bleed) => {
    const doc = docs.get(side);
    if (doc) return face(await (side.startsWith("shadow:") ? by.shadowBack(doc) : by.card(doc)), { drawing: true, cut: cutOf(doc), bleed });
    const at = side.indexOf(":"), [kind, of] = [side.slice(0, at), side.slice(at + 1)];
    if (kind === "dominion") return face(await dominionPicture(of as keyof typeof DOMINION_BACKS), { drawing: false, cut: of === "landscape" ? of : "portrait", bleed });
    const picture = await by.picture(of);
    if (!picture) throw new Error(by.noBack);
    return face(picture, { drawing: false, cut: kind as Cut, bleed });
  };
}

export const DOMINION_BACKS = { portrait: `${ASSET_BASE}/backs/portrait.jpg`, landscape: `${ASSET_BASE}/backs/landscape.jpg`, randomizer: `${ASSET_BASE}/backs/randomizer.jpg` };

async function dominionPicture(side: keyof typeof DOMINION_BACKS): Promise<ImageBitmap> {
  const r = await fetch(DOMINION_BACKS[side]);
  if (!r.ok) throw new Error("Couldn't load the Dominion back. Check your connection.");
  return createImageBitmap(await r.blob());
}

/** Makes and downloads what was chosen in the Print window. False when it was stopped. */
export async function savePrint(lib: Library, jobs: readonly Job[], options: PrintOptions, name: string, by: Drawer, step: (text: string) => boolean): Promise<boolean> {
  const home = options.way === "home";
  count("print", home ? "sheets" : "service");
  if (home) count("print", "paper", options.paper);
  if (home) count("print", "backs", options.backs);
  count("print", "copies", options.copies);
  count("print", "randomizers", options.randomizers ? "yes" : "no");
  const file = await makePrint(jobs, options, sideDrawer(lib, jobs, by), (i, of) => step(`Drawing ${i + 1} of ${of}…`));
  if (file) download(file, `${fileName(name, "Cards")} (print).${home ? "pdf" : "zip"}`);
  return !!file;
}
