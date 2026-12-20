// The "custody" Edge Function (issue #427): a client portal user downloads the item custody record for one of their
// own shipment's order lines. The page sends the user's own sign-in; the function checks it, then reads with the
// service-role key (held in Supabase, never in the page) only to build the client-safe record (server/custody).
//   POST /functions/v1/custody  { team, shipment }        → the order lines that have a record
//   POST /functions/v1/custody  { team, shipment, line }  → { record, digest }
import { supa, type Env } from '../ai/handler';
import { restStore } from '../worker/edge';
import { custodyFor, type CustodyStore } from './custody';

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info', 'access-control-max-age': '86400' };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS } });
const q = encodeURIComponent;

export function restCustodyStore(env: Env): CustodyStore {
  const rows = async (path: string) => {
    const r = await supa(env, path);
    if (!r.ok) throw new Error(`read ${r.status}`);
    return (await r.json()) as Record<string, string>[];
  };
  const docs = restStore(env);
  return {
    async user(token) {
      const r = await supa(env, '/auth/v1/user', { asUser: token });
      if (!r.ok) return null;
      const u = (await r.json()) as { id?: string };
      return typeof u.id === 'string' ? u.id : null;
    },
    async clientOf(team, user) {
      return (await rows(`/rest/v1/client_members?select=client_id&team_id=eq.${q(team)}&user_id=eq.${q(user)}`))[0]?.client_id ?? null;
    },
    async shipmentClient(team, shipment) {
      return (await rows(`/rest/v1/shipment_clients?select=client_id&team_id=eq.${q(team)}&shipment_id=eq.${q(shipment)}`))[0]?.client_id ?? null;
    },
    docs: (team, collection) => docs.docs(team, collection),
  };
}

/** Never throws. */
export async function handleCustody(request: Request, rawEnv: Env, now = Date.now(), store?: CustodyStore): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method !== 'POST') return reply(405, { error: 'Use POST.' });
  const env = { ...rawEnv, SUPABASE_PUBLISHABLE_KEY: rawEnv.SUPABASE_PUBLISHABLE_KEY ?? (rawEnv as { SUPABASE_ANON_KEY?: string }).SUPABASE_ANON_KEY };
  if (!store && !(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY && env.SUPABASE_PUBLISHABLE_KEY)) return reply(503, { error: 'The custody download is not set up on this server.' });
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const token = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
    const r = await custodyFor(store ?? restCustodyStore(env), token, body, now);
    return reply(r.status, r.body);
  } catch {
    return reply(500, { error: 'The record could not be built just now. Try again in a minute.' });
  }
}
