// What the properties pane shows: the selected part first, then the settings of the whole card.

import type { Editor } from "../editor/editor";
import type { PartId } from "../editor/snap";
import { autoCorners, bigParts, CARD_COLORS, cardTypes, colorsOf, colorTypes, cornerNodes, cornersMatch, fillCorners, hasArrow, inferredCorner, isCorner, isLevel, isTimes, isValueField, mirrorCorner, scrollOf, SET_ICONS, setArrow, setArtPlace, setPieceMove, setScrollKind, setShape, setTextBox, setTimes, settleCorners, setTweak, setShadowBack, shadowPlace, shadowText, shapeOf, tweakOf, type Shape, type BoxStyleChoice, type CornerId, type EditorDoc, type SetStyle, type SymNode, type TextElement, type ValueFieldId, hasText, isPlain, lies, PLAYER_COLORS, SHAPES, type TextPlace } from "../editor/model";
import { textOf } from "../editor/edit";
import { resolveColors, type ColorKey, type ColorName } from "../render/colors";
import { isOwnColor, ownColorKey, type Ink, type OwnColor } from "../render/recolor";
import { isOwnSym } from "../text/markup";
import type { Rect } from "../render/info";
import type { ScrollKind } from "../render/card";
import { autoTextPlace } from "../render/formats";
import { SHAPE_NAMES } from "../render/shapes";
import { LANDSCAPE_TYPES, landscapeType, type LandscapeType } from "../render/landscape";
import { wordingHints } from "../editor/wording";
import { checkCard, type Issue } from "../library/check";
import { MAX_COPIES } from "../library/clean";
import { choice, type Control, type Section } from "./controls";
import type { StylePart } from "./setpage";
import { COLOR_NAMES } from "./tuner";

/** Without `write` it isn't linked with a pile. */
export interface RandomizerActions {
  /** Cards of the pile that its text doesn't name, though it names others. */
  unnamed: string[];
  write?(): void;
  collage?(): void;
  top?(): void;
}

export interface PaneActions {
  pickArt(): void;
  linkArt(url: string): void;
  /** The user's own set icons this card can choose from. */
  icons: [key: string, name: string][];
  addIcon(): void;
  /** Shows what the whole set shares, at one part of it. */
  openStyle(part: StylePart): void;
  /** The number of this card in a game when it isn't set by hand; null for the back of another card. */
  usualCopies: number | null;
  /** What is on its back, as its menu calls it. */
  back: string;
  /** The card whose back this is. */
  frontName?: string;
  backMenu(at: HTMLElement): void;
  /** The picture of its other side, "" while it is drawn. */
  backSrc: string;
  /** It has the back of Shadow cards, with settings of its own. */
  shadowBack: boolean;
  showSides(): void;
  /** The set's own colors, and what else it says about how cards look. */
  colors: OwnColor[];
  style: SetStyle;
  /** Makes a color that starts out like `from`, and puts it on the card. */
  newColor(slot: "color1" | "color2", from: ColorKey | LandscapeType): void;
  /** Shows the pane again after a change that isn't one of the card. */
  redraw(): void;
  tuneColor(key: string): void;
  /** The cards linked with this one. */
  linked: { id: string; name: string }[];
  openCard(id: string): void;
  linkMenu(at: HTMLElement): void;
  /** Only for the Randomizer of a split pile. */
  randomizer?: RandomizerActions;
  /** The size of the art on the card. */
  art?: { width: number; height: number };
  /** The card's art isn't in this browser. */
  artAway: boolean;
}

/** Menu entry that is an action rather than an icon or color. */

export const LEVEL_HINT = "Level lines up the symbols of a cost; real cards print debt a little higher than the coin beside it";
export const LEVEL_OPTIONS: [value: string, label: string][] = [["level", "Level"], ["print", "As printed"]];

const BANNERS: Record<ScrollKind, string> = { heirloom: "Heirloom banner", study: "Study banner" };
/** Shows the Heirloom banner, the Study banner or neither; hiding keeps the text for when it comes back. */
export function setScroll(editor: Editor, on: ScrollKind | null): void {
  const was = scrollOf(editor.doc);
  if (on === was) return;
  editor.change(on ? `Add ${BANNERS[on]}` : `Remove ${BANNERS[was!]}`, (d) => {
    setScrollKind(d, on);
  });
  if (on) editor.setFocus({ kind: "field", id: "heirloom" });
  else if (editor.focus?.kind === "field" && editor.focus.id === "heirloom") editor.setFocus(null);
}

export function showArrow(editor: Editor, on: boolean): void {
  if (on !== hasArrow(editor.doc)) editor.change(on ? "Add Traveller arrow" : "Remove Traveller arrow", (d) => setArrow(d, on));
}

/** Changes the corner values; they settle once nobody is typing in them. */
function editCorners(editor: Editor, label: string, f: (d: EditorDoc) => void): void {
  const typing = editor.focus?.kind === "field" && isCorner(editor.focus.id);
  editor.change(label, (d) => {
    f(d);
    if (!typing) settleCorners(d);
  });
}

