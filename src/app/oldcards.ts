// Opening cards of shardofhonor's generator: gets the pictures their file only has links to, and tells what
// didn't come along. The file itself is read by library/oldcards.ts.

import type { ReadCard } from "../library/cardfile";
import { LOCAL, oldPlace, type OldCard, type OldCards } from "../library/oldcards";
import { makeIcon } from "./icons";
import { askChoice, h, showPage } from "./ui";

/** Tells how to get the file; false when cancelled. */
export const askOldFile = async (): Promise<boolean> =>
  (await askChoice("Import from shardofhonor\u2019s generator",
    "In the old generator, open Favorites and add each card you want to keep. Then press the Export button (the arrow pointing down) at the top of that list, and choose the file here. The cards are added to the open set.",
    [{ label: "Choose file\u2026", value: "ok", primary: true }])) === "ok";

const TIMEOUT = 20_000, AT_ONCE = 6;

/** The picture behind a link; undefined when its site doesn't let other sites have it, or it is gone. */
async function load(link: string): Promise<Blob | undefined> {
  if (!/^(https?:\/\/|data:image\/)/i.test(link)) return undefined;
  // a page that came over https may not load anything over http
  const url = location.protocol === "https:" ? link.replace(/^http:/i, "https:") : link;
  try {
    const r = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(TIMEOUT) });
    return r.ok ? await r.blob() : undefined;
  } catch {
    return undefined;
  }
}

const iconName = (link: string): string => {
  try {
    const last = decodeURIComponent(new URL(link).pathname.split("/").pop()!);
    return (/^https?:/i.test(link) && last.replace(/\.[^.]*$/, "").replace(/[_\s]+/g, " ").trim().slice(0, 40)) || "Imported icon";
  } catch {
    return "Imported icon";
  }
};

export interface Lost {
  card: string;
  what: "art" | "set icon";
  link: string;
}

/** Puts the pictures into the cards. Null when `go`, called after each picture, returned false. */
export async function getPictures(cards: readonly OldCard[], go: (done: number, of: number) => boolean): Promise<Lost[] | null> {
  // cards of a set share their icon: each link is loaded once
  const arts = new Set(cards.map((c) => c.art).filter((l) => l !== undefined)), icons = new Set(cards.map((c) => c.icon).filter((l) => l !== undefined));
  const art = new Map<string, { blob: Blob; width: number; height: number }>(), icon = new Map<string, Blob>();
  const jobs = [
    ...[...arts].map((link) => async () => {
      const blob = await load(link), bitmap = blob && (await createImageBitmap(blob).catch(() => undefined));
      if (!blob || !bitmap) return;
      art.set(link, { blob, width: bitmap.width, height: bitmap.height });
      bitmap.close();
    }),
    ...[...icons].map((link) => async () => {
      const blob = await load(link), made = blob && (await makeIcon(blob).catch(() => undefined));
      if (made) icon.set(link, made);
    }),
  ];
  const all = jobs.length;
  let done = 0, on = !all || go(0, all);
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let job; on && (job = jobs.shift()); ) {
      await job();
      on &&= go(++done, all);
    }
  }));
  if (!on) return null;

  const lost: Lost[] = [];
  for (const c of cards) {
    const read: ReadCard = c.read, a = c.art && art.get(c.art), i = c.icon && icon.get(c.icon);
    if (a) read.art = { file: c.art!, blob: a.blob, ...oldPlace(a, c) };
    else if (c.art) lost.push({ card: c.name, what: "art", link: c.art });
    if (i) read.icon = { file: c.icon!, blob: i, name: iconName(c.icon!) };
    else if (c.icon) lost.push({ card: c.name, what: "set icon", link: c.icon });
  }
  return lost;
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** Lists what is missing; false when nothing is. */
export function showLost(opened: number, { cards, left }: OldCards, lost: readonly Lost[]): boolean {
  const odd = cards.filter((c) => c.customSymbol);
  if (!left.length && !lost.length && !odd.length) return false;
  const p = (text: string) => h("p", {}, text), list = (items: HTMLElement[]) => h("ul", {}, ...items);
  // cards that miss the same picture are listed together
  const links = new Map<string, Lost[]>(), local = lost.filter((l) => l.link === LOCAL);
  for (const l of lost) if (l.link !== LOCAL) links.set(l.what + l.link, [...(links.get(l.what + l.link) ?? []), l]);
  const link = (url: string) => (/^https?:\/\//i.test(url) ? h("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, url) : url.slice(0, 80));
  showPage(`Imported ${plural(opened, "card")}`, [
    ...(links.size ? [
      h("h3", {}, "Pictures that couldn\u2019t be loaded"),
      p("The old generator only keeps links to pictures, and these are gone or their site doesn\u2019t share them with this one. If a link still opens, save the picture and drop it on the card."),
      list([...links.values()].map((l) => h("li", {}, `${l.map((x) => x.card).join(", ")} (${l[0]!.what}): `, link(l[0]!.link)))),
    ] : []),
    ...(local.length ? [
      h("h3", {}, "Pictures from your computer"),
      p("The old generator doesn\u2019t put these in its file. Drop them on the cards again."),
      list(local.map((l) => h("li", {}, `${l.card} (${l.what})`))),
    ] : []),
    ...(odd.length ? [
      h("h3", {}, "Custom symbols"),
      p("There are no custom symbols here. The text of these cards has a \u00a7 in their place."),
      list(odd.map((c) => h("li", {}, c.name))),
    ] : []),
    ...(left.length ? [
      h("h3", {}, "Not imported"),
      p("This app doesn’t make double cards. Two cards of a split pile can be linked instead."),
      list(left.map((l) => h("li", {}, `${l.name} (${l.kind})`))),
    ] : []),
  ], "help lost");
  return true;
}
