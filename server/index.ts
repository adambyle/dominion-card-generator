// Everything under /api, and what agents need outside it (/mcp, /.well-known). Cloudflare Pages calls it through functions/; the tests call it directly.

import * as accounts from "./accounts";
import * as admin from "./admin";
import * as agents from "./agents";
import { prepareTables, type Env } from "./db";
import { draftFile, draftPicture } from "./drafts";
import * as google from "./google";
import * as mail from "./mail";
import { Fail, json, type Context } from "./http";
import * as pictures from "./pictures";
import { drawingPicture, making, readDrawing } from "./drawing";
import { mcp } from "./mcp";
import { joinRoom } from "./rooms";
import * as sets from "./sets";
import * as shares from "./shares";
import { changeSupport, support, supportForAdmin } from "./support";
import { usage } from "./usage";

type Handler = (c: Context, id: string) => Promise<Response>;
const ROUTES: [method: string, path: RegExp, Handler][] = [
  ["GET", /^me$/, accounts.about],
  ["GET", /^account$/, accounts.details],
  ["POST", /^signup$/, accounts.signUp],
  ["POST", /^login$/, accounts.logIn],
  ["POST", /^logout$/, accounts.logOut],
  ["POST", /^recover$/, accounts.recover],
  ["POST", /^password$/, accounts.changePassword],
  ["POST", /^account\/delete$/, accounts.deleteAccount],
  ["DELETE", /^sessions\/([^/]+)$/, accounts.endSession],
  ["GET", /^google\/start$/, google.startGoogle],
  ["GET", /^google\/back$/, google.backFromGoogle],
  ["GET", /^google\/new$/, google.newFromGoogle],
  ["POST", /^google\/signup$/, google.signUpWithGoogle],
  ["POST", /^google\/remove$/, google.unlinkGoogle],
  ["POST", /^email$/, mail.changeEmail],
  ["POST", /^email\/again$/, mail.confirmAgain],
  ["POST", /^email\/remove$/, mail.removeEmail],
  ["POST", /^email\/link$/, mail.readLink],
  ["POST", /^email\/confirm$/, mail.confirmEmail],
  ["POST", /^email\/quiet$/, mail.stopNotices],
  ["POST", /^email\/notify$/, mail.setNotices],
  ["POST", /^forgot$/, mail.forgot],
  ["POST", /^reset$/, mail.reset],
  ["GET", /^sets$/, sets.listSets],
  ["GET", /^sets\/([^/]+)$/, sets.readSet],
  ["POST", /^sets\/([^/]+)$/, sets.saveSet],
  ["DELETE", /^sets\/([^/]+)$/, sets.deleteSet],
  ["POST", /^sets\/([^/]+)\/restore$/, sets.restoreSet],
  ["GET", /^sets\/([^/]+)\/storage$/, sets.storageOf],
  ["GET", /^sets\/([^/]+)\/live$/, joinRoom],
  ["GET", /^sets\/([^/]+)\/kept$/, sets.readKept],
  ["GET", /^sets\/([^/]+)\/link$/, shares.readShare],
  ["POST", /^sets\/([^/]+)\/link$/, shares.makeShare],
  ["DELETE", /^sets\/([^/]+)\/link$/, shares.endShare],
  ["POST", /^sets\/([^/]+)\/allow$/, shares.allow],
  ["POST", /^sets\/([^/]+)\/people$/, shares.addPerson],
  ["POST", /^people\/([^/]+)$/, shares.changePerson],
  ["DELETE", /^people\/([^/]+)$/, shares.removePerson],
  ["GET", /^sets\/([^/]+)\/agents$/, agents.readAgentSet],
  ["POST", /^sets\/([^/]+)\/agents$/, agents.giveSet],
  ["DELETE", /^sets\/([^/]+)\/agents$/, agents.takeSetBack],
  ["GET", /^agents\/ask$/, agents.askedFor],
  ["POST", /^agents\/allow$/, agents.allowAgent],
  ["DELETE", /^agents\/([^/]+)$/, agents.endAgent],
  ["GET", /^draft\/([0-9a-f]+)\/card$/, draftFile],
  ["GET", /^draft\/([0-9a-f]+)\/picture$/, draftPicture],
  ["GET", /^drawing$/, readDrawing],
  ["GET", /^drawing\/make$/, making],
  ["GET", /^drawing\/make\/(\d+)$/, making],
  ["PUT", /^drawing\/make\/(\d+)$/, making],
  ["GET", /^drawing\/([^/]+)$/, drawingPicture],
  ["GET", /^shared$/, shares.readShared],
  ["GET", /^shared\/mine$/, shares.sharedWithMe],
  ["DELETE", /^shared\/([^/]+)$/, shares.hideShared],
  ["GET", /^shared\/pictures$/, shares.sharedPictures],
  ["POST", /^pictures$/, pictures.missingPictures],
  ["PUT", /^pictures\/([^/]+)$/, pictures.putPicture],
  ["GET", /^pictures\/([^/]+)$/, pictures.getPicture],
  ["GET", /^admin$/, admin.overview],
  ["GET", /^admin\/usage$/, admin.usageReport],
  ["GET", /^admin\/usage\/days$/, admin.usageDays],
  ["GET", /^admin\/users$/, admin.findUsers],
  ["POST", /^admin\/users\/([^/]+)$/, admin.changeUser],
  ["POST", /^admin\/settings$/, admin.changeSettings],
  ["GET", /^admin\/support$/, supportForAdmin],
  ["POST", /^admin\/support$/, changeSupport],
];

