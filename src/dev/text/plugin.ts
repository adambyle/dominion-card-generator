// The dev server's part of the text editor (npm run text): reading and rewording the source files, and a server for the app that is
// only in memory, with made-up people. Never part of the app itself.

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { resolve } from "node:path";
import type { Connect, Plugin, ViteDevServer } from "vite";
import { applyEdits } from "./catalog.ts";
import { findIn, groupOf, textFiles } from "./files.ts";
import { pair, wordsOf, type Catalog, type Change, type Compared, type Edit, type Entry, type Part } from "./shared.ts";

const git = (...args: string[]): string => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1e8, stdio: ["ignore", "pipe", "pipe"] });

// --- the texts, now and where the branch began -------------------------------------------------------------

const kept = new Map<string, { src: string; found: ReturnType<typeof findIn> }>();
/** A file is only read anew when it changed. */
function read(key: string, file: string, src: string) {
  const old = kept.get(key);
  if (old?.src === src) return old.found;
  const found = findIn(file, src);
  kept.set(key, { src, found });
  return found;
}
const olds = new Map<string, string | null>();
const startOf = () => git("merge-base", "HEAD", "master").trim();
function before(file: string, start = startOf()): { src: string; entries: Entry[] } | null {
  const key = `${start}:${file}`;
  if (!olds.has(key)) {
    try {
      olds.set(key, git("show", key));
    } catch {
      olds.set(key, null); // a new file
    }
  }
  const src = olds.get(key);
  return src ? { src, entries: read(key, file, src).entries } : null;
}

/** Tests and docs, by line, to find what still has old words. */
function others(): { file: string; lines: string[] }[] {
  const under = (dir: string) => (readdirSync(dir, { recursive: true }) as string[]).map((f) => `${dir}/${f.replaceAll("\\", "/")}`);
  return [...["src", "server"].flatMap(under).filter((f) => f.endsWith(".test.ts") && !f.startsWith("src/dev/")), ...under("docs").filter((f) => f.endsWith(".md"))].map((file) => ({ file, lines: readFileSync(file, "utf8").split(/\r?\n/) }));
}

function mentionsOf(old: readonly Part[], now: readonly Part[], where: ReturnType<typeof others>, compared: readonly Compared[]): string[] {
  const words = wordsOf(old), out = compared.filter((c) => c.text === words).map((c) => `${c.file}:${c.line}`);
  const gone = old.filter((p): p is string => typeof p === "string").map((p) => p.trim()).filter((p) => p.length > 7 && /\s/.test(p) && !wordsOf(now).includes(p));
  for (const { file, lines } of where) lines.forEach((l, i) => {
    if (gone.some((g) => l.includes(g))) out.push(`${file}:${i + 1}`);
  });
  return out.slice(0, 12);
}

function catalog(): Catalog {
  const compared: Compared[] = [], files: Catalog["files"] = [], changed: { now: Entry; old: Entry }[] = [];
  const start = startOf(), differ = new Set(git("diff", "--name-only", start).split("\n"));
  for (const file of textFiles()) {
    const src = readFileSync(file, "utf8"), found = read(file, file, src);
    compared.push(...found.compared);
    if (!found.entries.length) continue;
    files.push({ file, group: groupOf(file), entries: found.entries });
    const old = differ.has(file) ? before(file, start) : null;
    if (!old) continue;
    pair(old.entries, found.entries).forEach((o, i) => {
      if (o && wordsOf(o.parts) !== wordsOf(found.entries[i]!.parts)) changed.push({ now: found.entries[i]!, old: o });
    });
  }
  const where = changed.length ? others() : [];
  const changes = changed.map(({ now, old }): Change => ({ id: now.id, before: old.parts, mentions: mentionsOf(old.parts, now.parts, where, compared) }));
  const with_ = new Set(files.map((f) => f.file));
  const open = git("status", "--porcelain", "-uno").split("\n").map((l) => l.slice(3).trim()).filter((f) => with_.has(f));
  return { branch: git("branch", "--show-current").trim(), files, changes, open };
}

const entriesOf = (file: string) => read(file, file, readFileSync(file, "utf8")).entries;

/** Puts back how a text was written where the branch began, with everything in it. */
function undone(id: string): [file: string, src: string] {
  const file = id.split("#")[0]!, src = readFileSync(file, "utf8"), entries = entriesOf(file), i = entries.findIndex((e) => e.id === id), old = before(file);
  const was = old && i >= 0 ? pair(old.entries, entries)[i] : null;
  if (!old || !was) throw new Error("This text wasn't there before.");
  const text = old.src.slice(was.start, was.end), now = entries[i]!;
  return [file, src.slice(0, now.start) + (src.includes("\r\n") ? text.replace(/\r?\n/g, "\r\n") : text) + src.slice(now.end)];
}

