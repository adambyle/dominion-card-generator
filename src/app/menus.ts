// The File, Edit and Insert menus and the right-click menus of the card, as data. But for File, they act on
// what is being edited or selected on the card.

import { ASSET_BASE } from "../assets/paths";
import type { Editor } from "../editor/editor";
import { bigParts, cornerNodes, hasArrow, isCorner, isTimes, isValueField, scrollOf, setPieceMove, setTextBox, setTweak, shapeOf, tweakOf, type FieldId } from "../editor/model";
import { isOwnSym, type Sym } from "../text/markup";
import type { Command } from "../usage/catalog";
import { alignElement, editElement, multiply, setLevel, setScroll, showArrow, sizeElement } from "./inspector";
import { openPalette } from "./palette";
import type { StylePart } from "./setpage";
import type { MenuItem } from "./ui";

export interface MenuActions {
  undo(): void;
  redo(): void;
  canUndo: boolean;
  canRedo: boolean;
  copy(cut: boolean): void;
  paste(): void;
  pickArt(): void;
  /** Adds a symbol to the set, and puts it where the caret is. */
  newSymbol(): void;
  /** Shows what the whole set shares, at one part of it. */
  openStyle(part: StylePart): void;
  newCard(): void;
  startFromReal(): void;
  /** What can be done with the whole card. */
  card: MenuItem[];
}

export interface FileActions {
  newCard(): void;
  startFromReal(): void;
  newSet(): void;
  open(): void;
  importOld(): void;
  save(ask: boolean): void;
  share(): void;
  exportAs(): void;
  print(): void;
  deleted(): void;
}

/** "card", or "3 cards". */
export const cardsText = (n: number): string => (n === 1 ? "card" : `${n} cards`);

/** Everything that makes, opens, saves, shares and exports. */
export function fileMenu(act: FileActions): MenuItem[] {
  return [
    { id: "new-card", label: "New card", on: act.newCard },
    { id: "start-from-real", label: "Start from a real card…", on: act.startFromReal },
    { id: "new-set", label: "New set…", on: act.newSet },
    "line",
    { id: "open-file", label: "Open set or card file…", hint: "Ctrl+O", on: act.open },
    { id: "import-old", label: "Import from shardofhonor’s generator…", on: act.importOld },
    "line",
    { id: "save-set", label: "Save set to file", hint: "Ctrl+S", on: () => act.save(false) },
    { id: "save-set-as", label: "Save set as a new file…", hint: "Ctrl+Shift+S", on: () => act.save(true) },
    "line",
    { id: "share-set", label: "Share set…", on: act.share },
    { id: "export", label: "Export…", hint: "Ctrl+Shift+E", on: act.exportAs },
    { id: "print", label: "Print…", hint: "Ctrl+P", on: act.print },
    "line",
    { id: "recently-deleted", label: "Recently deleted…", on: act.deleted },
  ];
}

/** Where the menus put symbols: the card, or the rules about it. */
export type SymbolTarget = Pick<Editor, "takes" | "addSymbol" | "ownSymbols" | "handySymbols">;

export const SYMBOLS: [Sym, string, string?][] = [["coin", "Coin", "$"], ["debt", "Debt", "@"], ["potion", "Potion"], ["vp", "Victory points", "VP"], ["sun", "Sun"], ["book", "Book"]];

const symbolId = (s: Sym): Command => (isOwnSym(s) ? "symbol-own" : `symbol-${s}`);

/** All of the set's own symbols, to choose from by picture or name, and the ways to add and change them. */
export const pickSymbol = (to: SymbolTarget, act: Pick<MenuActions, "newSymbol" | "openStyle">): void =>
  openPalette("Which symbol?", [
    ...to.ownSymbols.filter(({ key }) => to.takes(key)).map(({ key, name, src }) => ({ label: name, src, group: "Custom symbols", on: () => to.addSymbol(key) })),
    { id: "new-symbol", label: "New symbol…", also: "add custom picture", group: "This set", on: act.newSymbol },
    ...(to.ownSymbols.length ? [{ id: "view-style" as const, label: "Edit symbols…", also: "name size number remove delete manage", group: "This set", on: () => act.openStyle("symbols") }] : []),
  ], undefined, true);
/** The same everywhere, also in a set that has none yet. */
const customSymbols = (to: SymbolTarget, act: MenuActions): MenuItem => ({ id: "pick-symbol", label: "Custom symbols…", disabled: !to.takes("coin"), on: () => pickSymbol(to, act) });

