// The color tuner: sets the values of one of the set's own colors while the card shows the result.
// It holds the color being changed (the library gets it now and then, and at the end) and its own
// undo steps, as a color belongs to the set rather than to the card.

import { boxColors, hexOf, bannerInk, boxInk, wideColor, wideInk, type ColorLook, type OwnColor } from "../render/recolor";
import type { ColorName } from "../render/colors";
import type { Control, Section } from "./controls";

export const COLOR_NAMES: Record<ColorName, string> = {
  action: "Action", treasure: "Treasure", victory: "Victory", reaction: "Reaction", duration: "Duration",
  reserve: "Reserve", night: "Night", ruins: "Ruins", shelter: "Shelter", curse: "Curse",
};

const PREF = "dcg.colors";
/** Whether colors are offered as one color per card, or with every setting. Kept for all cards. */
export const simpleColors = (): boolean => localStorage.getItem(PREF) !== "advanced";
export const colorModeControl = (changed: () => void): Control => ({
  id: "color.mode", type: "segments", label: "Options", title: "Simple: pick one color, and the rest follows. Advanced: two colors, textures and every part by itself",
  value: simpleColors() ? "simple" : "advanced", options: [["simple", "Simple"], ["advanced", "Advanced"]],
  set: (v) => {
    localStorage.setItem(PREF, v);
    changed();
  },
});

/** A color of which only the banners are given; Action's texture is neutral and suits any color. */
export const simpleLook = (banner: string): ColorLook => ({ texture: "action", banner });

/** What follows from the banner color unless it is set. */
const FOLLOWS = ["edge", "center", "wide", "ink", "textInk"] as const;
const SWATCHES: [string, string][] = [
  ["#d98c9a", "Rose"], ["#c4544a", "Red"], ["#e08a3c", "Orange"], ["#dcb545", "Gold"], ["#a9bf5a", "Lime"], ["#6f9e5a", "Green"],
  ["#5aa39a", "Teal"], ["#7fb2d8", "Sky"], ["#4f7fbf", "Blue"], ["#8a73b8", "Violet"], ["#8f6b4a", "Brown"], ["#4a4a50", "Charcoal"],
];

export interface TunerActions {
  /** The color changed: show it, and save it soon. */
  changed(): void;
  done(): void;
  cancel(): void;
  remove(): void;
}

const same = (a: OwnColor, b: OwnColor) => JSON.stringify(a) === JSON.stringify(b);

export class Tuner {
  now: OwnColor;
  /** Shows the color as it was before. */
  before = false;
  private past: OwnColor[] = [];
  private future: OwnColor[] = [];
  private last = { key: "", time: 0 };

  constructor(readonly setId: string, readonly first: OwnColor, readonly isNew: boolean, private readonly act: TunerActions) {
    this.now = structuredClone(first);
  }

  get shown(): OwnColor {
    return this.before ? this.first : this.now;
  }

  /** One step; changes of the same value in quick succession (a drag) are one. */
  private change(key: string, edit: (c: OwnColor) => void): void {
    const next = structuredClone(this.now);
    edit(next);
    if (same(next, this.now)) return;
    const time = Date.now();
    if (key !== this.last.key || time - this.last.time > 800) this.past.push(this.now);
    this.last = { key, time };
    this.future = [];
    this.now = next;
    this.before = false;
    this.act.changed();
  }

  private set<K extends keyof ColorLook>(key: K, v: ColorLook[K] | undefined): void {
    this.change(key, ({ look }) => {
      if (v === undefined) delete look[key];
      else look[key] = v;
    });
  }

  /** Picks the color as a whole: the text box and the lettering follow it. */
  private pick(v: string): void {
    this.change("banner", ({ look }) => {
      look.banner = v;
      for (const k of FOLLOWS) delete look[k];
    });
  }

  undo(): void {
    this.step(this.past, this.future);
  }

  redo(): void {
    this.step(this.future, this.past);
  }