export const multiply = (editor: Editor, id: CornerId, on: boolean): void => editCorners(editor, on ? "Multiplier" : "Plain value", (d) => setTimes(d, id, on));

/** Where a Treasure's corner values come from. */
function cornerSource(editor: Editor): Control {
  const { doc } = editor, typing = editor.focus?.kind === "field" && isCorner(editor.focus.id);
  const auto = textOf(inferredCorner(doc)).replace("^", "Potion");
  const value = typing ? "own" : doc.noCorners ? "none" : autoCorners(doc) ? "auto" : "own";
  const reset = () => {
    if (typing) editor.setFocus(null);
    editor.change("Automatic corner values", (d) => {
      delete d.noCorners;
      delete d.cornersApart;
      d.cornerLeft = [];
      d.cornerRight = [];
    });
  };
  return {
    id: "corners", type: "select", label: "Corners", title: "Automatic: the large value in the text", value, own: value !== "auto",
    options: [["auto", `Auto (${auto || "none"})`], ["own", "By hand"], ["none", "None"]],
    set: (v) => {
      if (v === "auto") return reset();
      if (v === "own") return editor.setFocus({ kind: "field", id: "cornerLeft" });
      if (typing) editor.setFocus(null);
      editor.change("No corner values", (d) => {
        d.cornerLeft = [];
        d.cornerRight = [];
        d.noCorners = true;
      });
    },
    reset,
  };
}

/** Changes a paragraph, large value or dividing line. */
export function editElement(editor: Editor, id: number, label: string, f: (e: TextElement) => void, merge?: string): void {
  editor.change(label, (d) => {
    const e = d.elements.find((x) => x.id === id);
    if (e) f(e);
  }, merge && `${merge}:${id}`);
}

/** Its size compared to the automatic one (1 = the same). */
export const sizeElement = (editor: Editor, id: number, k: number): void => editElement(editor, id, "Change size", (e) => {
  if (k === 1) delete e.k;
  else e.k = k;
}, "k");

export const alignElement = (editor: Editor, id: number, list: boolean): void => editElement(editor, id, list ? "Make a list" : "Center lines", (e) => {
  if (list) e.align = "left";
  else delete e.align;
});

export function setLevel(editor: Editor, level: boolean): void {
  if (level !== isLevel(editor.doc)) editor.change(level ? "Level symbols" : "Symbols as printed", (d) => {
    delete d.level;
    if (isLevel(d) !== level) d.level = level;
  });
}

const cap = (c: string) => c[0]!.toUpperCase() + c.slice(1);