const symbolRow = (editor: Editor, act: MenuActions): MenuItem[] => [{
  row: [
    ...SYMBOLS.filter(([s]) => editor.takes(s)).map(([s, name, keys]) => ({ id: symbolId(s), label: keys ? `${name} (type ${keys})` : name, src: `${ASSET_BASE}/symbols/${s}.png`, on: () => editor.addSymbol(s) })),
    ...editor.handySymbols.map(({ key, name, src }) => ({ id: "symbol-own" as const, label: name, src, on: () => editor.addSymbol(key) })),
  ],
}, customSymbols(editor, act)];

const clipboard = (editor: { hasSelection: boolean }, act: MenuActions): MenuItem[] => [
  { id: "cut", label: "Cut", hint: "Ctrl+X", disabled: !editor.hasSelection, on: () => act.copy(true) },
  { id: "copy", label: "Copy", hint: "Ctrl+C", disabled: !editor.hasSelection, on: () => act.copy(false) },
  { id: "paste", label: "Paste", hint: "Ctrl+V", on: act.paste },
];

function styles(editor: Editor): MenuItem[] {
  const now = editor.styled();
  return [
    { id: "bold", label: "Bold", hint: "Ctrl+B", checked: !!now?.b, disabled: !now, on: () => editor.style("b") },
    { id: "italic", label: "Italic", hint: "Ctrl+I", checked: !!now?.i, disabled: !now, on: () => editor.style("i") },
  ];
}

/** How the paragraph, large value or line looks. */
function format(editor: Editor): MenuItem[] {
  const el = editor.element!, { id } = el;
  const size = () => Math.round((editor.element?.k ?? 1) * 100);
  const large = el.kind === "value";
  return [
    ...(el.kind === "para" ? styles(editor) : []),
    ...(large || (el.kind === "para" && el.nodes.some((n) => n.t === "s"))
      ? [{ id: "large-symbols" as const, label: "Large symbols", hint: large || bigParts(el.nodes) ? undefined : "only without text", checked: large, disabled: !large && !bigParts(el.nodes), on: () => editor.setLarge(id, !large) }] : []),
    ...(el.kind === "para" ? [{ id: "list" as const, label: "List, lined up on the left", checked: el.align === "left", on: () => alignElement(editor, id, el.align !== "left") }] : []),
    { id: "line-size", step: el.kind === "rule" ? "Length" : "Size", value: () => `${size()}%`, on: (dir) => sizeElement(editor, id, Math.min(400, Math.max(20, size() + dir * 5)) / 100) },
    {
      id: "reset-line", label: `Reset ${el.kind === "rule" ? "length" : "size"} and spacing`, on: () => editElement(editor, id, "Automatic size and spacing", (e) => {
        delete e.k;
        e.mt = e.mb = 0;
      }),
    },
  ];
}

/** Moving and deleting the paragraph or line that is edited or selected. */
function element(editor: Editor): MenuItem[] {
  const el = editor.element, els = editor.doc.elements;
  const at = el ? els.indexOf(el) : -1;
  const what = el?.kind === "rule" ? "dividing line" : el?.kind === "value" ? "large value" : "paragraph";
  return [
    { id: "move-up", label: `Move ${what} up`, hint: "Alt+↑", disabled: at <= 0, on: () => editor.moveElement(el!.id, -1) },
    { id: "move-down", label: `Move ${what} down`, hint: "Alt+↓", disabled: at < 0 || at === els.length - 1, on: () => editor.moveElement(el!.id, 1) },
    { id: "delete-text", label: `Delete ${what}`, danger: true, disabled: !el, on: () => editor.deleteCurrent() },
  ];
}

export function editMenu(editor: Editor, act: MenuActions): MenuItem[] {
  return [
    { id: "undo", label: "Undo", hint: "Ctrl+Z", disabled: !act.canUndo, on: act.undo },
    { id: "redo", label: "Redo", hint: "Ctrl+Y", disabled: !act.canRedo, on: act.redo },
    "line",
    ...clipboard(editor, act),
    { id: "select-text", label: "Select all text", hint: "Ctrl+A", disabled: !editor.st, on: () => editor.selectText() },
    "line",
    ...styles(editor),
    "line",
    ...element(editor),
  ];
}

const symbolItems = (to: SymbolTarget, act: MenuActions): MenuItem[] => [
  ...SYMBOLS.map(([s, label, keys]): MenuItem => ({ id: symbolId(s), label, hint: keys && `type ${keys}`, disabled: !to.takes(s), on: () => to.addSymbol(s) })),
  ...to.handySymbols.map(({ key, name }): MenuItem => ({ id: "symbol-own" as const, label: name, disabled: !to.takes(key), on: () => to.addSymbol(key) })),
  customSymbols(to, act),
];