// --- a server in memory ----------------------------------------------------------------------------------------

type Testing = typeof import("../../../server/testing");
type Server = typeof import("../../../server/index");
interface Demo {
  env: import("../../../server/db").Env;
  emails: { subject: string; text: string }[];
}
const ME = "Ada", KEY = "a".repeat(64);

/** People and sets, so that the windows about accounts and sharing have something to show. */
async function makeDemo(vite: ViteDevServer, origin: string): Promise<Demo> {
  const { testServer, testUser, testAgent } = (await vite.ssrLoadModule("/server/testing.ts")) as Testing;
  const emails: Demo["emails"] = [];
  const s = testServer(async (url, init) => {
    if (String(url).includes("resend")) emails.push(JSON.parse(String(init?.body)) as Demo["emails"][number]);
    return Response.json({ success: true });
  });
  s.now = Date.now();
  Object.assign(s.env, { RESEND_KEY: "demo", MAIL_FROM: "demo", SUPPORT_SECRET: "demo", SUPPORT_PAGE: "https://buymeacoffee.com", TURNSTILE_KEY: "1x00000000000000000000AA", ACCOUNT_ID: "demo", USAGE_TOKEN: "demo" });
  const me = await testUser(s, ME), robin = await testUser(s, "Robin", "2.2.2.2");
  await testUser(s, "Kim", "3.3.3.3");
  const must = async (by: typeof me, path: string, body: unknown) => {
    const r = await by.call("POST", path, body);
    if (r.status !== 200) throw new Error(`${path}: ${JSON.stringify(r)}`);
  };
  await must(me, "password", { key: (await import("node:crypto")).createHash("sha256").update(ME).digest("hex"), next: KEY });
  s.db.sql.exec(`UPDATE users SET role = 'admin', email = 'ada@example.com', notify = 1 WHERE name = '${ME}'; UPDATE users SET email = 'robin@example.com', notify = 1 WHERE name = 'Robin'; UPDATE users SET status = 'suspended' WHERE name = 'Kim'`);
  s.db.sql.exec("INSERT INTO support_costs (month, amount) VALUES (202601, 500)");
  testAgent(s, ME);
  // a set of somebody else that this user may edit
  const { newDoc } = (await vite.ssrLoadModule("/src/editor/model.ts")) as typeof import("../../editor/model");
  const { readText } = (await vite.ssrLoadModule("/src/library/cardtext.ts")) as typeof import("../../library/cardtext");
  const card = { doc: { ...newDoc(), title: readText("Fruit Stall"), types: readText("Action") }, created: s.now, modified: s.now };
  await must(robin, "sets/theirs", { create: true, set: { base: s.now, doc: { name: "Robin’s Market", created: 1, order: ["stall"] } }, cards: [{ id: "stall", base: s.now, doc: card }] });
  await must(robin, "sets/theirs/people", { who: ME, edit: true });
  // every kind of email
  const human = "yes";
  await must(robin, "forgot", { who: "robin", human });
  await must(robin, "email", { email: "robin@example.org", key: (await import("node:crypto")).createHash("sha256").update("Robin").digest("hex") });
  for (const e of emails) e.text = e.text.replaceAll("https://cards.test", origin);
  return { env: s.env, emails };
}

// --- the addresses ----------------------------------------------------------------------------------------------

const bodyOf = async (req: IncomingMessage): Promise<Buffer> => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
};

