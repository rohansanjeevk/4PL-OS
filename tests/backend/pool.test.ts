// Pooled data store (issue #546) against the local Supabase, with 20261222070000_pooled_store.sql applied. Six teams
// agree to share benchmarks; five send rows and a seventh team, which shares nothing, sees the pooled figure only once
// five teams and twenty prices stand behind it. A team that has not agreed, a viewer, a resend within the hour and
// rows carrying anything beyond the agreed values are refused; nobody reads the pool's tables; a withdrawal deletes
// the team's rows and drops the figure below the threshold. A contributor cannot change the agreement.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);

describe.skipIf(!(URL && ANON && SERVICE))('pooled data store', () => {
  let admin: SupabaseClient;
  const teams: string[] = [];
  const users: string[] = [];
  const members: SupabaseClient[] = []; // one contributor per team
  let viewer: SupabaseClient; // viewer in team 0
  const now = Date.now();
  const lane = `West ${tag}`;

  const consent = async (i: number, on: boolean, at: number, id: string) => {
    const event = { id: `evt_share_${id}`, aggregateId: '_sharing:x', shipmentId: '_sharing', type: 'DATA_SHARING_SET', uses: { benchmarks: on, marketplace: false, models: false, lessons: false }, termsVersion: '1.0', occurredAt: at, recordedAt: at, source: 'manual', actor: 'admin', ws: 'live' };
    const w = await admin.from('docs').insert({ team_id: teams[i], collection: 'events', id: `live_evt_share_${id}`, data: { kind: 'event', event }, written_by: users[i] });
    if (w.error) throw w.error;
  };
  const batch = (price: number, n = 5, values: Record<string, unknown> = {}) => ({
    use: 'benchmarks',
    termsVersion: '1.0',
    consentFrom: 0,
    madeAt: now,
    rows: [{ use: 'benchmarks', mode: 'road', from: lane, to: 'North India', week: '2026-W50', n, values: { series: 'Load tenders', unit: 'trip: 32 ft MXL', priceInr: price, ...values } }],
  });
  const person = async (team: string, who: string, role: 'contributor' | 'viewer') => {
    const email = `pool-${who}-${tag}@example.test`;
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
  const ours = async (c: SupabaseClient) => ((await c.rpc('pool_benchmarks')).data ?? []).filter((r: { from_region: string }) => r.from_region === lane);

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    for (let i = 0; i < 7; i++) {
      const t = await admin.from('teams').insert({ name: `Pool ${tag} ${i}` }).select('id').single();
      if (t.error) throw t.error;
      teams.push(t.data.id);
      members.push(await person(t.data.id, `m${i}`, 'contributor'));
    }
    viewer = await person(teams[0], 'v', 'viewer');
    for (let i = 0; i < 6; i++) await consent(i, true, now - 60_000, `${tag}_${i}`);
  }, 120_000);

  afterAll(async () => {
    if (!admin) return;
    for (const t of teams) await admin.from('teams').delete().eq('id', t);
    for (const u of users) await admin.auth.admin.deleteUser(u);
  });

  test('a team that has not agreed, and a viewer, cannot send', async () => {
    expect((await members[6].rpc('pool_contribute', { team: teams[6], batch: batch(1) })).error?.message).toContain('not agreed');
    expect((await viewer.rpc('pool_contribute', { team: teams[0], batch: batch(1) })).error?.message).toContain('contributor or admin');
    expect((await members[1].rpc('pool_contribute', { team: teams[0], batch: batch(1) })).error).not.toBeNull();
  });

  test('rows carrying more than the agreed values, or too few records, are refused', async () => {
    expect((await members[5].rpc('pool_contribute', { team: teams[5], batch: batch(50000, 5, { client: 'Acme' }) })).error?.message).toContain('does not share');
    expect((await members[5].rpc('pool_contribute', { team: teams[5], batch: batch(50000, 2) })).error?.message).toContain('fewer than 3');
    expect((await members[5].rpc('pool_contribute', { team: teams[5], batch: { ...batch(50000), termsVersion: '0.9' } })).error?.message).toContain('other terms');
  });

  test('a pooled figure shows only once five teams and twenty prices stand behind it', async () => {
    for (let i = 0; i < 4; i++) expect((await members[i].rpc('pool_contribute', { team: teams[i], batch: batch(50000 + i * 2000 + (i === 3 ? 789 : 0)) })).data).toBe(1);
    expect(await ours(members[6])).toEqual([]);
    expect((await members[4].rpc('pool_contribute', { team: teams[4], batch: batch(58000) })).data).toBe(1);
    const rows = await ours(members[6]);
    expect(rows).toHaveLength(1);
    // the quarter point 56,789 comes back at two significant figures, like the shared rows
    expect(rows[0]).toMatchObject({ teams: 5, prices: 25, price_inr: 54000, low_inr: 52000, high_inr: 57000 });
    expect((await createClient(URL!, ANON!, { auth: { persistSession: false } }).rpc('pool_benchmarks')).error).not.toBeNull();
  });

  test('a resend within the hour is refused; the pool tables are not readable', async () => {
    expect((await members[0].rpc('pool_contribute', { team: teams[0], batch: batch(1) })).error?.message).toContain('less than an hour');
    expect((await members[0].schema('pool').from('rows').select('*')).data ?? []).toEqual([]);
  });

  test('a team sees its own standing only', async () => {
    const s = (await members[0].rpc('pool_status', { team: teams[0] })).data as { use: string; rows_held: number; consented_from: string | null }[];
    expect(s.find((r) => r.use === 'benchmarks')).toMatchObject({ rows_held: 1 });
    expect(s.find((r) => r.use === 'models')?.consented_from).toBeNull();
    expect((await members[1].rpc('pool_status', { team: teams[0] })).error).not.toBeNull();
  });

  test('a withdrawal deletes the team’s rows and the figure falls below the threshold', async () => {
    await consent(2, false, now - 1000, `${tag}_off`);
    expect(await ours(members[6])).toEqual([]);
    expect((await members[2].rpc('pool_withdraw', { team: teams[2] })).data).toBe(1);
    const s = (await members[2].rpc('pool_status', { team: teams[2] })).data as { use: string; rows_held: number; withdrawn_at: string | null }[];
    expect(s.find((r) => r.use === 'benchmarks')).toMatchObject({ rows_held: 0 });
    expect(s.find((r) => r.use === 'benchmarks')?.withdrawn_at).not.toBeNull();
    expect((await members[2].rpc('pool_contribute', { team: teams[2], batch: batch(1) })).error?.message).toContain('not agreed');
  });

  test('a contributor cannot change the agreement', async () => {
    const event = { id: `evt_share_bad_${tag}`, aggregateId: '_sharing:x', shipmentId: '_sharing', type: 'DATA_SHARING_SET', uses: { benchmarks: true, marketplace: true, models: true, lessons: true }, termsVersion: '1.0', occurredAt: now, recordedAt: now, source: 'manual', actor: users[6], ws: 'live' };
    const w = await members[6].from('docs').insert({ team_id: teams[6], collection: 'events', id: `live_evt_share_bad_${tag}`, data: { kind: 'event', event }, written_by: users[6] });
    expect(w.error).not.toBeNull();
  });
});
