// Calls to the server (server/index.ts). What goes wrong comes as a CloudError with words for the user.

export class CloudError extends Error {
  /** `offline`: no answer; `login`: the session has ended; the others come from the server. */
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

/** Where the app and its server are; the app may be in a folder, the server is at the root. */
export type Fetch = (path: string, init?: RequestInit) => Promise<Response>;

export interface Api {
  call<T = unknown>(method: "GET" | "POST" | "DELETE", path: string, body?: unknown): Promise<T>;
  /** `via`: for a set of another user, the grant that lets this one edit it. */
  getPicture(id: string, via?: string): Promise<Blob | null>;
  putPicture(id: string, blob: Blob, via?: string): Promise<void>;
}

/** A connection that hangs would keep all tabs from saving. What was sent may have arrived all the same (`sending` in sync.ts). */
const PATIENCE = { call: 60_000, picture: 300_000 };

export function makeApi(send: Fetch = (path, init) => fetch(path, init)): Api {
  const go = async (path: string, init: RequestInit): Promise<Response> => {
    const r = await send(`/api/${path}`, { ...init, signal: AbortSignal.timeout(path.startsWith("pictures/") ? PATIENCE.picture : PATIENCE.call) }).catch(() => null);
    if (!r) throw new CloudError("offline", "There is no connection to the server.");
    if (r.ok) return r;
    const e = (await r.json().catch(() => null)) as { code?: string; message?: string } | null;
    throw new CloudError(e?.code ?? "error", e?.message ?? "The server doesn't answer as it should. Try again later.");
  };
  const picture = (id: string, via?: string) => `pictures/${id}${via ? `?set=${via}` : ""}`;
  return {
    call: async <T>(method: string, path: string, body?: unknown) => {
      const r = await go(path, { method, ...(method === "GET" ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) }) });
      return (await r.json().catch(() => {
        throw new CloudError("error", "The server doesn't answer as it should. Try again later.");
      })) as T;
    },
    getPicture: async (id, via) => {
      try {
        return await (await go(picture(id, via), {})).blob();
      } catch (e) {
        if (e instanceof CloudError && e.code === "gone") return null;
        throw e;
      }
    },
    putPicture: async (id, blob, via) => void (await go(picture(id, via), { method: "PUT", headers: { "content-type": blob.type || "image/png" }, body: blob })),
  };
}

export interface CloudUser {
  id: string;
  name: string;
  email: string | null;
  /** Wants emails about sharing. */
  notify: boolean;
  google: boolean;
  password: boolean;
  admin: boolean;
  quota: number;
}

/** `off`: this copy of the app has no server. */
export type About = { off: true } | { off?: undefined; user: CloudUser | null; turnstile: string | null; google: boolean; mail: boolean };
