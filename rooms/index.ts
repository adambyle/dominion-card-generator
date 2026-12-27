// The Worker with the rooms, for sets that are edited live. Cloudflare Pages can't define Durable Objects, so they are here, and
// the app's server is bound to them (docs/server.md). Nothing else can reach it.

import type { Env } from "../server/db";
import { RoomOfSet, type RoomSocket, type RoomState } from "../server/room";

declare const WebSocketPair: new () => { 0: RoomSocket; 1: RoomSocket };
declare const WebSocketRequestResponsePair: new (request: string, response: string) => unknown;

export class Room {
  private readonly room: RoomOfSet;

  constructor(state: RoomState, env: Env) {
    // answered without waking the room, which costs nothing while it sleeps
    state.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    this.room = new RoomOfSet(state, env, {
      now: () => Date.now(),
      connect: () => {
        const pair = new WebSocketPair();
        return { socket: pair[1], answer: new Response(null, { status: 101, webSocket: pair[0] } as ResponseInit) };
      },
    });
  }

  fetch(request: Request): Promise<Response> {
    return this.room.fetch(request);
  }
  webSocketMessage(ws: RoomSocket, data: string | ArrayBuffer): Promise<void> {
    return this.room.message(ws, data);
  }
  webSocketClose(ws: RoomSocket): Promise<void> {
    return this.room.left(ws);
  }
  webSocketError(ws: RoomSocket): Promise<void> {
    return this.room.left(ws);
  }
  alarm(): Promise<void> {
    return this.room.alarm();
  }
}

export default { fetch: () => new Response(null, { status: 404 }) };
