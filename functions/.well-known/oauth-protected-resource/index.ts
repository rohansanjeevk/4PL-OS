// Cloudflare Pages Function: where an MCP client learns to sign in for /api/mcp (#23, RFC 9728).
import { handleMcp, type McpEnv } from '../../../server/mcp/mcp';

export const onRequest = (ctx: { request: Request; env: McpEnv }): Promise<Response> => handleMcp(ctx.request, ctx.env);
