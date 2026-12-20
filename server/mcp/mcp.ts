// The MCP connector (#23): the OS as a remote MCP server (Streamable HTTP, stateless), so a signed-in person can ask
// about shipments, exceptions and forecasts from Claude or another assistant. Read-only tools (tools.ts).
//
//   POST /api/mcp                                   JSON-RPC: initialize, ping, tools/list, tools/call
//   GET  /.well-known/oauth-protected-resource      where to sign in (RFC 9728): Supabase Auth, the OAuth 2.1 server
//
// Sign-in: the caller sends a Supabase access token for the person ("Authorization: Bearer …"). An MCP client gets one
// through Supabase's OAuth 2.1 server (the owner switches it on, with the consent page oauth-consent.html; README), or a
// person's own session token works too. Everything is read with that token, so row-level security decides what the
// person may see, and the tools add the rest: a client portal user gets their own client's copy only, a team member
// the team's live workspace. No key of the server's own is used to read. A request with no valid token gets 401
// with the metadata's address, which is how an MCP client knows to start signing in.
import { restFeedSource, type FeedSource } from '../feed/edge';
import { runTool, ToolError, TOOLS, type Caller, type Data } from './tools';

export interface McpEnv {
  SUPABASE_URL?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
}

export const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const SERVER = { name: '4pl-os', title: '4PL OS', version: '1.0.0' };
const INSTRUCTIONS =
  'Read-only access to the 4PL OS live workspace for the signed-in person. Answers never include prices, costs or margin. Expected delivery times are forecasts. A client user sees only their own shipments.';

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'authorization, content-type, mcp-protocol-version, mcp-session-id', 'access-control-expose-headers': 'www-authenticate, mcp-session-id' };
const json = (status: number, body: unknown, extra: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS, ...extra } });

/** The protected resource metadata (RFC 9728): this server, and Supabase Auth as where to sign in. */
export function resourceMetadata(origin: string, supabaseUrl: string) {
  return { resource: `${origin}/api/mcp`, authorization_servers: [`${supabaseUrl.replace(/\/+$/, '')}/auth/v1`], bearer_methods_supported: ['header'], resource_name: '4PL OS', resource_documentation: `${origin}/` };
}

type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
const ok = (id: Rpc['id'], result: unknown) => ({ jsonrpc: '2.0', id: id ?? null, result });
const err = (id: Rpc['id'], code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

/** Who the caller is, from their memberships. A person on several teams names one with the `team` argument. */
async function callerOf(src: FeedSource, token: string, userId: string, team?: string): Promise<Caller | string> {
  const [teams, portals] = await Promise.all([src.memberships(token, userId), src.clientMemberships(token, userId)]);
  const ids = [...new Set([...teams.map((t) => t.team_id), ...portals.map((p) => p.team_id)])];
  const id = team ?? (ids.length === 1 ? ids[0] : undefined);
  if (!id) return ids.length ? `You are on ${ids.length} teams; pass "team" with one of: ${ids.join(', ')}.` : 'You are not on any team.';
  const m = teams.find((t) => t.team_id === id);
  if (m) return { kind: 'team', team: id, role: m.role };
  const p = portals.find((x) => x.team_id === id);
  if (p) return { kind: 'client', team: id, clientId: p.client_id };
  return 'You are not on that team.';
}

/** One MCP request. Never throws. `source` is for tests. */
export async function handleMcp(request: Request, env: McpEnv, now = Date.now(), source?: FeedSource): Promise<Response> {
  const url = new URL(request.url);
  const supabaseUrl = (env.SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  const key = (env.SUPABASE_PUBLISHABLE_KEY ?? '').trim();
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (url.pathname.endsWith('/.well-known/oauth-protected-resource') || url.pathname.endsWith('/.well-known/oauth-protected-resource/api/mcp')) {
    if (!supabaseUrl) return json(503, { error: 'The connector is not set up on this server.' });
    return json(200, resourceMetadata(url.origin, supabaseUrl), { 'cache-control': 'public, max-age=3600' });
  }
  if (request.method === 'GET') return json(405, { error: 'This server answers POST requests only; it opens no event stream.' }, { allow: 'POST, OPTIONS' });
  if (request.method === 'DELETE') return json(405, { error: 'There is no session to end.' });
  if (request.method !== 'POST') return json(405, { error: 'Use POST.' });
  if (!source && (!supabaseUrl || !key)) return json(503, err(null, -32000, 'The connector is not set up on this server.'));
  const src = source ?? restFeedSource({ url: supabaseUrl, publishableKey: key });

  const challenge = { 'www-authenticate': `Bearer resource_metadata="${url.origin}/.well-known/oauth-protected-resource"` };
  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  if (!token) return json(401, err(null, -32001, 'Sign in to use the 4PL OS connector.'), challenge);

  let msg: Rpc;
  try {
    msg = (await request.json()) as Rpc;
  } catch {
    return json(400, err(null, -32700, 'The request was not JSON.'));
  }
  if (Array.isArray(msg) || !msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return json(400, err(null, -32600, 'Send one JSON-RPC 2.0 request.'));

  try {
    const userId = await src.user(token);
    if (!userId) return json(401, err(msg.id, -32001, 'Your sign-in has expired. Sign in again.'), { ...challenge, 'www-authenticate': `${challenge['www-authenticate']}, error="invalid_token"` });
    // a notification (no id) gets no answer
    if (msg.id === undefined) return new Response(null, { status: 202, headers: CORS });

    switch (msg.method) {
      case 'initialize': {
        const asked = String(msg.params?.protocolVersion ?? '');
        return json(200, ok(msg.id, { protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0], capabilities: { tools: { listChanged: false } }, serverInfo: SERVER, instructions: INSTRUCTIONS }));
      }
      case 'ping':
        return json(200, ok(msg.id, {}));
      case 'tools/list':
        // every tool takes an optional team, for a person on more than one team
        return json(200, ok(msg.id, { tools: TOOLS.map((t) => ({ ...t, inputSchema: { ...t.inputSchema, properties: { ...t.inputSchema.properties, team: { type: 'string', description: 'The team id, only if you are on more than one team' } } } })) }));
      case 'tools/call': {
        const name = String(msg.params?.name ?? '');
        const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
        if (!TOOLS.some((t) => t.name === name)) return json(200, err(msg.id, -32602, `There is no tool called ${name}.`));
        const caller = await callerOf(src, token, userId, typeof args.team === 'string' ? args.team : undefined);
        if (typeof caller === 'string') return json(200, ok(msg.id, { content: [{ type: 'text', text: caller }], isError: true }));
        let data: Data;
        if (caller.kind === 'team') {
          const [docs, archive] = await Promise.all([src.teamDocs(token, caller.team, 'events'), src.teamDocs(token, caller.team, 'archive')]);
          data = { kind: 'team', docs, archive };
        } else data = { kind: 'client', events: await src.clientEvents(token, caller.team, caller.clientId) };
        try {
          const text = runTool(name, args, caller, data, now);
          return json(200, ok(msg.id, { content: [{ type: 'text', text }], isError: false }));
        } catch (e) {
          if (e instanceof ToolError) return json(200, ok(msg.id, { content: [{ type: 'text', text: e.message }], isError: true }));
          throw e;
        }
      }
      default:
        return json(200, err(msg.id, -32601, `Unknown method ${msg.method}.`));
    }
  } catch (e) {
    const reason = String((e as Error)?.message ?? e).replace(/(sb_[a-z]+_|eyJ)[A-Za-z0-9._-]+/g, '[key]').slice(0, 200);
    return json(500, err(msg.id, -32603, `Something went wrong: ${reason}`));
  }
}