export function inspect(editor: Editor, act: PaneActions): Section[] {
  const { doc, info } = editor;
  const part = editor.artActive ? artSection(editor, act) : editor.part ? partSection(editor, editor.part, act) : elementSection(editor);
  const out: Section[] = part ? [part] : [];
  const symbols = !editor.artActive && editor.part && isValueField(editor.part) ? symbolSection(editor, editor.part) : null;
  if (symbols) out.push(symbols);

  const shape = shapeOf(doc), portrait = shape === "portrait", tall = lies(doc) === "portrait", bare = isPlain(doc);
  const types = cardTypes(doc);
  const card: Control[] = [{
    id: "shape", type: "select", label: "Shape", title: "Automatic: by the types, so an Event is landscape. Full art is for cards like Gold, Province and Curse", value: doc.shape ?? "auto", own: !!doc.shape,
    options: [["auto", landscapeType(types) ? "Auto (landscape)" : "Auto (portrait)"], ...SHAPES.map((s): [string, string] => [s, SHAPE_NAMES[s]])],
    set: (v) => editor.change("Shape", (d) => {
      if (v === "auto") delete d.shape;
      else setShape(d, v as Shape);
    }),
    reset: () => editor.change("Automatic shape", (d) => delete d.shape),
  }];
  if (shape === "landscape" && !landscapeType(types)) {
    card.push({
      id: "plate", type: "select", label: "Frame", title: "Which landscape frame to use, as these types have none", value: doc.plate ?? "event",
      options: LANDSCAPE_TYPES.map((t) => [t, cap(t)]), set: (v) => editor.change("Frame", (d) => (d.plate = v as LandscapeType)),
    });
  }
  if (tall && (types.includes("Treasure") || cornerNodes(doc, "cornerLeft").length || cornerNodes(doc, "cornerRight").length)) card.push(cornerSource(editor));
  if (shape === "mat") card.push(...outlineControls(editor));
  if (!bare) card.push(...choice({
    id: "icon", label: "Set icon", customLabel: "Custom icon", value: doc.icon, builtIn: [["", "None"], ...SET_ICONS], custom: act.icons, none: "", addLabel: "Add an icon…", all: { label: "Icon of the whole set…", on: () => act.openStyle("icon") },
    set: (v) => editor.change("Set icon", (d) => (d.icon = v)),
    add: () => {
      act.addIcon();
      editor.draw(); // the menu shows the card's icon again
    },
  }));
  if (portrait && !doc.randomizer) {
    card.push({
      id: "scroll", type: "select", label: "Banner", title: "At the bottom of the text: the yellow banner that names a card's Heirloom, or the purple one that names a Learning card's Study", value: scrollOf(doc) ?? "off", options: [["off", "None"], ["heirloom", "Heirloom (yellow)"], ["study", "Study (purple)"]],
      set: (v) => setScroll(editor, v === "off" ? null : (v as ScrollKind)),
    }, {
      id: "arrow", type: "segments", label: "Traveller arrow", title: "The pale arrow behind the text; by itself on cards with the type Traveller", value: hasArrow(doc) ? "on" : "off", options: [["off", "Off"], ["on", "On"]],
      set: (v) => showArrow(editor, v === "on"),
    });
  }
  if (act.randomizer) out.push(randomizerSection(act.randomizer));
  out.push({ title: "Card", controls: card });
  const pile: Control[] = [
    { id: "back.picture", type: "picture", src: act.backSrc, alt: "Its other side", title: "Show both sides", card: shape === "mat" ? "mat" : lies(doc), on: () => act.showSides() },
    { id: "back", type: "buttons", buttons: [{ label: act.back, title: "Choose what is on the back", menu: true, on: act.backMenu }] },
  ];
  if (act.shadowBack) pile.push(...shadowControls(editor));
  if (act.usualCopies === null) pile.push({ id: "back-of", type: "note", text: `This card is the back of ${act.frontName}.` });
  else pile.push({
    id: "copies", type: "number", label: "Copies", title: "How many of this card a game has. Automatic: by its types, and by the set. Drag to change", min: 0, max: MAX_COPIES, step: 1, value: doc.copies ?? act.usualCopies, own: doc.copies !== undefined,
    set: (v) => editor.change("Copies", (d) => (d.copies = v), "copies"), reset: () => editor.change("Automatic copies", (d) => delete d.copies),
  });
  out.push(colorSection(editor, types, act, tall));
  out.push({
    title: "Linked cards", controls: [
      ...(act.linked.length ? [{ id: "links", type: "hints" as const, items: act.linked.map(({ id, name }) => ({ text: name, button: "Open", title: `Edit ${name}`, on: () => act.openCard(id) })) }] : []),
      { id: "link", type: "buttons", buttons: [{ label: act.linked.length ? "Links…" : "Link a card…", title: "Cards that belong together, such as an Heirloom, a split pile, or an Ally and its Liaison", menu: true, on: act.linkMenu }] },
    ],
  });

  out.push({ title: "Back and copies", controls: pile });

  const now = editor.textSizes();
  const own = doc.text ?? {};
  const setText = (key: keyof typeof own, label: string, v: number | undefined) => editor.change(label, (d) => {
    const next = { ...d.text, [key]: v };
    if (v === undefined) delete next[key];
    d.text = Object.keys(next).length ? next : undefined;
    if (!d.text) delete d.text;
  }, `text.${key}`);
  const text: Control[] = [
    {
      id: "body", type: "number", label: "Size", title: "Size of the rules text. Drag to change (Ctrl+Shift+< and > while typing)", min: 36, max: 110, step: 0.5,
      value: own.body ?? now.body, own: own.body !== undefined, set: (v) => setText("body", "Text size", v), reset: () => setText("body", "Automatic text size", undefined),
    },
    {
      id: "lead", type: "number", label: "Bonus lines", title: "Size of lines such as +1 Card. Drag to change", min: 36, max: 130, step: 0.5,
      value: own.lead ?? now.lead, own: own.lead !== undefined, set: (v) => setText("lead", "Bonus line size", v), reset: () => setText("lead", "Automatic bonus line size", undefined),
    },
    {
      id: "pitch", type: "number", label: "Line spacing", title: "Distance between lines, as a multiple of the size. Drag to change", min: 0.8, max: 2, step: 0.01,
      value: own.pitch ?? now.pitch, own: own.pitch !== undefined, set: (v) => setText("pitch", "Line spacing", v), reset: () => setText("pitch", "Automatic line spacing", undefined),
    },
  ];
  if (shape === "full-art") {
    text.unshift(...fullArtControls(editor, types));
  }
  if (info?.text?.layout && !info.text.layout.fits) {
    text.push({ id: "fit", type: "note", warn: true, text: own.body ? "The text doesn't fit at this size." : "The text doesn't fit, even at the smallest size." });
  }
  if (editor.part !== "text") {
    text.push({ id: "box-edit", type: "buttons", buttons: [{ does: "adjust-text-box", label: "Adjust text box", title: "Move or resize the area of the text on the card", on: () => editor.selectPart("text") }] });
  }
  if (hasText(doc)) out.push({ title: shape === "mat" ? "Mat text" : "Card text", controls: text });
  out.push(checkSection(editor, act));
  return out;
}

/** Takes what it says and shows from the pile. */
function randomizerSection({ unnamed, write, collage, top }: RandomizerActions): Section {
  return { title: "Randomizer", controls: [
    ...(unnamed.length ? [{ id: "randomizer-old", type: "note" as const, warn: true, text: `The text doesn’t name ${unnamed.join(", ")}.` }] : []),
    ...(write && collage ? [{ id: "randomizer", type: "buttons" as const, buttons: [
      { does: "write-randomizer" as const, label: "Write from pile", title: "Take the name, types, cost and text from the cards of the pile as they are now", on: write },
      { does: "make-collage" as const, label: "Collage", title: "Make the art of all cards of the pile into one picture", on: collage },
      ...(top ? [{ does: "top-art" as const, label: "Top card’s art", title: "Use the art of the pile’s first card", on: top }] : []),
    ] }] : [{ id: "randomizer-alone", type: "note" as const, text: "Link it with the cards of a split pile: it is printed for them." }]),
  ] };
}

