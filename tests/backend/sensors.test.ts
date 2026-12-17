// Cargo sensors (server/sensors, issue #186) against the local Supabase: an admin makes an ingest key, a
// contributor links a tracker to a live shipment, and readings posted with the key become a live SENSOR_READINGS
// event on it; an excursion against the client's limits then raises an exception. Readings from a device linked
// to nothing go to the intake queue. A viewer can neither make keys nor link devices, a practice shipment cannot
// be linked, only the key's hash is stored, a resend writes nothing new and a revoked key gets 401.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { creationEvent, makePlan } from '../../src/kernel/sim';
import { flatten, project } from '../../src/kernel/projector';
import { applySla } from '../../src/kernel/sla';
import { deriveExceptions } from '../../src/kernel/rules';
import type { KernelEvent } from '../../src/kernel/types';
import { handleSensors } from '../../server/sensors/edge';
import type { Env } from '../../server/ai/handler';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);
const H = 3600_000;
const MIN = 60_000;

describe.skipIf(!(URL && ANON && SERVICE))('cargo sensor readings', () => {
  let admin: SupabaseClient;
  const people: Record<string, SupabaseClient> = {};
  const env: Env = {};
  const now = Date.now();
  let team = '';
  const users: string[] = [];
  const sid = `SSEN${tag}`;
  const practice = `SSENP${tag}`;
  let key = '';
  const post = (body: unknown, k = key) =>
    handleSensors(new Request('http://fn.test/sensors', { method: 'POST', headers: { authorization: `Bearer ${k}` }, body: JSON.stringify(body) }), env, now).then(async (r) => ({ status: r.status, body: await r.json() }));
  const docs = async (collection: string) => (await admin.from('docs').select('id, data').eq('team_id', team).eq('collection', collection)).data as { id: string; data: Record<string, unknown> }[];

  const signIn = async (role: 'admin' | 'contributor' | 'viewer') => {
    const email = `sensor-${role}-${tag}@example.test`;
    const password = `pw-${tag}-${Math.random().toString(36).slice(2)}`;
    const u = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (u.error) throw u.error;
    users.push(u.data.user.id);
    await admin.from('memberships').insert({ team_id: team, user_id: u.data.user.id, role });
    const c = createClient(URL!, ANON!, { auth: { persistSession: false } });
    const s = await c.auth.signInWithPassword({ email, password });
    if (s.error) throw s.error;
    people[role] = c;
  };

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    Object.assign(env, { SUPABASE_URL: URL, SUPABASE_SERVICE_ROLE_KEY: SERVICE });
    const t = await admin.from('teams').insert({ name: `Sensors ${tag}` }).select('id').single();
    if (t.error) throw t.error;
    team = t.data.id;
    const p = makePlan(2, 91, now - 3 * 24 * H);
    const plan = { ...p.plan, clientId: 'AUR', ref: `4PL-SEN-${tag}` };
    const live = { ...creationEvent(sid, plan, now - 3 * 24 * H), ws: 'live' } as KernelEvent;
    const sandbox = creationEvent(practice, { ...plan, ref: `4PL-SENP-${tag}` }, now - 3 * 24 * H);
    // the first step reported a day ago, so readings since then are within the journey
    const leg1 = plan.legs[0];
    const picked = { id: `act-${tag}`, type: 'MILESTONE', classifier: 'ACT', code: leg1.milestones[0].code, legSeq: leg1.seq, at: now - 24 * H, locationId: leg1.milestones[0].locationId, aggregateId: sid, shipmentId: sid, occurredAt: now - 24 * H, recordedAt: now - 24 * H, source: 'manual', actor: 'test', ws: 'live' } as KernelEvent;
    const w = await admin.from('docs').insert({ team_id: team, collection: 'events', id: `batch-${tag}`, data: { kind: 'batch', source: 'manual', label: 'fixture', events: [live, picked, sandbox] } });
    if (w.error) throw w.error;
    for (const r of ['admin', 'contributor', 'viewer'] as const) await signIn(r);
  }, 60_000);

  afterAll(async () => {
    if (!admin) return;
    if (team) await admin.from('teams').delete().eq('id', team);
    for (const u of users) await admin.auth.admin.deleteUser(u);
  });

  test('only an admin makes an ingest key, and only its hash is stored', async () => {
    expect((await people.viewer.rpc('create_sensor_key', { team, name: 'x' })).error).not.toBeNull();
    expect((await people.contributor.rpc('create_sensor_key', { team, name: 'x' })).error).not.toBeNull();
    const k = await people.admin.rpc('create_sensor_key', { team, name: 'Tracker platform' });
    expect(k.error).toBeNull();
    key = k.data as string;
    expect(key).toMatch(/^sk_[A-Za-z0-9_-]{43}$/);
    const rows = await admin.from('sensor_keys').select('*').eq('team_id', team);
    expect(JSON.stringify(rows.data)).not.toContain(key.slice(3));
    const list = await people.admin.rpc('sensor_keys_list', { team });
    expect(Object.keys(list.data![0])).not.toContain('key_hash');
    expect((await people.viewer.from('sensor_keys').select('id')).data).toEqual([]);
  });

  test('a device linked to nothing: its readings wait in the intake queue', async () => {
    const r = await post({ deviceId: `TRK-${tag}`, readings: [{ at: new Date(now - H).toISOString(), tempC: 5 }] });
    expect(r.status).toBe(202);
    expect(r.body.linked).toBe(false);
    const st = await docs('staging');
    expect(st.some((d) => d.id === r.body.staged && (d.data as { source?: string }).source === 'sensor')).toBe(true);
    expect(flatten(await docs('events')).some((e) => e.type === 'SENSOR_READINGS')).toBe(false);
  });

  test('a contributor links a device to a live shipment, never a practice one; a viewer cannot', async () => {
    expect((await people.viewer.rpc('link_sensor', { team, device: `TRK-${tag}`, shipment: sid })).error).not.toBeNull();
    expect((await people.contributor.rpc('link_sensor', { team, device: `TRK-${tag}`, shipment: practice })).error).not.toBeNull();
    expect((await people.contributor.rpc('link_sensor', { team, device: `TRK-${tag}`, shipment: sid })).error).toBeNull();
    const seen = await people.viewer.from('sensor_devices').select('device_id, shipment_id').eq('team_id', team);
    expect(seen.data).toEqual([{ device_id: `TRK-${tag}`, shipment_id: sid }]);
  });

  test('readings become one live event on the shipment, a resend adds nothing, and an excursion raises an exception', async () => {
    const t0 = now - 2 * H;
    const readings = Array.from({ length: 12 }, (_, i) => ({ at: new Date(t0 + i * 5 * MIN).toISOString(), tempC: i >= 3 && i < 9 ? 11.2 : 5, shockG: 0.2 }));
    const body = { deviceId: `TRK-${tag}`, provider: 'test', readings };
    const r = await post(body);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ ok: true, linked: true, shipmentId: sid, events: 1, readings: 12 });
    expect((await post(body)).status).toBe(200);
    const events = flatten(await docs('events'));
    const got = events.filter((e) => e.type === 'SENSOR_READINGS');
    expect(got.length).toBe(1);
    expect(got[0]).toMatchObject({ shipmentId: sid, ws: 'live', source: 'sensor', actor: `sensor:TRK-${tag}` });
    // the client's limits, as a person would set them in the app
    const lim = { id: `lim-${tag}`, type: 'SENSOR_LIMITS_SET', aggregateId: '_sensor', shipmentId: '_sensor', occurredAt: now - 4 * 24 * H, recordedAt: now - 4 * 24 * H, source: 'manual', actor: 'test', ws: 'live', scope: 'client', key: 'AUR', limits: { tempMinC: 2, tempMaxC: 8 } } as KernelEvent;
    const all = [...events, lim].sort((a, b) => a.recordedAt - b.recordedAt);
    applySla(all);
    try {
      const exc = deriveExceptions(project(all, now), all, now);
      const x = exc.find((e) => e.shipmentId === sid && e.rule === 'SENSOR_TEMP');
      expect(x?.detail).toMatch(/reached 11.2 °C/);
    } finally {
      applySla([]);
    }
    // never in the client-safe copy
    const copy = await admin.from('client_events').select('type').eq('team_id', team);
    expect((copy.data ?? []).some((e) => e.type === 'SENSOR_READINGS')).toBe(false);
  });

  test('a bad key or a revoked one gets 401; a bad upload gets 400', async () => {
    expect((await post({ deviceId: 'x', readings: [] }, `sk_${'z'.repeat(43)}`)).status).toBe(401);
    expect((await post({ deviceId: `TRK-${tag}`, readings: [] })).status).toBe(400);
    const id = (await people.admin.rpc('sensor_keys_list', { team })).data![0].id;
    expect((await people.viewer.rpc('revoke_sensor_key', { key_id: id })).error).not.toBeNull();
    expect((await people.admin.rpc('revoke_sensor_key', { key_id: id })).error).toBeNull();
    expect((await post({ deviceId: `TRK-${tag}`, readings: [{ at: new Date(now).toISOString(), tempC: 5 }] })).status).toBe(401);
  });
});
