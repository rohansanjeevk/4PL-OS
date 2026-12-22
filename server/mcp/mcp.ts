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
import { eventDocId } from '../../src/kernel/work';
import type { KernelEvent } from '../../src/kernel/types';
import { runTool, ToolError, TOOLS, type Caller, type Data } from './tools';
import { act, ACTIONS, agentCall, isAction, proposePlan, Refused, type Acted } from './actions';

/** The reads of the feed plus what the acting tools need, all with the caller's own token. */
export interface McpSource extends FeedSource {
  /** user ids of the team's members (row-level security shows a member their own team) */
  teamMembers(token: string, teamId: string): Promise<string[]>;
  /** writes live events as the caller; row-level security refuses anyone who may not write */
  insertEvents(token: string, teamId: string, events: KernelEvent[]): Promise<void>;
}

export function restMcpSource(sb: { url: string; publishableKey: string }): McpSource {
  const h = (token: string) => ({ apikey: sb.publishableKey, authorization: `Bearer ${token}`, 'content-type': 'application/json' });
  return {
    ...restFeedSource(sb),
    async teamMembers(token, teamId) {
      const r = await fetch(`${sb.url}/rest/v1/memberships?select=user_id&team_id=eq.${encodeURIComponent(teamId)}`, { headers: h(token) });
      if (!r.ok) throw new Error(`memberships ${r.status}`);
      return ((await r.json()) as { user_id: string }[]).map((x) => x.user_id);
    },
    async insertEvents(token, teamId, events) {
      if (!events.length) return;
      const rows = events.map((e) => ({ team_id: teamId, collection: 'events', id: eventDocId(e), data: { kind: 'event', event: e } }));
      const r = await fetch(`${sb.url}/rest/v1/docs?on_conflict=team_id,collection,id`, { method: 'POST', headers: { ...h(token), prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify(rows) });
      if (!r.ok) throw new Refused(r.status === 401 || r.status === 403 ? 'The database refused the change: you may not write in this team.' : `The change was not saved (${r.status}).`);
    },
  };
}

// One at a time per server: a team's settings are module state, and the ops room holds them across its awaits.
let chain: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T> | T): Promise<T> {
  const r = chain.then(fn, fn);
  chain = r.catch(() => undefined);
  return r;
}

export interface McpEnv {
  SUPABASE_URL?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
}

export const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const SERVER = { name: '4pl-os', title: '4PL OS', version: '1.0.0' };
const INSTRUCTIONS =
  'Access to the 4PL OS live workspace as the signed-in person: read tools for everyone, and for contributors and admins a few actions (acknowledge, assign or comment on an exception; propose an ops plan) that follow the same approvals as in the app. Answers never include prices, costs or margin. Expected delivery times are forecasts. A client user sees only their own shipments.';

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
export async function handleMcp(request: Request, env: McpEnv, now = Date.now(), source?: McpSource): Promise<Response> {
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
  const src = source ?? restMcpSource({ url: supabaseUrl, publishableKey: key });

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
        return json(200, ok(msg.id, { tools: [...TOOLS, ...ACTIONS].map((t) => ({ ...t, inputSchema: { ...t.inputSchema, properties: { ...t.inputSchema.properties, team: { type: 'string', description: 'The team id, only if you are on more than one team' } } } })) }));
      case 'tools/call': {
        const name = String(msg.params?.name ?? '');
        const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
        if (!TOOLS.some((t) => t.name === name) && !isAction(name)) return json(200, err(msg.id, -32602, `There is no tool called ${name}.`));
        const caller = await callerOf(src, token, userId, typeof args.team === 'string' ? args.team : undefined);
        if (typeof caller === 'string') return json(200, ok(msg.id, { content: [{ type: 'text', text: caller }], isError: true }));
        if (isAction(name)) return json(200, ok(msg.id, await acting(src, token, userId, caller, name, args, now, url.origin)));
        let data: Data;
        if (caller.kind === 'team') {
          const [docs, archive] = await Promise.all([src.teamDocs(token, caller.team, 'events'), src.teamDocs(token, caller.team, 'archive')]);
          data = { kind: 'team', docs, archive };
        } else data = { kind: 'client', events: await src.clientEvents(token, caller.team, caller.clientId) };
        try {
          const text = await serial(() => runTool(name, args, caller, data, now));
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

/** One acting call: refused for a viewer or a client user before anything is read; otherwise worked out under the
 *  lock, written with the caller's token, and logged as AGENT_CALL. */
async function acting(src: McpSource, token: string, user: string, caller: Caller, name: string, args: Record<string, unknown>, now: number, origin: string) {
  const say = (text: string, isError: boolean) => ({ content: [{ type: 'text', text }], isError });
  if (caller.kind !== 'team') return say('A client user cannot act in the team’s workspace.', true);
  if (caller.role === 'viewer') return say('Viewers can read but not change anything. Ask an admin to make you a contributor.', true);
  const [docs, archive, members] = await Promise.all([src.teamDocs(token, caller.team, 'events'), src.teamDocs(token, caller.team, 'archive'), src.teamMembers(token, caller.team)]);
  let done: Acted;
  try {
    done = await serial(() => (name === 'propose_ops_plan' ? proposePlan(caller, user, docs, archive, String(args.shipment ?? '').slice(0, 80), now, origin) : act(name, args, caller, user, members, docs, archive, now)));
    await src.insertEvents(token, caller.team, done.events);
  } catch (e) {
    if (!(e instanceof Refused)) throw e;
    await src.insertEvents(token, caller.team, [agentCall(user, name, args, false, e.message, now)]).catch(() => {});
    return say(e.message, true);
  }
  await src.insertEvents(token, caller.team, [agentCall(user, name, args, true, done.text, now)]);
  return say(`${done.text}\n(Live workspace; recorded as done through the assistant.)`, false);
}