/** Wording to bring in line with real cards, and what else to look at. */
function checkSection(editor: Editor, act: PaneActions): Section {
  const { doc, info } = editor;
  const hints = wordingHints(doc, editor.st ? editor.element?.id : undefined);
  const issues = checkCard(doc, info ? { info, art: act.art } : undefined);
  const show = (at: Issue["at"]) => {
    if (at === "art") editor.setArtActive(true);
    else if (at === "text") editor.selectPart("text");
    else if (at) editor.setFocus({ kind: "field", id: at });
  };
  const ignore = (key: string) => editor.change("Ignore a suggestion", (d) => (d.ignore = [...(d.ignore ?? []), key]));
  const controls: Control[] = [];
  if (hints.length) {
    controls.push({
      id: "wording", type: "hints", items: hints.map((x) => ({
        was: x.was, now: x.now, button: "Change", title: "Word it as real cards do", on: () => editor.reword([x]),
        ignore: () => ignore(x.key),
      })),
    });
    if (hints.length > 1) controls.push({ id: "wording-all", type: "buttons", buttons: [{ does: "take-all-wording", label: "Change all", title: "Take all of these suggestions", on: () => editor.reword(hints) }] });
  }
  if (issues.length) controls.push({ id: "issues", type: "hints", items: issues.map(({ text, at, key }) => ({ text, ...(key ? { ignore: () => ignore(key) } : {}), ...(at ? { title: "Go to that part of the card", on: () => show(at) } : {}) })) });
  if (!controls.length) controls.push({ id: "fine", type: "note", text: "Nothing to fix." });
  return { title: "Check", controls };
}

function elementSection(editor: Editor): Section | null {
  const el = editor.element;
  if (!el) return null;
  const at = editor.doc.elements.indexOf(el);
  const edit = (label: string, f: (e: TextElement) => void, merge?: string) => editElement(editor, el.id, label, f, merge);
  const controls: Control[] = [{
    id: "k", type: "number", label: el.kind === "rule" ? "Length %" : "Size %", title: "Compared to the automatic size. Drag to change", min: 20, max: 400, step: 1,
    value: (el.k ?? 1) * 100, own: el.k !== undefined,
    set: (v) => sizeElement(editor, el.id, v / 100),
    reset: () => edit("Automatic size", (e) => delete e.k),
  }];
  if (el.kind === "para") {
    controls.push({
      id: "align", type: "segments", label: "Lines", value: el.align ?? "center", options: [["center", "Centered"], ["left", "List"]],
      title: "A list lines up on the left, with the whole block centered",
      set: (v) => alignElement(editor, el.id, v === "left"),
    });
  }
  if (el.kind === "value" || (el.kind === "para" && bigParts(el.nodes))) {
    controls.push({
      id: "large", type: "segments", label: "Show as", value: el.kind === "value" ? "large" : "text", options: [["text", "Text"], ["large", "Large"]],
      set: (v) => editor.setLarge(el.id, v === "large"),
    });
  }
  for (const [key, label] of [["mt", "Space above"], ["mb", "Space below"]] as const) {
    controls.push({
      id: key, type: "number", label, title: "Extra space. Drag to change", min: -60, max: 600, step: 1, value: el[key], own: el[key] !== 0,
      set: (v) => edit("Change spacing", (e) => (e[key] = v), key), reset: () => edit("Reset spacing", (e) => (e[key] = 0)),
    });
  }
  const buttons = [
    ...(at > 0 ? [{ does: "move-up" as const, label: "Move up", title: "Move up (Alt+↑ when selected)", on: () => editor.moveElement(el.id, -1) }] : []),
    ...(at < editor.doc.elements.length - 1 ? [{ does: "move-down" as const, label: "Move down", title: "Move down (Alt+↓ when selected)", on: () => editor.moveElement(el.id, 1) }] : []),
    { does: "delete-text" as const, label: "Delete", title: "Delete (Del when selected)", danger: true, on: () => { editor.setFocus(null); editor.deleteElement(el.id); } },
  ];
  controls.push({ id: "element", type: "buttons", buttons });
  return { title: el.kind === "para" ? "Paragraph" : el.kind === "value" ? "Large value" : "Dividing line", controls };
}

const PART_NAMES: Record<PartId, string> = {
  title: "Title", types: "Types", cost: "Cost", cornerLeft: "Left corner value", cornerRight: "Right corner value",
  creditLeft: "Illustration credit", creditRight: "Copyright", heirloom: "Banner", icon: "Set icon", text: "Text box",
};

