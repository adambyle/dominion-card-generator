import type { Env } from "../../server/db";
import { sharePage } from "../../server/preview";

interface PagesContext {
  request: Request;
  env: Env & { ASSETS: { fetch(url: URL): Promise<Response> } };
  params: { id: string };
}

export const onRequest = ({ request, env, params }: PagesContext): Promise<Response> => sharePage(env, params.id, () => env.ASSETS.fetch(new URL("/share", request.url)));