/** What the menus can do with the rules about the card. */
export interface RulesTarget extends SymbolTarget {
  hasSelection: boolean;
  styled(): { b: boolean; i: boolean; list: boolean };
  style(key: "b" | "i"): void;
  list(): void;
  selectText(): void;
}

/** The Edit menu while the rules are being written. */
export const rulesEditMenu = (rules: RulesTarget, act: MenuActions): MenuItem[] => {
  const now = rules.styled();
  return [
    { id: "undo", label: "Undo", hint: "Ctrl+Z", disabled: !act.canUndo, on: act.undo },
    { id: "redo", label: "Redo", hint: "Ctrl+Y", disabled: !act.canRedo, on: act.redo },
    "line",
    ...clipboard(rules, act),
    { id: "select-text", label: "Select all text", hint: "Ctrl+A", on: () => rules.selectText() },
    "line",
    { id: "bold", label: "Bold", hint: "Ctrl+B", checked: now.b, on: () => rules.style("b") },
    { id: "italic", label: "Italic", hint: "Ctrl+I", checked: now.i, on: () => rules.style("i") },
    { id: "list", label: "Bulleted list", hint: "type - ", checked: now.list, on: () => rules.list() },
  ];
};
export const rulesInsertMenu = (rules: RulesTarget, act: MenuActions): MenuItem[] => symbolItems(rules, act);

const newCards = (act: MenuActions): MenuItem[] => [
  { id: "new-card", label: "New card", on: act.newCard },
  { id: "start-from-real", label: "Start from a real card…", on: act.startFromReal },
];

/** `card`: false in the overview, where there is no card to insert into. */
export function insertMenu(editor: Editor, act: MenuActions, card: boolean): MenuItem[] {
  if (!card) return newCards(act);
  const scroll = scrollOf(editor.doc);
  return [
    { id: "dividing-line", label: "Dividing line", hint: "type ---", on: () => editor.addRule() },
    { id: "paragraph", label: "Paragraph", hint: "Enter", on: () => editor.addParagraph() },
    "line",
    ...symbolItems(editor, act),
    "line",
    { id: "choose-art", label: editor.doc.art ? "Replace art…" : "Art…", on: act.pickArt },
    ...(shapeOf(editor.doc) === "portrait" ? [{ id: "heirloom-scroll" as const, label: "Heirloom scroll", disabled: scroll === "heirloom", on: () => setScroll(editor, "heirloom") }, { id: "study-banner" as const, label: "Study banner", disabled: scroll === "study", on: () => setScroll(editor, "study") }, { id: "traveller-arrow" as const, label: "Traveller arrow", disabled: hasArrow(editor.doc), on: () => showArrow(editor, true) }] : []),
  ];
}

const NAMES: Record<FieldId, string> = {
  title: "title", types: "types", cost: "cost", cornerLeft: "left value", cornerRight: "right value", creditLeft: "credit", creditRight: "copyright", heirloom: "scroll's text",
};

