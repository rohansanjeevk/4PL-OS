// Self-serve sign-up and plans (issue #495) against the local Supabase, with 20261222120000_shipper_signup_plans.sql
// applied. Sign-up is closed until the owner opens it (signup_settings); then a person with a verified email and no team starts a NEW shipper team, is its admin, and the team starts on
// the Free plan in its live log; a second sign-up, a member of another team and a too-short name are refused; the new
// admin sees no other team's data, cannot move its own plan, and cannot invite a second person on Free; once the
// 4PL OS team moves it to Starter (service role), the invitation goes through.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { SIGNUP_CLOSED, startShipperTeam, teamKind } from '../../src/kernel/providers/supabase';
import { projectPlan } from '../../src/kernel/plans';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);

describe.skipIf(!(URL && ANON && SERVICE))('shipper sign-up and plans', () => {
  let admin: SupabaseClient;
  let sam: SupabaseClient; // signs up
  let otto: SupabaseClient; // already on another team
  let samId = '';
  let team = '';
  let other = '';
  const users: string[] = [];
  const teams: string[] = [];

  const person = async (who: string) => {
    const email = `su-${who}-${tag}@example.test`;
    const password = `pw-${tag}-${Math.random().toString(36).slice(2)}`;
    const u = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (u.error) throw u.error;
    users.push(u.data.user.id);
    const c = createClient(URL!, ANON!, { auth: { persistSession: false } });
    const s = await c.auth.signInWithPassword({ email, password });
    if (s.error) throw s.error;
    return { c, id: u.data.user.id };
  };
  const liveEvents = async (c: SupabaseClient, t: string) => {
    const { data, error } = await c.from('docs').select('data').eq('team_id', t).eq('collection', 'events');
    if (error) throw error;
    return (data ?? []).flatMap((d) => {
      const x = d.data as { kind?: string; event?: Record<string, unknown>; events?: Record<string, unknown>[] };
      return x.kind === 'event' && x.event ? [x.event] : x.kind === 'batch' ? (x.events ?? []) : [];
    }) as { type: string; ws?: string; recordedAt?: number; plan?: string; via?: string }[];
  };

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    const t = await admin.from('teams').insert({ name: `Other 4PL ${tag}` }).select('id').single();
    if (t.error) throw t.error;
    other = t.data.id;
    teams.push(other);
    const s = await person('sam');
    sam = s.c;
    samId = s.id;
    const o = await person('otto');
    otto = o.c;
    await admin.from('memberships').insert({ team_id: other, user_id: o.id, role: 'admin' });
    const w = await admin.from('docs').insert({ team_id: other, collection: 'events', id: `live_evt_secret_${tag}`, data: { kind: 'event', event: { id: `evt_secret_${tag}`, type: 'SLA_SET', ws: 'live', recordedAt: 1 } }, written_by: o.id });
    if (w.error) throw w.error;
  }, 60_000);

  const setOpen = async (open: boolean) => {
    const r = await admin.from('signup_settings').update({ open }).eq('id', true);
    if (r.error) throw r.error;
  };

  afterAll(async () => {
    if (!admin) return;
    await setOpen(false);
    for (const t of teams) await admin.from('teams').delete().eq('id', t);
    for (const u of users) await admin.auth.admin.deleteUser(u);
  });

  test('sign-up is closed by default, and nobody signed in can open it or read it', async () => {
    await expect(startShipperTeam(sam, `Sam Early ${tag}`)).rejects.toThrow(SIGNUP_CLOSED);
    expect((await sam.from('signup_settings').select('open')).data ?? []).toEqual([]);
    await sam.from('signup_settings').update({ open: true }).eq('id', true);
    await expect(startShipperTeam(sam, `Sam Early ${tag}`)).rejects.toThrow(SIGNUP_CLOSED);
    expect((await sam.from('memberships').select('team_id').eq('user_id', samId)).data).toEqual([]);
    await setOpen(true);
  });

  test('a too-short company name is refused', async () => {
    expect((await sam.rpc('start_shipper_team', { team_name: ' x ' })).error).not.toBeNull();
  });

  test('sign-up makes a new shipper team with the person as admin, on the Free plan', async () => {
    team = await startShipperTeam(sam, `Sam Shipper ${tag}`);
    teams.push(team);
    expect(team).toMatch(/^[0-9a-f-]{36}$/);
    expect(await teamKind(sam, team)).toBe('shipper');
    const m = await sam.from('memberships').select('team_id, role').eq('user_id', samId);
    expect(m.data).toEqual([{ team_id: team, role: 'admin' }]);
    const plan = projectPlan(await liveEvents(sam, team));
    expect(plan?.plan).toBe('free');
    expect(plan?.selfServe).toBe(true);
    expect((await sam.rpc('team_plan', { team })).data).toBe('free');
  });

  test('a second sign-up and a member of another team are refused', async () => {
    await expect(startShipperTeam(sam, `Sam Again ${tag}`)).rejects.toThrow(/already on a team/);
    await expect(startShipperTeam(otto, `Otto Shipper ${tag}`)).rejects.toThrow(/already on a team/);
    const anon = createClient(URL!, ANON!, { auth: { persistSession: false } });
    expect((await anon.rpc('start_shipper_team', { team_name: `Nobody ${tag}` })).error).not.toBeNull();
  });

  test('the new team sees no other team’s data', async () => {
    expect(await liveEvents(sam, other)).toEqual([]);
    const t = await sam.from('teams').select('id');
    expect((t.data ?? []).map((r) => r.id)).toEqual([team]);
  });

  test('a self-serve team’s admin cannot move its own plan', async () => {
    const now = Date.now();
    const event = { id: `evt_plan_${tag}`, aggregateId: '_plan:x', shipmentId: '_plan', type: 'TEAM_PLAN_SET', plan: 'growth', occurredAt: now, recordedAt: now, source: 'manual', actor: samId, ws: 'live' };
    const w = await sam.from('docs').insert({ team_id: team, collection: 'events', id: `live_evt_plan_${tag}`, data: { kind: 'event', event }, written_by: samId });
    expect(w.error).not.toBeNull();
    expect((await sam.rpc('team_plan', { team })).data).toBe('free');
    expect((await sam.rpc('set_team_plan', { team, plan: 'growth' })).error).not.toBeNull();
  });

  test('the plan cannot be archived and compacted out of the log', async () => {
    const live = await sam.from('docs').select('id, data').eq('team_id', team).eq('collection', 'events');
    const doc = (live.data ?? []).find((d) => (d.data as { event?: { type?: string } }).event?.type === 'TEAM_PLAN_SET');
    expect(doc).toBeTruthy();
    const ev = (doc!.data as { event: Record<string, unknown> }).event;
    await sam.from('docs').insert({ team_id: team, collection: 'archive', id: String(ev.shipmentId), data: { events: [ev] }, written_by: samId });
    await sam.from('docs').delete().eq('team_id', team).eq('collection', 'events').eq('id', doc!.id);
    expect((await sam.rpc('team_plan', { team })).data).toBe('free');
  });

  test('another team’s plan is not readable', async () => {
    expect((await otto.rpc('team_plan', { team })).data).toBeNull();
  });

  test('Free has room for one person; Starter, set by the 4PL OS team, for three', async () => {
    const r1 = await sam.rpc('invite_person', { team, email: `su-new1-${tag}@example.test`, role: 'contributor' });
    expect(r1.error?.message).toMatch(/Free plan has room for 1 person/);
    const up = await admin.rpc('set_team_plan', { team, plan: 'starter' });
    expect(up.error).toBeNull();
    expect((await sam.rpc('team_plan', { team })).data).toBe('starter');
    expect((await sam.rpc('invite_person', { team, email: `su-new1-${tag}@example.test`, role: 'contributor' })).error).toBeNull();
    expect((await sam.rpc('invite_person', { team, email: `su-new2-${tag}@example.test`, role: 'viewer' })).error).toBeNull();
    // inviting the same address again is not a new person
    expect((await sam.rpc('invite_person', { team, email: `su-new2-${tag}@example.test`, role: 'contributor' })).error).toBeNull();
    const r4 = await sam.rpc('invite_person', { team, email: `su-new3-${tag}@example.test`, role: 'viewer' });
    expect(r4.error?.message).toMatch(/Starter plan has room for 3 people/);
    const plan = projectPlan(await liveEvents(sam, team));
    expect(plan?.plan).toBe('starter');
  });

  test('a team with no plan has no people limit', async () => {
    expect((await otto.rpc('team_plan', { team: other })).data).toBeNull();
    for (const i of [1, 2, 3, 4]) expect((await otto.rpc('invite_person', { team: other, email: `su-o${i}-${tag}@example.test`, role: 'viewer' })).error).toBeNull();
  });
});
