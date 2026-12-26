import { quotaOf, usage } from "./accounts";
import { ceilings, DAY, LIMITS } from "./db";
import { body, Fail, json, me, type Context } from "./http";
import { dropUnused, full, isOn } from "./sets";

const HASH = /^[0-9a-f]{64}$/;

/** What a picture is, by its first bytes. */
function typeOf(b: Uint8Array): string | null {
  const at = (i: number, s: string) => [...s].every((ch, k) => b[i + k] === ch.charCodeAt(0));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && at(1, "PNG\r\n\x1a\n")) return "image/png";
  return at(0, "RIFF") && at(8, "WEBP") ? "image/webp" : null;
}

/** Which of these pictures the user has yet to send. The others count as new again, so they aren't tidied away before the
 *  card that shows them is saved. */
export async function missingPictures(c: Context): Promise<Response> {
  const u = me(c), b = await body(c, LIMITS.body), all = (Array.isArray(b.pictures) ? b.pictures : []).filter((h) => typeof h === "string" && HASH.test(h)) as string[];
  const { results } = await c.db.prepare("UPDATE pictures SET created = ? WHERE owner = ? AND hash IN (SELECT value FROM json_each(?)) RETURNING hash").bind(c.now, u.id, JSON.stringify(all)).all<{ hash: string }>();
  const there = new Set(results.map((r) => r.hash));
  return json({ missing: all.filter((h) => !there.has(h)) });
}

export async function putPicture(c: Context, hash: string): Promise<Response> {
  const u = me(c);
  if (!HASH.test(hash)) throw new Fail(400, "bad", "That request can't be read.");
  const large = () => new Fail(413, "large", `A picture is too large for the cloud (over ${LIMITS.picture / 1e6} MB).`);
  if (Number(c.request.headers.get("content-length") ?? 0) > LIMITS.picture) throw large();
  if (!(await isOn(c, "uploads"))) throw new Fail(503, "closed", "The cloud takes no new pictures right now.");
  const data = await c.request.arrayBuffer(), type = typeOf(new Uint8Array(data, 0, Math.min(16, data.byteLength)));
  if (data.byteLength > LIMITS.picture) throw large();
  if (!type) throw new Fail(400, "type", "Only JPEG, PNG and WebP pictures can be kept in the cloud.");
  if (await c.db.prepare("SELECT 1 FROM pictures WHERE owner = ? AND hash = ?").bind(u.id, hash).first()) return json({});
  const fits = async () => (await usage(c, u.id)).bytes + data.byteLength <= quotaOf(u);
  if (!(await fits())) {
    await dropUnused(c, u.id, DAY / 24); // art that was replaced; else it goes with the daily tidying
    if (!(await fits())) throw full();
  }
  const key = `${u.id}/${hash}`;
  if ((await everything(c)) + data.byteLength > ceilings(c.env).pictures) throw new Fail(507, "ceiling", "The cloud is full. What you make is still saved in this browser.");
  try {
    await c.pictures.put(key, data, { sha256: hash, httpMetadata: { contentType: type } }); // refused when the sum is wrong
  } catch (e) {
    console.error(e);
    throw new Fail(400, "bad", "The picture didn't arrive whole.");
  }
  // several at once may each have found room, and the account may be gone by now: this looks again
  const r = await c.db.prepare(`INSERT INTO pictures SELECT ?1, ?2, ?3, ?4, ?5 WHERE (SELECT COALESCE(SUM(bytes), 0) FROM pictures WHERE owner = ?1) + (SELECT COALESCE(SUM(bytes), 0) FROM sets WHERE owner = ?1) + ?4 <= ?6
    AND EXISTS (SELECT 1 FROM users WHERE id = ?1 AND status = 'active') AND (SELECT value FROM settings WHERE key = 'bytes') + ?4 <= ?7 ON CONFLICT DO NOTHING`).bind(u.id, hash, type, data.byteLength, c.now, quotaOf(u), ceilings(c.env).pictures).run();
  if (!r.meta.changes && !(await c.db.prepare("SELECT 1 FROM pictures WHERE owner = ? AND hash = ?").bind(u.id, hash).first())) {
    await c.pictures.delete(key);
    throw full();
  }
  return json({});
}

export const everything = async (c: Context): Promise<number> => (await c.db.prepare("SELECT value FROM settings WHERE key = 'bytes'").first<{ value: number }>())!.value;

export async function getPicture(c: Context, hash: string): Promise<Response> {
  const u = me(c), row = await c.db.prepare("SELECT type FROM pictures WHERE owner = ? AND hash = ?").bind(u.id, hash).first<{ type: string }>();
  const file = row && (await c.pictures.get(`${u.id}/${hash}`));
  // without its file a row would keep the picture from ever being sent again
  if (row && !file) await c.db.prepare("DELETE FROM pictures WHERE owner = ? AND hash = ?").bind(u.id, hash).run();
  if (!row || !file) throw new Fail(404, "gone", "That picture isn't in the cloud.");
  return new Response(file.body, { headers: { "content-type": row.type, "content-security-policy": "sandbox; default-src 'none'", "cache-control": "private, no-store" } });
}
