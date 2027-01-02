// Cards that agents make outside any set (the tool draft_card), and the sets that they make (create_set). A draft is a card file and
// a picture of the card, each at an address that whoever has it can open for a day. Nothing of it goes into the user's sets.

import { cardToCloud, setToCloud } from "../src/cloud/records";
import { writeCards } from "../src/library/cardfile";
import { memoryStore } from "../src/library/db";
import { cardName, Library } from "../src/library/library";
import { patchDoc, picturesOfSet, Refused } from "../src/library/patch";
import { count, quotaOf, usage } from "./accounts";
import { DAY, LIMITS } from "./db";
import { drawDraft } from "./drawing";
import { addCards, asks, EDIT_LIMITS, roomless, type Agent } from "./edit";
import { Fail, isRaw, me, random, sha256, type Context, type Raw } from "./http";
import { Pictured } from "./rpc";
import { full, isOn } from "./sets";

export const DRAFT_LIMITS = {
  /** How long the addresses of a draft work. */
  time: DAY,
  /** Drafts of a user that are kept: the newest ones. */
  kept: 30,
  /** Sets that the agents of a user make in a day. */
  sets: 10,
};

/** What needs pictures, which a draft has none of, or other cards. */
const NOT_ON_DRAFTS = ["art", "back", "shadowBack", "randomizer"];

/** The cards as a set in memory, which also says what can't be read in them. */
async function build(name: string, patches: Raw[], say: (i: number) => string) {
  const lib = new Library(memoryStore()), set = await lib.addSet(name), ids: string[] = [];
  for (const [i, patch] of patches.entries()) {
    try {
      const card = await lib.addCard(set.id);
      ids.push(card.id);
      await lib.saveDoc(card.id, await patchDoc(lib, card, patch, picturesOfSet(lib, set.id)));
    } catch (e) {
      if (e instanceof Refused) throw new Fail(400, "bad", `${say(i)}${e.message}`);
      throw e;
    }
  }
  return { lib, id: set.id, ids };
}

export async function draftCard(c: Context, args: Raw): Promise<unknown> {
  const u = me(c), patch = args.card;
  if (!isRaw(patch)) throw new Fail(400, "bad", '"card" has the fields of the card, such as "title", "types", "cost" and "text".');
  const no = NOT_ON_DRAFTS.filter((k) => patch[k] !== undefined && patch[k] !== null);
  if (no.length) throw new Fail(400, "bad", `A draft can't have "${no.join('", "')}". Put the card into a set first, with add_cards or create_set.`);
  const { lib, id, ids } = await build("Draft", [patch], () => ""), card = lib.card(ids[0]!)!;
  const [file] = await writeCards(lib, [card]), title = cardName(card.doc);
  const token = random(16), hash = await sha256(token), until = c.now + DRAFT_LIMITS.time;
  const sheet = JSON.stringify({ set: setToCloud(lib.set(id)!, ids), cards: [{ id: card.id, doc: cardToCloud(card) }] });
  await c.db.batch([
    c.db.prepare("DELETE FROM drafts WHERE until < ?").bind(c.now),
    c.db.prepare("INSERT INTO drafts (token, user, sheet, name, file, until) VALUES (?, ?, ?, ?, ?, ?)").bind(hash, u.id, sheet, file!.name, await file!.blob.text(), until),
    c.db.prepare("DELETE FROM drafts WHERE user = ?1 AND token NOT IN (SELECT token FROM drafts WHERE user = ?1 ORDER BY until DESC, rowid DESC LIMIT ?2)").bind(u.id, DRAFT_LIMITS.kept),
  ]);
  const drawn = await drawDraft(c, hash, card.id, card.doc), at = `${c.url.origin}/api/draft/${token}`;
  if (drawn) await c.db.prepare("UPDATE drafts SET picture = ? WHERE token = ?").bind(drawn.picture, hash).run();
  const told = {
    title, file: `${at}/card`, ...(drawn ? { picture: `${at}/picture`, looksWrong: drawn.issues } : { note: "The card couldn't be drawn right now. The card file works." }),
    until: new Date(until).toISOString(), ...asks({ lib }, ids, ids),
  };
  return drawn ? new Pictured(told, { data: drawn.picture, type: "image/jpeg" }) : told;
}