export function textEditor(): Plugin {
  return {
    name: "dcg-text-editor",
    apply: "serve",
    // the page puts new words in place itself; a reload in the middle of writing would lose them
    config: () => ({ server: { hmr: false } }),
    configureServer(vite) {
      const origin = (req: IncomingMessage) => `http://${req.headers.host}`;
      let demo: Promise<Demo> | null = null;
      const demoOf = (req: IncomingMessage) => (demo ??= makeDemo(vite, origin(req)));

      const write = (list: [file: string, src: string][]) => {
        for (const [file, src] of list) {
          findIn(file, src); // it has to be code still
          writeFileSync(file, src);
          vite.moduleGraph.onFileChange(resolve(file).replaceAll("\\", "/"));
        }
      };
      const does: Record<string, (req: IncomingMessage, sent: Record<string, unknown>) => unknown> = {
        catalog: () => catalog(),
        save: (_req, sent) => {
          const edits = sent.edits as Edit[], files = [...new Set(edits.map((e) => e.id.split("#")[0]!))], known = new Set(textFiles());
          if (files.some((f) => !known.has(f))) throw new Error("There is no such file.");
          write(files.map((f) => [f, applyEdits(readFileSync(f, "utf8"), entriesOf(f), edits.filter((e) => e.id.startsWith(`${f}#`)))]));
          return catalog();
        },
        undo: (_req, sent) => {
          if (!new Set(textFiles()).has(String(sent.id).split("#")[0]!)) throw new Error("There is no such file.");
          write([undone(String(sent.id))]);
          return catalog();
        },
        commit: () => {
          const { branch, open } = catalog();
          if (!branch || branch === "master") throw new Error("Switch to a branch first: this would go live with the next push of master.");
          if (open.length) git("commit", "-m", "Reword text in the app", "--", ...open);
          return catalog();
        },
        // the server starts anew; the page then logs in, or not
        reset: async (req) => {
          demo = makeDemo(vite, origin(req));
          await demo;
          return { name: ME, key: KEY };
        },
        emails: async (req) => (await demoOf(req)).emails,
      };

      vite.middlewares.use("/dev/text", (req, res, next) => {
        const what = does[(req.url ?? "").slice(1).split("?")[0]!];
        if (!what) return next();
        const answer = (status: number, value: unknown) => res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(value));
        // files are written here: only this page may ask, which other sites can't add this header to
        if (!/^localhost(:\d+)?$/.test(req.headers.host ?? "") || req.headers["x-text-editor"] !== "1") return void answer(403, { message: "Not from here." });
        void (async () => what(req, req.method === "POST" ? (JSON.parse((await bodyOf(req)).toString() || "{}") as Record<string, unknown>) : {}))()
          .then((v) => answer(200, v), (e: unknown) => answer(400, { message: e instanceof Error ? e.message : String(e) }));
      });

      const toServer = async (req: Connect.IncomingMessage, res: ServerResponse) => {
        const { env } = await demoOf(req), sent = await bodyOf(req);
        const { handle } = (await vite.ssrLoadModule("/server/index.ts")) as Server; // with the newest words
        const headers = new Headers(Object.entries(req.headers).flatMap(([k, v]) => (v === undefined ? [] : [[k, String(v)] as [string, string]])));
        headers.set("cf-connecting-ip", "1.2.3.4");
        const bytes = new Uint8Array(sent), request = { method: req.method ?? "GET", url: origin(req) + req.originalUrl, headers, text: async () => sent.toString(), arrayBuffer: async () => bytes.buffer } as unknown as Request;
        const r = await handle(request, env, { fetch: async (url) => Response.json(String(url).includes("analytics_engine") ? { data: [] } : { success: true }) });
        res.statusCode = r.status;
        for (const [k, v] of r.headers) if (k !== "set-cookie") res.setHeader(k, v);
        res.setHeader("set-cookie", r.headers.getSetCookie());
        res.end(Buffer.from(await r.arrayBuffer()));
      };
      vite.middlewares.use((req, res, next) => {
        if (!/^\/(api\/|\.well-known\/oauth-)/.test(req.url ?? "")) return next();
        toServer(req, res).catch((e: unknown) => {
          console.error(e);
          res.writeHead(500).end();
        });
      });
      // the emails, as they are sent: plain text
      vite.middlewares.use("/dev/emails.html", (req, res) => {
        const plain = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
        void demoOf(req).then(({ emails }) => {
          res.setHeader("content-type", "text/html; charset=utf-8");
          res.end(`<!doctype html><title>Emails</title><style>body { max-width: 640px; margin: 32px auto; font: 15px/1.5 system-ui, sans-serif; } pre { padding: 0 0 32px; font: inherit; white-space: pre-wrap; overflow-wrap: anywhere; }</style>${emails.map((e) => `<h2>${plain(e.subject)}</h2><pre>${plain(e.text)}</pre>`).join("")}`);
        });
      });
      // the page for addresses that don't exist, which only the host has
      vite.middlewares.use("/404.html", (_req, res) => {
        const src = readFileSync("vite.config.ts", "utf8"), from = src.indexOf("<!doctype html>");
        res.setHeader("content-type", "text/html; charset=utf-8");
        res.end(src.slice(from, src.indexOf("</html>", from) + 7));
      });
      if (!existsSync("fonts")) console.warn("fonts/ is missing: cards are drawn with other letters.");
    },
  };
}
