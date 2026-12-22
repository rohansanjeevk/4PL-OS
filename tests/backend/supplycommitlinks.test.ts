// Supplier commitment links (issue #760) against the local Supabase, with 20261222110000_supplier_commitment_portal.sql
// applied. A contributor makes a link for one supplier and one planning cycle; the supplier opens it with no sign-in,
// sees only the quantities asked of it (no customer, demand or cost), and replies; SUPPLY_COMMITMENT_SET lands in the
// live log with via 'portal' and the supplier as actor. A bad reply, a viewer making links, a supplier with no live
// source, a withdrawn link and an expired link are refused.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);

describe.skipIf(!(URL && ANON && SERVICE))('supplier commitment links', () => {
  let admin: SupabaseClient;
  let ana: SupabaseClient; // contributor
  let vic: SupabaseClient; // viewer
  let supplier: SupabaseClient; // not signed in
  let team = '';
  const users: string[] = [];
  const now = Date.now();
  const cycle = '2027-01';
  const grain = 'month';
  const asks = [
    { sku: 'A-1', site: 'DEL-W', period: '2027-01', asked: 400 },
    { sku: 'A-1', site: 'DEL-W', period: '2027-02', asked: 450 },
  ];
  const source = (id: string, ws: string, supplySource: Record<string, unknown>, removed = false) => ({
    id: `evt_src_${id}`, aggregateId: `_supply:${id}`, shipmentId: '_supply', type: 'SUPPLY_SOURCE_SET', supplySource, ...(removed ? { removed: true } : {}),
    occurredAt: now, recordedAt: now + Number(removed), source: 'manual', actor: 'ana', ws,
  });
  const put = async (id: string, event: Record<string, unknown>) => {
    const w = await admin.from('docs').insert({ team_id: team, collection: 'events', id, data: { kind: 'event', event }, written_by: users[0] });
    if (w.error) throw w.error;
  };
  const person = async (who: string, role: 'contributor' | 'viewer') => {
    const email = `scl-${who}-${tag}@example.test`;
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
  const src = (sku: string, site: string, name: string) => ({ sku, site, supplier: name, leadTimeD: 14, leadSpreadD: 2, moq: 0, perWeek: 200 });

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    const t = await admin.from('teams').insert({ name: `Supply commitment links ${tag}` }).select('id').single();
    if (t.error) throw t.error;
    team = t.data.id;
    ana = await person('ana', 'contributor');
    vic = await person('vic', 'viewer');
    supplier = createClient(URL!, ANON!, { auth: { persistSession: false } });
    await put(`live_evt_src_a_${tag}`, source(`a_${tag}`, 'live', src('A-1', 'DEL-W', 'Acme Castings')));
    await put(`live_evt_src_b_${tag}`, source(`b_${tag}`, 'live', src('B-1', 'DEL-W', 'Beta Polymers')));
    await put(`evt_src_c_${tag}`, source(`c_${tag}`, 'sandbox', src('C-1', 'DEL-W', 'Practice Ltd')));
    await put(`live_evt_src_d_${tag}`, source(`d_${tag}`, 'live', src('D-1', 'DEL-W', 'Gone Ltd')));
    await put(`live_evt_src_d2_${tag}`, source(`d2_${tag}`, 'live', src('D-1', 'DEL-W', 'Gone Ltd'), true));
  }, 60_000);

  afterAll(async () => {
    if (!admin) return;
    if (team) await admin.from('teams').delete().eq('id', team);
    for (const u of users) await admin.auth.admin.deleteUser(u);
  });

  let token = '';
  test('a contributor makes a link for a supplier with live sources; others get none', async () => {
    const r = await ana.rpc('create_supply_commit_link', { team, supplier: 'Acme Castings', cycle, grain, asks });
    expect(r.error).toBeNull();
    token = r.data as string;
    expect(token).toMatch(/^[A-Za-z0-9_-]{40,60}$/);
    expect((await vic.rpc('create_supply_commit_link', { team, supplier: 'Acme Castings', cycle, grain, asks })).error).not.toBeNull();
    expect((await supplier.rpc('create_supply_commit_link', { team, supplier: 'Acme Castings', cycle, grain, asks })).error).not.toBeNull();
    // asks for a SKU it does not supply, a sandbox source, a removed source
    expect((await ana.rpc('create_supply_commit_link', { team, supplier: 'Acme Castings', cycle, grain, asks: [{ sku: 'B-1', site: 'DEL-W', period: '2027-01', asked: 1 }] })).error?.message).toContain('no live supply source');
    expect((await ana.rpc('create_supply_commit_link', { team, supplier: 'Practice Ltd', cycle, grain, asks: [{ sku: 'C-1', site: 'DEL-W', period: '2027-01', asked: 1 }] })).error?.message).toContain('no live supply source');
    expect((await ana.rpc('create_supply_commit_link', { team, supplier: 'Gone Ltd', cycle, grain, asks: [{ sku: 'D-1', site: 'DEL-W', period: '2027-01', asked: 1 }] })).error?.message).toContain('no live supply source');
    // a bad period, a duplicate ask, extra fields dropped
    expect((await ana.rpc('create_supply_commit_link', { team, supplier: 'Acme Castings', cycle, grain, asks: [{ sku: 'A-1', site: 'DEL-W', period: '2027-01-04', asked: 1 }] })).error).not.toBeNull();
    expect((await ana.rpc('create_supply_commit_link', { team, supplier: 'Acme Castings', cycle, grain, asks: [asks[0], asks[0]] })).error?.message).toContain('twice');
    const rows = (await vic.from('supply_commit_links').select('token_hash, view').eq('team_id', team)).data ?? [];
    expect(rows.length).toBe(1);
    expect(rows[0].token_hash).not.toBe(token);
    expect((await supplier.from('supply_commit_links').select('*')).data ?? []).toEqual([]);
  });

  test('the supplier sees only the quantities asked of it', async () => {
    const r = await supplier.rpc('supply_commit_link_view', { token });
    expect(r.error).toBeNull();
    expect(r.data.state).toBe('open');
    expect(r.data.view).toMatchObject({ supplier: 'Acme Castings', cycle, grain, asks });
    expect(r.data.replies).toEqual([]);
    const text = JSON.stringify(r.data);
    for (const k of ['Beta', 'customer', 'cost', 'margin', 'B-1']) expect(text).not.toContain(k);
    // the supplier cannot read the log
    expect((await supplier.from('docs').select('id').eq('team_id', team)).data ?? []).toEqual([]);
  });

  test('the supplier replies; the commitments land in the live log as its own; bad replies are refused', async () => {
    const ask = (i: number) => ({ sku: asks[i].sku, site: asks[i].site, period: asks[i].period });
    expect((await supplier.rpc('supply_commit_link_answer', { token, replies: [] })).error?.message).toContain('at least one');
    expect((await supplier.rpc('supply_commit_link_answer', { token, replies: [{ sku: 'B-1', site: 'DEL-W', period: '2027-01', reply: 'confirmed', qty: 1 }] })).error).not.toBeNull();
    expect((await supplier.rpc('supply_commit_link_answer', { token, replies: [{ ...ask(0), reply: 'proposed', qty: 300 }] })).error).not.toBeNull();
    expect((await supplier.rpc('supply_commit_link_answer', { token, replies: [{ ...ask(0), reply: 'maybe', qty: 300 }] })).error).not.toBeNull();
    expect((await supplier.rpc('supply_commit_link_answer', { token, replies: [{ ...ask(0), reply: 'confirmed', qty: -1 }] })).error).not.toBeNull();
    expect((await supplier.rpc('supply_commit_link_answer', { token, replies: [{ ...ask(0), reply: 'confirmed', qty: 1 }, { ...ask(0), reply: 'confirmed', qty: 2 }] })).error).not.toBeNull();
    // extra fields (another supplier, another asked figure, a via) are ignored: those come from the link
    const r = await supplier.rpc('supply_commit_link_answer', {
      token,
      replies: [
        { ...ask(0), reply: 'confirmed', qty: 400, supplier: 'Beta Polymers', asked: 1, via: 'email' },
        { ...ask(1), reply: 'proposed', qty: 300, note: ' Furnace relining in February ' },
      ],
    });
    expect(r.error).toBeNull();
    const docs = (await admin.from('docs').select('data').eq('team_id', team).eq('collection', 'events').like('id', 'live_evt_scl_%')).data ?? [];
    expect(docs.length).toBe(1);
    expect(docs[0].data.kind).toBe('batch');
    const evs = docs[0].data.events;
    expect(evs).toHaveLength(2);
    for (const e of evs) expect(e).toMatchObject({ type: 'SUPPLY_COMMITMENT_SET', cycle, grain, supplier: 'Acme Castings', via: 'portal', ws: 'live', actor: 'supplier:Acme Castings', shipmentId: '_supply' });
    expect(evs[0]).toMatchObject({ ...ask(0), asked: 400, reply: 'confirmed', qty: 400 });
    expect(evs[1]).toMatchObject({ ...ask(1), asked: 450, reply: 'proposed', qty: 300, note: 'Furnace relining in February' });
    const v = await supplier.rpc('supply_commit_link_view', { token });
    expect(v.data.answers).toBe(1);
    expect(v.data.replies).toHaveLength(2);
  });

  test('a new link withdraws the old one; a withdrawn or expired link shows nothing', async () => {
    const fresh = (await ana.rpc('create_supply_commit_link', { team, supplier: 'Acme Castings', cycle, grain, asks })).data as string;
    expect((await supplier.rpc('supply_commit_link_view', { token })).error?.message).toContain('not valid');
    expect((await supplier.rpc('supply_commit_link_view', { token: fresh })).error).toBeNull();
    expect((await vic.rpc('revoke_supply_commit_link', { team, supplier: 'Acme Castings', cycle, grain })).error).not.toBeNull();
    expect((await ana.rpc('revoke_supply_commit_link', { team, supplier: 'Acme Castings', cycle, grain })).error).toBeNull();
    expect((await supplier.rpc('supply_commit_link_answer', { token: fresh, replies: [{ sku: 'A-1', site: 'DEL-W', period: '2027-01', reply: 'confirmed', qty: 400 }] })).error?.message).toContain('not valid');
    const late = (await ana.rpc('create_supply_commit_link', { team, supplier: 'Beta Polymers', cycle, grain, asks: [{ sku: 'B-1', site: 'DEL-W', period: '2027-01', asked: 10 }] })).data as string;
    await admin.from('supply_commit_links').update({ expires_at: new Date(now - 60_000).toISOString() }).eq('team_id', team).eq('supplier', 'Beta Polymers');
    expect((await supplier.rpc('supply_commit_link_view', { token: late })).error?.message).toContain('closed');
    expect((await supplier.rpc('supply_commit_link_view', { token: 'short' })).error?.message).toContain('incomplete');
  });
});
