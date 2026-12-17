// The "sensors" Edge Function (issue #186): Supabase REST behind server/sensors/sensors.ts. It holds the
// service-role key, as pod and the worker do, and checks the team's ingest key itself (its JWT check is off).
import { supa, type Env } from '../ai/handler';
import { restEdiStore, restStore } from '../worker/edge';
import { ingest, type SensorStore } from './sensors';

const q = encodeURIComponent;

export function restSensorStore(env: Env): SensorStore {
  const ok = async (r: Response, what: string) => {
    if (!r.ok) throw new Error(`${what} ${r.status}`);
    return r;
  };
  return {
    async keyTeam(h, now) {
      const r = await ok(await supa(env, `/rest/v1/sensor_keys?select=id,team_id,last_used_at&key_hash=eq.${q(h)}&revoked_at=is.null`), 'key');
      const k = ((await r.json()) as { id: string; team_id: string; last_used_at: string | null }[])[0];
      if (!k) return null;
      if (!k.last_used_at || Date.parse(k.last_used_at) < now - 60_000)
        await ok(await supa(env, `/rest/v1/sensor_keys?id=eq.${q(k.id)}`, { method: 'PATCH', headers: { prefer: 'return=minimal' }, body: JSON.stringify({ last_used_at: new Date(now).toISOString() }) }), 'key use');
      return k.team_id;
    },
    async device(teamId, deviceId) {
      const r = await ok(await supa(env, `/rest/v1/sensor_devices?select=shipment_id&team_id=eq.${q(teamId)}&device_id=eq.${q(deviceId)}`), 'device');
      return ((await r.json()) as { shipment_id: string }[])[0]?.shipment_id ?? null;
    },
    insertEvents: (teamId, events) => restStore(env).insertEvents(teamId, events),
    insertStaging: (teamId, item) => restEdiStore(env).insertStaging(teamId, item),
  };
}

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const MAX_BODY = 1_000_000;

/** Never throws. */
export async function handleSensors(request: Request, rawEnv: Env, now = Date.now(), store?: SensorStore): Promise<Response> {
  if (request.method !== 'POST') return reply(405, { ok: false, reason: 'Post readings as JSON.' });
  const env = { ...rawEnv, SUPABASE_URL: rawEnv.SUPABASE_URL?.trim().replace(/\/+$/, ''), SUPABASE_SERVICE_ROLE_KEY: rawEnv.SUPABASE_SERVICE_ROLE_KEY?.trim() };
  if (!store && (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY)) return reply(503, { ok: false, reason: 'not configured' });
  try {
    const key = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
    const text = await request.text();
    if (text.length > MAX_BODY) return reply(413, { ok: false, reason: 'Send at most 1 MB at a time.' });
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return reply(400, { ok: false, reason: 'send a JSON object' });
    }
    const r = await ingest(store ?? restSensorStore(env), key, body, now);
    return reply(r.ok ? (r.linked ? 200 : 202) : r.status, r);
  } catch (e) {
    const reason = String((e as Error)?.message ?? e).replace(/(sb_[a-z]+_|eyJ|sk_)[A-Za-z0-9._-]+/g, '[key]').slice(0, 200);
    return reply(500, { ok: false, reason: `Something went wrong: ${reason}` });
  }
}
