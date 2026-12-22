// Compare the TypeScript frame compositor with the Python reference (tools/extract/compose.py).
//
//   python tools/extract/compose.py "Action,Victory" <refdir>/Action,Victory.png   (per scheme)
//   npx tsx scripts/check-frame.ts <refdir> [--write <outdir>]
//
// Every PNG in <refdir> is named after its comma-separated type list.
// The tunable bottom-banner model (src/render/banner.ts) has no Python counterpart, so it is left
// off here: this checks the LUT compositor, which still draws everything else.
import { readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { loadFrameAssets, readPng, writePng } from "../src/assets/node";
import { resolveColors } from "../src/render/colors";
import { CARD_H, CARD_W, FrameCompositor } from "../src/render/frame";

const [refDir, flag, outDir] = process.argv.slice(2);
if (!refDir) {
  console.error("usage: tsx scripts/check-frame.ts <refdir> [--write <outdir>]");
  process.exit(2);
}

const t0 = performance.now();
const comp = new FrameCompositor(loadFrameAssets(join(import.meta.dirname, "..", "assets", "portrait"), { banner: false }));
console.log(`assets loaded in ${(performance.now() - t0).toFixed(0)} ms`);

let worst = 0;
for (const f of readdirSync(refDir).filter((f) => f.endsWith(".png")).sort()) {
  const types = basename(f, ".png").split(",");
  const t = performance.now();
  const ours = comp.compose(resolveColors(types));
  const ms = performance.now() - t;
  const ref = readPng(join(refDir, f)).data;
  let max = 0, sum = 0, off = 0;
  for (let i = 0; i < CARD_W * CARD_H * 4; i++) {
    const d = Math.abs(ours[i]! - ref[i]!);
    if (d > max) max = d;
    if (d > 1) off++;
    sum += d;
  }
  worst = Math.max(worst, max);
  console.log(
    `${types.join("-").padEnd(28)} ${ms.toFixed(0).padStart(4)} ms  max ${max}  mean ${(sum / ours.length).toFixed(4)}  >1: ${off}`,
  );
  if (flag === "--write" && outDir) writePng(join(outDir, f), CARD_W, CARD_H, ours);
}
console.log(worst <= 1 ? "OK: matches compose.py within rounding" : `MISMATCH: max channel difference ${worst}`);
process.exit(worst <= 1 ? 0 : 1);
