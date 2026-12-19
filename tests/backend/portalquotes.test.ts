// Self-service quotes in the client portal (issue #188) against the local Supabase, with
// 20261218060000_portal_quotes.sql and 20261219000000_portal_lanes.sql applied. A portal user asks for a quote and answers it only through the two
// database functions, only for their own client; the copy they read back has prices and no cost, carrier or
// margin; an acceptance counts once, for the latest version, and writes the order.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { newRequestId, orderIdFor } from '../../src/kernel/portalquote';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);
const D = 864e5;

describe.skipIf(!(URL && ANON && SERVICE))('client portal quotes: request, price, accept, order', () => {
  let admin: SupabaseClient;
  let kes: SupabaseClient;
  let aur: SupabaseClient;
  let viewer: SupabaseClient;
  let team = '';
  const users: string[] = [];
  const now = Date.now();
  const rid = newRequestId();
  const request = { id: rid, clientId: 'AUR', mode: 'ocean', from: 'PNQ', to: 'DUS', readyAt: now + 3 * D, requiredAt: now + 30 * D, description: 'Cotton shirts', pieces: 400, weightKg: 9200, volumeCbm: 48, incoterm: 'FOB', po: `PO-${tag}` };

  const signIn = async (who: 'KES' | 'AUR' | 'viewer') => {
    const email = `pq-${who.toLowerCase()}-${tag}@example.test`;
    const password = `pw-${tag}-${Math.random().toString(36).slice(2)}`;
    const u = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (u.error) throw u.error;
    users.push(u.data.user.id);
    if (who === 'viewer') await admin.from('memberships').insert({ team_id: team, user_id: u.data.user.id, role: 'viewer' });
    else await admin.from('client_members').insert({ team_id: team, user_id: u.data.user.id, client_id: who });
    const c = createClient(URL!, ANON!, { auth: { persistSession: false } });
    const s = await c.auth.signInWithPassword({ email, password });
    if (s.error) throw s.error;
    return c;
  };
  const copyOf = async (c: SupabaseClient, client: string) => (await c.from('client_events').select('type, data').eq('team_id', team).eq('client_id', client)).data ?? [];

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    const t = await admin.from('teams').insert({ name: `Portal quotes ${tag}` }).select('id').single();
    if (t.error) throw t.error;
    team = t.data.id;
    // #380: a request must be on a live lane the team defined
    const lane = { id: 'PNQ-DUS', label: 'Pune to Dusseldorf', legs: [{ mode: 'road', from: 'PNQ', to: 'INNSA', transitH: 12 }, { mode: 'ocean', from: 'INNSA', to: 'DUS', transitH: 600 }] };
    const l = await admin.from('docs').insert({ team_id: team, collection: 'events', id: `live_lane-${tag}`, data: { kind: 'event', event: { id: `lane-${tag}`, aggregateId: '_ref', shipmentId: '_ref', type: 'REF_LANE_SET', lane, occurredAt: now, recordedAt: now, source: 'manual', actor: 'someone', ws: 'live' } } });
    if (l.error) throw l.error;
    kes = await signIn('KES');
    aur = await signIn('AUR');
    viewer = await signIn('viewer');
  }, 60_000);

  afterAll(async () => {
    if (!admin) return;
    if (team) await admin.from('teams').delete().eq('id', team);
    for (const u of users) await admin.auth.admin.deleteUser(u);
  });

  test('a portal user asks for a quote, for their own client whatever the request says', async () => {
    const r = await kes.rpc('request_portal_quote', { team, request });
    expect(r.error).toBeNull();
    const again = await kes.rpc('request_portal_quote', { team, request });
    expect(again.error).toBeNull();
    const mine = (await copyOf(kes, 'KES')).filter((x) => x.type === 'QUOTE_REQUESTED');
    expect(mine.length).toBe(1);
    expect(mine[0].data.request.clientId).toBe('KES');
    expect(mine[0].data.ws).toBe('live');
    expect((await copyOf(aur, 'AUR')).length).toBe(0);
  });

  test('a bad request, another client reusing the id, or a team member are refused', async () => {
    expect((await kes.rpc('request_portal_quote', { team, request: { ...request, id: newRequestId(), to: 'PNQ' } })).error).not.toBeNull();
    expect((await kes.rpc('request_portal_quote', { team, request: { ...request, id: newRequestId(), pieces: 2.5 } })).error).not.toBeNull();
    expect((await aur.rpc('request_portal_quote', { team, request })).error).not.toBeNull();
    expect((await viewer.rpc('request_portal_quote', { team, request: { ...request, id: newRequestId() } })).error).not.toBeNull();
    expect((await kes.from('docs').insert({ team_id: team, collection: 'events', id: `forged-${tag}`, data: {} })).error).not.toBeNull();
  });

  test('a sent quote reaches the client with prices only; an answer counts once, for the latest version, and writes the order', async () => {
    const base = { aggregateId: '_quote:q1', shipmentId: '_quote', source: 'manual', actor: 'someone', ws: 'live' };
    const offer = { clientId: 'KES', requestId: rid, number: 'Q-1', title: 'Shirts', lanes: [{ key: 'ocean|INNSA|NLRTM', mode: 'ocean', from: 'INNSA', to: 'NLRTM', volume: 1, units: 1, equipment: '40HC' }] };
    const line = { laneKey: 'ocean|INNSA|NLRTM', freightInr: 150000, freightFrom: 'rate card', carrier: 'HLCU', lateInr: 9000, lateLo: 5000, lateHi: 14000, priceInr: 187500, surchargeInr: null };
    const events = [
      { ...base, id: `qd-${tag}`, type: 'QUOTE_DRAFTED', quote: { id: 'q1', clientId: 'KES', requestId: rid, margin: 0.2, lanes: [] }, occurredAt: now, recordedAt: now },
      { ...base, id: `qs1-${tag}`, type: 'QUOTE_SENT', quoteId: 'q1', version: 1, lines: [line], margin: 0.2, validTo: now + 14 * D, offer, occurredAt: now, recordedAt: now },
      { ...base, id: `qs2-${tag}`, type: 'QUOTE_SENT', quoteId: 'q1', version: 2, lines: [{ ...line, priceInr: 180000 }], margin: 0.17, validTo: now + 14 * D, offer, occurredAt: now + 1, recordedAt: now + 1 },
    ];
    const w = await admin.from('docs').insert({ team_id: team, collection: 'events', id: `qbatch-${tag}`, data: { kind: 'batch', source: 'manual', label: 'fixture', events } });
    expect(w.error).toBeNull();
    const copy = await copyOf(kes, 'KES');
    expect(copy.some((x) => x.type === 'QUOTE_DRAFTED')).toBe(false);
    const sent = copy.filter((x) => x.type === 'QUOTE_SENT');
    expect(sent.length).toBe(2);
    const text = JSON.stringify(sent);
    for (const k of ['margin', 'freightInr', 'carrier', 'lateInr', 'units', 'equipment']) expect(text).not.toContain(`"${k}"`);
    expect(text).not.toContain('150000');
    expect(text).toContain('187500');

    expect((await aur.rpc('answer_portal_quote', { team, quote: 'q1', version: 2, answer: 'accepted' })).error).not.toBeNull();
    expect((await kes.rpc('answer_portal_quote', { team, quote: 'q1', version: 1, answer: 'accepted' })).error).not.toBeNull();
    const ok = await kes.rpc('answer_portal_quote', { team, quote: 'q1', version: 2, answer: 'accepted' });
    expect(ok.error).toBeNull();
    expect((await kes.rpc('answer_portal_quote', { team, quote: 'q1', version: 2, answer: 'declined' })).error).not.toBeNull();

    const docs = (await admin.from('docs').select('data').eq('team_id', team).eq('collection', 'events').like('id', 'bat_portal_%')).data ?? [];
    expect(docs.length).toBe(1);
    const evs = docs[0].data.events as { type: string; order?: { id: string; ref: string; clientId: string }; ws: string }[];
    expect(evs.map((e) => e.type)).toEqual(['QUOTE_ANSWERED', 'ORDER_CREATED']);
    expect(evs[1].order).toMatchObject({ id: orderIdFor(rid), ref: `PO-${tag}`, clientId: 'KES' });
    expect(evs.every((e) => e.ws === 'live')).toBe(true);
    expect((await copyOf(kes, 'KES')).some((x) => x.type === 'ORDER_CREATED')).toBe(false);
  });
});