  private step(from: OwnColor[], to: OwnColor[]): void {
    const c = from.pop();
    if (!c) return;
    to.push(this.now);
    this.now = c;
    this.last.key = "";
    this.before = false;
    this.act.changed();
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  /** What the properties pane shows. `used`: how many cards of the set have the color;
   *  `wide`: the card shown is a landscape. */
  sections(used: number, wide: boolean): Section[] {
    const { name, look } = this.now;
    const box = boxColors(look);
    const color = (key: "banner" | "edge" | "center" | "metal" | "wide", label: string, title: string, auto: string): Control => ({
      id: `tune.${key}`, type: "color", label, title, value: look[key] ?? auto, own: key !== "banner" && look[key] !== undefined,
      set: (v) => this.set(key, v), reset: () => this.set(key, undefined),
    });
    const percent = (key: "grain" | "spread", label: string, title: string, min: number, max: number): Control => ({
      id: `tune.${key}`, type: "number", slider: true, label, title, min, max, step: 1, value: (look[key] ?? 1) * 100, own: look[key] !== undefined,
      set: (v) => this.set(key, v === 100 ? undefined : v / 100), reset: () => this.set(key, undefined),
    });
    const ink = (key: "ink" | "textInk", label: string, auto: string): Control => ({
      id: `tune.${key}`, type: "select", label, value: look[key] ?? "auto", own: look[key] !== undefined,
      options: [["auto", `Auto (${auto})`], ["black", "Black"], ["white", "White"]],
      set: (v) => this.set(key, v === "auto" ? undefined : (v as "black" | "white")), reset: () => this.set(key, undefined),
    });
    const simple = simpleColors();
    const own: Section[] = [
      {
        title: "Own color",
        controls: [
          { id: "tune.name", type: "text", label: "Name", value: name, set: (v) => { if (v) this.change("name", (c) => (c.name = v)); } },
          colorModeControl(() => this.act.changed()),
          ...(simple ? [
            { id: "tune.pick", type: "color", label: "Color", title: "The whole card follows this color", value: look.banner, set: (v) => this.pick(v) },
            { id: "tune.swatches", type: "swatches", value: look.banner, options: SWATCHES, set: (v) => this.pick(v) },
            ...(FOLLOWS.some((k) => look[k] !== undefined) ? [{ id: "tune.follows", type: "note" as const, text: "Parts of this color are set by hand. Picking a color here makes them follow it." }] : []),
          ] satisfies Control[] : []),
          { id: "tune.show", type: "segments", label: "Show", title: "Compare with how the color was when you opened it", value: this.before ? "before" : "now", options: [["now", "Now"], ["before", "Before"]], set: (v) => {
            this.before = v === "before";
            this.act.changed();
          } },
          { id: "tune.end", type: "buttons", buttons: [
            { label: "Done", title: "Keep the color", on: () => this.act.done() },
            { label: "Cancel", title: this.isNew ? "Don't make this color" : "Put the color back as it was", on: () => this.act.cancel() },
            ...(this.isNew ? [] : [{ label: "Delete", title: "Take this color out of the set", danger: true, on: () => this.act.remove() }]),
          ] },
          { id: "tune.used", type: "note", text: used === 1 ? "1 card of this set has this color." : `${used} cards of this set have this color, and all change with it.` },
        ],
      },
    ];
    if (simple) return own;
    return [
      ...own,
      {
        title: "Banners",
        controls: [
          color("banner", "Color", wide ? "The title plate and the ribbon" : "The title and type banners, and the ribbons", look.banner),
          ...(wide ? [] : [{ id: "tune.texture", type: "select", label: "Texture of", title: "The real color whose grain and stains are used", value: look.texture, options: Object.entries(COLOR_NAMES), set: (v: string) => this.set("texture", v as ColorName) } as Control]),
          percent("grain", "Texture %", "How strong the light and dark of the texture are", 0, 250),
          ink("ink", "Lettering", bannerInk({ ...look, ink: undefined })),
        ],
      },
      {
        title: "Text box",
        controls: wide ? [
          color("wide", "Color", "The text box of landscapes. Automatic: like the banner", wideColor(look)),
          ink("textInk", "Text", wideInk({ ...look, textInk: undefined })),
        ] : [
          color("edge", "Edges", "Automatic: a soft tint of the banner color, like real cards", hexOf(box.edge)),
          color("center", "Middle", "Automatic: the pale parchment of real cards", hexOf(box.center)),
          percent("spread", "Edge width %", "How far the edge color reaches in", 20, 400),
          ink("textInk", "Text", boxInk({ ...look, textInk: undefined })),
        ],
      },
      { title: wide ? "Metal" : "Metal and wood", controls: [color("metal", "Color", "Automatic: as printed", "")] },
    ];
  }
}
