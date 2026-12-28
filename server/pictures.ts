import { quotaOf, usage } from "./accounts";
import { ceilings, DAY, LIMITS } from "./db";
import { body, Fail, json, sha256, type Context, type User } from "./http";
import { dropUnused, full, isOn, OF_SET, placeOf, type Place } from "./sets";

const HASH = /^[0-9a-f]{64}$/;

/** What a picture is, by its first bytes. */
export function typeOf(b: Uint8Array): string | null {
  const at = (i: number, s: string) => [...s].every((ch, k) => b[i + k] === ch.charCodeAt(0));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && at(1, "PNG\r\n\x1a\n")) return "image/png";
  return at(0, "RIFF") && at(8, "WEBP") ? "image/webp" : null;
}

/** Whose pictures these are: the user's, or those of the set that the address names, for somebody who may edit it. */
const ownerOf = (c: Context): Promise<Place> => placeOf(c, c.url.searchParams.get("set") ?? "");

/** Which of these pictures the user has yet to send. The others count as new again, so they aren't tidied away before the
 *  card that shows them is saved. */
export async function missingPictures(c: Context): Promise<Response> {
  const { owner } = await ownerOf(c), b = await body(c, LIMITS.body), all = (Array.isArray(b.pictures) ? b.pictures : []).filter((h) => typeof h === "string" && HASH.test(h)) as string[];
  const { results } = await c.db.prepare("UPDATE pictures SET created = ? WHERE owner = ? AND hash IN (SELECT value FROM json_each(?)) RETURNING hash").bind(c.now, owner, JSON.stringify(all)).all<{ hash: string }>();
  const there = new Set(results.map((r) => r.hash));
  return json({ missing: all.filter((h) => !there.has(h)) });
}

export async function putPicture(c: Context, hash: string): Promise<Response> {
  const { owner, quota, own } = await ownerOf(c);
  if (!HASH.test(hash)) throw new Fail(400, "bad", "That request can't be read.");
  const large = () => new Fail(413, "large", `A picture is too large for the cloud (over ${LIMITS.picture / 1e6} MB).`);
  if (Number(c.request.headers.get("content-length") ?? 0) > LIMITS.picture) throw large();
  if (!(await isOn(c, "uploads"))) throw new Fail(503, "closed", "The cloud takes no new pictures right now.");
  const data = await c.request.arrayBuffer(), type = typeOf(new Uint8Array(data, 0, Math.min(16, data.byteLength)));
  if (data.byteLength > LIMITS.picture) throw large();
  if (!type) throw new Fail(400, "type", "Only JPEG, PNG and WebP pictures can be kept in the cloud.");
  await keep(c, { owner, quota, own }, hash, type, data);
  return json({});
}

/** Keeps a picture that an agent of the user adds. Tells its sum. */
export async function storePicture(c: Context, user: User, data: ArrayBuffer): Promise<string> {
  const hash = await sha256(data), type = typeOf(new Uint8Array(data, 0, Math.min(16, data.byteLength)));
  if (!type || data.byteLength > LIMITS.picture) throw new Fail(400, "type", "That picture can't be kept in the cloud.");
  // one that nothing shows any more counts as new again
  await c.db.prepare("UPDATE pictures SET created = ? WHERE owner = ? AND hash = ?").bind(c.now, user.id, hash).run();
  await keep(c, { owner: user.id, quota: quotaOf(user), own: true }, hash, type, data).catch((e: unknown) => {
    throw e instanceof Fail && e.code === "full" ? new Fail(413, "full", "The user's cloud storage is full.") : e;
  });
  return hash;
}

async function keep(c: Context, { owner, quota, own }: Pick<Place, "owner" | "quota" | "own">, hash: string, type: string, data: ArrayBuffer): Promise<void> {
  if (await c.db.prepare("SELECT 1 FROM pictures WHERE owner = ? AND hash = ?").bind(owner, hash).first()) return;
  const fits = async () => (await usage(c, owner)).bytes + data.byteLength <= quota;
  if (!(await fits())) {
    await dropUnused(c, owner, DAY / 24); // art that was replaced; else it goes with the daily tidying
    if (!(await fits())) throw full(own);
  }
  const key = `${owner}/${hash}`;
  if ((await everything(c)) + data.byteLength > ceilings(c.env).pictures) throw new Fail(507, "ceiling", "The cloud is full. What you make is still saved in this browser.");
  try {
    await c.pictures.put(key, data, { sha256: hash, httpMetadata: { contentType: type } }); // refused when the sum is wrong
  } catch (e) {
    console.error(e);
    throw new Fail(400, "bad", "The picture didn't arrive whole.");
  }
  // several at once may each have found room, and the account may be gone by now: this looks again
  const r = await c.db.prepare(`INSERT INTO pictures SELECT ?1, ?2, ?3, ?4, ?5 WHERE (SELECT COALESCE(SUM(bytes), 0) FROM pictures WHERE owner = ?1) + (SELECT COALESCE(SUM(bytes), 0) FROM sets WHERE owner = ?1) + ?4 <= ?6
    AND EXISTS (SELECT 1 FROM users WHERE id = ?1 AND status = 'active') AND (SELECT value FROM settings WHERE key = 'bytes') + ?4 <= ?7 ON CONFLICT DO NOTHING`).bind(owner, hash, type, data.byteLength, c.now, quota, ceilings(c.env).pictures).run();
  if (!r.meta.changes && !(await c.db.prepare("SELECT 1 FROM pictures WHERE owner = ? AND hash = ?").bind(owner, hash).first())) {
    await c.pictures.delete(key);
    throw full(own);
  }
}

export const everything = async (c: Context): Promise<number> => (await c.db.prepare("SELECT value FROM settings WHERE key = 'bytes'").first<{ value: number }>())!.value;

export async function getPicture(c: Context, hash: string): Promise<Response> {
  const { owner, set, own } = await ownerOf(c);
  // of another user's pictures, only those of the set
  const row = await c.db.prepare(`SELECT type FROM pictures WHERE owner = ?1 AND hash = ?3${own ? " AND ?2 = ''" : ` AND hash IN (${OF_SET})`}`).bind(owner, own ? "" : set, hash).first<{ type: string }>();
  const file = row && (await c.pictures.get(`${owner}/${hash}`));
  // without its file a row would keep the picture from ever being sent again
  if (row && !file) await c.db.prepare("DELETE FROM pictures WHERE owner = ? AND hash = ?").bind(owner, hash).run();
  if (!row || !file) throw new Fail(404, "gone", "That picture isn't in the cloud.");
  return new Response(file.body, { headers: { "content-type": row.type, "content-security-policy": "sandbox; default-src 'none'", "cache-control": "private, no-store" } });
}
