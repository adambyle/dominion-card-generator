// Printing: a PDF with sheets to cut out at home, or a ZIP with a picture of each side for a printing service.

import type { Cut, Side } from "../render/shapes";
import { CARD_MM, gridFor, MAT_MM, PAPERS, perPage, type Paper } from "../library/sheet";
import { EncoderPool } from "./encoder";
import { px, turned } from "./faces";
import { fileName } from "./files";
import { showPrintGuide } from "./help";
import { PdfPage, writePdf, type Picture } from "./pdf";
import { h } from "./ui";
import { uniqueNames, Zip } from "./zip";

export interface PrintOptions {
  way: "home" | "service";
  /** As many as the Print view says, or one of each. */
  copies: "game" | "one";
  /** Also a card for each Kingdom pile, with the back of a randomizer. */
  randomizers: boolean;
  /** Pages of a sheet and its backs in turn, for printing on both sides; first all fronts, then all backs; or no backs. */
  backs: "both" | "after" | "none";
  paper: Paper;
  /** Lines in the margin that show where to cut. */
  marks: boolean;
  /** 2 mm more around each card, so that a cut beside the line shows no white. */
  bleed: boolean;
  /** For a service: a file for each copy, not for each card. */
  each: boolean;
}

/** A card to print. Its sides are named, as many cards share one. */
export interface Job {
  name: string;
  front: string;
  /** "" for none. */
  back: string;
  cut: Cut;
  copies: number;
}
/** Cards to choose from: a randomizer is a job too, but only printed if asked for. */
export interface Scope {
  label: string;
  jobs: Job[];
  randomizers: Job[];
}
export const RANDOMIZER_BACK = "dominion:randomizer";
/** The side with the usual back. */
export const dominionBack = (side: Side): string => `dominion:${side}`;
/** Draws a side as a whole card, upright. */
export type DrawFace = (side: string, bleed: number) => Promise<HTMLCanvasElement>;

/** What printing services want around a card. MeinSpiel asks for 65 x 97 mm; the 1/8 inch of others is the same but for
 *  a sixth of a millimeter, and they fit the picture. */
const SERVICE_BLEED = 3, HOME_BLEED = 1; // with 2 mm the cut marks on A4 would be too close to the edge of the paper
const PREF = "dcg.print";

function remembered(): PrintOptions {
  // paper: Letter in North America, A4 elsewhere
  const or: PrintOptions = { way: "home", copies: "game", randomizers: false, backs: "both", paper: /-(US|CA|MX|PH)$/.test(navigator.language) ? "letter" : "a4", marks: true, bleed: false, each: false };
  try {
    const v = (JSON.parse(localStorage.getItem(PREF) ?? "{}") ?? {}) as Partial<PrintOptions>;
    const one = <T>(x: T | undefined, all: readonly T[], other: T) => (all.includes(x as T) ? (x as T) : other);
    return {
      way: one(v.way, ["home", "service"], or.way), copies: one(v.copies, ["game", "one"], or.copies), randomizers: v.randomizers === true, backs: one(v.backs, ["both", "after", "none"], or.backs),
      paper: one(v.paper, Object.keys(PAPERS) as Paper[], or.paper), marks: v.marks !== false, bleed: v.bleed === true, each: v.each === true,
    };
  } catch {
    return or;
  }
}

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
/** The cards with the copies that were asked for. */
export const counted = (jobs: readonly Job[], copies: PrintOptions["copies"]): Job[] => jobs.map((j) => (copies === "one" ? { ...j, copies: 1 } : j)).filter((j) => j.copies > 0);

