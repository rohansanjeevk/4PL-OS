// Separate data per client organisation (issue #106) against the local Supabase. A portal user of client A
// is not a team member: they read nothing of the team's stored documents, runs, files or members, and only
// A's live events from the client-safe copy, built from an allowlist with no money in it (rule 11) and no
// simulated events (rule 8). Internal members keep full access and may preview the copy.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { makePlan, creationEvent } from '../../src/kernel/sim';
import type { KernelEvent, ShipmentPlan } from '../../src/kernel/types';
import { handle } from '../../server/ai/handler';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);

// what a client may ever see, per event type; checked key by key, not by looking for known money fields
const BASE = ['id', 'aggregateId', 'shipmentId', 'type', 'occurredAt', 'recordedAt', 'source', 'ws'];
const ALLOWED: Record<string, string[]> = {
  SHIPMENT_CREATED: [...BASE, 'plan'],
  MILESTONE: [...BASE, 'classifier', 'code', 'legSeq', 'at', 'locationId', 'pod'],
  POD_UPLOADED: [...BASE, 'legSeq'],
  CLIENT_NOTICE_APPROVED: [...BASE, 'clientId', 'kind', 'subject', 'body', 'driftH', 'periodFrom', 'periodTo'],
};
const PLAN = ['ref', 'clientId', 'origin', 'destination', 'incoterm', 'weightKg', 'pieces', 'refs', 'legs', 'lines'];
const LEG = ['seq', 'mode', 'partyId', 'from', 'to', 'milestones', 'details'];
const REFS = ['PO', 'MBL', 'HBL', 'MAWB', 'HAWB', 'Container', 'LR'];
const DETAILS = ['vessel', 'voyage', 'container', 'flight', 'equipment', 'vehicle', 'lr', 'pallets'];
const LINE = ['sku', 'description', 'qty', 'needBy', 'site', 'po'];
const within = (o: object, keys: string[]) => Object.keys(o).every((k) => keys.includes(k));

