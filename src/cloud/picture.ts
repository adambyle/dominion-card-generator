// Pictures for the cloud: one that is large, or of a kind the cloud doesn't take, is drawn anew. At 3000 px it still has
// more detail than a printed card can show.

const KINDS = ["image/jpeg", "image/png", "image/webp"];
const LARGE = 2e6, SIDE = 3000;

export const needsShrinking = (b: Blob): boolean => b.size > LARGE || !KINDS.includes(b.type);

export async function shrinkPicture(blob: Blob): Promise<Blob | null> {
  if (!needsShrinking(blob)) return null;
  const image = await createImageBitmap(blob).catch(() => null);
  if (!image) return null;
  const { width, height } = image, canvas = document.createElement("canvas"), ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const draw = (scale: number) => {
    [canvas.width, canvas.height] = [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  };
  draw(Math.min(1, 300 / Math.max(width, height)));
  const clear = ctx.getImageData(0, 0, canvas.width, canvas.height).data.some((v, i) => i % 4 === 3 && v < 250);
  let scale = Math.min(1, SIDE / Math.max(width, height)), out: Blob | null = null;
  for (let i = 0; i < 12; i++, scale *= 0.85) {
    draw(scale);
    out = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, clear ? "image/png" : "image/jpeg", 0.92));
    if (out && out.size <= LARGE) break;
  }
  image.close();
  canvas.width = 0;
  return out;
}
