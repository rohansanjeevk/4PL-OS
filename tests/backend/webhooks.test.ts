// Client webhooks (issue #383) against the local Supabase, with 20261219040000_webhooks.sql applied. An admin adds a
// webhook and sees its secret once; nobody reads it back; a step for KES is queued for KES's webhook only; the worker
// sends it signed to a test receiver (a stand-in poster, so the address rule stays as strict as in production), a
// failing address is retried then paused with an event in the log, and the admin reads every attempt.
import { createHmac } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { restStore, type WorkerEnv } from '../../server/worker/edge';
import { runTeam, type WorkerStore } from '../../server/worker/run';
import { restHookStore } from '../../server/hooks/edge';
import { MAX_ATTEMPTS, PAUSE_AFTER, type HookPoster } from '../../server/hooks/hooks';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);
const D = 864e5;
const host = (u: string) => new globalThis.URL(u).host;
const H = 36e5;

describe.skipIf(!(URL && ANON && SERVICE))('client webhooks', () => {
  let admin: SupabaseClient;
  let ada: SupabaseClient; // admin
  let carl: SupabaseClient; // contributor
  let team = '';
  const users: string[] = [];
  const now = Date.now();
  const env: WorkerEnv = { SUPABASE_URL: URL, SUPABASE_SERVICE_ROLE_KEY: SERVICE };
  const only = (t: string): WorkerStore => ({ ...restStore(env), teams: async () => [t] });
  const hooks = { store: restHookStore(env), post: (async () => 200) as HookPoster };
  const got: { url: string; body: string; headers: Record<string, string> }[] = [];
  const receiver: HookPoster = async (url, body, headers) => {
    got.push({ url, body, headers });
    return host(url) === 'fail.example.com' ? 500 : 204;
  };
  const secrets: Record<string, string> = {};
  const ids: Record<string, string> = {};

  const created = (sid: string, clientId: string) => ({
    id: `evt_c_${sid}`, aggregateId: sid, shipmentId: sid, type: 'SHIPMENT_CREATED', occurredAt: now - 5 * D, recordedAt: now - 5 * D, source: 'manual', actor: 'u', ws: 'live',
    plan: { ref: `REF-${sid}`, clientId, origin: 'INMAA', destination: 'DEHAM', incoterm: 'FOB', weightKg: 1200, pieces: 10, refs: { Container: 'MSCU1234567' }, legs: [{ seq: 1, mode: 'ocean', partyId: 'MAEU', from: 'INMAA', to: 'DEHAM', milestones: [{ code: 'DEPARTED', plannedAt: now - 3 * D, locationId: 'INMAA' }, { code: 'DELIVERED', plannedAt: now + 10 * D, locationId: 'DEHAM' }], details: {} }] },
  });
  const step = (sid: string, n: number, classifier: 'ACT' | 'EST', ws: 'live' | null = 'live') => ({
    id: `evt_m_${sid}_${n}`, aggregateId: sid, shipmentId: sid, type: 'MILESTONE', classifier, code: 'DEPARTED', legSeq: 1, at: now - 3 * D + n, locationId: 'INMAA', note: 'internal note', occurredAt: now - 3 * D, recordedAt: now - 3 * D + n, source: 'manual', actor: 'u', ...(ws ? { ws } : {}),
  });
  const store = async (event: Record<string, unknown>) => {
    const w = await admin.from('docs').insert({ team_id: team, collection: 'events', id: `${event.ws === 'live' ? 'live_' : ''}${event.id as string}`, data: { kind: 'event', event }, written_by: users[0] });
    if (w.error) throw w.error;
  };
  const person = async (who: string, role: 'admin' | 'contributor') => {
    const email = `wh-${who}-${tag}@example.test`;
    const password = `pw-${tag}-${Math.random().toString(36).slice(2)}`;
    const u = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (u.error) throw u.error;
    users.push(u.data.user.id);
    await admin.from('memberships').insert({ team_id: team, user_id: u.data.user.id, role });
    const c = createClient(URL!, ANON!, { auth: { persistSession: false } });
    const s = await c.auth.signInWithPassword({ email, password });
    if (s.error) throw s.error;
    return c;
  };

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    const t = await admin.from('teams').insert({ name: `Webhooks ${tag}` }).select('id').single();
    if (t.error) throw t.error;
    team = t.data.id;
    ada = await person('ada', 'admin');
    carl = await person('carl', 'contributor');
  }, 60_000);

  afterAll(async () => {
    if (!admin) return;
    if (team) await admin.from('teams').delete().eq('id', team);
    for (const u of users) await admin.auth.admin.deleteUser(u);
  });

  test('an admin adds webhooks and sees each secret once; a contributor cannot; nobody reads a secret back', async () => {
    for (const [name, client, url] of [['kes', 'KES', 'https://kes.example.com/hooks/4pl'], ['tex', 'TEX', 'https://tex.example.com/hooks'], ['fail', 'KES', 'https://fail.example.com/x']] as const) {
      const r = await ada.rpc('create_webhook', { team, client, url, kinds: ['milestone', 'pod'] });
      expect(r.error).toBeNull();
      ids[name] = r.data.id;
      secrets[name] = r.data.secret;
      expect(secrets[name]).toMatch(/^whsec_[A-Za-z0-9_-]{40,}$/);
    }
    expect((await carl.rpc('create_webhook', { team, client: 'KES', url: 'https://x.example.com/y', kinds: ['milestone'] })).error).not.toBeNull();
    for (const bad of ['http://kes.example.com/x', 'https://localhost/x', 'https://10.0.0.5/x', 'https://abc.supabase.co/x'])
      expect((await ada.rpc('create_webhook', { team, client: 'KES', url: bad, kinds: ['milestone'] })).error?.message).toContain('https address');
    expect((await ada.from('webhook_secrets').select('*')).data ?? []).toEqual([]);
    expect(((await ada.from('webhooks').select('id').eq('team_id', team)).data ?? []).length).toBe(3);
    expect((await carl.from('webhooks').select('id').eq('team_id', team)).data ?? []).toEqual([]);
  });

  test('a step for KES is queued for KES\'s webhooks only; estimates and sandbox events are not', async () => {
    await store(created('S1', 'KES'));
    await store(created('S2', 'TEX'));
    await store(step('S1', 1, 'ACT'));
    await store(step('S1', 2, 'EST'));
    await store(step('S1', 3, 'ACT', null));
    await store(step('S1', 4, 'ACT'));
    const q = (await admin.from('webhook_deliveries').select('webhook_id, kind, payload').eq('team_id', team)).data ?? [];
    expect(q.filter((x) => x.webhook_id === ids.kes).length).toBe(2);
    expect(q.filter((x) => x.webhook_id === ids.fail).length).toBe(2);
    expect(q.filter((x) => x.webhook_id === ids.tex).length).toBe(0);
    const text = JSON.stringify(q);
    expect(text).not.toContain('internal note');
    expect(text).not.toContain('MAEU');
    expect(q[0].payload).toMatchObject({ type: 'milestone', shipment: { id: 'S1', ref: 'REF-S1', refs: { Container: 'MSCU1234567' } }, event: { code: 'DEPARTED', legSeq: 1 } });
  });

  test('the worker sends signed steps to KES, none to TEX, and logs each attempt', async () => {
    const row = await runTeam(only(team), team, null, { now, hooks: { store: hooks.store, post: receiver } });
    expect(row.status).toBe('ok');
    expect(row.detail).toBeUndefined();
    const kes = got.filter((g) => host(g.url) === 'kes.example.com');
    expect(kes.length).toBe(2);
    expect(got.some((g) => host(g.url) === 'tex.example.com')).toBe(false);
    for (const g of kes) {
      const [t, v1] = g.headers['x-4pl-signature'].split(',').map((x) => x.split('=')[1]);
      expect(v1).toBe(createHmac('sha256', secrets.kes).update(`${t}.${g.body}`).digest('hex'));
      expect(JSON.parse(g.body).id).toBe(g.headers['x-4pl-delivery']);
    }
    expect(row.webhook_sent).toBe(2);
    expect(row.webhook_failed).toBe(2);
    const sent = (await admin.from('webhook_deliveries').select('status').eq('webhook_id', ids.kes)).data ?? [];
    expect(sent.every((d) => d.status === 'sent')).toBe(true);
    // a second run sends nothing new to KES
    got.length = 0;
    await runTeam(only(team), team, null, { now: now + 1, hooks: { store: hooks.store, post: receiver } });
    expect(got.filter((g) => host(g.url) === 'kes.example.com').length).toBe(0);
  });

  test('an arrival change past the mode\'s grace is sent once, after the first estimate is remembered', async () => {
    const r = await ada.rpc('create_webhook', { team, client: 'KES', url: 'https://eta.example.com/h', kinds: ['eta'] });
    expect(r.error).toBeNull();
    const eta = r.data.id as string;
    await runTeam(only(team), team, null, { now: Date.now(), hooks: { store: hooks.store, post: receiver } });
    const first = (await admin.from('webhook_state').select('key, value').eq('webhook_id', eta)).data ?? [];
    expect(first.map((x) => x.key)).toEqual(['eta:S1']);
    expect(got.some((g) => host(g.url) === 'eta.example.com')).toBe(false);
    // the carrier now expects delivery ten days later than planned
    await store({ id: 'evt_est_S1', aggregateId: 'S1', shipmentId: 'S1', type: 'MILESTONE', classifier: 'EST', code: 'DELIVERED', legSeq: 1, at: now + 20 * D, locationId: 'DEHAM', occurredAt: now, recordedAt: now, source: 'manual', actor: 'u', ws: 'live' });
    await runTeam(only(team), team, null, { now: Date.now(), hooks: { store: hooks.store, post: receiver } });
    const sent = got.filter((g) => host(g.url) === 'eta.example.com').map((g) => JSON.parse(g.body));
    expect(sent.length).toBe(1);
    expect(sent[0]).toMatchObject({ type: 'eta', shipment: { id: 'S1' } });
    expect(sent[0].event.expectedDelivery - sent[0].event.previous).toBeGreaterThan(12 * H);
    await runTeam(only(team), team, null, { now: Date.now(), hooks: { store: hooks.store, post: receiver } });
    expect(got.filter((g) => host(g.url) === 'eta.example.com').length).toBe(1);
    expect((await ada.rpc('delete_webhook', { hook: eta })).error).toBeNull();
  });

  test('a failing address is retried with waits, then paused, and the admins are told', async () => {
    let t = now;
    for (let i = 0; i < 8; i++) {
      t += 13 * H; // past the longest wait
      await runTeam(only(team), team, null, { now: t, hooks: { store: hooks.store, post: receiver } });
    }
    const w = (await admin.from('webhooks').select('paused_at, failures, paused_reason').eq('id', ids.fail).single()).data!;
    expect(w.paused_at).not.toBeNull();
    expect(w.failures).toBeGreaterThanOrEqual(PAUSE_AFTER);
    const d = (await admin.from('webhook_deliveries').select('attempts, status').eq('webhook_id', ids.fail)).data ?? [];
    expect(d.every((x) => x.attempts <= MAX_ATTEMPTS)).toBe(true);
    const a = (await ada.from('webhook_attempts').select('code, error').eq('webhook_id', ids.fail)).data ?? [];
    expect(a.length).toBeGreaterThanOrEqual(PAUSE_AFTER);
    expect(a.every((x) => x.code === 500)).toBe(true);
    expect((await carl.from('webhook_attempts').select('*').eq('team_id', team)).data ?? []).toEqual([]);
    const ev = ((await admin.from('docs').select('data').eq('team_id', team).eq('collection', 'events')).data ?? []).map((r) => r.data.event).filter((e) => e?.type === 'WEBHOOK_PAUSED');
    expect(ev.length).toBe(1);
    expect(ev[0]).toMatchObject({ webhookId: ids.fail, clientId: 'KES', ws: 'live' });
    expect(Object.values(ev[0]).some((v) => typeof v === 'string' && v.startsWith('https://'))).toBe(false);
    // a paused webhook gets nothing new queued, and resuming starts it again
    await store(step('S1', 5, 'ACT'));
    expect(((await admin.from('webhook_deliveries').select('id').eq('webhook_id', ids.fail)).data ?? []).length).toBe(2);
    expect((await carl.rpc('update_webhook', { hook: ids.fail, resume: true })).error).not.toBeNull();
    expect((await ada.rpc('update_webhook', { hook: ids.fail, resume: true })).error).toBeNull();
    const back = (await admin.from('webhooks').select('paused_at, failures').eq('id', ids.fail).single()).data!;
    expect(back).toEqual({ paused_at: null, failures: 0 });
    expect((await ada.rpc('delete_webhook', { hook: ids.fail })).error).toBeNull();
    expect(((await admin.from('webhook_deliveries').select('id').eq('webhook_id', ids.fail)).data ?? []).length).toBe(0);
  });
});
