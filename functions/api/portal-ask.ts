// Cloudflare Pages Function: /api/portal-ask, the client portal's assistant (#417). The logic is in server/ai/portal.ts.
import { handlePortalAsk } from '../../server/ai/portal';
import type { Env } from '../../server/ai/handler';

export const onRequest = (ctx: { request: Request; env: Env }): Promise<Response> => handlePortalAsk(ctx.request, ctx.env);
