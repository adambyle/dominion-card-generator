// Draws any card: picks what draws its shape.

import { renderCard, type Resources } from "../render/card";
import { renderFullArt, renderMarker, renderMat, type FormatResources } from "../render/formats";
import type { RenderInfo } from "../render/info";
import { renderLandscape, type LandscapeResources } from "../render/landscape";
import { DRAWN } from "../render/shapes";
import { shapeOf, toCardDoc, type EditorDoc, type SetStyle } from "./model";

export interface AllResources {
  portrait: Resources;
  landscape: LandscapeResources;
  formats: FormatResources;
}

/** Width and height of the drawing of a card. */
export const drawnSize = (doc: EditorDoc): [w: number, h: number] => DRAWN[shapeOf(doc)];

/** Draws a card into a canvas of its size. */
export function drawDoc(ctx: CanvasRenderingContext2D, doc: EditorDoc, style: SetStyle | undefined, res: AllResources, art?: CanvasImageSource & { width: number; height: number }): Promise<RenderInfo> {
  const card = toCardDoc(doc, style);
  switch (shapeOf(doc)) {
    case "portrait": return renderCard(ctx, card, res.portrait, art);
    case "landscape": return renderLandscape(ctx, card, res.landscape, art);
    case "full-art": return renderFullArt(ctx, card, res.formats, art);
    case "pile-marker": return renderMarker(ctx, card, res.formats, art);
    case "mat": return renderMat(ctx, card, res.formats, art);
  }
}
