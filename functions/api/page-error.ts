// Cloudflare Pages Function: /api/page-error. The logic and its rules are in server/pageerror/handler.ts.
import { pageErrorHandler } from '../../server/pageerror/handler';

// one handler per instance, so its in-memory counts last as long as the instance does
const handle = pageErrorHandler();

export const onRequest = (ctx: { request: Request }): Promise<Response> => handle(ctx.request);
