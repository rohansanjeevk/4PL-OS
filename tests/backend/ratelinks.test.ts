// Weekly rate request links (issue #406) against the local Supabase, with 20261220040000_rate_requests.sql applied. A
// contributor makes a link for a transporter on an active request; the transporter opens it with no sign-in, sees the
// lanes and trucks (nothing internal), answers once, and RATE_QUOTE_RECEIVED lands in the live log; a second answer,
// a closed link, a viewer making links, a transporter not on the request and a paused request are refused.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);

describe.skipIf(!(URL && ANON && SERVICE))('rate request links', () => {
  let admin: SupabaseClient;
  let ana: SupabaseClient; // contributor
  let vic: SupabaseClient; // viewer
  let trucker: SupabaseClient; // not signed in
  let team = '';
  const users: string[] = [];
  const now = Date.now();
  const rid = `rr_${tag}x`;
  const paused = `rr_${tag}p`;
  const request = (id: string, active: boolean) => ({ id, name: 'North weekly', lanes: [{ from: 'DEL', to: 'BOM' }, { from: 'DEL', to: 'BLR' }], trucks: ['32 ft MXL closed', '20 ft open'], carriers: ['TCI', 'DLV'], weekday: 1, openDays: 3, validDays: 14, active });
  const view = { request: 'North weekly', carrier: 'TCI Freight', lanes: [{ from: 'DEL', to: 'BOM', fromName: 'Delhi', toName: 'Mumbai' }], trucks: ['x'], validDays: 99, margin: 0.2, contractInr: 99999, others: 'DLV 41000' };
  const store = async (id: string, event: Record<string, unknown>) => {
    const w = await admin.from('docs').insert({ team_id: team, collection: 'events', id: `live_${id}`, data: { kind: 'event', event }, written_by: users[0] });
    if (w.error) throw w.error;
  };
  const set = (id: string, active: boolean) => ({ id: `evt_rrset_${id}`, aggregateId: `_ratequote:${id}`, shipmentId: '_ratequote', type: 'RATE_REQUEST_SET', request: request(id, active), occurredAt: now, recordedAt: now, source: 'manual', actor: 'admin', ws: 'live' });
  const person = async (who: string, role: 'contributor' | 'viewer') => {
    const email = `rl-${who}-${tag}@example.test`;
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
    const t = await admin.from('teams').insert({ name: `Rate links ${tag}` }).select('id').single();
    if (t.error) throw t.error;
    team = t.data.id;
    ana = await person('ana', 'contributor');
    vic = await person('vic', 'viewer');
    trucker = createClient(URL!, ANON!, { auth: { persistSession: false } });
    await store(`set1-${tag}`, set(rid, true));
    await store(`set2-${tag}`, set(paused, false));
  }, 60_000);

  afterAll(async () => {
    if (!admin) return;
    if (team) await admin.from('teams').delete().eq('id', team);
    for (const u of users) await admin.auth.admin.deleteUser(u);
  });

  let token = '';
  test('a contributor makes a link for a transporter on an active request; others get none', async () => {
    const r = await ana.rpc('create_rate_request_link', { team, request: rid, party: 'TCI', view });
    expect(r.error).toBeNull();
    token = r.data as string;
    expect(token).toMatch(/^[A-Za-z0-9_-]{40,60}$/);
    expect((await vic.rpc('create_rate_request_link', { team, request: rid, party: 'DLV', view })).error).not.toBeNull();
    expect((await trucker.rpc('create_rate_request_link', { team, request: rid, party: 'DLV', view })).error).not.toBeNull();
    expect((await ana.rpc('create_rate_request_link', { team, request: rid, party: 'VRL', view })).error?.message).toContain('not on the request');
    expect((await ana.rpc('create_rate_request_link', { team, request: paused, party: 'TCI', view })).error?.message).toContain('paused');
    expect((await ana.rpc('create_rate_request_link', { team, request: 'rr_nothere1', party: 'TCI', view })).error?.message).toContain('no rate request');
    const rows = (await vic.from('rate_request_links').select('token_hash').eq('team_id', team)).data ?? [];
    expect(rows.length).toBe(1);
    expect(rows[0].token_hash).not.toBe(token);
    expect((await trucker.from('rate_request_links').select('*')).data ?? []).toEqual([]);
  });

  test('the transporter sees the lanes and trucks from the log, nothing internal, without signing in', async () => {
    const r = await trucker.rpc('rate_request_link_view', { token });
    expect(r.error).toBeNull();
    expect(r.data.state).toBe('open');
    expect(r.data.view).toMatchObject({ request: 'North weekly', carrier: 'TCI Freight', requestId: rid, trucks: ['32 ft MXL closed', '20 ft open'], validDays: 14 });
    expect(r.data.view.lanes).toEqual([
      { from: 'DEL', to: 'BOM', fromName: 'Delhi', toName: 'Mumbai' },
      { from: 'DEL', to: 'BLR', fromName: 'DEL', toName: 'BLR' },
    ]);
    const text = JSON.stringify(r.data);
    for (const k of ['margin', 'contractInr', '99999', 'DLV', '41000', 'carriers']) expect(text).not.toContain(k);
  });

  test('the transporter answers once; the quote lands in the live log; a second answer is refused', async () => {
    expect((await trucker.rpc('rate_request_link_answer', { token, rates: [] })).error?.message).toContain('at least one');
    expect((await trucker.rpc('rate_request_link_answer', { token, rates: [{ lane: 0, truck: '40 ft', rateInr: 40000 }] })).error).not.toBeNull();
    expect((await trucker.rpc('rate_request_link_answer', { token, rates: [{ lane: 0, truck: '20 ft open', rateInr: 3 }] })).error).not.toBeNull();
    const r = await trucker.rpc('rate_request_link_answer', { token, rates: [{ lane: 0, truck: '32 ft MXL closed', rateInr: 42000 }, { lane: 1, truck: '20 ft open', rateInr: 51000.4 }], note: 'Valid for full loads' });
    expect(r.error).toBeNull();
    expect((await trucker.rpc('rate_request_link_answer', { token, rates: [{ lane: 0, truck: '20 ft open', rateInr: 30000 }] })).error?.message).toContain('already been answered');
    const docs = (await admin.from('docs').select('data').eq('team_id', team).eq('collection', 'events').like('id', 'live_evt_rlink_%')).data ?? [];
    expect(docs.length).toBe(1);
    expect(docs[0].data.event).toMatchObject({
      type: 'RATE_QUOTE_RECEIVED',
      requestId: rid,
      partyId: 'TCI',
      via: 'link',
      ws: 'live',
      actor: 'carrier:TCI',
      note: 'Valid for full loads',
      rates: [
        { from: 'DEL', to: 'BOM', truck: '32 ft MXL closed', rateInr: 42000 },
        { from: 'DEL', to: 'BLR', truck: '20 ft open', rateInr: 51000 },
      ],
    });
    expect((await trucker.rpc('rate_request_link_view', { token })).data.state).toBe('answered');
    expect((await ana.rpc('create_rate_request_link', { team, request: rid, party: 'TCI', view })).error?.message).toContain('already answered');
  });

  test('a link past its deadline is refused', async () => {
    const r = await ana.rpc('create_rate_request_link', { team, request: rid, party: 'DLV', view });
    expect(r.error).toBeNull();
    await admin.from('rate_request_links').update({ expires_at: new Date(now - 60_000).toISOString() }).eq('team_id', team).eq('party_id', 'DLV');
    expect((await trucker.rpc('rate_request_link_view', { token: r.data })).error?.message).toContain('closed');
    expect((await trucker.rpc('rate_request_link_answer', { token: r.data, rates: [{ lane: 0, truck: '20 ft open', rateInr: 30000 }] })).error?.message).toContain('closed');
  });

  test('a contributor cannot save a rate request; only an admin can', async () => {
    const w = await ana.from('docs').insert({ team_id: team, collection: 'events', id: `live_evt_rrset_bad_${tag}`, data: { kind: 'event', event: { ...set(`rr_${tag}b`, true), id: `evt_rrset_bad_${tag}`, actor: users[0] } }, written_by: users[0] });
    expect(w.error).not.toBeNull();
  });
});
