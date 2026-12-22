// The scheduled purge of personal data (#392) against the local Supabase: with a short period set by the team, one
// worker run removes an old driver's phone and an old delivery photo, signature, name and location (the files from
// the private bucket), leaves recent ones and everything else, renews the seal first, and the audit export still
// verifies with tools/verify-log.mjs. A member who is not an admin cannot change the periods.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { chainOf, isPurged, logExport, verify, type Seal } from '../../src/kernel/chain';
import { flatten } from '../../src/kernel/projector';
import type { KernelEvent } from '../../src/kernel/types';
import { runAll } from '../../server/worker/run';
import { restPurgeStore, restStore } from '../../server/worker/edge';
import type { Env } from '../../server/ai/handler';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);
const D = 864e5;
const JPEG = Uint8Array.from(atob('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q=='), (c) => c.charCodeAt(0));

describe.skipIf(!(URL && ANON && SERVICE))('scheduled purge of personal data', () => {
  let admin: SupabaseClient;
  let team = '';
  const users: string[] = [];
  const env: Env = {};
  const now = Date.now();
  const old = now - 40 * D;
  const recent = now - 2 * D;
  const sid = `SPRV${tag}`;
  const ev = (id: string, type: string, at: number, extra: object, ship = sid) => ({ id: `${id}-${tag}`, aggregateId: ship, shipmentId: ship, type, occurredAt: at, recordedAt: at, source: 'link', actor: 'carrier:P1', ws: 'live', ...extra }) as unknown as KernelEvent;
  let files: { photo: string; signature: string };
  const docs = async () => {
    const { data } = await admin.from('docs').select('id, data').eq('team_id', team).eq('collection', 'events');
    return flatten(data as { id: string; data: Record<string, unknown> }[]);
  };

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    Object.assign(env, { SUPABASE_URL: URL, SUPABASE_SERVICE_ROLE_KEY: SERVICE, SUPABASE_PUBLISHABLE_KEY: ANON });
    const t = await admin.from('teams').insert({ name: `Privacy ${tag}` }).select('id').single();
    if (t.error) throw t.error;
    team = t.data.id;
    files = { photo: `${team}/${sid}/1/c1-photo.jpg`, signature: `${team}/${sid}/1/c1-signature.png` };
    for (const p of Object.values(files)) {
      const up = await admin.storage.from('pod').upload(p, JPEG, { contentType: p.endsWith('.png') ? 'image/png' : 'image/jpeg' });
      if (up.error) throw up.error;
    }
    const history = [
      ev('tender-old', 'TENDER_RESPONSE', old, { nonce: `n1${tag}`, tenderId: 't1', loadId: sid, response: 'accepted', via: 'link', vehicle: 'MH12AB1234', driverPhone: '+91 98200 12345' }),
      ev('pod-old', 'POD_CAPTURED', old + 1000, { nonce: `n2${tag}`, legSeq: 1, captureId: 'c1', signedBy: 'R. Mehta', capturedAt: old, receivedAt: old, photo: { path: files.photo, sha256: 'a'.repeat(64) }, signature: { path: files.signature, sha256: 'b'.repeat(64) }, geo: { lat: 19.07, lon: 72.87, accuracyM: 10 }, milestone: 'recorded' }),
      ev('ms-old', 'MILESTONE', old + 2000, { classifier: 'ACT', code: 'DELIVERED', legSeq: 1, at: old, locationId: 'INBOM' }),
      ev('tender-new', 'TENDER_RESPONSE', recent, { nonce: `n3${tag}`, tenderId: 't2', loadId: sid, response: 'accepted', via: 'link', vehicle: 'MH12CD5678', driverPhone: '+91 98200 67890' }),
    ];
    // sealed as before this change (chain version 1)
    const links = await chainOf(history, 'genesis', 1);
    const seal: Seal = { shipmentId: sid, at: recent + 1000, count: links.length, head: links[links.length - 1].hash, links: links.map((l) => l.hash.slice(0, 16)), ids: links.map((l) => l.id), prevSeal: null };
    const sealEv = ev('seal', 'CHAIN_SEALED', recent + 1000, { seal, source: 'system', actor: 'u' });
    // the team's periods: 30 days for phones, photos, signatures and locations
    const periods = ev('periods', 'RETENTION_SET', now - 60 * D, { days: { driverPhone: 30, photo: 30, signature: 30, location: 30, sensorReadings: 365 }, source: 'manual', actor: 'admin' }, '_retention');
    const w = await admin.from('docs').insert([...history, sealEv, periods].map((e) => ({ team_id: team, collection: 'events', id: `live_${e.id}`, data: { kind: 'event', event: e } })));
    if (w.error) throw w.error;
  }, 60_000);

  afterAll(async () => {
    if (!admin) return;
    await admin.storage.from('pod').remove(Object.values(files ?? {}));
    if (team) await admin.from('teams').delete().eq('id', team);
    for (const u of users) await admin.auth.admin.deleteUser(u);
  });

  test('one worker run purges what is past the period, keeps the rest, and the audit export still verifies', async () => {
    const store = restStore(env);
    const mine = { ...store, teams: async () => [team] };
    const [row] = await runAll(mine, () => null, { now, maxPlans: 0, purge: restPurgeStore(env) });
    expect(row.status).toBe('ok');
    expect(row.detail).toMatch(/Purged personal data from 2 events and 2 files/);

    const after = await docs();
    const get = (id: string) => after.find((e) => e.id === `${id}-${tag}`) as unknown as Record<string, unknown>;
    expect(isPurged(get('tender-old').driverPhone)).toBe(true);
    for (const f of ['signedBy', 'signature', 'photo', 'geo']) expect(isPurged(get('pod-old')[f])).toBe(true);
    expect(get('tender-old').vehicle).toBe('MH12AB1234');
    expect(get('tender-new').driverPhone).toBe('+91 98200 67890');
    expect(JSON.stringify(after)).not.toMatch(/98200 12345|R\. Mehta|19\.07/);

    const { data: left } = await admin.storage.from('pod').list(`${team}/${sid}/1`);
    expect((left ?? []).length).toBe(0);

    const record = after.find((e) => e.type === 'PERSONAL_DATA_PURGED') as unknown as Record<string, unknown>;
    expect(record).toMatchObject({ events: 2, files: 2, ws: 'live' });
    expect(JSON.stringify(record)).not.toMatch(/98200|Mehta|c1-photo/);

    const ship = after.filter((e) => e.shipmentId === sid);
    expect((await verify(sid, ship)).status).toBe('intact');
    const exp = await logExport('Live workspace', [{ id: sid, ref: 'R1', events: ship }], now);
    const dir = mkdtempSync(join(tmpdir(), 'purge-'));
    writeFileSync(join(dir, 'export.json'), JSON.stringify(exp));
    expect(execFileSync(process.execPath, ['tools/verify-log.mjs', join(dir, 'export.json')], { encoding: 'utf8' })).toMatch(/PASSED/);

    // a second run has nothing to do
    const [again] = await runAll(mine, () => null, { now: now + 15 * 60_000, maxPlans: 0, purge: restPurgeStore(env) });
    expect(again.detail ?? '').not.toMatch(/Purged/);
  }, 60_000);

  test('a member who is not an admin cannot change the periods', async () => {
    const email = `prv-${tag}@example.test`;
    const password = `pw-${tag}-${Math.random().toString(36).slice(2)}`;
    const u = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (u.error) throw u.error;
    users.push(u.data.user.id);
    await admin.from('memberships').insert({ team_id: team, user_id: u.data.user.id, role: 'contributor' });
    const c = createClient(URL!, ANON!, { auth: { persistSession: false } });
    expect((await c.auth.signInWithPassword({ email, password })).error).toBeNull();
    const e = ev('periods-x', 'RETENTION_SET', now, { days: { driverPhone: 3650 }, source: 'manual', actor: u.data.user.id }, '_retention');
    const w = await c.from('docs').insert({ team_id: team, collection: 'events', id: `live_${e.id}`, data: { kind: 'event', event: e } });
    expect(w.error).not.toBeNull();
  });
});
