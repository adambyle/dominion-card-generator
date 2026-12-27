// The way to the rooms (room.ts), in which sets that several people may edit are edited live. A room runs in a Worker of its own.

import { Fail, me, type Context } from "./http";
import { isOn, placeOf } from "./sets";

/** Who comes into a room, and which it is. Only this server can call a room, so it believes what it is told. */
export interface Visitor {
  owner: string;
  set: string;
  user: string;
  name: string;
  /** The session, as the database names it. */
  token: string;
}

/** Whether a set is saved by a room: always, while others may edit it. */
export async function isLive(c: Context, owner: string, set: string): Promise<boolean> {
  if (!c.env.ROOMS) return false;
  return !!(await c.db.prepare("SELECT 1 FROM grants WHERE owner = ? AND set_id = ? AND edit = 1 LIMIT 1").bind(owner, set).first()) && isOn(c, "shares");
}

const roomOf = (c: Context, owner: string, set: string) => c.env.ROOMS!.get(c.env.ROOMS!.idFromName(`${owner}/${set}`));
const packed = (v: Partial<Visitor>) => ({ "x-room": encodeURIComponent(JSON.stringify(v)) });

export async function joinRoom(c: Context, id: string): Promise<Response> {
  const u = me(c), p = await placeOf(c, id);
  if (c.request.headers.get("upgrade") !== "websocket") throw new Fail(426, "bad", "That request can't be read.");
  if (!(await isLive(c, p.owner, p.set))) throw new Fail(409, "alone", "Nobody else can edit this set.");
  return roomOf(c, p.owner, p.set).fetch("https://room/join", { headers: { upgrade: "websocket", ...packed({ owner: p.owner, set: p.set, user: u.id, name: u.name, token: c.token! }) } });
}

/** `flush`: everything goes to the database now. `check`: that too, and whoever may not edit the set any more has to leave.
 *  Nobody waits for a room that doesn't answer: it looks for itself soon after. */
export async function tellRoom(c: Context, owner: string, set: string, what: "flush" | "check"): Promise<void> {
  if (!c.env.ROOMS) return;
  await roomOf(c, owner, set).fetch(`https://room/${what}`, { headers: packed({ owner, set }) }).catch((e: unknown) => console.error(e));
}
/** The room of the set that a grant is for. */
export async function checkRoomOf(c: Context, grant: string): Promise<void> {
  const g = await c.db.prepare("SELECT owner, set_id FROM grants WHERE id = ?").bind(grant).first<{ owner: string; set_id: string }>();
  if (g) await tellRoom(c, g.owner, g.set_id, "check");
}
