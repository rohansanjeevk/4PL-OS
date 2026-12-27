// Supplier update links (issue #497) against the local Supabase, with 20261222030000_supplier_links.sql applied. A
// contributor makes a link for an imported purchase order; the supplier opens it with no sign-in, sees its own lines
// (no price, no other order), answers, and SUPPLIER_UPDATE lands in the live log; a bad answer, a viewer making links,
// an order not imported, a withdrawn link and an expired link are refused.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);
const D = 864e5;

describe.skipIf(!(URL && ANON && SERVICE))('supplier links', () => {
  let admin: SupabaseClient;
  let ana: SupabaseClient; // contributor
  let vic: SupabaseClient; // viewer
  let supplier: SupabaseClient; // not signed in
  let team = '';
  const users: string[] = [];
  const now = Date.now();
  const po = `ipo_${tag}a1`;
  const other = `ipo_${tag}b2`;
  const order = (id: string, ref: string, supplierName: string) => ({ id, ref, clientId: 'C1', supplier: supplierName, unitPrice: 999, lines: [{ line: 1, sku: 'A-1', description: 'Housing', qty: 100, dueAt: now + 10 * D, site: 'DEL-W', price: 4321 }, { line: 2, sku: 'A-2', description: 'Panel', qty: 50, dueAt: now + 12 * D, site: 'DEL-W' }] });
  const store = async (id: string, ws: string, pos: unknown[]) => {
    const event = { id: `evt_ipo_${id}`, aggregateId: `_inbound:${id}`, shipmentId: '_inbound', type: 'INBOUND_PO_IMPORTED', pos, occurredAt: now, recordedAt: now, source: 'manual', actor: 'ana', ws };
    const w = await admin.from('docs').insert({ team_id: team, collection: 'events', id: `${ws === 'live' ? 'live_' : ''}evt_ipo_${id}`, data: { kind: 'event', event }, written_by: users[0] });
    if (w.error) throw w.error;
  };
  const person = async (who: string, role: 'contributor' | 'viewer') => {
    const email = `sl-${who}-${tag}@example.test`;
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
    const t = await admin.from('teams').insert({ name: `Supplier links ${tag}` }).select('id').single();
    if (t.error) throw t.error;
    team = t.data.id;
    ana = await person('ana', 'contributor');
    vic = await person('vic', 'viewer');
    supplier = createClient(URL!, ANON!, { auth: { persistSession: false } });
    await store(`live-${tag}`, 'live', [order(po, 'PO-1', 'Acme Castings'), order(other, 'PO-2', 'Beta Polymers')]);
    await store(`sbx-${tag}`, 'sandbox', [order(`ipo_${tag}s3`, 'PO-S', 'Practice Ltd')]);
  }, 60_000);

  afterAll(async () => {
    if (!admin) return;
    if (team) await admin.from('teams').delete().eq('id', team);
    for (const u of users) await admin.auth.admin.deleteUser(u);
  });

  let token = '';
  test('a contributor makes a link for a live purchase order; others get none', async () => {
    const r = await ana.rpc('create_supplier_link', { team, po });
    expect(r.error).toBeNull();
    token = r.data as string;
    expect(token).toMatch(/^[A-Za-z0-9_-]{40,60}$/);
    expect((await vic.rpc('create_supplier_link', { team, po })).error).not.toBeNull();
    expect((await supplier.rpc('create_supplier_link', { team, po })).error).not.toBeNull();
    expect((await ana.rpc('create_supplier_link', { team, po: `ipo_${tag}s3` })).error?.message).toContain('no purchase order');
    expect((await ana.rpc('create_supplier_link', { team, po: 'ipo_nothere1' })).error?.message).toContain('no purchase order');
    const rows = (await vic.from('supplier_links').select('token_hash').eq('team_id', team)).data ?? [];
    expect(rows.length).toBe(1);
    expect(rows[0].token_hash).not.toBe(token);
    expect((await supplier.from('supplier_links').select('*')).data ?? []).toEqual([]);
  });

  test('the supplier sees its own lines from the log, with no price and no other order', async () => {
    const r = await supplier.rpc('supplier_link_view', { token });
    expect(r.error).toBeNull();
    expect(r.data.state).toBe('open');
    expect(r.data.view).toMatchObject({ po: 'PO-1', supplier: 'Acme Castings' });
    expect(r.data.view.lines).toEqual([
      { line: 1, sku: 'A-1', description: 'Housing', qty: 100, dueAt: now + 10 * D, site: 'DEL-W' },
      { line: 2, sku: 'A-2', description: 'Panel', qty: 50, dueAt: now + 12 * D, site: 'DEL-W' },
    ]);
    // Parse the reply and check the fields that must not leak are absent: searching the text for the prices
    // (999, 4321) fails whenever a timestamp in the reply happens to contain those digits (#1132, #1137).
    expect(Object.keys(r.data).sort()).toEqual(['answers', 'state', 'view']);
    expect(Object.keys(r.data.view).sort()).toEqual(['expiresAt', 'lines', 'po', 'supplier']);
    const keys: string[] = [];
    const values: unknown[] = [];
    const walk = (x: unknown): void => {
      if (Array.isArray(x)) {
        x.forEach(walk);
      } else if (x && typeof x === 'object') {
        Object.entries(x).forEach(([k, v]) => {
          keys.push(k);
          walk(v);
        });
      } else values.push(x);
    };
    walk(r.data);
    for (const k of ['price', 'unitPrice', 'clientId', 'id']) expect(keys).not.toContain(k);
    for (const v of [999, 4321, 'PO-2', 'Beta Polymers', 'C1', po, other]) expect(values).not.toContain(v);
  });

  test('the supplier answers; the update lands in the live log; bad answers are refused', async () => {
    expect((await supplier.rpc('supplier_link_answer', { token, updates: [] })).error?.message).toContain('at least one');
    expect((await supplier.rpc('supplier_link_answer', { token, updates: [{ line: 9, readyAt: now }] })).error).not.toBeNull();
    expect((await supplier.rpc('supplier_link_answer', { token, updates: [{ line: 1, qtyShipped: 1000 }] })).error).not.toBeNull();
    expect((await supplier.rpc('supplier_link_answer', { token, updates: [{ line: 1, readyAt: now + 900 * D }] })).error).not.toBeNull();
    expect((await supplier.rpc('supplier_link_answer', { token, updates: [{ line: 1, qtyShipped: 1 }, { line: 1, qtyShipped: 2 }] })).error).not.toBeNull();
    const r = await supplier.rpc('supplier_link_answer', { token, updates: [{ line: 1, readyAt: now + 3 * D, qtyShipped: 40, carrier: ' Safe Roadways ', reference: 'LR-1' }, { line: 2, readyAt: now + 11 * D + 0.4 }], note: 'Line 2 waits on paint' });
    expect(r.error).toBeNull();
    const docs = (await admin.from('docs').select('data').eq('team_id', team).eq('collection', 'events').like('id', 'live_evt_slink_%')).data ?? [];
    expect(docs.length).toBe(1);
    expect(docs[0].data.event).toMatchObject({
      type: 'SUPPLIER_UPDATE',
      poId: po,
      via: 'link',
      ws: 'live',
      actor: 'supplier:Acme Castings',
      note: 'Line 2 waits on paint',
      updates: [
        { line: 1, readyAt: now + 3 * D, qtyShipped: 40, carrier: 'Safe Roadways', reference: 'LR-1' },
        { line: 2, readyAt: now + 11 * D },
      ],
    });
    // a second word on the same link is allowed (the latest wins in the projection)
    expect((await supplier.rpc('supplier_link_answer', { token, updates: [{ line: 2, qtyShipped: 50 }] })).error).toBeNull();
    expect((await supplier.rpc('supplier_link_view', { token })).data.answers).toBe(2);
  });

  test('a new link withdraws the old one; a withdrawn or expired link shows nothing', async () => {
    const fresh = (await ana.rpc('create_supplier_link', { team, po })).data as string;
    expect((await supplier.rpc('supplier_link_view', { token })).error?.message).toContain('not valid');
    expect((await supplier.rpc('supplier_link_view', { token: fresh })).error).toBeNull();
    expect((await vic.rpc('revoke_supplier_link', { team, po })).error).not.toBeNull();
    expect((await ana.rpc('revoke_supplier_link', { team, po })).error).toBeNull();
    expect((await supplier.rpc('supplier_link_answer', { token: fresh, updates: [{ line: 1, qtyShipped: 1 }] })).error?.message).toContain('not valid');
    const late = (await ana.rpc('create_supplier_link', { team, po: other })).data as string;
    await admin.from('supplier_links').update({ expires_at: new Date(now - 60_000).toISOString() }).eq('team_id', team).eq('po_id', other);
    expect((await supplier.rpc('supplier_link_view', { token: late })).error?.message).toContain('closed');
    expect((await supplier.rpc('supplier_link_view', { token: 'short' })).error?.message).toContain('incomplete');
  });
});
