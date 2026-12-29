// The real cards: their data as documents of the editor. The app offers them to start a card from
// (assets/cards.json, written by tools/carddata.py); the dev tools compare them with their scans.

import { ASSET_BASE } from "../assets/paths";
import { chars, costNodes, elementsFromMarkup, newDoc, SET_ICONS, type EditorDoc } from "../editor/model";
import { cardMarkup } from "../text/markup";

export interface RealCard {
  name: string;
  set: string;
  boxes?: string[];
  types: string[];
  cost: { coin: number | null; debt: number; potion: boolean; extra?: string } | null;
  illustrator?: string;
  text: string;
  text2?: string | null;
  image?: string;
  wikiTitle: string;
}

/** Copyright year printed on most cards of each set's current printing. */
export const SET_YEAR: Record<string, number> = {
  dominion: 2016, intrigue: 2016, seaside: 2022, alchemy: 2021, prosperity: 2022, "cornucopia-guilds": 2023,
  hinterlands: 2022, "dark-ages": 2017, adventures: 2022, empires: 2021, nocturne: 2021,
  renaissance: 2021, menagerie: 2020, allies: 2021, plunder: 2022, "rising-sun": 2024, arcana: 2026,
};

/** Corner coins of Treasures without a fixed value, as printed (the others have none). */
const CORNERS: Record<string, string> = {
  ...Object.fromEntries(["Amphora", "Bank", "Bauble", "Charm", "Crucible", "Figurine", "Fool's Gold", "Gondola", "Huge Turnip",
    "Investment", "Orb", "Pendant", "Philosopher's Stone", "Rice", "Scepter"].map((n) => [n, "?"])),
  Ducat: "0", "Sunken Treasure": "0", Fortune: "×2",
};

/** The types of the real cards: they have their color, or none on purpose, so the Resources view doesn't suggest one. */
export const KNOWN_TYPES = new Set(["Action", "Treasure", "Victory", "Curse", "Reaction", "Duration", "Reserve", "Ruins", "Shelter", "Night", "Attack", "Looter", "Command",
  "Event", "Landmark", "Project", "Way", "Ally", "Trait", "Prophecy", "Boon", "Hex", "State", "Artifact", "Study", "Augur", "Castle", "Clash", "Doom", "Fate", "Fort",
  "Gathering", "Heirloom", "Knight", "Learning", "Liaison", "Loot", "Odyssey", "Omen", "Prize", "Reward", "Shadow", "Spirit", "Townsfolk", "Traveller", "Wizard", "Zombie"]);

/** Landscape types printed without a cost coin. */
export const NO_COST = new Set(["Landmark", "Way", "Ally", "Trait", "Prophecy", "State", "Artifact", "Boon", "Hex", "Study"]);

/** Repairs slips in the card data: wiki bold marks left in (Inn) and a line break in mid-sentence (Advisor). */
export function cleanText(t: string): string {
  return t.replace(/'''([^]*?)'''/g, (_, b: string) => b.split("\n").map((l) => `**${l}**`).join("\n")).replace(/([a-z,])\n(?=[a-z])/g, (m, a: string, i: number) => (/^\n?or /.test(t.slice(i + 2)) ? m : `${a} `));
}

/**
 * How the real cards set a list of outcomes that follows a lead-in ("… an…", "… is:"):
 *   "Action card, +1 Action" / "1 or 5: +3 Actions"   flush left, centered as a block (Ironworks, Aristocrat)
 *   "2+, gain an Imp;"                                one centered block, no gaps (Devil's Workshop)
 *   "or +1 Action per …;"                             the same, and no gap after the lead-in (Broker)
 */
