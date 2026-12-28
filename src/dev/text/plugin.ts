// The dev server's part of the text editor (npm run text): reading and rewording the source files, and a server for the app that is
// only in memory, with made-up people. Never part of the app itself.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { resolve } from "node:path";
import type { Connect, Plugin, ViteDevServer } from "vite";
import { applyEdits } from "./catalog.ts";
import { catalog, entriesOf, undone } from "./changes.ts";
import { findIn, textFiles } from "./files.ts";
import type { Edit } from "./shared.ts";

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
        /** Texts of one file, the last first, so that the numbers of the others stay. */
        restore: (_req, sent) => {
          const ids = (sent.ids as string[]).sort((a, b) => Number(b.split("#")[1]) - Number(a.split("#")[1])), known = new Set(textFiles());
          if (ids.some((id) => !known.has(id.split("#")[0]!))) throw new Error("There is no such file.");
          for (const id of ids) write([undone(id)]);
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