/** The numbers of a line, value row, icon or the text box. */
function partSection(editor: Editor, id: PartId, act: PaneActions): Section | null {
  const { doc, info } = editor;
  if (!info) return null;
  const title = PART_NAMES[id];
  if (id === "text") return { title, controls: info.text ? boxControls(editor, info.text.box, info.text.autoBox) : [] };
  const part = info[id]?.part;
  if (!part) return null;
  const t = tweakOf(doc, id);
  const name = title.toLowerCase();
  const number = (key: keyof typeof t, label: string, value: number, min: number, max: number, step: number, what: string, hint: string): Control => ({
    id: `part.${key}`, type: "number", label, title: `${hint}. Drag to change`, value, min, max, step, own: t[key] !== undefined,
    set: (v) => editor.change(`${what} ${name}`, (d) => setTweak(d, id, { [key]: v }), `${key}:${id}`),
    reset: () => editor.change(`Automatic ${name}`, (d) => setTweak(d, id, { [key]: undefined })),
  });
  const controls: Control[] = [number("size", "Size", part.size, 12, 600, 0.5, "Resize", "An own size stays as it is, however long the text")];
  if (part.room !== undefined) controls.push(number("w", "Width", part.room, 60, 2000, 1, "Resize", "Longer text shrinks to this width"));
  controls.push(
    number("dx", "Move right", t.dx ?? 0, -2000, 2000, 1, "Move", "From the automatic place; less than 0 is left"),
    number("dy", "Move down", t.dy ?? 0, -2000, 2000, 1, "Move", "From the automatic place; less than 0 is up"),
  );
  if (isCorner(id)) {
    controls.unshift({
      id: "times", type: "segments", label: "Shows", title: "A multiplier, as on Fortune. Or type x2 in the corner", value: isTimes(cornerNodes(doc, id)) ? "times" : "value", options: [["value", "Value"], ["times", "Multiplier ×"]],
      set: (v) => multiply(editor, id, v === "times"),
    }, {
      id: "apart", type: "segments", label: "Both sides", title: "Whether the other corner gets the same value", value: autoCorners(doc) || cornersMatch(doc) ? "same" : "apart", options: [["same", "Same"], ["apart", "Different"]],
      set: (v) => {
        editCorners(editor, v === "same" ? "Same corner values" : "Different corner values", (d) => {
          fillCorners(d);
          if (v === "same") {
            delete d.cornersApart;
            mirrorCorner(d, id);
          } else d.cornersApart = true;
        });
        editor.rematch();
      },
    });
  }
  return { title, controls };
}

const SYMBOL_NAMES = { coin: "Coin", debt: "Debt", potion: "Potion", vp: "VP" };

/** How the symbols of a value row stand to each other. */
function symbolSection(editor: Editor, id: ValueFieldId): Section | null {
  const { doc } = editor;
  // the card may not be drawn again yet
  const pieces = (editor.info?.[id]?.pieces ?? []).map((p) => p.piece).filter((p) => p.src !== undefined && doc[id][p.src]?.t === "s");
  if (pieces.length < 2 && !pieces.some((p) => p.dx || p.dy)) return null;
  const controls: Control[] = [{
    id: "level", type: "segments", label: "Heights", title: LEVEL_HINT, value: isLevel(doc) ? "level" : "print", options: LEVEL_OPTIONS, own: doc.level === false,
    set: (v) => setLevel(editor, v === "level"), reset: () => setLevel(editor, true),
  }];
  for (const p of pieces) {
    const same = pieces.filter((q) => q.sym === p.sym), src = p.src!, n = doc[id][src] as SymNode;
    const name = (isOwnSym(p.sym) ? editor.ownSymbols.find((s) => s.key === p.sym)?.name ?? "Symbol" : SYMBOL_NAMES[p.sym]) + (same.length > 1 ? ` ${same.indexOf(p) + 1}` : "");
    for (const [key, way, minus] of [["dx", "right", "left"], ["dy", "down", "up"]] as const) {
      controls.push({
        id: `piece.${src}.${key}`, type: "number", label: `${name} ${way}`, title: `From its place in the row; less than 0 is ${minus}. Drag to change`, min: -2000, max: 2000, step: 1, value: n[key] ?? 0, own: !!n[key],
        set: (v) => editor.change("Move symbol", (d) => setPieceMove(d, id, src, { [key]: v }), `piece:${id}:${src}:${key}`),
        reset: () => editor.change("Automatic symbol place", (d) => setPieceMove(d, id, src, { [key]: 0 })),
      });
    }
  }
  if (!editor.piece) controls.push({ id: "pieces", type: "buttons", buttons: [{ does: "move-symbols", label: "Move on the card", title: "Drag each symbol by itself, or use the arrow keys", on: () => editor.selectPiece(id, pieces[0]!.src!) }] });
  return { title: "Symbols", controls };
}