/** Asks what to print (one of `scopes`, `at` first) and how; null when cancelled. `game` says where the number of copies comes from. */
export function askPrint(scopes: readonly Scope[], at: number, game = "As in the Print view"): Promise<{ scope: Scope; jobs: Job[]; options: PrintOptions } | null> {
  const o = remembered();
  const pick = <T extends string>(value: T, options: [T, string][]) => {
    const s = h("select", {}, ...options.map(([v, t]) => new Option(t, v)));
    s.value = value;
    return s;
  };
  const what = h("select", {}, ...scopes.map((s, i) => new Option(s.label, String(i), false, i === at)));
  const copies = pick(o.copies, [["game", game], ["one", "One of each"]]);
  const way = (v: PrintOptions["way"], title: string, text: string) => h("label", {}, h("input", { type: "radio", name: "way", value: v, checked: o.way === v }), h("span", {}, h("strong", {}, title), text));
  const paper = pick(o.paper, Object.entries(PAPERS).map(([k, p]): [Paper, string] => [k as Paper, p.name]));
  const backs = pick(o.backs, [["both", "For two-sided printing"], ["after", "After all the fronts"], ["none", "None"]]);
  const check = (on: boolean, label: string) => {
    const box = h("input", { type: "checkbox", checked: on });
    return [box, h("label", { className: "check" }, box, label)] as const;
  };
  const [randomizers, randomizersRow] = check(o.randomizers, "Add a randomizer for each Kingdom pile");
  const [marks, marksRow] = check(o.marks, "Cut marks");
  const [bleed, bleedRow] = check(o.bleed, `${HOME_BLEED} mm of bleed around each card`);
  const [each, eachRow] = check(o.each, "A file for each copy, not only for each card");
  const home = h("div", { className: "fields" }, h("label", {}, "Paper", paper), h("label", {}, "Backs", backs), marksRow, bleedRow);
  const service = h("div", { className: "fields" }, eachRow);
  const sum = h("p", { className: "summary" });
  sum.setAttribute("role", "status");
  const submit = h("button", { type: "submit", value: "ok", className: "primary", autofocus: true });
  return new Promise((ok) => {
    const form = h("form", { method: "dialog" },
      h("h2", { id: "print-title" }, "Print"),
      h("div", { className: "fields" }, h("label", {}, "What", what), h("label", {}, "Copies", copies), randomizersRow),
      h("div", { className: "formats" }, h("fieldset", {},
        way("home", "At home", "A PDF with sheets of cards to cut out."),
        way("service", "With a printing service", "A picture of each front and back, in a ZIP file. Unzip it, then upload the pictures."))),
      home, service, sum,
      h("div", { className: "buttons" }, submit, h("button", { onclick: () => d.close("") }, "Cancel"), h("button", { className: "guide", onclick: showPrintGuide }, "Printing guide")));
    const read = (): PrintOptions => ({
      way: new FormData(form).get("way") as PrintOptions["way"], copies: copies.value as PrintOptions["copies"], randomizers: randomizers.checked, backs: backs.value as PrintOptions["backs"],
      paper: paper.value as Paper, marks: marks.checked, bleed: bleed.checked, each: each.checked,
    });
    const jobs = (now: PrintOptions) => {
      const s = scopes[what.selectedIndex]!;
      return [...counted(s.jobs, now.copies), ...(now.randomizers ? s.randomizers : [])];
    };
    const update = () => {
      const now = read(), all = jobs(now), n = all.reduce((a, j) => a + j.copies, 0), mats = all.reduce((a, j) => a + (j.cut === "mat" ? j.copies : 0), 0), cards = n - mats;
      const on = (count_: number, what: string, piece?: typeof MAT_MM) => {
        const per = perPage(gridFor({ paper: now.paper, bleed: now.bleed ? HOME_BLEED : 0 }, piece));
        return count_ ? [`${count(count_, what)} on ${count(Math.ceil(count_ / per), "sheet")}, ${per} to a sheet`] : [];
      };
      const land = all.reduce((a, j) => a + (j.cut === "landscape" ? j.copies : 0), 0);
      randomizersRow.hidden = !scopes[what.selectedIndex]!.randomizers.length;
      home.hidden = now.way !== "home";
      service.hidden = now.way !== "service";
      submit.textContent = now.way === "home" ? "Save PDF" : "Save ZIP";
      submit.disabled = !n;
      sum.textContent = !n ? "No cards" : now.way === "home" ? [...on(cards, "card"), ...on(mats, "mat", MAT_MM)].join("; then ") + (mats && cards ? ". Print the pages with mats by themselves, on other paper." : "")
        : [...(cards ? [`${count(cards, "card")}${land && land < cards ? `, ${count(land, "landscape")} among them` : ""}, ${CARD_MM.w} × ${CARD_MM.h} mm`] : []), ...(mats ? [`${count(mats, "mat")}, ${MAT_MM.w} × ${MAT_MM.h} mm`] : [])].join("; ");
    };
    const d = h("dialog", { className: "export-dialog print-dialog", data: { keepFocus: "" } }, form);
    d.setAttribute("aria-labelledby", "print-title");
    form.addEventListener("input", update);
    d.addEventListener("close", () => {
      d.remove();
      if (d.returnValue !== "ok") return ok(null);
      const options = read();
      localStorage.setItem(PREF, JSON.stringify(options));
      ok({ scope: scopes[what.selectedIndex]!, jobs: jobs(options), options });
    });
    document.body.append(d);
    update();
    d.showModal();
  });
}

