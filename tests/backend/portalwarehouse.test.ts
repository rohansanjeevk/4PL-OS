// The warehouse in the client portal (#516, slice 4) against the local Supabase, with
// 20261224150000_warehouse_portal.sql applied: a client user reads only its own warehouse, in named fields; sends a notice
// and a dispatch request through the two database functions only; and what it reads is what the warehouse's log says.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { customerView, pickListFromRequest, projectWms, type WmsEvent } from '../../src/kernel/wms';
import { requestPortalDispatch, sendPortalNotice } from '../../src/kernel/providers/supabase';
import type { KernelEvent } from '../../src/kernel/types';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 10).padEnd(8, '0');
const D = 864e5;

describe.skipIf(!(URL && ANON && SERVICE))('client portal: the warehouse', () => {
  let admin: SupabaseClient, kes: SupabaseClient, aur: SupabaseClient, nwa: SupabaseClient, staff: SupabaseClient, viewer: SupabaseClient;
  let team = '';
  const users: string[] = [];
  const start = Date.now() - 3600_000;
  let n = 0;

  const signIn = async (who: string, member: { role: string } | { client: string }) => {
    const email = `pw-${who}-${tag}@example.test`;
    const password = `pw-${tag}-${Math.random().toString(36).slice(2)}`;
    const u = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (u.error) throw u.error;
    users.push(u.data.user.id);
    const add = 'role' in member ? await admin.from('memberships').insert({ team_id: team, user_id: u.data.user.id, role: member.role }) : await admin.from('client_members').insert({ team_id: team, user_id: u.data.user.id, client_id: member.client });
    if (add.error) throw add.error;
    const c = createClient(URL!, ANON!, { auth: { persistSession: false } });
    const s = await c.auth.signInWithPassword({ email, password });
    if (s.error) throw s.error;
    return c;
  };
  const live = (e: WmsEvent, extra: Record<string, unknown> = {}) => {
    const id = `w${++n}-${tag}`;
    const t = start + n * 1000;
    return { ...e, id, aggregateId: '_wms:x', shipmentId: '_wms', occurredAt: t, recordedAt: t, source: 'manual', actor: 'someone', ws: 'live', ...extra };
  };
  const put = async (sb: SupabaseClient, ...events: ReturnType<typeof live>[]) => {
    for (const event of events) {
      const r = await sb.from('docs').insert({ team_id: team, collection: 'events', id: `live_${event.id}`, data: { kind: 'event', event } });
      if (r.error) throw new Error(r.error.message);
    }
  };
  const copyOf = async (c: SupabaseClient) => ((await c.from('client_events').select('client_id, data').eq('team_id', team).order('recorded_at')).data ?? []) as { client_id: string; data: KernelEvent }[];
  const logOf = async () => ((await admin.from('docs').select('data').eq('team_id', team).eq('collection', 'events')).data ?? []).map((d) => d.data.event as KernelEvent);
  const customer = (customerId: string, name: string): WmsEvent => ({ type: 'WMS_CUSTOMER_SET', customerId, name, site: 'BHW', storagePalletDayInr: 20, inboundPalletInr: 100 });
  const lines = [{ sku: 'LAMP', pallets: 2, units: 40 }];

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    const t = await admin.from('teams').insert({ name: `Portal warehouse ${tag}` }).select('id').single();
    if (t.error) throw t.error;
    team = t.data.id;
    kes = await signIn('kes', { client: 'KES' });
    aur = await signIn('aur', { client: 'AUR' });
    nwa = await signIn('nwa', { client: 'NWA' });
    staff = await signIn('staff', { role: 'contributor' });
    viewer = await signIn('viewer', { role: 'viewer' });
    await put(
      admin,
      live({ type: 'WMS_SITE_SET', site: 'BHW', aisles: 1, bays: 4, levels: 2 }),
      live(customer('KES', 'Kestrel'), { margin: 0.4, costInr: 7 }),
      live(customer('AUR', 'Aurum')),
      live(customer('NWA', 'Northwind'), { simulated: true }),
    );
    await put(
      staff,
      live({ type: 'WMS_ASN_SET', asnId: 'n-kes', customerId: 'KES', ref: 'PO 1', expectedAt: start, lines }),
      live({ type: 'WMS_ASN_SET', asnId: 'n-aur', customerId: 'AUR', ref: 'PO 1', expectedAt: start, lines }),
      live({ type: 'WMS_RECEIVED', asnId: 'n-kes', at: start, lines, note: 'private note' }),
      live({ type: 'WMS_RECEIVED', asnId: 'n-aur', at: start, lines }),
      live({ type: 'WMS_PUTAWAY', asnId: 'n-kes', sku: 'LAMP', location: 'A01-01-1', at: start + 1 }),
      live({ type: 'WMS_PUTAWAY', asnId: 'n-aur', sku: 'LAMP', location: 'A01-01-2', at: start + 1 }),
      // names another client's notice: it reaches nobody
      live({ type: 'WMS_ASN_SET', asnId: 'n-aur', customerId: 'KES', ref: 'PO stolen', expectedAt: start, lines }),
    );
  }, 60_000);

  afterAll(async () => {
    if (!admin) return;
    if (team) await admin.from('teams').delete().eq('id', team);
    for (const u of users) await admin.auth.admin.deleteUser(u);
  });

  test('each customer reads its own warehouse only, in named fields', async () => {
    const mine = await copyOf(kes);
    expect(new Set(mine.map((x) => x.client_id))).toEqual(new Set(['KES']));
    expect(mine.map((x) => x.data.type).sort()).toEqual(['WMS_ASN_SET', 'WMS_CUSTOMER_SET', 'WMS_PUTAWAY', 'WMS_RECEIVED']);
    const text = JSON.stringify(mine);
    for (const no of ['Aurum', 'n-aur', 'PO stolen', 'private note', 'margin', 'costInr', 'someone', 'WMS_SITE_SET']) expect(text).not.toContain(no);
    expect(JSON.stringify(await copyOf(aur))).not.toContain('Kestrel');
    // a practice customer has no copy
    expect(await copyOf(nwa)).toEqual([]);
    expect((await kes.from('warehouse_refs').select('*')).data).toEqual([]);
  });

  test('a notice is sent once, for the sender’s own client whatever it says', async () => {
    const notice = { sendId: `${tag}aa`, ref: 'PO 2', expectedAt: Date.now() + D, lines: [{ sku: 'RUG', pallets: 1, units: 5 }], customerId: 'AUR' };
    await sendPortalNotice(kes, team, notice);
    await sendPortalNotice(kes, team, notice);
    await sendPortalNotice(kes, team, { ...notice, sendId: `${tag}ab`, ref: ' po 2 ', lines: [{ sku: 'RUG', pallets: 3, units: 15 }] });
    const st = projectWms(await logOf());
    const sent = [...st.asns.values()].filter((a) => a.from === 'customer');
    expect(sent.length).toBe(1);
    expect(sent[0]).toMatchObject({ customerId: 'KES', status: 'expected', lines: [{ sku: 'RUG', pallets: 3, units: 15 }] });
    expect(JSON.stringify(await copyOf(aur))).not.toContain('RUG');
  });

  test('bad notices, a received reference, another client’s id and people who are not its customers are refused', async () => {
    const good = { sendId: `${tag}ba`, ref: 'PO 5', expectedAt: Date.now() + D, lines: [{ sku: 'RUG', pallets: 1, units: 5 }] };
    const no = async (c: SupabaseClient, x: object, why: RegExp) => expect(sendPortalNotice(c, team, { ...good, ...x } as never)).rejects.toThrow(why);
    await no(kes, { ref: 'PO 1' }, /already received/);
    await no(kes, { ref: ' ' }, /reference/);
    await no(kes, { lines: [] }, /line/);
    await no(kes, { lines: [{ sku: 'RUG', pallets: 1.5, units: 5 }] }, /whole pallets/);
    await no(kes, { lines: [{ sku: 'RUG', pallets: 1, units: '5' }] }, /line/);
    await no(kes, { expectedAt: Date.now() - 30 * D }, /day/);
    await no(kes, { sendId: 'x' }, /id/);
    await no(aur, { sendId: `${tag}aa` }, /again/);
    await no(nwa, {}, /does not store/);
    await no(staff, {}, /client user/);
    await no(viewer, {}, /client user/);
    expect((await kes.from('docs').insert({ team_id: team, collection: 'events', id: `forged-${tag}`, data: {} })).error).not.toBeNull();
    expect((await kes.rpc('copy_client_events', { team, data: {} })).error).not.toBeNull();
  });

  test('a dispatch request waits for the warehouse, and the customer reads the answer', async () => {
    const ask = (id: string, units: number) => ({ requestId: `dr_${tag}${id}`, orderRef: `SO ${id}`, wantedAt: Date.now() + D, note: 'To the Pune store', lines: [{ sku: 'LAMP', units }] });
    await requestPortalDispatch(kes, team, ask('a', 15));
    await requestPortalDispatch(kes, team, ask('a', 15));
    await requestPortalDispatch(kes, team, ask('b', 99));
    await expect(requestPortalDispatch(aur, team, ask('a', 15))).rejects.toThrow(/again/);
    await expect(requestPortalDispatch(kes, team, ask('c', 0))).rejects.toThrow(/units/);
    await expect(requestPortalDispatch(staff, team, ask('d', 1))).rejects.toThrow(/client user/);
    let st = projectWms(await logOf());
    expect([...st.requests.keys()].sort()).toEqual([`dr_${tag}a`, `dr_${tag}b`]);
    expect(st.pallets.size).toBe(2);
    const at = { recordedAt: Date.now() + 1000, occurredAt: Date.now() + 1000 };
    await put(staff, live(pickListFromRequest(st, st.requests.get(`dr_${tag}a`)!), at), live({ type: 'WMS_DISPATCH_DECLINED', requestId: `dr_${tag}b`, reason: 'Only 40 are stored' }, at));
    st = projectWms(await logOf());
    expect(st.refused.map((x) => x.type)).toEqual(['WMS_ASN_SET']); // the one written to another client's notice above

    const from = start - 10 * D, to = Date.now() + 2000;
    const copy = (await copyOf(kes)).map((x) => x.data);
    const portal = customerView(copy, 'KES', from, to, 'customer copy');
    expect(portal).toEqual(customerView(await logOf(), 'KES', from, to));
    expect(portal.requests.find((r) => r.orderRef === 'SO b')).toMatchObject({ status: 'declined', reason: 'Only 40 are stored' });
    expect(portal.requests.find((r) => r.orderRef === 'SO a')?.status).toBe('open');
    expect(JSON.stringify(await copyOf(aur))).not.toContain('Pune');
  });

  test('a copy that missed an event is filled in by a rebuild', async () => {
    await put(staff, live({ type: 'WMS_PUTAWAY', asnId: 'n-late', sku: 'LAMP', location: 'A01-04-1', at: start }), live({ type: 'WMS_ASN_SET', asnId: 'n-late', customerId: 'AUR', ref: 'PO late', expectedAt: start, lines }));
    const count = async () => (await copyOf(aur)).filter((x) => (x.data as unknown as { asnId?: string }).asnId === 'n-late').length;
    expect(await count()).toBe(1);
    expect((await admin.rpc('rebuild_client_events', { team })).error).toBeNull();
    expect(await count()).toBe(2);
  });
});
