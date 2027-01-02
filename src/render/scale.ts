// Draws pictures much smaller than they are. Browsers only sometimes do this smoothly (Chrome changes
// its method while the page runs, which left jagged coins), so a picture is halved here first until
// what remains is a small step. Halving averages 2 x 2 pixels, whatever method the browser uses.

export type Picture = CanvasImageSource & { width: number; height: number };

const halves = new WeakMap<object, OffscreenCanvas>();

function half(img: Picture): OffscreenCanvas {
  let c = halves.get(img);
  if (!c) {
    c = new OffscreenCanvas(Math.ceil(img.width / 2), Math.ceil(img.height / 2));
    const g = c.getContext("2d")!;
    g.imageSmoothingQuality = "low"; // bilinear: exactly the average at half size
    g.drawImage(img, 0, 0, img.width / 2, img.height / 2);
    halves.set(img, c);
  }
  return c;
}

/** `drawImage` for a picture that may be shrunk a lot. `shadow`: it casts one. Safari cuts a shadow off at the picture's
 *  rectangle when only a part of a picture is drawn, so the half pixel that is left over is drawn too: it is clear. */
export function drawScaled(ctx: CanvasRenderingContext2D, img: Picture, x: number, y: number, w: number, h: number, shadow = false): void {
  // the size on the canvas, also when it is scaled or turned
  const m = ctx.getTransform();
  const [sw, sh] = [w * Math.hypot(m.a, m.b), h * Math.hypot(m.c, m.d)];
  let src = img;
  // the part that holds the picture: an odd size leaves half a pixel over
  let [pw, ph] = [img.width, img.height];
  while (pw >= 2 * sw && ph >= 2 * sh && pw > 2 && ph > 2) {
    src = half(src);
    pw /= 2;
    ph /= 2;
  }
  if (shadow) ctx.drawImage(src, x, y, (w * src.width) / pw, (h * src.height) / ph);
  else ctx.drawImage(src, 0, 0, pw, ph, x, y, w, h);
}
