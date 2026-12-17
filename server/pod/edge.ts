// The "pod" Edge Function (issue #135): Supabase REST and Storage behind server/pod/pod.ts. The photo and the
// signature never pass through the function: it signs an upload URL for each into the private "pod" bucket (an
// upload never overwrites), and records the events only once both objects are there, with their SHA-256.
import { supa, type Env } from '../ai/handler';
import type { RawDoc } from '../../src/kernel/store';
import { restEdiStore, restStore } from '../worker/edge';
import { pod, type PodLink, type PodStore } from './pod';

const q = encodeURIComponent;
const enc = (path: string) => path.split('/').map(encodeURIComponent).join('/');

export function restPodStore(env: Env): PodStore {
  const ok = async (r: Response, what: string) => {
    if (!r.ok) throw new Error(`${what} ${r.status}`);
    return r;
  };
  const edi = restEdiStore(env);
  return {
    async link(h) {
      const r = await ok(await supa(env, `/rest/v1/pod_links?select=*&token_hash=eq.${q(h)}`), 'link');
      return ((await r.json()) as PodLink[])[0] ?? null;
    },
    async claim(h, captureId, now) {
      const filter = `token_hash=eq.${q(h)}&expires_at=gt.${q(now)}&or=(used_at.is.null,capture_id.eq.${q(captureId)})`;
      const r = await ok(await supa(env, `/rest/v1/pod_links?${filter}`, { method: 'PATCH', headers: { prefer: 'return=representation' }, body: JSON.stringify({ used_at: now, capture_id: captureId }) }), 'claim');
      return ((await r.json()) as unknown[]).length === 1;
    },
    async signUpload(path) {
      const r = await ok(await supa(env, `/storage/v1/object/upload/sign/pod/${enc(path)}`, { method: 'POST', body: '{}' }), 'sign upload');
      const { url } = (await r.json()) as { url: string };
      return `${env.SUPABASE_URL}/storage/v1${url}`;
    },
    async sha256(path) {
      const r = await supa(env, `/storage/v1/object/authenticated/pod/${enc(path)}`);
      if (r.status === 400 || r.status === 404) return null;
      await ok(r, 'read file');
      const d = new Uint8Array(await crypto.subtle.digest('SHA-256', await r.arrayBuffer()));
      return [...d].map((x) => x.toString(16).padStart(2, '0')).join('');
    },
    docs: (teamId, collection) => restStore(env).docs(teamId, collection) as Promise<RawDoc[]>,
    insertEvents: (teamId, events) => restStore(env).insertEvents(teamId, events),
    insertStaging: (teamId, item) => edi.insertStaging(teamId, item),
  };
}

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS } });

/** Never throws. */
export async function handlePod(request: Request, rawEnv: Env, now = Date.now(), store?: PodStore): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method !== 'POST') return reply(405, { ok: false, reason: 'Open the delivery link on your phone.' });
  const env = { ...rawEnv, SUPABASE_URL: rawEnv.SUPABASE_URL?.trim().replace(/\/+$/, ''), SUPABASE_SERVICE_ROLE_KEY: rawEnv.SUPABASE_SERVICE_ROLE_KEY?.trim() };
  if (!store && (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY)) return reply(503, { ok: false, reason: 'not configured' });
  try {
    const text = await request.text();
    if (text.length > 4000) return reply(400, { ok: false, reason: 'bad request' });
    const body = JSON.parse(text) as { t?: unknown; op?: unknown };
    const op = body.op === 'view' || body.op === 'upload' || body.op === 'submit' ? body.op : null;
    if (typeof body.t !== 'string' || !op) return reply(400, { ok: false, reason: 'bad request' });
    const r = await pod(store ?? restPodStore(env), body.t, op, body, now);
    return reply(r.ok ? 200 : r.status, r);
  } catch (e) {
    const reason = String((e as Error)?.message ?? e).replace(/(sb_[a-z]+_|eyJ)[A-Za-z0-9._-]+/g, '[key]').slice(0, 200);
    return reply(500, { ok: false, reason: `Something went wrong: ${reason}` });
  }
}
