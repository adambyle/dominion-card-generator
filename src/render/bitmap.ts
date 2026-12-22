// Pixels as an image that can be drawn. It goes through a canvas on purpose: Safari ignores the opacity of
// bitmaps that createImageBitmap made from pixels with premultiplyAlpha "none".

export function bitmapOf(px: Uint8ClampedArray, width: number, height: number): ImageBitmap {
  const c = new OffscreenCanvas(width, height);
  c.getContext("2d")!.putImageData(new ImageData(px as Uint8ClampedArray<ArrayBuffer>, width, height), 0, 0);
  return c.transferToImageBitmap();
}
