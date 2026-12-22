// Turns a drawn card into a picture file, away from the page (encoding takes a quarter of a second).

const scope = self as unknown as { onmessage: ((e: MessageEvent<{ image: ImageBitmap; type: string }>) => void) | null; postMessage(m: Blob | null): void };

scope.onmessage = ({ data: { image, type } }) => {
  const c = new OffscreenCanvas(image.width, image.height);
  c.getContext("bitmaprenderer")!.transferFromImageBitmap(image);
  c.convertToBlob({ type, quality: 0.95 }).then((b) => scope.postMessage(b), () => scope.postMessage(null));
};

export {};