function boxControls(editor: Editor, box: Rect, auto: Rect): Control[] {
  type Side = { mid: number; size: number };
  const read = (r: Rect) => ({ x: { mid: (r.x0 + r.x1) / 2, size: r.x1 - r.x0 }, y: { mid: (r.y0 + r.y1) / 2, size: r.y1 - r.y0 } });
  const now = read(box), usual = read(auto);
  const control = (id: string, label: string, axis: "x" | "y", key: keyof Side, min: number, max: number): Control => {
    const zero = key === "mid" ? usual[axis].mid : 0;
    const put = (what: string, v: number, merge?: string) => editor.change(what, (d) => {
      const r = { ...now, [axis]: { ...now[axis], [key]: v } };
      setTextBox(d, { x0: r.x.mid - r.x.size / 2, x1: r.x.mid + r.x.size / 2, y0: r.y.mid - r.y.size / 2, y1: r.y.mid + r.y.size / 2 }, auto);
    }, merge);
    return {
      id, type: "number", label, title: "Drag to change", min, max, step: 1, value: now[axis][key] - zero, own: Math.abs(now[axis][key] - usual[axis][key]) >= 0.5,
      set: (v) => put(key === "mid" ? "Move text box" : "Resize text box", v + zero, id), reset: () => put("Automatic text box", usual[axis][key]),
    };
  };
  return [
    control("box.w", "Width", "x", "size", 200, 2000), control("box.h", "Height", "y", "size", 100, 2000),
    control("box.x", "Move right", "x", "mid", -1500, 1500), control("box.y", "Move down", "y", "mid", -1500, 1500),
  ];
}

function placeControls(editor: Editor): Control[] {
  const pic = editor.info?.picture, art = editor.doc.art;
  if (!pic || !art) return [];
  const { rect: r, window: w } = pic;
  // where the middle of the window falls on the picture
  const at = { x: ((w.x0 + w.x1) / 2 - r.x0) / (r.x1 - r.x0), y: ((w.y0 + w.y1) / 2 - r.y0) / (r.y1 - r.y0) };
  const side = (key: "x" | "y", label: string, hint: string): Control => ({
    id: `art.${key}`, type: "number", label, title: `${hint}. Drag to change`, min: 0, max: 100, step: 0.5, value: at[key] * 100, own: art[key] !== undefined,
    set: (v) => editor.change("Move art", (d) => setArtPlace(d, { [key]: v / 100 }), `art.${key}`),
    reset: () => editor.change("Center art", (d) => setArtPlace(d, { [key]: 0.5 })),
  });
  return [
    {
      id: "art.zoom", type: "number", label: "Zoom %", title: "100 just fills the window. Drag to change, or turn the wheel over the art", min: 100, max: 800, step: 1,
      value: (art.zoom ?? 1) * 100, own: art.zoom !== undefined,
      set: (v) => editor.change("Zoom art", (d) => setArtPlace(d, { zoom: v / 100 }), "art.zoom"), reset: () => editor.change("Automatic art zoom", (d) => setArtPlace(d, { zoom: 1 })),
    },
    side("x", "Across %", "Which part of the picture is in the middle: 0 is its left edge"),
    side("y", "Down %", "Which part of the picture is in the middle: 0 is its top edge"),
  ];
}

/** The back of a Shadow card: its banner, and how the art sits there. */
function shadowControls(editor: Editor): Control[] {
  const { doc } = editor, own = doc.shadowBack ?? {}, now = shadowPlace(doc);
  const change = (label: string, v: Parameters<typeof setShadowBack>[1], merge?: string) => editor.change(label, (d) => setShadowBack(d, v), merge);
  const number = (key: "zoom" | "x" | "y", label: string, title: string, min: number, max: number): Control => ({
    id: `shadow.${key}`, type: "number", label, title: `${title}. Drag to change`, min, max, step: key === "zoom" ? 1 : 0.5, value: now[key] * 100, own: own[key] !== undefined,
    set: (v) => change("Art on the back", { [key]: v / 100 }, `shadow.${key}`), reset: () => change("Automatic art on the back", { [key]: undefined }),
  });
  return [
    {
      id: "shadow.text", type: "text", label: "Banner", title: "The text on the back", value: shadowText(doc), own: own.text !== undefined,
      set: (v) => change("Text on the back", { text: v }), reset: () => change("Automatic text on the back", { text: undefined }),
    },
    ...(doc.art ? [
      number("zoom", "Art zoom %", "100 just fills the back", 100, 800),
      number("x", "Art across %", "Which part of the art is in the middle: 0 is its left edge", 0, 100),
      number("y", "Art down %", "Which part of the art is in the middle: 0 is its top edge", 0, 100),
    ] : []),
  ];
}

function artSection(editor: Editor, act: PaneActions): Section {
  const has = !!editor.doc.art;
  return {
    title: "Art",
    controls: [
      ...(act.artAway ? [{ id: "art-away", type: "note" as const, text: "This picture isn’t in this browser. The Cloud view of the set says how to get it.", warn: true }] : []),
      ...placeControls(editor),
      { id: "art-link", type: "entry", placeholder: "Paste an image link", button: "Load", submit: act.linkArt },
      {
        id: "art", type: "buttons",
        buttons: [
          { does: "choose-art", label: has ? "Replace" : "Choose file", title: "Choose an image file (or double-click the art)", on: act.pickArt },
          ...(has ? [{ does: "remove-art" as const, label: "Remove", title: "Remove the art", danger: true, on: () => editor.change("Remove art", (d: EditorDoc) => delete d.art) }] : []),
        ],
      },
      ...(has ? [] : [{ id: "art-note", type: "note" as const, text: "You can also drop an image anywhere, or paste one." }]),
    ],
  };
}

