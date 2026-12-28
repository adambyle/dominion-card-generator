// The shapes a card can have, and how large each is drawn (at 600 dpi).

export const SHAPES = ["portrait", "landscape", "full-art", "pile-marker", "mat"] as const;
export type Shape = (typeof SHAPES)[number];
export const isShape = (v: unknown): v is Shape => (SHAPES as readonly unknown[]).includes(v);

/** The two ways cards lie, which a set's backs are for. */
export type Side = "portrait" | "landscape";
export const sideOf = (s: Shape): Side => (s === "portrait" || s === "full-art" ? "portrait" : "landscape");

/** What it is cut to. Cards come upright or lying; a mat is larger, and on cardboard. */
export type Cut = Side | "mat";
export const CUTS: readonly Cut[] = ["portrait", "landscape", "mat"];

const TALL: [number, number] = [1260, 2016], WIDE: [number, number] = [2016, 1260];
/** Width and height in pixels. Those of cards leave out the black margin; a mat has none. */
export const DRAWN: Record<Shape, [w: number, h: number]> = { portrait: TALL, "full-art": TALL, landscape: WIDE, "pile-marker": WIDE, mat: [2952, 1912] };

export const SHAPE_NAMES: Record<Shape, string> = { portrait: "Portrait", landscape: "Landscape", "full-art": "Full art", "pile-marker": "Pile marker", mat: "Player mat" };