/** What a right-click on the card offers, for the part it selected. */
export function cardPartMenu(editor: Editor, act: MenuActions): MenuItem[] {
  const { doc, focus, part, piece, info } = editor;
  const el = editor.element;
  if (el?.kind === "rule" || (el && !editor.st)) {
    return [
      ...(el.kind === "rule" ? [] : [{ id: "edit-text", label: "Edit text", hint: "Enter", on: () => editor.setFocus({ kind: "el" as const, id: el.id }) }, "line"] satisfies MenuItem[]),
      ...format(editor), "line",
      { id: "paragraph", label: "Add paragraph below", on: () => editor.addParagraph() },
      ...(el.kind === "rule" ? [] : [{ id: "dividing-line" as const, label: "Add dividing line below", on: () => editor.addRule() }]),
      "line",
      ...element(editor),
    ];
  }
  if (el) {
    return [
      ...clipboard(editor, act), "line",
      ...format(editor), "line",
      { heading: "Insert" },
      ...symbolRow(editor, act),
      { id: "dividing-line", label: "Dividing line", hint: "type ---", on: () => editor.addRule() },
      { id: "paragraph", label: "Paragraph below", on: () => editor.addParagraph() }, "line",
      ...element(editor),
    ];
  }
  if (editor.artActive) {
    const { art } = doc;
    return [
      { id: "choose-art", label: art ? "Replace art…" : "Choose art…", on: act.pickArt },
      { id: "paste-art", label: "Paste art", hint: "Ctrl+V", on: act.paste },
      ...(art ? [
        { id: "reset-art", label: "Reset position and zoom", disabled: art.zoom === undefined && art.x === undefined && art.y === undefined, on: () => editor.change("Automatic art place", (d) => (d.art = { id: art.id })) },
        "line", { id: "remove-art", label: "Remove art", danger: true, on: () => editor.change("Remove art", (d) => delete d.art) },
      ] satisfies MenuItem[] : []),
    ];
  }
  if (part === "text") {
    return [
      { id: "paragraph", label: "Add paragraph", on: () => editor.addParagraph() },
      { id: "dividing-line", label: "Add dividing line", hint: "type ---", on: () => editor.addRule() },
      "line",
      { id: "text-size", step: "Text size", value: () => String(Math.round(doc.text?.body ?? editor.textSizes().body)), on: (dir) => editor.resizeText(dir) },
      {
        id: "auto-text-size", label: "Automatic text size", disabled: doc.text?.body === undefined, on: () => editor.change("Automatic text size", (d) => {
          delete d.text?.body;
          if (d.text && !Object.keys(d.text).length) delete d.text;
        }),
      },
      { id: "reset-text-box", label: "Reset text box", disabled: !info || JSON.stringify(info.text.box) === JSON.stringify(info.text.autoBox), on: () => editor.change("Automatic text box", (d) => setTextBox(d, info!.text.autoBox, info!.text.autoBox)) },
    ];
  }
  if (part) {
    const size = () => tweakOf(doc, part).size ?? info?.[part]?.part?.size ?? 0;
    const resize: MenuItem[] = size() ? [{
      id: "part-size", step: "Size", value: () => String(Math.round(size())),
      on: (dir) => editor.change(`Resize ${part === "icon" ? "set icon" : NAMES[part]}`, (d) => setTweak(d, part, { size: Math.min(600, Math.max(12, Math.round(size()) + dir * 2)) }), `size:${part}`),
    }] : [];
    const reset: MenuItem = {
      id: "reset-part", label: "Reset size and position", disabled: !Object.keys(tweakOf(doc, part)).length,
      on: () => editor.change(`Automatic ${part === "icon" ? "set icon" : NAMES[part]}`, (d) => setTweak(d, part, { size: undefined, dx: undefined, dy: undefined, w: undefined })),
    };
    if (part === "icon") return [...resize, reset, "line", { id: "view-style", label: "Icon of the whole set…", on: () => act.openStyle("icon") }, { id: "remove-icon", label: "Remove set icon", danger: true, on: () => editor.change("Remove set icon", (d) => (d.icon = "")) }];
    if (piece) {
      const n = doc[piece.id][piece.src];
      return [
        { id: "reset-symbol", label: "Reset this symbol's position", disabled: n?.t !== "s" || (!n.dx && !n.dy), on: () => editor.change("Automatic symbol place", (d) => setPieceMove(d, piece.id, piece.src, { dx: 0, dy: 0 })) },
        { id: "select-row", label: "Select the whole row", hint: "Esc", on: () => editor.selectPart(piece.id) },
      ];
    }
    const typing = focus?.kind === "field";
    const row = isValueField(part) ? part : null;
    const first = row ? doc[row].findIndex((n) => n.t === "s") : -1;
    return [
      ...(typing ? [...clipboard(editor, act), "line"] satisfies MenuItem[] : [{ id: "edit-part" as const, label: `Edit ${NAMES[part]}`, hint: "Enter", on: () => editor.setFocus({ kind: "field", id: part }) }]),
      ...(typing && row ? [{ heading: "Insert" }, ...symbolRow(editor, act), "line"] satisfies MenuItem[] : []),
      ...(typing ? [{ id: "move-or-resize" as const, label: "Move or resize", on: () => editor.selectPart(part) }] : []),
      ...(row && doc[row].length > 1 && first >= 0 ? [{ id: "move-symbols" as const, label: "Move symbols one by one", on: () => editor.selectPiece(row, first) }] : []),
      ...(isCorner(part) ? [{ id: "multiplier" as const, label: "Multiplier ×", hint: "type x2", checked: isTimes(cornerNodes(doc, part)), on: () => multiply(editor, part, !isTimes(cornerNodes(doc, part))) }] : []),
      ...(row && doc[row].filter((n) => n.t === "s").length > 1 ? [{ id: "level-symbols" as const, label: "Level symbols", checked: !!doc.level, on: () => setLevel(editor, !doc.level) }] : []),
      ...resize,
      reset,
      ...(part === "types" ? ["line", { id: "view-style", label: "Colors of types…", on: () => act.openStyle("types") }] satisfies MenuItem[] : []),
    ];
  }
  return [
    { id: "undo", label: "Undo", hint: "Ctrl+Z", disabled: !act.canUndo, on: act.undo },
    { id: "redo", label: "Redo", hint: "Ctrl+Y", disabled: !act.canRedo, on: act.redo },
    "line",
    ...act.card,
  ];
}