describe.skipIf(!(URL && ANON && SERVICE))('client organisations: portal users see only their own, and no money', () => {
  let admin: SupabaseClient;
  let portal: SupabaseClient;
  let viewer: SupabaseClient;
  const now = Date.now();
  let team = '';
  const users: string[] = [];
  const ev = (e: Partial<KernelEvent> & { id: string; type: string; shipmentId: string }) =>
    ({ aggregateId: e.shipmentId, occurredAt: now - 3600_000, recordedAt: now - 3600_000, source: 'manual', actor: 'someone', ws: 'live', ...e }) as unknown as KernelEvent;
  const ship = (i: number, clientId: string, live = true) => {
    const p = makePlan(i, 61, now - 2 * 864e5);
    const plan: ShipmentPlan & Record<string, unknown> = JSON.parse(JSON.stringify(p.plan));
    plan.clientId = clientId;
    plan.ref = `4PL-${clientId}-${i}`;
    // fields that must never reach a client, planted where an open map would carry them along
    plan.costInr = 99999;
    plan.refs = { ...plan.refs, PO: `PO-${clientId}-${i}`, Margin: '31%' };
    plan.legs[0].details = { ...plan.legs[0].details, rateInr: 54321 };
    const id = `S${clientId}${i}${tag}`;
    const e = creationEvent(id, plan, now - 2 * 864e5);
    return (live ? { ...e, ws: 'live' } : e) as KernelEvent;
  };
  const a = ship(1, 'KES');
  const b = ship(2, 'AUR');
  const sandboxA = ship(3, 'KES', false);
  const ids = { a: a.shipmentId, b: b.shipmentId };
  const mineExpected: string[] = [];
  const signIn = async (role: 'portal' | 'viewer') => {
    const email = `${role}-${tag}@example.test`;
    const password = `pw-${tag}-${Math.random().toString(36).slice(2)}`;
    const u = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (u.error) throw u.error;
    users.push(u.data.user.id);
    if (role === 'portal') await admin.from('client_members').insert({ team_id: team, user_id: u.data.user.id, client_id: 'KES' });
    else await admin.from('memberships').insert({ team_id: team, user_id: u.data.user.id, role: 'viewer' });
    const c = createClient(URL!, ANON!, { auth: { persistSession: false } });
    const s = await c.auth.signInWithPassword({ email, password });
    if (s.error) throw s.error;
    return c;
  };

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    const t = await admin.from('teams').insert({ name: `Clients ${tag}` }).select('id').single();
    if (t.error) throw t.error;
    team = t.data.id;
    const batch = [
      a,
      b,
      sandboxA,
      ev({ id: `m-a-${tag}`, type: 'MILESTONE', shipmentId: ids.a, classifier: 'ACT', code: 'DEPARTED', legSeq: 1, at: now - 7200_000, locationId: a.type === 'SHIPMENT_CREATED' ? a.plan.origin : '', note: 'internal: carrier late again, chase their rep' } as never),
      ev({ id: `m-b-${tag}`, type: 'MILESTONE', shipmentId: ids.b, classifier: 'ACT', code: 'DEPARTED', legSeq: 1, at: now - 7200_000, locationId: 'INNSA' } as never),
      // a fractional time, as some writers produce: it must neither block the write nor be lost
      ev({ id: `pod-a-${tag}`, type: 'POD_UPLOADED', shipmentId: ids.a, legSeq: 1, recordedAt: now - 1000.42 } as never),
      ev({ id: `m-sand-${tag}`, type: 'MILESTONE', shipmentId: ids.a, classifier: 'ACT', code: 'ARRIVED', legSeq: 1, at: now, locationId: 'INNSA', ws: undefined } as never),
      // money: never for a client
      ev({ id: `inv-a-${tag}`, type: 'INVOICE_RECEIVED', shipmentId: ids.a, invoice: { id: 'i1', partyId: 'MAEU', number: 'X1', currency: 'USD', lines: [{ description: 'Ocean freight', amount: 1800 }], total: 1800 } } as never),
      ev({ id: `tr-a-${tag}`, type: 'TENDER_RESPONSE', shipmentId: ids.a, tenderId: 't1', loadId: 'L1', response: 'accepted', via: 'manual' } as never),
      ev({ id: `lp-a-${tag}`, type: 'LOAD_PLANNED', shipmentId: 'L1', load: { id: 'L1', clientId: 'KES', costInr: 120000 } } as never),
      ev({ id: `note-a-${tag}`, type: 'CLIENT_NOTICE_APPROVED', shipmentId: ids.a, clientId: 'KES', kind: 'delay', subject: 'Delay', body: 'Your shipment is 6 h late.', driftH: 6, by: 'rules' } as never),
      ev({ id: `note-b-${tag}`, type: 'CLIENT_NOTICE_APPROVED', shipmentId: '', clientId: 'AUR', kind: 'weekly', subject: 'Week', body: 'Aurum weekly', by: 'rules' } as never),
      // a notice naming the wrong client for the shipment is dropped
      ev({ id: `note-x-${tag}`, type: 'CLIENT_NOTICE_APPROVED', shipmentId: ids.b, clientId: 'KES', kind: 'delay', subject: 'x', body: 'x', by: 'rules' } as never),
    ];
    mineExpected.push(a.id, `m-a-${tag}`, `pod-a-${tag}`, `note-a-${tag}`);
    const w = await admin.from('docs').insert({ team_id: team, collection: 'events', id: `batch-${tag}`, data: { kind: 'batch', source: 'manual', label: 'fixture', events: batch } });
    if (w.error) throw w.error;
    portal = await signIn('portal');
    viewer = await signIn('viewer');
  }, 60_000);

  afterAll(async () => {
    if (!admin) return;
    if (team) await admin.from('teams').delete().eq('id', team);
    for (const u of users) await admin.auth.admin.deleteUser(u);
  });

  test("a portal user reads nothing of the team's own tables", async () => {
    for (const table of ['docs', 'memberships', 'teams', 'worker_runs', 'edi_files', 'notifications', 'action_links', 'shipment_clients', 'ai_calls']) {
      const { data } = await portal.from(table).select('*').limit(5);
      expect({ table, rows: data?.length ?? 0 }).toEqual({ table, rows: 0 });
    }
    const files = await portal.storage.from('edi').list(`${team}/inbox`);
    expect(files.data ?? []).toHaveLength(0);
  });

  test("they read only their own client's live events, and only allowed fields", async () => {
    const { data, error } = await portal.from('client_events').select('client_id, id, type, data').eq('team_id', team);
    expect(error).toBeNull();
    expect(data!.map((r) => r.id).sort()).toEqual([...mineExpected].sort());
    expect(data!.every((r) => r.client_id === 'KES')).toBe(true);
    for (const r of data!) {
      const e = r.data as Record<string, unknown>;
      expect({ type: r.type, ok: !!ALLOWED[r.type] && within(e, ALLOWED[r.type]) }).toEqual({ type: r.type, ok: true });
      expect(e.ws).toBe('live');
      if (r.type === 'SHIPMENT_CREATED') {
        const plan = e.plan as Record<string, unknown> & { refs: object; legs: Record<string, unknown>[]; lines?: object[] };
        expect(within(plan, PLAN)).toBe(true);
        expect(within(plan.refs, REFS)).toBe(true);
        expect(plan.legs.every((l) => within(l, LEG) && within(l.details as object, DETAILS))).toBe(true);
        expect((plan.lines ?? []).every((l) => within(l, LINE))).toBe(true);
      }
    }
    const raw = JSON.stringify(data);
    for (const bad of ['costInr', 'rateInr', 'Margin', '31%', 'internal:', 'someone']) expect({ bad, found: raw.includes(bad) }).toEqual({ bad, found: false });
  });

  test("a portal user cannot spend the team's Claude budget: the proxy refuses them", async () => {
    const { data } = await portal.auth.getSession();
    const env = { SUPABASE_URL: URL, SUPABASE_PUBLISHABLE_KEY: ANON, SUPABASE_SERVICE_ROLE_KEY: SERVICE, ANTHROPIC_API_KEY: 'never-called' };
    const r = await handle(new Request('http://x/api/ai', { method: 'POST', headers: { authorization: `Bearer ${data.session!.access_token}` }, body: JSON.stringify({ kind: 'text', prompt: 'hi', teamId: team }) }), env);
    expect(r.status).toBe(403);
  });

  test('a portal user cannot write, move themselves to another client, or rebuild the copy', async () => {
    const ins = await portal.from('client_events').insert({ team_id: team, client_id: 'KES', id: 'forged', type: 'MILESTONE', data: {}, recorded_at: 0 });
    expect(ins.error).not.toBeNull();
    const doc = await portal.from('docs').insert({ team_id: team, collection: 'events', id: 'forged', data: { kind: 'event', event: {} } });
    expect(doc.error).not.toBeNull();
    await portal.from('client_members').update({ client_id: 'AUR' }).eq('team_id', team);
    const { data: me } = await admin.from('client_members').select('client_id').eq('team_id', team).eq('user_id', users[0]);
    expect(me![0].client_id).toBe('KES');
    const rb = await portal.rpc('rebuild_client_events', { team });
    expect(rb.error).not.toBeNull();
  });

  test('a new event reaches the copy as it is written; internal members see every client', async () => {
    const later = ev({ id: `m-a2-${tag}`, type: 'MILESTONE', shipmentId: ids.a, classifier: 'EST', code: 'ARRIVED', legSeq: 1, at: now + 864e5, locationId: 'INNSA' } as never);
    await admin.from('docs').insert({ team_id: team, collection: 'events', id: later.id, data: { kind: 'event', event: later } });
    const { data } = await portal.from('client_events').select('id').eq('team_id', team).eq('id', later.id);
    expect(data).toHaveLength(1);
    const { data: all } = await viewer.from('client_events').select('client_id').eq('team_id', team);
    expect(new Set(all!.map((r) => r.client_id))).toEqual(new Set(['KES', 'AUR']));
    const { data: docs } = await viewer.from('docs').select('id').eq('team_id', team);
    expect(docs!.length).toBeGreaterThan(0);
  });

  test("an event stored before its shipment's creation is copied by a rebuild", async () => {
    const c = ship(4, 'KES');
    const early = ev({ id: `m-c-${tag}`, type: 'MILESTONE', shipmentId: c.shipmentId, classifier: 'ACT', code: 'DEPARTED', legSeq: 1, at: now - 3600_000, locationId: 'INNSA' } as never);
    await admin.from('docs').insert({ team_id: team, collection: 'events', id: early.id, data: { kind: 'event', event: early } });
    await admin.from('docs').insert({ team_id: team, collection: 'events', id: c.id, data: { kind: 'event', event: c } });
    const before = await portal.from('client_events').select('id').eq('team_id', team).eq('id', early.id);
    expect(before.data).toHaveLength(0);
    const n = await admin.rpc('rebuild_client_events', { team });
    expect(n.error).toBeNull();
    const after = await portal.from('client_events').select('id').eq('team_id', team).eq('id', early.id);
    expect(after.data).toHaveLength(1);
  });
});