export function listMarkup(text: string): string {
  const lines = text.split("\n");
  const at = lines.findIndex((l) => /(:|…|\.\.\.|\ufffd)$/.test(l.trim()));
  if (at < 0) return text;
  let end = at + 1;
  while (end < lines.length && !/^(---|\*\(|\{(cost|potion|vp)[^}]*\}$)/.test(lines[end]!)) end++;
  const items = lines.slice(at + 1, end);
  if (items.length < 3) return text;
  const head = lines.slice(0, at + 1), tail = lines.slice(end);
  // the lead-in gets its own line ("Trash a card from your hand. / If it's an…"), without a gap
  if (at > 0 && items.every((l) => /^\w+ card, /i.test(l))) {
    if (!/^(\*\*|\{)/.test(head[at - 1]!)) head.splice(at - 1, 2, `${head[at - 1]}{br}${head[at]}`);
  } else if (items.every((l) => /^\w+ card, /i.test(l))) head[at] = head[at]!.replace(/\. (?=[^.]*(…|\.\.\.|\ufffd)$)/, ".{br}");
  if (items.every((l) => /^(\w+ card, |\d+ or \d+: )/i.test(l))) return [...head, ...items.map((l) => `> ${l}`), ...tail].join("\n");
  if (items.some((l) => /^or /.test(l))) return [...head.slice(0, -1), [head[at], ...items].join("{br}"), ...tail].join("\n");
  return [...head, items.join("{br}"), ...tail].join("\n");
}

/** Cards whose two-color text box is not in their colors' usual style. */
const BOX_STYLE: Record<string, EditorDoc["boxStyle"]> = Object.fromEntries(
  // the Action-Victory scans, all but Demesne, are of printings that were still filled
  ["Crown", "Dame Josephine", "Distant Shore", "Great Hall", "Island", "Mill", "Nobles", "Opulent Castle", "Small Castle"].map((n) => [n, "half"]),
);

/** The editor document for a real card, as printed (without its art). */
export function docFor(rec: RealCard): EditorDoc {
  const doc = newDoc();
  // (Devil's Workshop alone is printed with a straight one)
  doc.title = chars(rec.name === "Devil's Workshop" ? rec.name : rec.name.replace(/'/g, "’"));
  doc.types = chars(rec.types.join(" - "));
  doc.boxStyle = BOX_STYLE[rec.name] ?? "auto";
  const cost = rec.cost ?? { coin: null, debt: 0, potion: false };
  const noCost = !cost.coin && !cost.debt && !cost.potion && rec.types.some((t) => NO_COST.has(t));
  doc.cost = noCost ? [] : costNodes(cost);
  const coin = doc.cost.find((n) => n.t === "s" && n.s === "coin");
  if (coin?.t === "s" && cost.extra) coin.v += cost.extra; // 8*, 4+
  // "Heirloom: Goat" and "Study: Hunting" are printed on their own scroll, not in the text
  const takeHeirloom = (t: string) => t.replace(/\n?\*((?:Heirloom|Study): [^*]+)\*\s*$/, (_, h: string) => {
    doc.heirloom = chars(h);
    return "";
  });
  const text = takeHeirloom(rec.text);
  doc.elements = elementsFromMarkup(cardMarkup(listMarkup(text), takeHeirloom(rec.text2 ?? "")));
  // Treasures repeat their fixed value in the title's corners (inferredCorner); the others are listed
  const corner = CORNERS[rec.name];
  if (corner && rec.types.includes("Treasure")) for (const k of ["cornerLeft", "cornerRight"] as const) doc[k] = [{ t: "s", s: "coin", v: corner }];
  // States carry no set icon
  doc.icon = SET_ICONS.some(([k]) => k === rec.set) && !rec.types.includes("State") ? rec.set : "";
  if (doc.icon) doc.printing = doc.icon;
  doc.creditLeft = rec.illustrator ? chars(`Illustration: ${rec.illustrator}`) : [];
  doc.creditRight = chars(`© ${SET_YEAR[rec.set] ?? 2016} Rio Grande Games`);
  return doc;
}

/** The real cards, second edition only, and the names of their sets. Loaded when first asked for. */
export interface RealCards { sets: Record<string, string>; cards: RealCard[] }
let loading: Promise<RealCards> | null = null;
export function loadRealCards(): Promise<RealCards> {
  loading ??= fetch(`${ASSET_BASE}/cards.json`).then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json() as Promise<RealCards>;
  }).catch((e: unknown) => {
    loading = null; // so a later try can succeed
    throw new Error("Couldn't load the real cards.", { cause: e });
  });
  return loading;
}

/** A card of one's own that starts out like a real one: everything but its art, its illustrator and its
 *  set's icon and sizes; `blank` is what new cards start with. */
export function startFrom(rec: RealCard, blank: EditorDoc): EditorDoc {
  const doc = docFor({ ...rec, text: cleanText(rec.text ?? ""), text2: rec.text2 ? cleanText(rec.text2) : rec.text2 });
  delete doc.printing;
  return { ...doc, icon: blank.icon, creditLeft: blank.creditLeft, creditRight: blank.creditRight, ...(blank.level !== undefined ? { level: blank.level } : {}) };
}