/** A color's name, whoever made it. */
export const nameOfColor = (key: string, own: readonly OwnColor[]): string =>
  (isOwnColor(key) ? own.find((c) => ownColorKey(c.id) === key)?.name ?? "Custom" : COLOR_NAMES[key as ColorName] ?? cap(key));

/** Night's black text box goes with any colors, so it is a setting of its own. */
function nightControl(editor: Editor, types: string[], act: PaneActions): Control {
  const { doc } = editor, { night: _, ...rest } = doc;
  const put = (what: string, v?: boolean) => editor.change(what, (d) => {
    if (v === undefined) delete d.night;
    else d.night = v;
  });
  return {
    id: "night", type: "select", label: "Text box", title: "Night cards have a black text box, whatever the color of their banners. Automatic: by the types and colors",
    value: doc.night === undefined ? "auto" : doc.night ? "black" : "pale", own: doc.night !== undefined,
    options: [["auto", `Auto (${colorsOf(rest, types, act.style).night ? "black" : "normal"})`], ["pale", "Normal"], ["black", "Black (Night)"]],
    set: (v) => (v === "auto" ? put("Automatic text box color") : put("Text box color", v === "black")), reset: () => put("Automatic text box color"),
  };
}

/** Black or white lettering on this card. */
function inkControls(editor: Editor): Control[] {
  const { doc, info } = editor;
  return ([["titleInk", "Title lettering", "The title and the types", info?.title.light], ["textInk", "Text lettering", shapeOf(doc) === "landscape" ? "The rules text, the credits and the set icon" : "The rules text", info?.text?.light]] as const).filter(([key]) => key === "titleInk" ? shapeOf(doc) !== "mat" || info?.title.stops.length !== 1 : hasText(doc) && shapeOf(doc) !== "full-art").map(([key, label, title, light]) => {
    const put = (v: string) => editor.change(v === "auto" ? "Automatic lettering" : label, (d) => {
      if (v === "auto") delete d[key];
      else d[key] = v as Ink;
    });
    return {
      id: key, type: "select", label, title: `${title}, in black or white. Automatic: white on dark colors`, value: doc[key] ?? "auto", own: doc[key] !== undefined,
      options: [["auto", doc[key] ? "Auto" : `Auto (${light ? "white" : "black"})`], ["black", "Black"], ["white", "White"]], set: put, reset: () => put("auto"),
    };
  });
}

/** Lettering on the art itself: its color, a shadow that sets it off, and where it stands. */
function fullArtControls(editor: Editor, types: string[]): Control[] {
  const { doc } = editor, white = doc.textInk === "white";
  return [{
    id: "textInk", type: "segments", label: "Color", title: "Of the text; symbols and their numbers stay as they are", value: white ? "white" : "black", options: [["black", "Black"], ["white", "White"]],
    set: (v) => editor.change("Text lettering", (d) => {
      if (v === "white") d.textInk = "white";
      else delete d.textInk;
    }),
  }, {
    id: "textShadow", type: "segments", label: "Shadow", title: `Sets the text off from the art, in ${white ? "black" : "white"}`, value: doc.textShadow ? "on" : "off", options: [["off", "Off"], ["on", "On"]],
    set: (v) => editor.change("Text shadow", (d) => {
      if (v === "on") d.textShadow = true;
      else delete d.textShadow;
    }),
  }, {
    id: "textAt", type: "select", label: "Place", title: "Where the text stands. It can also be moved on the card, like any text box", value: doc.textAt ?? "auto", own: doc.textAt !== undefined,
    options: [["auto", `Auto (${autoTextPlace(types)})`], ["top", "Top"], ["middle", "Middle"], ["bottom", "Bottom"]],
    set: (v) => editor.change("Text place", (d) => {
      if (v === "auto") delete d.textAt;
      else d.textAt = v as TextPlace;
    }),
    reset: () => editor.change("Automatic text place", (d) => delete d.textAt),
  }];
}

/** The outline that tells whose mat it is. */
function outlineControls(editor: Editor): Control[] {
  const { doc } = editor, known = PLAYER_COLORS.some(([, c]) => c === doc.outline);
  const put = (v: string) => editor.change("Outline", (d) => {
    if (v) d.outline = v;
    else delete d.outline;
  }, "outline");
  return [{
    id: "outline", type: "select", label: "Outline", title: "In the color of a player, as on the Tavern mats. The Favors mats have none", value: !doc.outline ? "" : known ? doc.outline : "custom",
    options: [["", "None"], ...PLAYER_COLORS.map(([name, c]): [string, string] => [c, name]), ["custom", "Custom"]], set: (v) => put(v === "custom" ? "#8a5a3c" : v),
  }, ...(doc.outline && !known ? [{ id: "outline.color", type: "color" as const, label: "Outline color", value: doc.outline, set: (v: string) => put(v.toLowerCase()) }] : [])];
}

