// The page of a shared set at /share/<id>, with the set's name, its number of cards and its owner in what chats show of the link.
// Everything else on the page comes from its own requests (shares.ts), so when anything is wrong here, it goes out as it is.

import type { Env } from "./db";

const LINK = /^[0-9a-f]{32}$/;

interface Told {
  name: string | null;
  count: number;
  by: string;
}
/** Nothing for the link of a single person: it doesn't work without their login, so it doesn't tell what it leads to either. */
async function about(env: Env, link: string): Promise<Told | null> {
  if (!env.DB || !LINK.test(link)) return null;
  return env.DB.prepare(`SELECT json_extract(s.doc, '$.name') AS name, s.count, u.name AS by FROM shares h JOIN sets s ON s.owner = h.owner AND s.id = h.set_id AND s.deleted IS NULL
    JOIN users u ON u.id = h.owner AND u.status = 'active' WHERE h.id = ? AND (SELECT value FROM settings WHERE key = 'shares')`).bind(link).first<Told>();
}

const MARKS: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const plain = (s: string): string => s.replace(/[&<>"']/g, (c) => MARKS[c]!);
const say = (html: string, property: string, text: string): string => html.replace(new RegExp(`(<meta property="${property}" content=")[^"]*`), (_, start: string) => start + plain(text));

/** `page` gets share.html as it was built. */
export async function sharePage(env: Env, link: string, page: () => Promise<Response>): Promise<Response> {
  const [there, set] = await Promise.all([page(), about(env, link).catch((e: unknown) => (console.error(e), null))]);
  if (!there.ok) return there;
  let html = await there.text();
  if (set?.name?.trim()) {
    html = say(html, "og:title", set.name.trim());
    html = say(html, "og:description", `${set.count === 1 ? "1 custom Dominion card" : `${set.count} custom Dominion cards`}, shared by ${set.by}`);
  }
  // not the headers of the file: its mark for "nothing new" doesn't know of the name
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff" } });
}
