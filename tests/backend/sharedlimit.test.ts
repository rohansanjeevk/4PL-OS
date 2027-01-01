// The limit all agents share, held by the database (#1464, 20270101090000_shared_limit_check.sql) against the local
// Supabase: a live document with a step taken alone says what it spends, and two people's pages that write in the same
// instant, each fitting alone and not together, end with one of them refused.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);

describe.skipIf(!(URL && ANON && SERVICE))('the limit all agents share, in the database', () => {
  let admin: SupabaseClient;
  let team = '';
  const users: string[] = [];
  const who: Record<string, { c: SupabaseClient; id: string }> = {};
  const now = Date.now();
  let n = 0;

  const person = async (name: string, role: 'admin' | 'contributor') => {
    const email = `sl-${name}-${tag}@example.test`;
    const password = `pw-${tag}-${Math.random().toString(36).slice(2)}`;
    const u = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (u.error) throw u.error;
    users.push(u.data.user.id);
    await admin.from('memberships').insert({ team_id: team, user_id: u.data.user.id, role });
    const c = createClient(URL!, ANON!, { auth: { persistSession: false } });
    const s = await c.auth.signInWithPassword({ email, password });
    if (s.error) throw s.error;
    who[name] = { c, id: u.data.user.id };
  };
  const ev = (type: string, extra: Record<string, unknown> = {}, live = true) =>
    ({ id: `e${++n}_${tag}`, aggregateId: 'A1', shipmentId: '_agents', type, occurredAt: now, recordedAt: now, source: 'manual', actor: 'system', ...(live ? { ws: 'live' } : {}), ...extra });
  const done = (inr: number, live = true) => ev('AGENT_DONE', { alone: true, moneyInr: inr }, live);
  const put = (name: string, events: ReturnType<typeof ev>[], stamp?: number, id = `live_d${++n}_${tag}`) =>
    who[name].c.from('docs').insert({ team_id: team, collection: 'events', id, data: { kind: 'batch', source: 'agent', label: 'x', events, ...(stamp != null ? { aloneInr: stamp } : {}) }, written_by: who[name].id });

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    const t = await admin.from('teams').insert({ name: `Shared limit ${tag}` }).select('id').single();
    if (t.error) throw t.error;
    team = t.data.id;
    await person('ana', 'admin');
    await person('ben', 'contributor');
    await person('cat', 'contributor');
  }, 60_000);

  afterAll(async () => {
    if (!admin) return;
    if (team) await admin.from('teams').delete().eq('id', team);
    for (const u of users) await admin.auth.admin.deleteUser(u);
  });

  test('with no limit set, nothing spends alone; what spends nothing, and the sandbox, are untouched', async () => {
    expect((await put('ben', [done(100)], 100)).error?.message).toMatch(/No limit shared/);
    expect((await put('ben', [ev('NOTE_ADDED')])).error).toBeNull();
    expect((await put('ben', [done(100, false)])).error).toBeNull();
    expect((await put('ben', [ev('OPS_ACTED_ALONE', { approved: [] })])).error).toBeNull();
  });

  test('a live step taken alone must say what it spends, and cannot say less than its own amount', async () => {
    const set = ev('AGENT_SHARED_LIMIT_SET', { perDayInr: 1000, actor: who.ana.id });
    expect((await who.ana.c.from('docs').insert({ team_id: team, collection: 'events', id: `live_${set.id}`, data: { kind: 'event', event: set }, written_by: who.ana.id })).error).toBeNull();
    expect((await put('ben', [done(100)])).error?.message).toMatch(/must say what it spends/);
    expect((await put('ben', [ev('TENDER_SENT')])).error?.message).toMatch(/must say what it spends/);
    // stated as nothing, its own 1,200 still counts and passes the 1,000
    expect((await put('ben', [done(1200)], 0)).error?.message).toMatch(/would pass/);
  });

  test('two pages that write in the same instant, each fitting alone and not together: one is refused', async () => {
    const [a, b] = await Promise.all([put('ben', [done(600)], 600), put('cat', [done(600)], 600)]);
    expect([a.error, b.error].filter(Boolean)).toHaveLength(1);
    expect((a.error ?? b.error)?.message).toMatch(/would pass the ₹1000/);
    // what is left still goes, and no more
    expect((await put('ben', [done(300)], 300)).error).toBeNull();
    expect((await put('cat', [done(200)], 200)).error?.message).toMatch(/would pass/);
  });

  test('a document written again counts once', async () => {
    const id = `live_again_${tag}`;
    const evs = [ev('OPS_ACTED_ALONE', { approved: ['m1'] })];
    const first = await put('ben', evs, 100, id);
    expect(first.error).toBeNull();
    const again = await who.ben.c.from('docs').upsert({ team_id: team, collection: 'events', id, data: { kind: 'batch', source: 'agent', label: 'x', events: evs, aloneInr: 100 }, written_by: who.ben.id }, { onConflict: 'team_id,collection,id', ignoreDuplicates: true });
    expect(again.error).toBeNull();
  });

  test('only an admin raises the limit', async () => {
    const raise = ev('AGENT_SHARED_LIMIT_SET', { perDayInr: 1e9, actor: who.ben.id, recordedAt: now + 1 });
    expect((await who.ben.c.from('docs').insert({ team_id: team, collection: 'events', id: `live_${raise.id}`, data: { kind: 'event', event: raise }, written_by: who.ben.id })).error).toBeTruthy();
    expect((await put('cat', [done(200)], 200)).error?.message).toMatch(/would pass/);
  });
});
