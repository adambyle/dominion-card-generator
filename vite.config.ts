import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { resolve } from "node:path";
import type { Plugin } from "vite";
import { configDefaults, defineConfig } from "vitest/config";
import { textEditor } from "./src/dev/text/plugin.ts";
import { FONT_FILES } from "./src/render/fonts.ts";

// The app is served from the repo root: assets/ (committed frame plates) and fonts/ (git-ignored,
// licensed) are fetched at runtime from /assets/... and /fonts/...; the build copies both to dist/.

const RANDOMIZER = resolve(process.env.RANDOMIZER_DIR ?? "../dominion-randomizer");
const REF = resolve("research/ref");
const RENDERS = resolve("research/out/renders");
const DASH = resolve("research/out/dash");
const CARDS = resolve("research/cards");
/** File names from card names: no path separators, no leading dot. */
const SAFE = /^(?!\.)[^\\/:*?"<>|]+$/;

/** Dev-only endpoints for the reproduction view: card data and the local scan list. */
function devData(): Plugin {
  return {
    name: "dcg-dev-data",
    configureServer(server) {
      // the page of a shared set, as functions/share/ gives it, but without the set's name
      server.middlewares.use((req, _res, next) => {
        if (/^\/share\/\w+$/.test(req.url ?? "")) req.url = "/share.html";
        next();
      });
      server.middlewares.use("/dev/cards.json", (_req, res) => {
        const f = resolve(RANDOMIZER, "src/data/cards.json");
        res.setHeader("content-type", "application/json");
        type Data = { cards: { name: string; set: string; preview?: boolean }[] };
        const data: Data = existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : { cards: [] };
        // cards of a coming set, until the randomizer has them
        const previews = (JSON.parse(readFileSync("research/previews.json", "utf8")) as Data).cards.filter((p) => !data.cards.some((c) => c.name === p.name && c.set === p.set));
        res.end(JSON.stringify({ ...data, cards: [...data.cards, ...previews.map((p) => ({ ...p, preview: true }))] }));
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
      const body = (req: import("node:http").IncomingMessage, done: (b: Buffer) => void) => {
        const chunks: Buffer[] = [];
        req.on("data", (c: Buffer) => chunks.push(c));
        req.on("end", () => done(Buffer.concat(chunks)));
      };
      const param = (url: string | undefined, k: string) => new URL(url ?? "", "http://x").searchParams.get(k) ?? "";
      // hand-corrected cards: GET /dev/card (names) or ?name=Foo; POST ?name=Foo (an empty body deletes it)
      server.middlewares.use("/dev/card", (req, res, next) => {
        if (!/^\/?(\?|$)/.test(req.url ?? "")) return next();
        const name = param(req.url, "name");
        res.setHeader("content-type", "application/json");
        if (!name) return void res.end(JSON.stringify(existsSync(CARDS) ? readdirSync(CARDS).map((f) => f.replace(/\.json$/, "")) : []));
        if (!SAFE.test(name)) return void res.writeHead(400).end("bad name");
        const f = resolve(CARDS, `${name}.json`);
        if (req.method !== "POST") return void (existsSync(f) ? res.end(readFileSync(f)) : res.writeHead(404).end());
        body(req, (b) => {
          mkdirSync(CARDS, { recursive: true });
          if (b.length) writeFileSync(f, JSON.stringify(JSON.parse(b.toString()), null, 1));
          else rmSync(f, { force: true });
          res.end("{}");
        });
      });
      // dashboard cache: POST /dev/dash?file=results.json | <card>.jpg  ->  research/out/dash
      server.middlewares.use("/dev/dash", (req, res) => {
        const file = param(req.url, "file");
        if (req.method !== "POST") return void res.writeHead(405).end();
        if (!/\.(json|jpg)$/.test(file) || !SAFE.test(file)) return void res.writeHead(400).end("bad file");
        body(req, (b) => {
          mkdirSync(DASH, { recursive: true });
          writeFileSync(resolve(DASH, file), b);
          res.end("ok");
        });
      });
    },
  };
}

/** For the host (Cloudflare Pages): no other site may show the page where agents are allowed inside its own, and what browsers may keep without asking. Everything but the fonts is checked again on each
 *  visit, the bundle too, although its files get a new name when they change: for some seconds after a deploy the host
 *  may not have a new file yet, and these rules also go for what it answers instead. */
const HEADERS = `/fonts/*
  Cache-Control: public, max-age=604800
/connect
  X-Frame-Options: DENY
`;

/** What the host answers, as an error, for files that don't exist. Without this page it answers with the editor's. */
const NOT_FOUND = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Page not found - Dominion Card Generator</title>
    <style>:root { color-scheme: light dark; font: 16px/1.6 system-ui, sans-serif; } body { margin: 20vh auto; padding: 0 20px; max-width: 480px; text-align: center; }</style>
  </head>
  <body>
    <h1>Page not found</h1>
    <p><a href="/">Open the card editor</a></p>
  </body>
</html>
`;

/** Only these addresses run the server (functions/), and count toward its daily requests. */
const ROUTES = JSON.stringify({ version: 1, include: ["/api/*", "/mcp", "/.well-known/*", "/share/*"], exclude: [] });

/** For search engines: everything may be read, and these are the pages. The host serves about.html as /about. */
const SITE = "https://dominion-generator.pages.dev";
const ROBOTS = `User-agent: *
Allow: /
Disallow: /api/
Disallow: /admin
Disallow: /drawing

Sitemap: ${SITE}/sitemap.xml
`;
const SITEMAP = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${SITE}/</loc></url>
  <url><loc>${SITE}/about</loc></url>
  <url><loc>${SITE}/privacy</loc></url>
</urlset>
`;

/** Makes dist/ complete: the card images, the host's settings, the files for search engines, and the fonts the app loads (not the rest of fonts/). */
function copyRuntimeFiles(): Plugin {
  return {
    name: "dcg-copy-runtime-files",
    apply: "build",
    writeBundle({ dir }) {
      const out = dir ?? "dist";
      cpSync("assets", resolve(out, "assets"), { recursive: true });
      copyFileSync("node_modules/opentype.js/LICENSE", resolve(out, "opentype-license.txt")); // it is in the bundle
      writeFileSync(resolve(out, "_headers"), HEADERS);
      writeFileSync(resolve(out, "404.html"), NOT_FOUND);
      writeFileSync(resolve(out, "_routes.json"), ROUTES);
      writeFileSync(resolve(out, "robots.txt"), ROBOTS);
      writeFileSync(resolve(out, "sitemap.xml"), SITEMAP);
      const missing = FONT_FILES.map(([, f]) => f).filter((f) => !existsSync(resolve("fonts", f)));
      if (missing.length) this.error(`missing in fonts/: ${missing.join(", ")} (see docs/sources.md)`);
      mkdirSync(resolve(out, "fonts"), { recursive: true });
      for (const [, f] of FONT_FILES) copyFileSync(resolve("fonts", f), resolve(out, "fonts", f));
    },
  };
}

/** Texts that the server's code imports, as wrangler gives them (for the tests). */
function texts(): Plugin {
  return { name: "dcg-texts", enforce: "pre", load: (id) => (/server[\\/]skill[\\/]\w+\.txt$/.test(id) ? `export default ${JSON.stringify(readFileSync(id, "utf8"))}` : null) };
}

/** The commit the app is built from, for the usage statistics. */
function version(): string {
  try {
    return execSync("git rev-parse HEAD", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).slice(0, 7);
  } catch {
    return "0000000";
  }
}

export default defineConfig(({ mode }) => ({
  define: { __VERSION__: JSON.stringify(version()) },
  // some tests draw or check every card, which takes long on a busy computer; other checkouts have their own tests
  test: { testTimeout: 30_000, exclude: [...configDefaults.exclude, ".claude/**"] },
  base: "./", // runs from any folder of a site
  publicDir: false,
  plugins: [texts(), devData(), copyRuntimeFiles(), ...(mode === "text" ? [textEditor()] : [])], // `npm run text`
  build: {
    assetsDir: "code", // the bundle; assets/ holds the card images
    rolldownOptions: { input: ["index.html", "about.html", "privacy.html", "share.html", "connect.html", "drawing.html", "email.html", "admin.html"] },
  },
  server: { port: 5180, proxy: { "/api": { target: "http://127.0.0.1:8788", ws: true }, "^/(mcp$|\\.well-known/oauth-)": "http://127.0.0.1:8788" } }, // the second is `npm run server`; without it there are no accounts,
}));