/** The color, with the rest folded away: a second color, the text box and the lettering. */
function colorSection(editor: Editor, types: string[], act: PaneActions, portrait: boolean): Section {
  const { doc } = editor;
  const own = act.colors.map((c): [string, string] => [ownColorKey(c.id), c.name]);
  const wide = portrait ? [] : LANDSCAPE_TYPES.map((t): [string, string] => [t, cap(t)]);
  const colors: [string, string][] = [...wide, ...CARD_COLORS.map((c): [string, string] => [c, COLOR_NAMES[c]])];
  // a color that this shape or the set doesn't have counts as automatic
  const known = (v: string) => (v === "none" || [...own, ...colors].some(([k]) => k === v) ? v : "auto");
  const slot = (id: "color1" | "color2", label: string, title: string, now: ColorKey | LandscapeType, first: [string, string][], isOwn: boolean, put: (d: EditorDoc, v: string) => void): Control[] => {
    const chosen = known(doc[id]), mine = own.find(([k]) => k === chosen);
    const reset = () => editor.change(`Automatic ${label.toLowerCase()}`, (d) => put(d, "auto"));
    return [
      ...choice({
        id, label, customLabel: "Custom color", title, value: chosen, own: isOwn, builtIn: [...first, ...colors], custom: own, none: "auto", reset, addLabel: "New color…", all: { label: "Colors of types…", on: () => act.openStyle("types") },
        add: () => act.newColor(id, chosen === "auto" || chosen === "none" ? now : (chosen as ColorKey | LandscapeType)),
        set: (v) => (v === "auto" ? reset() : editor.change(label, (d) => put(d, v))),
      }),
      ...(mine ? [{ id: `${id}.tune`, type: "buttons" as const, buttons: [{ does: "adjust-color" as const, label: `Adjust ${mine[1]}…`, title: "Change this color, on every card of the set that has it", on: () => act.tuneColor(chosen) }] }] : []),
    ];
  };
  if (shapeOf(doc) === "mat") return { title: "Color", controls: inkControls(editor) };
  if (shapeOf(doc) === "pile-marker") {
    return {
      title: "Color",
      controls: slot("color1", "Color", "Of the metal and its plates", "way", [["auto", "Auto (blue)"]], known(doc.color1) !== "auto", (d, v) => (d.color1 = v as EditorDoc["color1"])),
      more: { label: "More color options", controls: inkControls(editor) },
    };
  }
  if (!portrait) {
    const type = landscapeType(types) ?? doc.plate ?? "event";
    const given = colorTypes(doc).map((t) => act.style.types?.[t.toLowerCase()]).find((k) => k !== undefined);
    return {
      title: "Color",
      controls: slot("color1", "Color", "Automatic: by the types", type, [["auto", `Auto (${given ? nameOfColor(given, act.colors) : cap(type)})`]], known(doc.color1) !== "auto", (d, v) => (d.color1 = v as EditorDoc["color1"])),
      more: { label: "More color options", controls: inkControls(editor) },
    };
  }
  const auto = resolveColors(types, act.style.types), now = colorsOf(doc, types, act.style), alone = known(doc.color1) !== "auto";
  const both = [auto.banner1, ...(auto.banner2 ? [auto.banner2] : [])].map((c) => nameOfColor(c, act.colors)).join(", ");
  return {
    title: "Color",
    controls: slot("color1", "Color", "Of the whole card. Automatic: by the types", auto.banner1, [["auto", `Auto (${both})`]], alone, chooseColor),
    more: {
      label: "More color options",
      controls: [
        ...slot("color2", "Second color", "For a card of two colors, such as an Action - Victory card", auto.banner2 ?? auto.banner1,
          [["auto", `Auto (${auto.banner2 ? nameOfColor(auto.banner2, act.colors) : "none"})`], ["none", "None"]], known(doc.color2) !== "auto" && !(doc.color2 === "none" && alone),
          // with a color chosen for the whole card, automatic means no second one
          (d, v) => (d.color2 = v === "auto" && alone ? "none" : (v as EditorDoc["color2"]))),
        // on one color, or Night's black box, it would do nothing
        ...(now.box2 && !now.night && shapeOf(doc) === "portrait" ? [{
          id: "box", type: "select" as const, label: "Two colors", title: "How two colors share the text box", value: doc.boxStyle, own: doc.boxStyle !== "auto",
          options: [["auto", "Auto"], ["half", "Half and half"], ["edges", "Edges"]],
          set: (v: string) => editor.change("Two-color style", (d) => (d.boxStyle = v as BoxStyleChoice)), reset: () => editor.change("Automatic two-color style", (d) => (d.boxStyle = "auto")),
        } satisfies Control] : []),
        ...(shapeOf(doc) === "portrait" ? [nightControl(editor, types, act)] : []),
        ...inkControls(editor),
      ],
    },
  };
}

/** Gives a portrait card one color, or the ones of its types. A second color chosen by hand stays. */
export function chooseColor(d: EditorDoc, v: string): void {
  d.color1 = v as EditorDoc["color1"];
  if (v !== "auto" && d.color2 === "auto") d.color2 = "none";
  else if (v === "auto" && d.color2 === "none") d.color2 = "auto";
}