/** The card file or the picture of a draft, for whoever has its address. */
async function draftPart(c: Context, token: string, part: "file" | "picture"): Promise<{ name: string; value: string }> {
  const row = (await isOn(c, "agents")) && (await c.db.prepare(`SELECT d.name, d.${part} AS value FROM drafts d JOIN users u ON u.id = d.user AND u.status = 'active' WHERE d.token = ? AND d.until > ?`).bind(await sha256(token), c.now).first<{ name: string; value: string | null }>());
  if (!row || !row.value) throw new Fail(404, "gone", "This draft isn't here any more. Ask your agent to draft the card again.");
  return { name: row.name, value: row.value };
}
export async function draftFile(c: Context, token: string): Promise<Response> {
  const { name, value } = await draftPart(c, token, "file");
  return new Response(value, { headers: { "content-type": "application/json", "content-disposition": `attachment; filename="card.json"; filename*=UTF-8''${encodeURIComponent(name)}` } });
}
export async function draftPicture(c: Context, token: string): Promise<Response> {
  const { value } = await draftPart(c, token, "picture");
  return new Response(Uint8Array.from(atob(value), (x) => x.charCodeAt(0)), { headers: { "content-type": "image/jpeg" } });
}

/** Makes a set in the cloud that is the user's, gives it to their agents, and puts the cards into it. */
export async function createSet(c: Context, agent: Agent, args: Raw): Promise<unknown> {
  const u = me(c), name = typeof args.name === "string" ? args.name.trim().slice(0, 200) : "", cards = args.cards;
  if (!name) throw new Fail(400, "bad", '"name" is the name of the new set.');
  if (cards !== undefined && (!Array.isArray(cards) || cards.length > EDIT_LIMITS.cards || !cards.every(isRaw))) throw new Fail(400, "bad", `"cards" is a list of up to ${EDIT_LIMITS.cards} cards.`);
  if (!c.env.ROOMS) throw roomless();
  if (!(await isOn(c, "uploads"))) throw new Fail(503, "closed", "The cloud currently accepts no new sets.");
  // all cards are read first, so that a wrong one leaves no set behind
  if (cards?.length) await build(name, cards as Raw[], (i) => `Nothing was made. Card ${i + 1}: `);
  if ((await usage(c, u.id)).bytes >= quotaOf(u)) throw full(true);
  if ((await count(c, `agent sets:${u.id}`, DAY)) > DRAFT_LIMITS.sets) throw new Fail(429, "slow", `Agents can make ${DRAFT_LIMITS.sets} sets a day. Go on tomorrow.`);

  const id = random(16), doc = JSON.stringify({ name, created: c.now, order: [] });
  const [made] = await c.db.batch([
    c.db.prepare(`INSERT INTO sets (owner, id, doc, seq, doc_seq, bytes, count, pics, modified, op) SELECT ?1, ?2, ?3, 1, 1, ?4, 0, '[]', ?5, ?6
      WHERE (SELECT COUNT(*) FROM sets WHERE owner = ?1 AND deleted IS NULL) < ?7`).bind(u.id, id, doc, doc.length, c.now, random(8), LIMITS.sets),
    c.db.prepare("INSERT INTO agent_sets (owner, set_id, created) SELECT ?1, ?2, ?3 WHERE EXISTS (SELECT 1 FROM sets WHERE owner = ?1 AND id = ?2)").bind(u.id, id, c.now),
  ]);
  if (!made!.meta.changes) throw new Fail(413, "full", `An account holds up to ${LIMITS.sets} sets.`);
  if (!cards?.length) return { set: id, name, added: [] };
  try {
    return { set: id, name, ...((await addCards(c, agent, { set: id, cards })) as Raw) };
  } catch (e) {
    // refused, so nothing is in it: the set goes too. After any other failure the cards may be there
    if (e instanceof Fail && e.status < 500) await c.db.prepare("DELETE FROM sets WHERE owner = ? AND id = ? AND count = 0").bind(u.id, id).run();
    throw e;
  }
}
