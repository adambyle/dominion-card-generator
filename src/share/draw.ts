// Draws the cards of a shared set, with the same code as the editor. One at a time: a phone has little memory.

import { landscapePlates, loadFonts, loadIcons, loadOverlays, loadPlates, loadSymbols } from "../assets/browser";
import type { SymbolPicture } from "../app/ruleline";
import { ownIconId, ownSymbolsOf, shapeOf, toCardDoc, type EditorDoc, type SetStyle } from "../editor/model";
import { memoryStore } from "../library/db";
import { Library, symbolKey } from "../library/library";
import { frames, renderCard, type Resources } from "../render/card";
import type { RenderInfo } from "../render/info";
import { LANDSCAPE_H, LANDSCAPE_W, renderLandscape, type LandscapeResources } from "../render/landscape";
import { CARD_H, CARD_W, PlateCompositor } from "../render/plates";
import { numeralSize, SYMBOL_ASPECT } from "../text/layout";
import { isOwnSym, numbered, type Sym } from "../text/markup";
import { drawSymbol, ownSymbol } from "../text/paint";
import type { SharedSet } from "./load";

export interface Artist {
  /** At full size. `before` gets the canvas first, and `after` how the card came out. */
  card(doc: EditorDoc, before?: (ctx: CanvasRenderingContext2D) => void, after?: (info: RenderInfo, art?: { width: number; height: number }) => void): Promise<HTMLCanvasElement>;
  /** For the text about a card. */
  symbol(sym: Sym, value: string): Promise<SymbolPicture>;
}

/** The set and its cards as a library in memory, for the code that works on one. */
export async function libraryOf({ set, cards }: Pick<SharedSet, "set" | "cards">): Promise<Library> {
  const lib = new Library(memoryStore()), { order: _, ...parts } = set;
  await lib.addBundle({ sets: [{ id: "shared", modified: 0, ...parts }], cards: cards.map((c, i) => ({ ...c, setId: "shared", pos: i + 1 })), versions: [] });
  return lib;
}

export async function makeArtist({ set, picture }: Pick<SharedSet, "set" | "picture">): Promise<Artist> {
  const bitmap = async (id: string): Promise<ImageBitmap | undefined> => {
    const b = await picture(id);
    return b ? createImageBitmap(b).catch(() => undefined) : undefined;
  };
  const own = new Map<string, Promise<ImageBitmap | undefined>>();
  const icon = (id: string) => {
    if (!own.has(id)) own.set(id, bitmap(id));
    const p = own.get(id)!;
    p.catch(() => own.delete(id)); // tried again
    return p;
  };
  const [plates, symbols, missing, overlays, icons, lib] = await Promise.all([loadPlates(), loadSymbols(), loadFonts(), loadOverlays(), loadIcons((key) => {
    const id = ownIconId(key);
    return id ? icon(id) : undefined;
  }), libraryOf({ set, cards: [] })]);
  if (missing.length) throw new Error("The fonts didn’t load.");
  if (innerWidth < 900) frames.most = 6;
  const style: SetStyle = lib.styleOf("shared");
  for (const s of set.symbols ?? []) if (s.number) numbered.add(symbolKey(s.id));
  const res: Resources = { compositor: new PlateCompositor(plates), symbols, overlays, icons };
  const land: LandscapeResources = { plate: landscapePlates(), symbols, icons };

  const needSymbols = (list: readonly Sym[]) => Promise.all(list.map(async (s) => {
    if (!isOwnSym(s) || res.symbols[s]) return;
    const b = await icon(s.slice(4));
    if (b) res.symbols[s] = b;
  }));
  const pictures = new Map<string, SymbolPicture>();
  return {
    card: async (doc, before, after) => {
      const [art] = await Promise.all([doc.art ? bitmap(doc.art.id) : undefined, needSymbols(ownSymbolsOf(doc))]);
      const c = document.createElement("canvas"), g = c.getContext("2d")!, wide = shapeOf(doc) === "landscape";
      [c.width, c.height] = wide ? [LANDSCAPE_W, LANDSCAPE_H] : [CARD_W, CARD_H];
      before?.(g);
      const info = await (wide ? renderLandscape(g, toCardDoc(doc, style), land, art) : renderCard(g, toCardDoc(doc, style), res, art));
      after?.(info, art);
      art?.close();
      return c;
    },
    symbol: async (sym, value) => {
      const key = `${sym}|${value}`;
      let p = pictures.get(key);
      if (!p) {
        await needSymbols([sym]);
        const { aspect, size } = isOwnSym(sym) ? ownSymbol(res.symbols, style.symbols, sym) : { aspect: SYMBOL_ASPECT[sym], size: 1 };
        const H = 96, c = document.createElement("canvas");
        [c.width, c.height] = [Math.max(1, Math.round(H * aspect)), H];
        if (res.symbols[sym]) drawSymbol(c.getContext("2d")!, res.symbols, sym, value, c.width / 2, H / 2, c.width, H, value ? numeralSize(sym, H) : 0);
        pictures.set(key, (p = { src: c.toDataURL(), height: 1.45 * size }));
      }
      return p;
    },
  };
}