/** Draws each side once, as a JPEG. null when `step` (which hears of each) stops it. */
async function drawSides(sides: readonly string[], draw: (side: string) => Promise<HTMLCanvasElement>, step: (done: number, of: number) => boolean): Promise<Map<string, { width: number; height: number; blob: Blob }> | null> {
  const pool = new EncoderPool("image/jpeg"), files: { side: string; width: number; height: number; file: Promise<Blob> }[] = [];
  try {
    for (const [i, side] of sides.entries()) {
      if (!step(i, sides.length)) return null;
      const c = await draw(side);
      files.push({ side, width: c.width, height: c.height, file: (await pool.encode(await createImageBitmap(c))).result });
      c.width = 0; // gives its memory back at once
    }
    const out = new Map<string, { width: number; height: number; blob: Blob }>();
    for (const { side, width, height, file } of files) out.set(side, { width, height, blob: await file });
    return out;
  } finally {
    pool.close();
  }
}

export interface Place {
  job: number;
  /** The middle of the card on the front page; the back is on the other side of the paper, mirrored. */
  x: number;
  y: number;
}

/** Where each copy goes, page by page. */
export function sheets(jobs: readonly Job[], g: ReturnType<typeof gridFor>): Place[][] {
  const spots = g.ys.flatMap((y) => g.xs.map((x) => ({ x: x + g.card.w / 2, y: y + g.card.h / 2 })));
  const all = jobs.flatMap((j, job) => Array.from({ length: j.copies }, () => job)), pages: Place[][] = [];
  for (let i = 0; i < all.length; i += spots.length) pages.push(all.slice(i, i + spots.length).map((job, k) => ({ job, ...spots[k]! })));
  return pages;
}

/** The pages of the PDF; `picture` is the number of a side's picture.
 *
 *  The paper is always upright, so printers turn it over at its long edge, like the page of a book: left and right change
 *  places, up stays up. A card on its side has its top to the right on the front, and so to the left on the back: then a
 *  card turned over like a page has both sides upright.
 *
 *  Mats are larger and go on other paper, so they have sheets of their own after those of the cards. */
export function layOut(jobs: readonly Job[], o: Pick<PrintOptions, "paper" | "marks" | "bleed" | "backs">, picture: (side: string) => number): PdfPage[] {
  const mats = jobs.filter((j) => j.cut === "mat"), cards = jobs.filter((j) => j.cut !== "mat");
  return [...(cards.length ? layOutAlike(cards, o, picture, CARD_MM) : []), ...(mats.length ? layOutAlike(mats, o, picture, MAT_MM) : [])];
}

function layOutAlike(jobs: readonly Job[], o: Pick<PrintOptions, "paper" | "marks" | "bleed" | "backs">, picture: (side: string) => number, piece: { w: number; h: number }): PdfPage[] {
  const b = o.bleed ? HOME_BLEED : 0, g = gridFor({ paper: o.paper, bleed: b }, piece), fronts: PdfPage[] = [], backs: PdfPage[] = [];
  for (const places of sheets(jobs, g)) {
    const [front, back] = [new PdfPage(g.w, g.h), new PdfPage(g.w, g.h)];
    for (const { job, x, y } of places) {
      const j = jobs[job]!, side = (j.cut === "landscape") !== g.lying, w = g.card.w + 2 * b, high = g.card.h + 2 * b;
      front.image(picture(j.front), x - w / 2, y - high / 2, w, high, side ? 1 : 0);
      if (o.backs !== "none" && j.back) back.image(picture(j.back), g.w - x - w / 2, y - high / 2, w, high, side ? -1 : 0);
    }
    if (o.marks) {
      const [x0, x1, y0, y1] = [g.xs[0]! - b, g.xs.at(-1)! + g.card.w + b, g.ys[0]! - b, g.ys.at(-1)! + g.card.h + b];
      for (const x of new Set(g.xs.flatMap((v) => [v, v + g.card.w]))) front.line(x, y0 - 4, x, y0 - 0.5), front.line(x, y1 + 0.5, x, y1 + 4);
      for (const y of new Set(g.ys.flatMap((v) => [v, v + g.card.h]))) front.line(x0 - 4, y, x0 - 0.5, y), front.line(x1 + 0.5, y, x1 + 4, y);
    }
    fronts.push(front);
    backs.push(back);
  }
  // nothing on any back: only the fronts. For two-sided printing a sheet then has an empty page, or the next front would be behind it
  const none = o.backs === "none" || (jobs.every((j) => !j.back) && (o.backs === "after" || fronts.length === 1));
  return none ? fronts : o.backs === "after" ? [...fronts, ...backs] : fronts.flatMap((p, i) => [p, backs[i]!]);
}

