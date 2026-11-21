// Bicubic upsampling that matches OpenCV's cv2.resize(..., INTER_CUBIC) on float images
// (a = -0.75, half-pixel centers, edge pixels replicated). The extraction tools store the smooth
// color fields at 1/8 scale and upsample them this way, so matching it keeps the browser render
// identical to tools/extract/compose.py.

const A = -0.75;

function coeffs(t: number): [number, number, number, number] {
  const c0 = ((A * (t + 1) - 5 * A) * (t + 1) + 8 * A) * (t + 1) - 4 * A;
  const c1 = ((A + 2) * t - (A + 3)) * t * t + 1;
  const c2 = ((A + 2) * (1 - t) - (A + 3)) * (1 - t) * (1 - t) + 1;
  return [c0, c1, c2, 1 - c0 - c1 - c2];
}

interface Taps {
  idx: Int32Array; // 4 source indices per destination sample
  w: Float32Array; // 4 weights per destination sample
}

function taps(src: number, dst: number): Taps {
  const scale = src / dst;
  const idx = new Int32Array(dst * 4);
  const w = new Float32Array(dst * 4);
  for (let d = 0; d < dst; d++) {
    const f = (d + 0.5) * scale - 0.5;
    const s = Math.floor(f);
    const c = coeffs(f - s);
    for (let k = 0; k < 4; k++) {
      idx[d * 4 + k] = Math.min(src - 1, Math.max(0, s - 1 + k));
      w[d * 4 + k] = c[k]!;
    }
  }
  return { idx, w };
}

/**
 * A 3-channel field stored small and read back at full size one row at a time.
 * The horizontal pass is done once up front; each row costs 4 taps per sample.
 */
export class UpsampledField {
  private readonly hpass: Float32Array; // srcH rows × dstW × 3
  private readonly ytaps: Taps;

  constructor(
    rgb: ArrayLike<number>, // srcW × srcH × 3, values already offset (e.g. png − 128)
    srcW: number,
    srcH: number,
    readonly width: number,
    readonly height: number,
  ) {
    const xt = taps(srcW, width);
    this.ytaps = taps(srcH, height);
    const out = new Float32Array(srcH * width * 3);
    for (let y = 0; y < srcH; y++) {
      const row = y * srcW * 3;
      const o = y * width * 3;
      for (let x = 0; x < width; x++) {
        let r = 0, g = 0, b = 0;
        for (let k = 0; k < 4; k++) {
          const s = row + xt.idx[x * 4 + k]! * 3;
          const wk = xt.w[x * 4 + k]!;
          r += rgb[s]! * wk;
          g += rgb[s + 1]! * wk;
          b += rgb[s + 2]! * wk;
        }
        out[o + x * 3] = r;
        out[o + x * 3 + 1] = g;
        out[o + x * 3 + 2] = b;
      }
    }
    this.hpass = out;
  }

  /** Writes destination row y (width × 3 floats) into `out`. */
  row(y: number, out: Float32Array): void {
    const n = this.width * 3;
    const t = this.ytaps;
    const r0 = t.idx[y * 4]! * n, r1 = t.idx[y * 4 + 1]! * n;
    const r2 = t.idx[y * 4 + 2]! * n, r3 = t.idx[y * 4 + 3]! * n;
    const w0 = t.w[y * 4]!, w1 = t.w[y * 4 + 1]!, w2 = t.w[y * 4 + 2]!, w3 = t.w[y * 4 + 3]!;
    const h = this.hpass;
    for (let i = 0; i < n; i++) {
      out[i] = h[r0 + i]! * w0 + h[r1 + i]! * w1 + h[r2 + i]! * w2 + h[r3 + i]! * w3;
    }
  }
}
