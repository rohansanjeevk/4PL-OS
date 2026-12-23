// The 30-day purge of empty self-serve sign-ups (issue #495, second slice) against the local Supabase, with
// 20261222140000_signup_purge.sql applied. Teams are started through the real start_shipper_team, so their setup is
// what sign-up writes (plus the world news records the scheduled worker writes into every team), then their sign-up is moved back in time with the service role. An empty team past 30 days is
// deleted with its memberships, recorded in signup_purges, and its team_signups row is kept; a team holding a
// document (sandbox included), a team with a marketplace request, a young team, a team moved to Starter and a team set up by hand are kept; nobody
// signed in can run the purge or read its record.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { startShipperTeam } from '../../src/kernel/providers/supabase';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);
const DAY = 24 * 3600_000;

describe.skipIf(!(URL && ANON && SERVICE))('sign-up purge', () => {
  let admin: SupabaseClient;
  const users: string[] = [];
  const teams: string[] = [];
  const made: Record<string, { c: SupabaseClient; id: string; team: string }> = {};

  const signUp = async (who: string) => {
    const email = `sp-${who}-${tag}@example.test`;
    const password = `pw-${tag}-${Math.random().toString(36).slice(2)}`;
    const u = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (u.error) throw u.error;
    users.push(u.data.user.id);
    const c = createClient(URL!, ANON!, { auth: { persistSession: false } });
    const s = await c.auth.signInWithPassword({ email, password });
    if (s.error) throw s.error;
    const team = await startShipperTeam(c, `Purge ${who} ${tag}`);
    teams.push(team);
    return { c, id: u.data.user.id, team };
  };
  const age = async (team: string, days: number) => {
    const r = await admin.from('team_signups').update({ created_at: new Date(Date.now() - days * DAY).toISOString() }).eq('team_id', team);
    if (r.error) throw r.error;
  };
  const exists = async (team: string) => ((await admin.from('teams').select('id').eq('id', team)).data ?? []).length === 1;

  let byHand = '';
  let purged: { team_id: string; team_name: string; signed_up_at: string }[] = [];

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    const o = await admin.from('signup_settings').update({ open: true }).eq('id', true);
    if (o.error) throw o.error;
    for (const who of ['empty', 'sandbox', 'market', 'young', 'starter']) made[who] = await signUp(who);
    await age(made.empty.team, 31);
    await age(made.sandbox.team, 31);
    await age(made.market.team, 31);
    await age(made.young.team, 29);
    await age(made.starter.team, 31);
    // a sample event written in the sandbox (a plain id, no ws) by the team's own admin
    const w = await made.sandbox.c.from('docs').insert({ team_id: made.sandbox.team, collection: 'events', id: `evt_sample_${tag}`, data: { kind: 'event', event: { id: `evt_sample_${tag}`, type: 'SLA_SET', recordedAt: 1 } }, written_by: made.sandbox.id });
    if (w.error) throw w.error;
    // what the worker's world news scan writes into every team, sandbox and live: not the team's own data
    const scan = (live: boolean) => {
      const id = `evt_gdelt_scan_${live ? 'l' : 's'}_${tag}`;
      return { team_id: made.empty.team, collection: 'events', id: live ? `live_${id}` : id, data: { kind: 'event', event: { id, aggregateId: '_news', shipmentId: '_news', type: 'NEWS_SCAN', scan: { to: 1 }, occurredAt: 1, recordedAt: 1, source: 'system', actor: 'system', ...(live ? { ws: 'live' } : {}) } }, written_by: made.empty.id };
    };
    const ns = await admin.from('docs').insert([scan(true), scan(false)]);
    if (ns.error) throw ns.error;
    const mr = await admin.from('market_requests').insert({ id: `mr_${tag}purge`, team_id: made.market.team, request: { lane: 'x' }, modes: ['road'], created_by: made.market.id, closes_at: new Date(Date.now() + 7 * DAY).toISOString() });
    if (mr.error) throw mr.error;
    const up = await admin.rpc('set_team_plan', { team: made.starter.team, plan: 'starter' });
    if (up.error) throw up.error;
    const t = await admin.from('teams').insert({ name: `By hand ${tag}`, kind: 'shipper' }).select('id').single();
    if (t.error) throw t.error;
    byHand = t.data.id;
    teams.push(byHand);
  }, 90_000);

  afterAll(async () => {
    if (!admin) return;
    await admin.from('signup_settings').update({ open: false }).eq('id', true);
    for (const t of teams) await admin.from('teams').delete().eq('id', t);
    for (const u of users) await admin.auth.admin.deleteUser(u);
  });

  test('nobody signed in can run the purge or read its record', async () => {
    const r = await made.empty.c.rpc('purge_empty_signups');
    expect(r.error).not.toBeNull();
    const anon = createClient(URL!, ANON!, { auth: { persistSession: false } });
    expect((await anon.rpc('purge_empty_signups')).error).not.toBeNull();
    expect(await exists(made.empty.team)).toBe(true);
  });

  test('an empty self-serve team past 30 days, holding only its setup and the worker’s news records, is deleted with its memberships, and recorded', async () => {
    const r = await admin.rpc('purge_empty_signups');
    expect(r.error).toBeNull();
    purged = (r.data ?? []) as typeof purged;
    expect(purged.map((p) => p.team_id)).toContain(made.empty.team);
    expect(purged.find((p) => p.team_id === made.empty.team)?.team_name).toBe(`Purge empty ${tag}`);
    expect(await exists(made.empty.team)).toBe(false);
    expect((await admin.from('memberships').select('user_id').eq('user_id', made.empty.id)).data).toEqual([]);
    expect((await admin.from('docs').select('id').eq('team_id', made.empty.team)).data).toEqual([]);
    const rec = await admin.from('signup_purges').select('team_id, team_name, signup_id').eq('team_id', made.empty.team);
    expect(rec.data?.length).toBe(1);
    expect(rec.data?.[0].signup_id).not.toBeNull();
    // the sign-up row stays, so the address's rate limit still holds
    const s = await admin.from('team_signups').select('team_id, user_id').eq('id', rec.data![0].signup_id);
    expect(s.data).toEqual([{ team_id: null, user_id: made.empty.id }]);
    // the person's sign-in is not deleted
    expect((await admin.auth.admin.getUserById(made.empty.id)).data.user?.id).toBe(made.empty.id);
    expect((await made.empty.c.from('signup_purges').select('team_id')).data ?? []).toEqual([]);
  });

  test('a team holding a document, a team with a marketplace request, a young team, a team moved to Starter and a team set up by hand are kept', async () => {
    const ids = purged.map((p) => p.team_id);
    for (const t of [made.sandbox.team, made.market.team, made.young.team, made.starter.team, byHand]) {
      expect(ids).not.toContain(t);
      expect(await exists(t)).toBe(true);
    }
    expect((await admin.from('memberships').select('role').eq('team_id', made.sandbox.team)).data).toEqual([{ role: 'admin' }]);
  });

  test('running it again deletes nothing more of these', async () => {
    const r = await admin.rpc('purge_empty_signups');
    expect(r.error).toBeNull();
    const ids = ((r.data ?? []) as { team_id: string }[]).map((p) => p.team_id);
    for (const t of [made.empty.team, made.sandbox.team, made.market.team, made.young.team, made.starter.team, byHand]) expect(ids).not.toContain(t);
  });
});