/** Makes the file; null when stopped. */
export async function makePrint(jobs: readonly Job[], o: PrintOptions, draw: DrawFace, step: (done: number, of: number) => boolean): Promise<Blob | null> {
  return o.way === "home" ? makeSheets(jobs, o, draw, step) : makePictures(jobs, o, draw, step);
}

async function makeSheets(jobs: readonly Job[], o: PrintOptions, draw: DrawFace, step: (done: number, of: number) => boolean): Promise<Blob | null> {
  const names = [...new Set(jobs.flatMap((j) => (o.backs === "none" || !j.back ? [j.front] : [j.front, j.back])))];
  const drawn = await drawSides(names, (s) => draw(s, o.bleed ? HOME_BLEED : 0), step);
  if (!drawn) return null;
  const pictures: Picture[] = [];
  for (const s of names) {
    const { width, height, blob } = drawn.get(s)!;
    pictures.push({ width, height, data: new Uint8Array(await blob.arrayBuffer()) });
  }
  return writePdf(layOut(jobs, o, (s) => names.indexOf(s)), pictures);
}

/** The files for a service, by name, and which side is in each. All are upright; a landscape lies on its side as on a
 *  sheet. One back for all cards is one file. Mats are another product, so they are in a folder of their own, as they are held. */
export function pictureFiles(jobs: readonly Job[], each: boolean): PictureFile[] {
  const mats = jobs.filter((j) => j.cut === "mat"), cards = jobs.filter((j) => j.cut !== "mat");
  return [...(cards.length ? filesAlike(cards, each) : []), ...(mats.length ? filesAlike(mats, each).map((f) => ({ ...f, name: `mats/${f.name}` })) : [])];
}

interface PictureFile {
  name: string;
  side: string;
  turn: 0 | 1 | -1;
}

function filesAlike(jobs: readonly Job[], each: boolean): PictureFile[] {
  const list = each ? jobs.flatMap((j) => Array.from({ length: j.copies }, () => ({ ...j, copies: 1 }))) : jobs;
  const digits = String(list.length).length;
  const names = uniqueNames(list.map((j, i) => `${String(i + 1).padStart(digits, "0")} ${fileName(j.name, "card")}${j.copies > 1 ? `, ${j.copies} copies` : ""}`), ".jpg");
  const turn = (j: Job, dir: 1 | -1) => (j.cut === "landscape" ? dir : 0) as 0 | 1 | -1;
  // the usual back is one picture, also when a landscape has it
  const back = (j: Job) => (j.back === dominionBack("landscape") ? { side: dominionBack("portrait"), turn: 0 as const } : { side: j.back, turn: turn(j, -1) });
  const one = new Set(list.map((j) => JSON.stringify(back(j)))).size === 1;
  return [
    ...list.map((j, i) => ({ name: `fronts/${names[i]!}`, side: j.front, turn: turn(j, 1) })),
    ...(one && list[0]!.back ? [{ name: "back.jpg", ...back(list[0]!) }] : list.flatMap((j, i) => (j.back ? [{ name: `backs/${names[i]!}`, ...back(j) }] : []))),
  ];
}

async function makePictures(jobs: readonly Job[], o: PrintOptions, draw: DrawFace, step: (done: number, of: number) => boolean): Promise<Blob | null> {
  const files = pictureFiles(jobs, o.each), key = (f: (typeof files)[number]) => `${f.turn} ${f.side}`;
  const drawn = await drawSides([...new Set(files.map(key))], async (k) => {
    const at = k.indexOf(" "), dir = Number(k.slice(0, at)) as 0 | 1 | -1, c = await draw(k.slice(at + 1), SERVICE_BLEED);
    return dir ? turned(c, dir) : c;
  }, step);
  if (!drawn) return null;
  const zip = new Zip();
  for (const f of files) await zip.add(f.name, drawn.get(key(f))!.blob);
  return zip.finish();
}

/** The size of the pictures for a service, for the guide. */
export const SERVICE_SIZE = { mm: [CARD_MM.w + 2 * SERVICE_BLEED, CARD_MM.h + 2 * SERVICE_BLEED], px: [px(CARD_MM.w + 2 * SERVICE_BLEED), px(CARD_MM.h + 2 * SERVICE_BLEED)], bleed: SERVICE_BLEED };
