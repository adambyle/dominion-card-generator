// The Model Context Protocol over HTTP, without sessions: one JSON-RPC message in, one out. It speaks both forms that are in use:
// since 2026-07-28 each request says its version in `_meta` and in headers; before, a client began with "initialize".

import { Fail, isRaw, json, type Raw } from "./http";

const NOW = "2026-07-28", BEFORE = ["2025-11-25", "2025-06-18", "2025-03-26"];
const META = "io.modelcontextprotocol/";

export interface Tool {
  name: string;
  title: string;
  description: string;
  inputSchema: Raw;
  annotations: Raw;
}
/** An answer with a picture. */
export class Pictured {
  constructor(readonly said: unknown, readonly image: { data: string; type: string }) {}
}
export interface McpServer {
  info: { name: string; title: string; version: string };
  instructions?: string;
  tools: readonly Tool[];
  /** Characters in a message. */
  most: number;
  /** Gives what a tool answers. A `Fail` is told to the agent in its own words. */
  call(tool: string, args: Raw): Promise<unknown>;
}

/** Names that aren't plain ASCII come packed. */
function unpack(v: string | null): string | null {
  const b = v && /^=\?base64\?(.*)\?=$/.exec(v)?.[1];
  if (b === null || b === undefined || b === "") return v;
  try {
    return new TextDecoder().decode(Uint8Array.from(atob(b), (x) => x.charCodeAt(0)));
  } catch {
    return null;
  }
}

export async function answerMcp(request: Request, server: McpServer): Promise<Response> {
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
  const wrong = (id: unknown, code: number, message: string, status = 200, data?: unknown) => json({ jsonrpc: "2.0", id, error: { code, message, ...(data ? { data } : {}) } }, status);
  let m: unknown;
  try {
    const text = Number(request.headers.get("content-length") ?? 0) > server.most ? "" : await request.text();
    if (!text || text.length > server.most) return wrong(null, -32600, "That is too much for one request, or nothing.", 400);
    m = JSON.parse(text);
  } catch {
    return wrong(null, -32700, "That isn't JSON.", 400);
  }
  if (!isRaw(m) || typeof m.method !== "string") return isRaw(m) && ("result" in m || "error" in m) ? new Response(null, { status: 202 }) : wrong(null, -32600, "That isn't a request.", 400);
  if (m.id === undefined) return new Response(null, { status: 202 }); // a notification
  const { id, method } = m, params = isRaw(m.params) ? m.params : {}, meta = isRaw(params._meta) ? params._meta : {};
  const said = meta[`${META}protocolVersion`], header = request.headers.get("mcp-protocol-version"), modern = said !== undefined || header === NOW;
  if (modern) {
    const differs = (name: string, has: string | null, is: unknown) => (has === is ? null : wrong(id, -32020, `Header mismatch: ${name} doesn't say what the message says.`, 400));
    const bad = differs("MCP-Protocol-Version", header, said) ?? differs("Mcp-Method", request.headers.get("mcp-method"), method) ?? (method === "tools/call" ? differs("Mcp-Name", unpack(request.headers.get("mcp-name")), params.name) : null);
    if (bad) return bad;
    if (said !== NOW) return wrong(id, -32022, "Unsupported protocol version", 400, { supported: [NOW, ...BEFORE], requested: said });
  }
  const about = modern ? { resultType: "complete", _meta: { [`${META}serverInfo`]: server.info } } : {}, kept = modern ? { ttlMs: 300_000, cacheScope: "public" } : {};
  const right = (result: Raw) => json({ jsonrpc: "2.0", id, result: { ...result, ...about } });
  const instructions = server.instructions ? { instructions: server.instructions } : {};

  if (modern && method === "server/discover") return right({ supportedVersions: [NOW, ...BEFORE], capabilities: { tools: {} }, ...instructions, ...kept });
  if (!modern && method === "initialize") return right({ protocolVersion: BEFORE.find((v) => v === params.protocolVersion) ?? BEFORE[0], capabilities: { tools: {} }, serverInfo: server.info, ...instructions });
  if (!modern && method === "ping") return right({});
  if (method === "tools/list") return right({ tools: server.tools, ...kept });
  if (method !== "tools/call") return wrong(id, -32601, "There is no such method.", modern ? 404 : 200);
  if (!server.tools.some((t) => t.name === params.name)) return wrong(id, -32602, "There is no such tool.", modern ? 400 : 200);
  try {
    const answer = await server.call(params.name as string, isRaw(params.arguments) ? params.arguments : {});
    if (answer instanceof Pictured) return right({ content: [{ type: "text", text: JSON.stringify(answer.said) }, { type: "image", data: answer.image.data, mimeType: answer.image.type }] });
    return right({ content: [{ type: "text", text: JSON.stringify(answer) }] });
  } catch (e) {
    if (!(e instanceof Fail)) console.error(e);
    return right({ content: [{ type: "text", text: e instanceof Fail ? e.message : "That didn't work. Try again later." }], isError: true });
  }
}
