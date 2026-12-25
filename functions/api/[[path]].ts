import type { Env } from "../../server/db";
import { handle } from "../../server/index";

interface PagesContext {
  request: Request;
  env: Env;
  waitUntil(p: Promise<unknown>): void;
}

export const onRequest = (context: PagesContext): Promise<Response> => handle(context.request, context.env, { later: (p) => context.waitUntil(p) });