export interface Options {
  now?: number;
  fetch?: typeof fetch;
  later?(p: Promise<unknown>): void;
}

export async function handle(request: Request, env: Env, options: Options = {}): Promise<Response> {
  const headers = new Headers();
  let answer: Response;
  try {
    answer = await route(request, env, options, headers);
  } catch (e) {
    if (!(e instanceof Fail)) console.error(e);
    answer = e instanceof Fail ? json({ code: e.code, message: e.message, ...e.more }, e.status) : json({ code: "error", message: "Something went wrong on the server. Try again later." }, 500);
  }
  if (answer.status === 101) return answer; // a connection, which can't be packed anew
  for (const [k, v] of answer.headers) headers.set(k, v);
  headers.set("x-content-type-options", "nosniff");
  if (!headers.has("cache-control")) headers.set("cache-control", "no-store");
  return new Response(answer.body, { status: answer.status, headers });
}

async function route(request: Request, env: Env, options: Options, headers: Headers): Promise<Response> {
  const url = new URL(request.url), path = url.pathname.replace(/^\/api\/?/, "");
  // it works while accounts are closed, and doesn't look at who is logged in
  if (/^usage(\/|$)/.test(path)) return usage(request, url, path.slice(6), env, options, headers);
  // nor does this; the payment service calls it too, which has no origin
  if (/^support(\/|$)/.test(path)) return support(request, path.slice(7), env, options);
  if (!env.DB || !env.PICTURES || !env.SECRET) {
    if (path === "me") return json({ off: true });
    throw new Fail(404, "off", "There are no accounts here.");
  }
  const c: Context = {
    request, url, env, db: env.DB, pictures: env.PICTURES, secret: env.SECRET, now: options.now ?? Date.now(), headers, user: null, token: null,
    fetch: options.fetch ?? ((...a) => fetch(...a)), later: (p) => {
      const safe = p.catch((e: unknown) => console.error(e));
      options.later?.(safe);
    },
  };
  // programs call these. They have no origin, and cookies count for nothing
  const own = url.pathname === "/mcp" ? mcp : agents.forPrograms(request.method, url.pathname);
  if (own) {
    await prepareTables(c.db);
    return own(c);
  }
  const found = ROUTES.find(([method, p]) => method === request.method && p.test(path));
  if (!found) throw new Fail(404, "gone", "There is nothing here.");
  const live = request.headers.get("upgrade") === "websocket"; // browsers let any site open one, with the cookies
  if (request.method !== "GET" || live) {
    // another site can't act for a user: browsers say where a request comes from, and only let forms send other types
    const from = request.headers.get("origin");
    if (from !== url.origin && !(from && env.ORIGINS?.split(" ").includes(from))) throw new Fail(403, "origin", "That came from another site.");
    const type = request.headers.get("content-type") ?? "";
    if (!live && request.method !== "DELETE" && !type.startsWith("application/json") && !type.startsWith("image/")) throw new Fail(415, "bad", "That request can't be read.");
  }
  await prepareTables(c.db);
  await accounts.readSession(c);
  let id = "";
  try {
    id = decodeURIComponent(found[1].exec(path)![1] ?? "");
  } catch {
    throw new Fail(404, "gone", "There is nothing here.");
  }
  return found[2](c, id);
}
