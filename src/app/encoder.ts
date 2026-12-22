// Encodes many cards as PNG or JPEG at once, in a few workers.

export class EncoderPool {
  private readonly all: Worker[];
  private readonly free: Worker[];
  private readonly waiting: ((w: Worker) => void)[] = [];

  constructor(private readonly type: "image/png" | "image/jpeg", size = Math.max(1, Math.min(4, navigator.hardwareConcurrency - 1))) {
    this.all = Array.from({ length: size }, () => new Worker(new URL("./encoder.worker.ts", import.meta.url), { type: "module" }));
    this.free = [...this.all];
  }

  /** Waits for a free worker, so only a few cards are in memory; then `result` resolves with the file. */
  async encode(image: ImageBitmap): Promise<{ result: Promise<Blob> }> {
    const w = this.free.pop() ?? (await new Promise<Worker>((ok) => this.waiting.push(ok)));
    const result = new Promise<Blob>((ok, fail) => {
      const end = (b: Blob | null) => {
        w.onmessage = w.onerror = null;
        const next = this.waiting.shift();
        if (next) next(w);
        else this.free.push(w);
        if (b) ok(b);
        else fail(new Error("Couldn't make the image."));
      };
      w.onmessage = (e: MessageEvent<Blob | null>) => end(e.data);
      w.onerror = () => end(null);
      w.postMessage({ image, type: this.type }, [image]);
    });
    result.catch(() => {}); // reported where it is awaited
    return { result };
  }

  close(): void {
    for (const w of this.all) w.terminate();
  }
}
