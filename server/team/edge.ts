// The "team" Edge Function (issue #377): an admin invites someone by email. The page sends the admin's own sign-in;
// this function calls `invite_person` as that admin, so the database decides who may invite (admins of that team
// only) and records the invitation and its event. Only when the person has no account yet does it use the
// service-role key, held in Supabase and never in the page, to ask Supabase Auth to send its own invitation email;
// the account it makes joins the team with the role given (trigger claim_team_invites).
import type { Env } from '../ai/handler';

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info', 'access-control-max-age': '86400' };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A redirect for the invitation link: an https address (or localhost for development); Supabase Auth also checks it against its allowed list. */
export function safeRedirect(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > 500) return null;
  try {
    const u = new URL(v);
    if (u.protocol === 'https:' || (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1'))) return u.origin + u.pathname;
  } catch {
    /* not a URL */
  }
  return null;
}

/** Never throws. `fetcher` is replaced in tests. */
export async function handleTeam(request: Request, rawEnv: Env, fetcher: typeof fetch = fetch): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method !== 'POST') return reply(405, { ok: false, reason: 'Use the Team panel in the app.' });
  const url = rawEnv.SUPABASE_URL?.trim().replace(/\/+$/, '');
  const key = rawEnv.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) return reply(503, { ok: false, reason: 'The team function is not configured.' });
  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  if (!token || token === key) return reply(401, { ok: false, reason: 'Sign in first.' });
  try {
    const text = await request.text();
    if (text.length > 2000) return reply(400, { ok: false, reason: 'bad request' });
    const b = JSON.parse(text) as { team?: unknown; email?: unknown; role?: unknown; clientId?: unknown; redirectTo?: unknown };
    if (typeof b.team !== 'string' || !UUID.test(b.team) || typeof b.email !== 'string') return reply(400, { ok: false, reason: 'bad request' });
    // as the admin: the database checks the role and the input, and records the invitation
    const rpc = await fetcher(`${url}/rest/v1/rpc/invite_person`, {
      method: 'POST',
      headers: { apikey: key, authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ team: b.team, email: b.email, role: typeof b.role === 'string' ? b.role : null, client: typeof b.clientId === 'string' ? b.clientId : null }),
    });
    if (!rpc.ok) {
      const err = (await rpc.json().catch(() => ({}))) as { message?: string };
      const status = rpc.status === 401 || rpc.status === 403 ? 403 : 400;
      return reply(status, { ok: false, reason: err.message ?? `The invitation was refused (${rpc.status}).` });
    }
    const result = (await rpc.json()) as string;
    if (result === 'added') return reply(200, { ok: true, result });
    if (result !== 'invited') return reply(500, { ok: false, reason: 'Something went wrong: no answer from the database.' });
    // no account yet: Supabase Auth makes it and sends its own invitation email
    const redirect = safeRedirect(b.redirectTo);
    const inv = await fetcher(`${url}/auth/v1/invite${redirect ? `?redirect_to=${encodeURIComponent(redirect)}` : ''}`, {
      method: 'POST',
      headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ email: b.email.trim().toLowerCase() }),
    });
    if (!inv.ok) {
      const err = (await inv.json().catch(() => ({}))) as { msg?: string; message?: string; error_description?: string };
      const why = err.msg ?? err.message ?? err.error_description ?? `status ${inv.status}`;
      return reply(502, { ok: false, reason: `The invitation is recorded, but the email could not be sent: ${why}. Try again later.` });
    }
    return reply(200, { ok: true, result });
  } catch (e) {
    const reason = String((e as Error)?.message ?? e).replace(/(sb_[a-z]+_|eyJ)[A-Za-z0-9._-]+/g, '[key]').slice(0, 200);
    return reply(500, { ok: false, reason: `Something went wrong: ${reason}` });
  }
}
