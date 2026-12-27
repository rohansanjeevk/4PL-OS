// Database access rules (20261219050000_access_rules.sql) against the local Supabase: admin-only events and authors,
// archive and compaction rights, who may start a team, and the EDI file size limit.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);

describe.skipIf(!(URL && ANON && SERVICE))('database access rules', () => {
  let admin: SupabaseClient;
  let team = '';
  const teams: string[] = [];
  const users: string[] = [];
  const who: Record<string, { c: SupabaseClient; id: string }> = {};
  const now = Date.now();

  const person = async (name: string, role?: 'admin' | 'contributor' | 'viewer') => {
    const email = `ar-${name}-${tag}@example.test`;
    const password = `pw-${tag}-${Math.random().toString(36).slice(2)}`;
    const u = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (u.error) throw u.error;
    users.push(u.data.user.id);
    if (role) await admin.from('memberships').insert({ team_id: team, user_id: u.data.user.id, role });
    const c = createClient(URL!, ANON!, { auth: { persistSession: false } });
    const s = await c.auth.signInWithPassword({ email, password });
    if (s.error) throw s.error;
    who[name] = { c, id: u.data.user.id };
    return who[name];
  };
  const ev = (id: string, type: string, actor: string, extra: Record<string, unknown> = {}) =>
    ({ id, aggregateId: 'S1', shipmentId: 'S1', type, occurredAt: now, recordedAt: now, source: 'manual', actor, ws: 'live', ...extra });
  const put = (name: string, collection: string, id: string, data: unknown) =>
    who[name].c.from('docs').insert({ team_id: team, collection, id, data, written_by: who[name].id });
  const event = (name: string, e: ReturnType<typeof ev>) => put(name, 'events', `live_${e.id}`, { kind: 'event', event: e });

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    const t = await admin.from('teams').insert({ name: `Access rules ${tag}` }).select('id').single();
    if (t.error) throw t.error;
    team = t.data.id;
    teams.push(team);
    await person('ana', 'admin');
    await person('ben', 'contributor');
    await person('out');
  }, 60_000);

  afterAll(async () => {
    if (!admin) return;
    for (const t of teams) await admin.from('teams').delete().eq('id', t);
    for (const u of users) await admin.auth.admin.deleteUser(u);
  });

  test('a contributor cannot store an admin-only event; an admin can', async () => {
    expect((await event('ben', ev(`e_rate_b_${tag}`, 'FX_RATE_SET', who.ben.id))).error).toBeTruthy();
    expect((await event('ben', ev(`e_sens_b_${tag}`, 'SENSOR_LIMITS_SET', who.ben.id, { scope: 'client' }))).error).toBeTruthy();
    expect((await event('ana', ev(`e_rate_a_${tag}`, 'FX_RATE_SET', who.ana.id))).error).toBeNull();
    // a batch with one admin-only event in it is refused whole
    const batch = { kind: 'batch', events: [ev(`e_ok_${tag}`, 'NOTE_ADDED', who.ben.id), ev(`e_bad_${tag}`, 'SLA_SET', who.ben.id)] };
    expect((await put('ben', 'events', `live_batch_${tag}`, batch)).error).toBeTruthy();
  });

  test("only an admin sets or removes a client's standing rule for the one plan; a contributor keeps a wish (#1452)", async () => {
    const rule = { id: `r_${tag}`, clientId: 'KES', kind: 'carrier', value: 'MAEU', want: false };
    for (const on of [true, false]) {
      expect((await event('ben', ev(`e_rule_b_${on}_${tag}`, 'PLAN_RULE_SET', who.ben.id, { rule, on, note: 'n' }))).error).toBeTruthy();
      expect((await event('ana', ev(`e_rule_a_${on}_${tag}`, 'PLAN_RULE_SET', who.ana.id, { rule, on, note: 'n' }))).error).toBeNull();
    }
    expect((await event('ben', ev(`e_wish_k_${tag}`, 'PLAN_WISH_KEPT', who.ben.id))).error).toBeNull();
    expect((await event('ben', ev(`e_wish_d_${tag}`, 'PLAN_WISH_DROPPED', who.ben.id))).error).toBeNull();
    // everyone on the team still reads the rule
    const read = await who.ben.c.from('docs').select('id').eq('team_id', team).eq('id', `live_e_rule_a_true_${tag}`);
    expect(read.data).toHaveLength(1);
  });

  test('a contributor stores day-to-day events, under their own name or a system label', async () => {
    expect((await event('ben', ev(`e_note_${tag}`, 'NOTE_ADDED', who.ben.id))).error).toBeNull();
    expect((await event('ben', ev(`e_sys_${tag}`, 'NOTE_ADDED', 'system'))).error).toBeNull();
    expect((await event('ben', ev(`e_sens_s_${tag}`, 'SENSOR_LIMITS_SET', who.ben.id, { scope: 'shipment' }))).error).toBeNull();
  });

  test('only an admin adds, uses or removes a small app; everyone still reads it (#1462)', async () => {
    const app = { appId: `app_${tag}`, versionId: `v_${tag}` };
    const cases: [string, Record<string, unknown>][] = [
      ['APP_VERSION_ADDED', { ...app, def: { title: 'A', reads: ['shipments'], code: 'function app() {}' } }],
      ['APP_VERSION_USED', app],
      ['APP_REMOVED', app],
      ['APP_REMOVED', { appId: app.appId }],
    ];
    for (const [i, [type, extra]] of cases.entries()) {
      expect((await event('ben', ev(`e_app_b_${i}_${tag}`, type, who.ben.id, extra))).error).toBeTruthy();
      expect((await event('ana', ev(`e_app_a_${i}_${tag}`, type, who.ana.id, extra))).error).toBeNull();
    }
    const read = await who.ben.c.from('docs').select('id').eq('team_id', team).like('id', `live_e_app_a_%_${tag}`);
    expect(read.data).toHaveLength(cases.length);
  });

  test('an event cannot name another person as its author', async () => {
    expect((await event('ben', ev(`e_imp_${tag}`, 'NOTE_ADDED', who.ana.id))).error).toBeTruthy();
    expect((await event('ana', ev(`e_imp2_${tag}`, 'NOTE_ADDED', who.ben.id))).error).toBeTruthy();
  });

  test('only an admin sets the limit all agents share (#1464)', async () => {
    expect((await event('ben', ev(`e_shared_b_${tag}`, 'AGENT_SHARED_LIMIT_SET', who.ben.id, { perDayInr: 1e9 }))).error).toBeTruthy();
    expect((await event('ana', ev(`e_shared_a_${tag}`, 'AGENT_SHARED_LIMIT_SET', who.ana.id, { perDayInr: 5000 }))).error).toBeNull();
  });

  test('only an admin writes archives and compacts, and only what the archive holds', async () => {
    const e = ev(`e_arch_${tag}`, 'NOTE_ADDED', who.ben.id, { aggregateId: `SA-${tag}`, shipmentId: `SA-${tag}` });
    expect((await event('ben', e)).error).toBeNull();
    expect((await put('ben', 'archive', `SA-${tag}`, { shipmentId: `SA-${tag}`, events: [e] })).error).toBeTruthy();
    // an archive without the event does not let it go
    expect((await put('ana', 'archive', `SA-${tag}`, { shipmentId: `SA-${tag}`, events: [] })).error).toBeNull();
    const gone = () => admin.from('docs').select('id').eq('team_id', team).eq('id', `live_${e.id}`);
    await who.ana.c.from('docs').delete().eq('team_id', team).eq('id', `live_${e.id}`);
    expect((await gone()).data).toHaveLength(1);
    // a contributor cannot rewrite the archive either
    await who.ben.c.from('docs').update({ data: { shipmentId: `SA-${tag}`, events: [e] } }).eq('team_id', team).eq('id', `SA-${tag}`);
    await who.ben.c.from('docs').delete().eq('team_id', team).eq('id', `live_${e.id}`);
    expect((await gone()).data).toHaveLength(1);
    // with the event archived, a contributor still cannot delete it; an admin can
    const up = await who.ana.c.from('docs').update({ data: { shipmentId: `SA-${tag}`, events: [e] }, written_by: who.ana.id }).eq('team_id', team).eq('id', `SA-${tag}`);
    expect(up.error).toBeNull();
    await who.ben.c.from('docs').delete().eq('team_id', team).eq('id', `live_${e.id}`);
    expect((await gone()).data).toHaveLength(1);
    await who.ana.c.from('docs').delete().eq('team_id', team).eq('id', `live_${e.id}`);
    expect((await gone()).data).toHaveLength(0);
  });

  test('only a team admin or a listed founder starts a team; a client user never', async () => {
    const r1 = await who.out.c.rpc('create_team', { team_name: `Nope ${tag}` });
    expect(r1.error?.message).toMatch(/Only an admin/);
    const r2 = await who.ben.c.rpc('create_team', { team_name: `Nope ${tag}` });
    expect(r2.error).toBeTruthy();
    const r3 = await who.ana.c.rpc('create_team', { team_name: `Second ${tag}` });
    expect(r3.error).toBeNull();
    teams.push(r3.data as string);
    await admin.from('team_founders').insert({ user_id: who.out.id });
    const r4 = await who.out.c.rpc('create_team', { team_name: `Founded ${tag}` });
    expect(r4.error).toBeNull();
    teams.push(r4.data as string);
    // a founder who is also a client portal user is still refused
    const kes = await person('kes');
    await admin.from('team_founders').insert({ user_id: kes.id });
    const cm = await admin.from('client_members').insert({ team_id: team, user_id: kes.id, client_id: 'KES' });
    expect(cm.error).toBeNull();
    const r5 = await kes.c.rpc('create_team', { team_name: `Nope ${tag}` });
    expect(r5.error).toBeTruthy();
    // and nobody but the service role reads or adds founders
    expect((await who.ana.c.from('team_founders').insert({ user_id: who.ben.id })).error).toBeTruthy();
    expect((await who.ana.c.from('team_founders').select('user_id')).data ?? []).toEqual([]);
  });

  test('the EDI bucket refuses files over 5 MB', async () => {
    const b = await admin.storage.getBucket('edi');
    expect(b.error).toBeNull();
    expect(b.data?.file_size_limit).toBe(5 * 1024 * 1024);
  });
});
