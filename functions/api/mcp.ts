// Cloudflare Pages Function: /api/mcp, the MCP connector (#23). The logic is in server/mcp/mcp.ts.
import { handleMcp, type McpEnv } from '../../server/mcp/mcp';

export const onRequest = (ctx: { request: Request; env: McpEnv }): Promise<Response> => handleMcp(ctx.request, ctx.env);
