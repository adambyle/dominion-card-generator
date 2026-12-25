// "Continue with Google": the authorization code flow with PKCE. The id token comes straight from Google over TLS, so what
// it says is checked, but not its signature (OpenID Connect Core, 3.1.3.7).

import { addUser, checkName, checkSignup, startSession } from "./accounts";
import { body, cookie, Fail, json, log, me, random, same, setCookie, sign, type Context, type Raw } from "./http";

const TRY = "__Host-google", NEW = "__Host-google-new";
const base64url = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const backUrl = (c: Context) => `${c.url.origin}/api/google/back`;
const go = (to: string) => new Response(null, { status: 302, headers: { location: to } });

export async function startGoogle(c: Context): Promise<Response> {
  if (!c.env.GOOGLE_ID || !c.env.GOOGLE_SECRET) throw new Fail(404, "off", "Google can't be used here.");
  const [state, nonce, verifier] = [random(16), random(16), random(32)], link = c.url.searchParams.has("link") && c.user ? "link" : "login";
  setCookie(c, TRY, [state, nonce, verifier, link].join("."), 600);
  const q = new URLSearchParams({
    client_id: c.env.GOOGLE_ID, redirect_uri: backUrl(c), response_type: "code", scope: "openid email profile", state, nonce,
    code_challenge: base64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))), code_challenge_method: "S256", prompt: "select_account",
  });
  return go(`https://accounts.google.com/o/oauth2/v2/auth?${q}`);
}

/** Back from Google. Problems are shown by the app: this is a page of its own. */
export async function backFromGoogle(c: Context): Promise<Response> {
  const [state, nonce, verifier, purpose] = (cookie(c, TRY) ?? "").split(".");
  setCookie(c, TRY, "", 0);
  const q = c.url.searchParams, failed = go("/?google=failed");
  if (!state || !same(q.get("state") ?? "", state) || !q.get("code")) return failed;
  const r = await c.fetch("https://oauth2.googleapis.com/token", { method: "POST", body: new URLSearchParams({ code: q.get("code")!, client_id: c.env.GOOGLE_ID!, client_secret: c.env.GOOGLE_SECRET!, redirect_uri: backUrl(c), grant_type: "authorization_code", code_verifier: verifier! }) });
  if (!r.ok) return failed;
  const token = ((await r.json()) as Raw).id_token;
  let t: Raw;
  try {
    const part = String(token).split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/");
    t = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(part), (x) => x.charCodeAt(0)))) as Raw;
  } catch {
    return failed;
  }
  if (!["https://accounts.google.com", "accounts.google.com"].includes(String(t.iss)) || t.aud !== c.env.GOOGLE_ID || t.nonce !== nonce || !(Number(t.exp) * 1000 > c.now) || typeof t.sub !== "string" || !t.sub) return failed;
  const email = t.email_verified === true && typeof t.email === "string" ? t.email.slice(0, 254) : null;
  const known = await c.db.prepare("SELECT id, status FROM users WHERE google = ?").bind(t.sub).first<{ id: string; status: string }>();
  if (purpose === "link") {
    if (!c.user) return failed;
    if (known) return go(`/?google=${known.id === c.user.id ? "linked" : "taken"}`);
    await c.db.prepare("UPDATE users SET google = ?, email = COALESCE(?, email) WHERE id = ?").bind(t.sub, email, c.user.id).run();
    await log(c, "add Google");
    return go("/?google=linked");
  }
  if (known) {
    if (known.status !== "active") return go("/?google=suspended");
    await startSession(c, known.id);
    return go("/?google=in");
  }
  // a new account needs a username first; what Google said waits, signed, in the browser
  const said = base64url(new TextEncoder().encode(JSON.stringify({ sub: t.sub, email, until: c.now + 1800_000 })).buffer);
  setCookie(c, NEW, `${said}.${await sign(c, `google:${said}`)}`, 1800);
  return go("/?google=new");
}

export async function signUpWithGoogle(c: Context): Promise<Response> {
  const b = await body(c, 1000), name = checkName(b.name), [said = "", signature = ""] = (cookie(c, NEW) ?? "").split(".");
  if (!said || !same(await sign(c, `google:${said}`), signature)) throw new Fail(403, "again", "Continue with Google again.");
  const { sub, email, until } = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(said.replace(/-/g, "+").replace(/_/g, "/")), (x) => x.charCodeAt(0)))) as { sub: string; email: string | null; until: number };
  if (until < c.now) throw new Fail(403, "again", "Continue with Google again.");
  if (await c.db.prepare("SELECT 1 FROM users WHERE google = ?").bind(sub).first()) throw new Fail(403, "again", "Continue with Google again.");
  if (await c.db.prepare("SELECT 1 FROM users WHERE name_key = ?").bind(name.toLowerCase()).first()) throw new Fail(409, "taken", "That username is taken.");
  await checkSignup(c);
  const recovery = await addUser(c, name, { google: sub, email });
  setCookie(c, NEW, "", 0);
  return json({ recovery });
}

export async function unlinkGoogle(c: Context): Promise<Response> {
  const u = me(c);
  if (!u.pass) throw new Fail(400, "password", "Set a password first, or you couldn't log in any more.");
  await c.db.prepare("UPDATE users SET google = NULL WHERE id = ?").bind(u.id).run();
  await log(c, "remove Google");
  return json({});
}
