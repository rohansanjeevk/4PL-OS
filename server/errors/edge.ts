// The "errors" Edge Function (issue #488): POST a caught page error (no sign-in: errors happen before sign-in too);
// GET answers counts for the Monitor workflow. Reads and writes page_errors with the service role.
import { supa, type Env } from '../ai/handler';
import { counts, report, type ErrorStore } from './errors';

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info', 'access-control-max-age': '86400' };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS } });

export function restErrorStore(env: Env): ErrorStore {
  const ok = async (r: Response, what: string) => {
    if (!r.ok) throw new Error(`${what} ${r.status}`);
    return r;
  };
  return {
    async insert(row) {
      await ok(await supa(env, '/rest/v1/page_errors', { method: 'POST', headers: { prefer: 'return=minimal' }, body: JSON.stringify(row) }), 'insert');
    },
    async count(since, sender) {
      const r = await ok(await supa(env, `/rest/v1/page_errors?select=id&at=gte.${encodeURIComponent(since)}${sender ? `&sender=eq.${sender}` : ''}`, { method: 'HEAD', headers: { prefer: 'count=exact', range: '0-0' } }), 'count');
      return Number((r.headers.get('content-range') ?? '').split('/')[1] ?? 0) || 0;
    },
    async tidy(now) {
      const hour = new Date(now - 3_600_000).toISOString();
      await supa(env, `/rest/v1/page_errors?at=lt.${encodeURIComponent(hour)}&sender=not.is.null`, { method: 'PATCH', headers: { prefer: 'return=minimal' }, body: JSON.stringify({ sender: null }) });
      await supa(env, `/rest/v1/page_errors?at=lt.${encodeURIComponent(new Date(now - 90 * 86_400_000).toISOString())}`, { method: 'DELETE', headers: { prefer: 'return=minimal' } });
    },
  };
}

/** Never throws. */
export async function handleErrors(request: Request, env: Env, now = Date.now(), store?: ErrorStore): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (!store && !(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY)) return reply(503, { error: 'not set up' });
  const s = store ?? restErrorStore(env);
  try {
    if (request.method === 'GET') return reply(200, await counts(s, now));
    if (request.method !== 'POST') return reply(405, { error: 'Use GET or POST.' });
    const text = await request.text();
    if (text.length > 4000) return reply(413, { error: 'too large' });
    let body: unknown = null;
    try {
      body = JSON.parse(text);
    } catch {
      return reply(400, { error: 'not JSON' });
    }
    const addr = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? request.headers.get('cf-connecting-ip') ?? '';
    const r = await report(s, body, addr, now);
    return reply(r.status, { kept: r.kept });
  } catch {
    return reply(500, { error: 'not recorded' });
  }
}
