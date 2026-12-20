// The marketplace (issue #503) against the local Supabase, with 20261220110000_market_walls.sql and
// 20261220120000_marketplace.sql applied. A shipper posts a request; two listed 4PLs whose modes fit see it and quote
// from their workspaces; a 4PL with no fitting listing does not see it; the shipper sees both quotes and each 4PL
// only its own; each team's log holds its own steps; a managed shipper's request is refused.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);
const D = 864e5;

describe.skipIf(!(URL && ANON && SERVICE))('marketplace', () => {
  let admin: SupabaseClient;
  const c: Record<string, SupabaseClient> = {};
  const teams: Record<string, string> = {};
  const users: string[] = [];
  const now = Date.now();
  const rid = `mr_${tag}north`;
  const request = { id: rid, title: 'North road contract', lanes: [{ from: 'Delhi', to: 'Mumbai', mode: 'road', volume: 10, unit: 'trips', per: 'week' }], starts: '2027-01-01', ends: '2027-03-31', kind: 'contract', needs: 'Closed body', closesAt: now + 7 * D };
  const person = async (who: string) => {
    const email = `mp-${who}-${tag}@example.test`;
    const password = `pw-${tag}-${Math.random().toString(36).slice(2)}`;
    const u = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (u.error) throw u.error;
    users.push(u.data.user.id);
    await admin.from('memberships').insert({ team_id: teams[who], user_id: u.data.user.id, role: 'admin' });
    const x = createClient(URL!, ANON!, { auth: { persistSession: false } });
    const s = await x.auth.signInWithPassword({ email, password });
    if (s.error) throw s.error;
    return x;
  };

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    for (const t of ['ship', 'a', 'b', 'air', 'managed', 'own']) {
      const r = await admin.from('teams').insert({ name: `Market ${t} ${tag}` }).select('id').single();
      if (r.error) throw r.error;
      teams[t] = r.data.id;
    }
    for (const t of Object.keys(teams)) c[t] = await person(t);
    // the "own" 4PL manages the "managed" shipper's company
    const ev = { id: `evt_ref_m_${tag}`, aggregateId: '_ref:c', shipmentId: '_ref', type: 'REF_CLIENT_SET', client: { id: 'CM', name: 'Managed Co', short: 'M', sla: 'standard', gstin: '27AAPFM1234F1ZV' }, occurredAt: now, recordedAt: now, source: 'manual', actor: 'admin', ws: 'live' };
    await admin.from('docs').insert({ team_id: teams.own, collection: 'events', id: `live_${ev.id}`, data: { kind: 'event', event: ev }, written_by: users[0] });
  }, 90_000);

  afterAll(async () => {
    if (!admin) return;
    for (const t of Object.values(teams)) await admin.from('teams').delete().eq('id', t);
    for (const u of users) await admin.auth.admin.deleteUser(u);
  });

  test('listings are set by admins and read by any team', async () => {
    for (const [t, modes] of [['a', ['road']], ['b', ['road', 'rail']], ['air', ['air']]] as const) {
      const r = await c[t].rpc('market_set_listing', { team: teams[t], listing: { name: `Provider ${t.toUpperCase()} ${tag}`, modes, regions: ['North'], lanes: [], published: '', active: true } });
      expect(r.error).toBeNull();
    }
    const seen = (await c.ship.from('market_listings').select('listing').in('team_id', [teams.a, teams.b, teams.air])).data ?? [];
    expect(seen.length).toBe(3);
    expect((await c.ship.rpc('market_set_listing', { team: teams.a, listing: { name: 'Hijack', modes: ['road'], active: true } })).error).not.toBeNull();
  });

  test('a shipper posts; fitting providers see it, others do not; a managed shipper is refused', async () => {
    const r = await c.ship.rpc('market_post_request', { team: teams.ship, request, tax: '29AAACS9999S1Z1', company: 'Shipper Co' });
    expect(r.error).toBeNull();
    expect(((await c.a.from('market_requests').select('id').eq('id', rid)).data ?? []).length).toBe(1);
    expect(((await c.b.from('market_requests').select('id').eq('id', rid)).data ?? []).length).toBe(1);
    expect(((await c.air.from('market_requests').select('id').eq('id', rid)).data ?? []).length).toBe(0);
    const log = (await c.ship.from('docs').select('data').eq('team_id', teams.ship).like('id', 'live_evt_mreq_%')).data ?? [];
    expect(log[0]?.data.event).toMatchObject({ type: 'MARKET_REQUEST_POSTED', ws: 'live' });
    const m = await c.managed.rpc('market_post_request', { team: teams.managed, request: { ...request, id: `mr_${tag}mgd` }, tax: '27AAPFM1234F1ZV', company: '' });
    expect(m.error?.message).toContain('client portal');
    expect(((await admin.from('market_requests').select('id').eq('id', `mr_${tag}mgd`)).data ?? []).length).toBe(0);
  });

  test('two providers quote; the shipper sees both, each provider only its own', async () => {
    const qa = await c.a.rpc('market_quote', { team: teams.a, request: rid, lines: [{ lane: 0, rateInr: 42000, unit: 'trip', transitDays: 3 }], note: 'Fleet of 20', valid_days: 14 });
    expect(qa.error).toBeNull();
    const qb = await c.b.rpc('market_quote', { team: teams.b, request: rid, lines: [{ lane: 0, rateInr: 39500.4, unit: 'trip', transitDays: 4 }], note: null, valid_days: 14 });
    expect(qb.error).toBeNull();
    expect((await c.air.rpc('market_quote', { team: teams.air, request: rid, lines: [{ lane: 0, rateInr: 1, unit: 'trip', transitDays: 1 }], note: null, valid_days: 14 })).error).not.toBeNull();
    expect((await c.ship.rpc('market_quote', { team: teams.ship, request: rid, lines: [{ lane: 0, rateInr: 1, unit: 'trip', transitDays: 1 }], note: null, valid_days: 14 })).error).not.toBeNull();
    expect((await c.a.rpc('market_quote', { team: teams.a, request: rid, lines: [{ lane: 3, rateInr: 1, unit: 'trip', transitDays: 1 }], note: null, valid_days: 14 })).error).not.toBeNull();
    const shipperSees = (await c.ship.from('market_quotes').select('provider, lines').eq('request_id', rid)).data ?? [];
    expect(shipperSees.map((q) => q.provider).sort()).toEqual([`Provider A ${tag}`, `Provider B ${tag}`]);
    expect(shipperSees.find((q) => q.provider === `Provider B ${tag}`)?.lines[0].rateInr).toBe(39500);
    const aSees = (await c.a.from('market_quotes').select('provider').eq('request_id', rid)).data ?? [];
    expect(aSees.map((q) => q.provider)).toEqual([`Provider A ${tag}`]);
    const bSees = (await c.b.from('market_quotes').select('provider').eq('request_id', rid)).data ?? [];
    expect(bSees.map((q) => q.provider)).toEqual([`Provider B ${tag}`]);
    // each log holds its own steps; the shipper's copy names the provider, never its team
    const recv = (await c.ship.from('docs').select('data').eq('team_id', teams.ship).like('id', 'live_evt_mqrecv_%')).data ?? [];
    expect(recv.length).toBe(2);
    expect(JSON.stringify(recv)).not.toContain(teams.a);
    expect(JSON.stringify(recv)).not.toContain(teams.b);
    const sent = (await c.a.from('docs').select('data').eq('team_id', teams.a).like('id', 'live_evt_mqsent_%')).data ?? [];
    expect(sent[0]?.data.event).toMatchObject({ type: 'MARKET_QUOTE_SENT', requestId: rid });
    // a new version from A replaces nothing: both versions are kept, the latest compared
    expect((await c.a.rpc('market_quote', { team: teams.a, request: rid, lines: [{ lane: 0, rateInr: 41000, unit: 'trip', transitDays: 3 }], note: null, valid_days: 14 })).error).toBeNull();
    expect(((await c.a.from('market_quotes').select('version').eq('request_id', rid)).data ?? []).map((q) => q.version).sort()).toEqual([1, 2]);
  });

  test('a closed request is no longer seen by providers and takes no quotes', async () => {
    expect((await c.a.rpc('market_close_request', { team: teams.a, request: rid })).error).toBeNull(); // not theirs: nothing happens
    expect(((await c.b.from('market_requests').select('id').eq('id', rid)).data ?? []).length).toBe(1);
    expect((await c.ship.rpc('market_close_request', { team: teams.ship, request: rid })).error).toBeNull();
    expect(((await c.b.from('market_requests').select('id').eq('id', rid)).data ?? []).length).toBe(0);
    expect((await c.b.rpc('market_quote', { team: teams.b, request: rid, lines: [{ lane: 0, rateInr: 1, unit: 'trip', transitDays: 1 }], note: null, valid_days: 14 })).error?.message).toContain('not open');
  });
});
