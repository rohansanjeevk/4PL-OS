// Portal quotes on the team's own lanes (issue #380) against the local Supabase, with
// 20261219000000_portal_lanes.sql applied. A lane added in the live workspace reaches a client user's quote form
// through portal_reference and a request on it is accepted; a lane closed to that client, a sandbox lane, a
// removed lane and a sample route are refused; the client never sees a lane's label or its list of clients.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { newRequestId, readPortalReference } from '../../src/kernel/portalquote';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);
const D = 864e5;

describe.skipIf(!(URL && ANON && SERVICE))('client portal quotes on the team lanes', () => {
  let admin: SupabaseClient;
  let kes: SupabaseClient;
  let aur: SupabaseClient;
  let viewer: SupabaseClient;
  let team = '';
  const users: string[] = [];
  const now = Date.now();
  let t = now;
  const request = (p: Record<string, unknown>) => ({ id: newRequestId(), mode: 'ocean', from: 'KES-PLANT', to: 'NLRTM', readyAt: now + 3 * D, requiredAt: now + 30 * D, description: 'Refrigerators', pieces: 40, weightKg: 3200, volumeCbm: 60, incoterm: 'FOB', ...p });
  const refEvent = (type: string, body: Record<string, unknown>, ws: 'live' | null = 'live') => {
    const id = `ref-${tag}-${(t += 1000)}`;
    return { id, aggregateId: '_ref', shipmentId: '_ref', type, ...body, occurredAt: t, recordedAt: t, source: 'manual', actor: 'someone', ...(ws ? { ws } : {}) };
  };
  const store = async (docId: string, data: Record<string, unknown>) => {
    const w = await admin.from('docs').upsert({ team_id: team, collection: 'events', id: docId, data });
    if (w.error) throw w.error;
  };
  const leg = (mode: string, from: string, to: string) => ({ mode, from, to, transitH: 24 });

  const signIn = async (who: 'KES' | 'AUR' | 'viewer') => {
    const email = `pl-${who.toLowerCase()}-${tag}@example.test`;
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
  const lanesOf = async (c: SupabaseClient) => {
    const r = await c.rpc('portal_reference', { team });
    expect(r.error).toBeNull();
    return r.data as { lanes: { id: string; legs: Record<string, unknown>[] }[]; places: { id: string; name: string }[]; client?: { id: string; name: string } };
  };

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    const tm = await admin.from('teams').insert({ name: `Portal lanes ${tag}` }).select('id').single();
    if (tm.error) throw tm.error;
    team = tm.data.id;
    // the team's own site and client, then lanes in one batch, as importReference writes them
    await store(`live_bat_ref-${tag}`, {
      kind: 'batch',
      source: 'manual',
      label: 'fixture',
      events: [
        refEvent('REF_LOCATION_SET', { location: { id: 'KES-PLANT', name: 'Kestrel plant, Chakan', code: 'KESCH', kind: 'plant', country: 'IN', lat: 18.76, lon: 73.86, tz: 'Asia/Kolkata' } }),
        refEvent('REF_LOCATION_SET', { location: { id: 'OTHER-SITE', name: 'A site on no lane', code: 'OTH', kind: 'dc', country: 'IN', lat: 19, lon: 73, tz: 'Asia/Kolkata' } }),
        refEvent('REF_CLIENT_SET', { client: { id: 'KES', name: 'Kestrel Home Appliances Ltd', short: 'Kestrel', sla: 'premium' } }),
        refEvent('REF_LANE_SET', { lane: { id: 'KES-RTM', label: 'Kestrel export to Rotterdam', legs: [leg('road', 'KES-PLANT', 'INNSA'), leg('ocean', 'INNSA', 'NLRTM')], clients: ['KES'] } }),
        refEvent('REF_LANE_SET', { lane: { id: 'AUR-ONLY', label: 'Aurum air', legs: [leg('air', 'BOM', 'FRA')], clients: ['AUR'] } }),
        refEvent('REF_LANE_SET', { lane: { id: 'OPEN-ROAD', label: 'Pune to Gurugram', legs: [leg('road', 'PNQ', 'GGN')] } }),
      ],
    });
    // a lane in the sandbox never reaches the portal
    await store(`sandbox-lane-${tag}`, { kind: 'event', event: refEvent('REF_LANE_SET', { lane: { id: 'SANDBOX', label: 'Practice', legs: [leg('road', 'PNQ', 'BLR')] } }, null) });
    kes = await signIn('KES');
    aur = await signIn('AUR');
    viewer = await signIn('viewer');
  }, 60_000);

  afterAll(async () => {
    if (!admin) return;
    if (team) await admin.from('teams').delete().eq('id', team);
    for (const u of users) await admin.auth.admin.deleteUser(u);
  });

  test('a client user sees the live lanes open to their client, with places, and nothing internal', async () => {
    const r = await lanesOf(kes);
    expect(r.lanes.map((l) => l.id).sort()).toEqual(['KES-RTM', 'OPEN-ROAD']);
    expect(r.places.map((p) => p.id)).toEqual(['KES-PLANT']);
    expect(r.client).toEqual({ id: 'KES', name: 'Kestrel Home Appliances Ltd' });
    const text = JSON.stringify(r);
    for (const k of ['label', 'clients', 'transitH', 'sla', 'Kestrel export']) expect(text).not.toContain(k);
    expect(readPortalReference(r).lanes.length).toBe(2);
    expect((await lanesOf(aur)).lanes.map((l) => l.id).sort()).toEqual(['AUR-ONLY', 'OPEN-ROAD']);
    expect((await viewer.rpc('portal_reference', { team })).error).not.toBeNull();
    expect((await kes.from('team_reference').select('*')).data ?? []).toEqual([]);
  });

  test('a request on a lane open to the client is accepted; any other route is refused', async () => {
    const ok = await kes.rpc('request_portal_quote', { team, request: request({}) });
    expect(ok.error).toBeNull();
    expect((await kes.rpc('request_portal_quote', { team, request: request({ mode: 'road', from: 'PNQ', to: 'GGN' }) })).error).toBeNull();
    const refused = async (c: SupabaseClient, p: Record<string, unknown>) => (await c.rpc('request_portal_quote', { team, request: request(p) })).error?.message ?? '';
    expect(await refused(kes, { mode: 'air', from: 'BOM', to: 'FRA' })).toContain('no lane'); // closed to KES
    expect(await refused(aur, {})).toContain('no lane'); // closed to AUR
    expect(await refused(kes, { mode: 'road' })).toContain('no lane'); // the lane's main mode is sea
    expect(await refused(kes, { mode: 'road', from: 'PNQ', to: 'BLR' })).toContain('no lane'); // sandbox only
    expect(await refused(kes, { from: 'CNSHA', to: 'BHW' })).toContain('no lane'); // a sample route
  });

  test('a lane removed or closed later is refused; deleting its event folds the log again', async () => {
    await store(`live_lane-closed-${tag}`, { kind: 'event', event: refEvent('REF_LANE_SET', { lane: { id: 'OPEN-ROAD', label: 'Pune to Gurugram', legs: [leg('road', 'PNQ', 'GGN')], clients: ['AUR'] } }) });
    expect((await lanesOf(kes)).lanes.map((l) => l.id)).toEqual(['KES-RTM']);
    expect((await kes.rpc('request_portal_quote', { team, request: request({ mode: 'road', from: 'PNQ', to: 'GGN' }) })).error?.message).toContain('no lane');
    // an older state arriving late does not undo a newer one
    await store(`live_lane-stale-${tag}`, { kind: 'event', event: { ...refEvent('REF_LANE_SET', { lane: { id: 'OPEN-ROAD', label: 'old', legs: [leg('road', 'PNQ', 'GGN')] } }), recordedAt: now - D } });
    expect((await lanesOf(kes)).lanes.map((l) => l.id)).toEqual(['KES-RTM']);
    await store(`live_lane-removed-${tag}`, { kind: 'event', event: refEvent('REF_LANE_SET', { lane: { id: 'KES-RTM', label: 'x', legs: [leg('road', 'KES-PLANT', 'INNSA'), leg('ocean', 'INNSA', 'NLRTM')] }, removed: true }) });
    expect((await lanesOf(kes)).lanes).toEqual([]);
    expect((await kes.rpc('request_portal_quote', { team, request: request({}) })).error?.message).toContain('no lane');
    // a restore that takes the removal away brings the lane back
    expect((await admin.from('docs').delete().eq('team_id', team).eq('collection', 'events').eq('id', `live_lane-removed-${tag}`)).error).toBeNull();
    expect((await lanesOf(kes)).lanes.map((l) => l.id)).toEqual(['KES-RTM']);
  });
});
