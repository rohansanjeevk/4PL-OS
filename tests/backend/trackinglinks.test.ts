// Consignee tracking links (issue #382) against the local Supabase, with 20261219030000_tracking_links.sql applied.
// A contributor, or the shipment's own client user, makes a link; anyone holding it sees that one shipment's steps
// without signing in and nothing internal; another shipment cannot be read through it; a revoked or expired link
// shows nothing; a viewer, another client and the anonymous role cannot make links.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);
const D = 864e5;

describe.skipIf(!(URL && ANON && SERVICE))('consignee tracking links', () => {
  let admin: SupabaseClient;
  let ana: SupabaseClient; // contributor
  let vic: SupabaseClient; // viewer
  let kes: SupabaseClient; // client user of KES
  let tex: SupabaseClient; // client user of TEX
  let anon: SupabaseClient; // not signed in
  let team = '';
  const users: string[] = [];
  const now = Date.now();
  const S1 = `SH-${tag}-1`;
  const S2 = `SH-${tag}-2`;
  const S3 = `SH-${tag}-3`;
  const created = (sid: string, clientId: string, ref: string) => ({
    id: `evt_c_${sid}`, aggregateId: sid, shipmentId: sid, type: 'SHIPMENT_CREATED', occurredAt: now - 5 * D, recordedAt: now - 5 * D, source: 'manual', actor: 'u', ws: 'live',
    plan: {
      ref, clientId, origin: 'INMAA', destination: 'DEHAM', incoterm: 'FOB', weightKg: 1200, pieces: 10,
      refs: { PO: `PO-SECRET-${tag}`, Container: 'MSCU1234567' },
      lines: [{ sku: 'SKU-SECRET', description: 'Secret part', qty: 10 }],
      legs: [{ seq: 1, mode: 'ocean', partyId: 'MAEU', from: 'INMAA', to: 'DEHAM', milestones: [{ code: 'DEPARTED', plannedAt: now - 3 * D, locationId: 'INMAA' }, { code: 'DELIVERED', plannedAt: now + 10 * D, locationId: 'DEHAM' }], details: { vessel: 'MSC Test', costInr: 12345 } }],
    },
  });
  const step = (sid: string, n: number, code: string, at: number, pod?: boolean) => ({
    id: `evt_m_${sid}_${n}`, aggregateId: sid, shipmentId: sid, type: 'MILESTONE', classifier: 'ACT', code, legSeq: 1, at, locationId: code === 'DELIVERED' ? 'DEHAM' : 'INMAA', note: 'internal note', occurredAt: at, recordedAt: at, source: 'manual', actor: 'u', ws: 'live', ...(pod ? { pod: true } : {}),
  });
  const store = async (event: Record<string, unknown>) => {
    const w = await admin.from('docs').insert({ team_id: team, collection: 'events', id: `live_${event.id as string}`, data: { kind: 'event', event }, written_by: users[0] });
    if (w.error) throw w.error;
  };
  const person = async (who: string, add: (id: string) => PromiseLike<unknown>) => {
    const email = `trk-${who}-${tag}@example.test`;
    const password = `pw-${tag}-${Math.random().toString(36).slice(2)}`;
    const u = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (u.error) throw u.error;
    users.push(u.data.user.id);
    await add(u.data.user.id);
    const c = createClient(URL!, ANON!, { auth: { persistSession: false } });
    const s = await c.auth.signInWithPassword({ email, password });
    if (s.error) throw s.error;
    return c;
  };

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    const t = await admin.from('teams').insert({ name: `Tracking links ${tag}` }).select('id').single();
    if (t.error) throw t.error;
    team = t.data.id;
    ana = await person('ana', (id) => admin.from('memberships').insert({ team_id: team, user_id: id, role: 'contributor' }));
    vic = await person('vic', (id) => admin.from('memberships').insert({ team_id: team, user_id: id, role: 'viewer' }));
    kes = await person('kes', (id) => admin.from('client_members').insert({ team_id: team, user_id: id, client_id: 'KES' }));
    tex = await person('tex', (id) => admin.from('client_members').insert({ team_id: team, user_id: id, client_id: 'TEX' }));
    anon = createClient(URL!, ANON!, { auth: { persistSession: false } });
    await store(created(S1, 'KES', `REF-${tag}-1`));
    await store(step(S1, 1, 'DEPARTED', now - 3 * D));
    await store(created(S2, 'KES', `REF-${tag}-2`));
    await store(step(S2, 1, 'DEPARTED', now - 2 * D));
    // delivered 40 days ago: a link with no end date has ended
    await store({ ...created(S3, 'KES', `REF-${tag}-3`), occurredAt: now - 60 * D, recordedAt: now - 60 * D });
    await store(step(S3, 1, 'DELIVERED', now - 40 * D, true));
  }, 60_000);

  afterAll(async () => {
    if (!admin) return;
    if (team) await admin.from('teams').delete().eq('id', team);
    for (const u of users) await admin.auth.admin.deleteUser(u);
  });

  let token = '';
  test('a contributor and the shipment\'s own client make links; a viewer, another client and the anonymous role cannot', async () => {
    const r = await ana.rpc('create_tracking_link', { team, shipment: S1, bands: { far: { loH: -12, hiH: 30, n: 40 }, bad: 'x', '<script>': { loH: 1, hiH: 2, n: 3 } } });
    expect(r.error).toBeNull();
    token = r.data as string;
    expect(token).toMatch(/^[A-Za-z0-9_-]{40,60}$/);
    const k = await kes.rpc('create_tracking_link', { team, shipment: S2 });
    expect(k.error).toBeNull();
    expect((await vic.rpc('create_tracking_link', { team, shipment: S1 })).error).not.toBeNull();
    expect((await tex.rpc('create_tracking_link', { team, shipment: S1 })).error).not.toBeNull();
    expect((await anon.rpc('create_tracking_link', { team, shipment: S1 })).error).not.toBeNull();
    expect((await ana.rpc('create_tracking_link', { team, shipment: 'SH-NONE' })).error?.message).toContain('no live shipment');
    expect((await ana.rpc('create_tracking_link', { team, shipment: S1, expires_at: new Date(now - D).toISOString() })).error).not.toBeNull();
    // the table holds hashes only; members and the shipment's client read it, nobody else
    expect(((await vic.from('tracking_links').select('id').eq('team_id', team)).data ?? []).length).toBe(2);
    expect(((await kes.from('tracking_links').select('id').eq('team_id', team)).data ?? []).length).toBe(2);
    expect((await tex.from('tracking_links').select('id').eq('team_id', team)).data ?? []).toEqual([]);
    expect((await anon.from('tracking_links').select('*')).data ?? []).toEqual([]);
    const row = (await admin.from('tracking_links').select('token_hash, bands').eq('team_id', team).eq('shipment_id', S1).single()).data!;
    expect(row.token_hash).not.toBe(token);
    expect(row.bands).toEqual({ far: { loH: -12, hiH: 30, n: 40 } });
  });

  test('the link shows that one shipment without signing in, and nothing internal', async () => {
    const r = await anon.rpc('tracking_link_view', { token });
    expect(r.error).toBeNull();
    const evs = r.data.events as Record<string, unknown>[];
    expect(evs.map((e) => e.shipmentId)).toEqual([S1, S1]);
    expect(evs.map((e) => e.type)).toEqual(['SHIPMENT_CREATED', 'MILESTONE']);
    const text = JSON.stringify(r.data);
    for (const secret of ['KES', 'PO-SECRET', 'SKU-SECRET', 'MAEU', 'costInr', 'internal note', S2, `REF-${tag}-2`]) expect(text).not.toContain(secret);
    expect(text).toContain('MSCU1234567');
    expect(r.data.bands).toEqual({ far: { loH: -12, hiH: 30, n: 40 } });
    expect(r.data.until).toBeUndefined();
  });

  test('a bad, revoked or expired link shows nothing', async () => {
    expect((await anon.rpc('tracking_link_view', { token: 'x'.repeat(43) })).error?.message).toContain('not valid');
    expect((await anon.rpc('tracking_link_view', { token: '' })).error?.message).toContain('incomplete');
    // delivered 40 days ago, no end date chosen: ended 10 days ago
    const old = (await ana.rpc('create_tracking_link', { team, shipment: S3 })).data as string;
    expect((await anon.rpc('tracking_link_view', { token: old })).error?.message).toContain('expired');
    // an end date in the past
    const soon = (await ana.rpc('create_tracking_link', { team, shipment: S2, expires_at: new Date(now + D).toISOString() })).data as string;
    await admin.from('tracking_links').update({ expires_at: new Date(now - 60_000).toISOString() }).eq('team_id', team).eq('shipment_id', S2).not('expires_at', 'is', null);
    expect((await anon.rpc('tracking_link_view', { token: soon })).error?.message).toContain('expired');
    // revoked: another client cannot, a viewer cannot, the contributor can
    const id = (await ana.from('tracking_links').select('id').eq('team_id', team).eq('shipment_id', S1).single()).data!.id as string;
    expect((await tex.rpc('revoke_tracking_link', { link: id })).error).not.toBeNull();
    expect((await vic.rpc('revoke_tracking_link', { link: id })).error).not.toBeNull();
    expect((await anon.rpc('tracking_link_view', { token })).error).toBeNull();
    expect((await ana.rpc('revoke_tracking_link', { link: id })).error).toBeNull();
    expect((await anon.rpc('tracking_link_view', { token })).error?.message).toContain('turned off');
  });

  test('the client revokes a link it made', async () => {
    const id = (await kes.from('tracking_links').select('id').eq('team_id', team).eq('shipment_id', S2).is('expires_at', null).single()).data!.id as string;
    expect((await kes.rpc('revoke_tracking_link', { link: id })).error).toBeNull();
    const row = (await admin.from('tracking_links').select('revoked_at').eq('id', id).single()).data!;
    expect(row.revoked_at).not.toBeNull();
  });
});
