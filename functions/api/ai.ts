// Cloudflare Pages Function: /api/ai. The logic and its rules are in server/ai/handler.ts.
import { handle, type Env } from '../../server/ai/handler';

export const onRequest = (ctx: { request: Request; env: Env }): Promise<Response> => handle(ctx.request, ctx.env);
