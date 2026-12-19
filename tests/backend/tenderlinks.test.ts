// Carrier tender links (issue #381) against the local Supabase, with 20261219020000_tender_links.sql applied. A
// carrier opens a link with no sign-in, sees the load and the rate offered (nothing internal), accepts with a vehicle,
// and the tender's TENDER_RESPONSE lands in the live log; a second answer, an expired link and a viewer making links
// are refused; after the load is booked the carrier's times become candidates in Intake, never milestones.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);
const D = 864e5;

describe.skipIf(!(URL && ANON && SERVICE))('carrier tender links', () => {
  let admin: SupabaseClient;
  let ana: SupabaseClient; // contributor
  let vic: SupabaseClient; // viewer
  let carrier: SupabaseClient; // not signed in
  let team = '';
  const users: string[] = [];
  const now = Date.now();
  const view = { ref: 'LD-0001', mode: 'road', from: 'Pune', to: 'Nhava Sheva', fromId: 'PNQ', toId: 'INNSA', readyAt: now + D, requiredAt: now + 3 * D, pieces: 120, weightKg: 7212, volumeCbm: 31.3, equipment: '1 × 32ft MXL', lastLeg: false, carrier: 'Road Co', margin: 0.2, clientId: 'KES', costInr: 99999 };
  const sent = (id: string, expiresAt: number) => ({ id: `evt_${id}`, aggregateId: 'L1', shipmentId: 'L1', type: 'TENDER_SENT', tender: { id, loadId: 'L1', legSeq: 1, partyId: 'P1', rank: 1, rate: 42000, ccy: 'INR', rateInr: 42000, expiresAt }, occurredAt: now, recordedAt: now, source: 'manual', actor: 'u', ws: 'live' });
  const store = async (id: string, event: Record<string, unknown>) => {
    const w = await admin.from('docs').insert({ team_id: team, collection: 'events', id: `live_${id}`, data: { kind: 'event', event }, written_by: users[0] });
    if (w.error) throw w.error;
  };
  const person = async (who: string, role: 'contributor' | 'viewer') => {
    const email = `tl-${who}-${tag}@example.test`;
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
    const t = await admin.from('teams').insert({ name: `Tender links ${tag}` }).select('id').single();
    if (t.error) throw t.error;
    team = t.data.id;
    ana = await person('ana', 'contributor');
    vic = await person('vic', 'viewer');
    carrier = createClient(URL!, ANON!, { auth: { persistSession: false } });
    await store(`ts1-${tag}`, sent(`tdr_one_${tag}`, now + D));
    await store(`ts2-${tag}`, sent(`tdr_two_${tag}`, now + D));
    await store(`ts3-${tag}`, { ...sent(`tdr_sbx_${tag}`, now + D), ws: undefined });
  }, 60_000);

  afterAll(async () => {
    if (!admin) return;
    if (team) await admin.from('teams').delete().eq('id', team);
    for (const u of users) await admin.auth.admin.deleteUser(u);
  });

  let token = '';
  test('a contributor makes a link for a live tender; a viewer and a sandbox tender get none', async () => {
    const r = await ana.rpc('create_tender_link', { team, tender: `tdr_one_${tag}`, view });
    expect(r.error).toBeNull();
    token = r.data as string;
    expect(token).toMatch(/^[A-Za-z0-9_-]{40,60}$/);
    expect((await vic.rpc('create_tender_link', { team, tender: `tdr_two_${tag}`, view })).error).not.toBeNull();
    expect((await ana.rpc('create_tender_link', { team, tender: `tdr_sbx_${tag}`, view })).error?.message).toContain('no tender');
    expect((await carrier.rpc('create_tender_link', { team, tender: `tdr_two_${tag}`, view })).error).not.toBeNull();
    // the table holds hashes only, and only members read it
    const rows = (await vic.from('tender_links').select('token_hash, view').eq('team_id', team)).data ?? [];
    expect(rows.length).toBe(1);
    expect(rows[0].token_hash).not.toBe(token);
    expect((await carrier.from('tender_links').select('*')).data ?? []).toEqual([]);
  });

  test('the carrier sees the load and the rate, nothing internal, without signing in', async () => {
    const r = await carrier.rpc('tender_link_view', { token });
    expect(r.error).toBeNull();
    expect(r.data.state).toBe('open');
    expect(r.data.view).toMatchObject({ ref: 'LD-0001', rate: 42000, ccy: 'INR', legSeq: 1, carrier: 'Road Co' });
    const text = JSON.stringify(r.data);
    for (const k of ['margin', 'clientId', 'costInr', '99999', 'KES', 'rateInr', 'partyId']) expect(text).not.toContain(k);
    expect((await carrier.rpc('tender_link_view', { token: 'x'.repeat(43) })).error?.message).toContain('not valid');
  });

  test('the carrier accepts with a vehicle; the answer lands in the log once; a second answer is refused', async () => {
    expect((await carrier.rpc('tender_link_answer', { token, answer: 'accepted', vehicle: 'x', driver_phone: '1' })).error?.message).toContain('vehicle');
    const r = await carrier.rpc('tender_link_answer', { token, answer: 'accepted', vehicle: 'mh 12 ab 1234', driver_phone: '+91 98200 12345' });
    expect(r.error).toBeNull();
    expect((await carrier.rpc('tender_link_answer', { token, answer: 'rejected', reason: 'changed my mind' })).error?.message).toContain('already been answered');
    const docs = (await admin.from('docs').select('data').eq('team_id', team).eq('collection', 'events').like('id', 'live_evt_tlink_%')).data ?? [];
    expect(docs.length).toBe(1);
    expect(docs[0].data.event).toMatchObject({ type: 'TENDER_RESPONSE', tenderId: `tdr_one_${tag}`, loadId: 'L1', response: 'accepted', via: 'link', vehicle: 'MH 12 AB 1234', driverPhone: '+91 98200 12345', ws: 'live', actor: 'carrier:P1' });
    expect((await carrier.rpc('tender_link_view', { token })).data.state).toBe('accepted');
    // a tender answered another way cannot get a link
    expect((await ana.rpc('create_tender_link', { team, tender: `tdr_one_${tag}`, view })).error?.message).toContain('already answered');
  });

  test('an expired link is refused', async () => {
    const r = await ana.rpc('create_tender_link', { team, tender: `tdr_two_${tag}`, view });
    expect(r.error).toBeNull();
    await admin.from('tender_links').update({ expires_at: new Date(now - 60_000).toISOString() }).eq('team_id', team).eq('tender_id', `tdr_two_${tag}`);
    expect((await carrier.rpc('tender_link_view', { token: r.data })).error?.message).toContain('expired');
    expect((await carrier.rpc('tender_link_answer', { token: r.data, answer: 'rejected', reason: 'late' })).error?.message).toContain('expired');
  });

  test('times wait for the booking, then become candidates in Intake for a person, never milestones', async () => {
    expect((await carrier.rpc('tender_link_times', { token, pickup_at: now + D })).error?.message).toContain('not booked');
    await store(`book-${tag}`, { id: `evt_book_${tag}`, aggregateId: 'L1', shipmentId: 'L1', type: 'LOAD_BOOKED', loadId: 'L1', bookedShipmentId: `SHP-${tag}`, occurredAt: now, recordedAt: now, source: 'manual', actor: 'u', ws: 'live' });
    expect((await carrier.rpc('tender_link_times', { token, pickup_at: now + 2 * D, delivery_at: now + D })).error?.message).toContain('after the pickup');
    const r = await carrier.rpc('tender_link_times', { token, pickup_at: now - 3600_000, delivery_at: now + D });
    expect(r.error).toBeNull();
    const stg = (await admin.from('docs').select('data').eq('team_id', team).eq('collection', 'staging').like('id', 'stg_tlink_%')).data ?? [];
    expect(stg.length).toBe(1);
    const item = stg[0].data as { status: string; source: string; ws: string; candidates: { code: string; classifier: string; shipmentId: string; legSeq: number; include: boolean }[] };
    expect(item).toMatchObject({ status: 'pending', source: 'link', ws: 'live' });
    expect(item.candidates.map((c) => [c.code, c.classifier, c.shipmentId, c.legSeq])).toEqual([
      ['PICKED_UP', 'ACT', `SHP-${tag}`, 1],
      ['ARRIVED', 'EST', `SHP-${tag}`, 1],
    ]);
    const ms = (await admin.from('docs').select('id').eq('team_id', team).eq('collection', 'events').like('data->event->>type', 'MILESTONE')).data ?? [];
    expect(ms).toEqual([]);
  });
});
