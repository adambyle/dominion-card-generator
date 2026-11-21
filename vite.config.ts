import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";

// The app is served from the repo root: assets/ (committed frame plates) and fonts/ (git-ignored,
// licensed, local use only) are fetched at runtime from /assets/... and /fonts/....

const RANDOMIZER = resolve(process.env.RANDOMIZER_DIR ?? "../dominion-randomizer");
const REF = resolve("research/ref");
const RENDERS = resolve("research/out/renders");

/** Dev-only endpoints for the reproduction view: card data and the local scan list. */
function devData(): Plugin {
  return {
    name: "dcg-dev-data",
    configureServer(server) {
      server.middlewares.use("/dev/cards.json", (_req, res) => {
        const f = resolve(RANDOMIZER, "src/data/cards.json");
        res.setHeader("content-type", "application/json");
        res.end(existsSync(f) ? readFileSync(f) : JSON.stringify({ cards: [] }));
      });
      server.middlewares.use("/dev/scans.json", (_req, res) => {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(existsSync(REF) ? readdirSync(REF).filter((f) => f.endsWith(".jpg")) : []));
      });
      // POST /dev/save?name=foo  body: PNG bytes  ->  research/out/renders/foo.png (review images)
      server.middlewares.use("/dev/save", (req, res) => {
        if (req.method !== "POST") return void res.writeHead(405).end();
        const name = new URL(req.url ?? "", "http://x").searchParams.get("name") ?? "render";
        if (!/^[\w .'-]+$/.test(name)) return void res.writeHead(400).end("bad name");
        const chunks: Buffer[] = [];
        req.on("data", (c: Buffer) => chunks.push(c));
        req.on("end", () => {
          mkdirSync(RENDERS, { recursive: true });
          writeFileSync(resolve(RENDERS, `${name}.png`), Buffer.concat(chunks));
          res.end("ok");
        });
      });
    },
  };
}

export default defineConfig({
  publicDir: false,
  plugins: [devData()],
  server: { port: 5180 },
});
