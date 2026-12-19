// The Supabase provider against a real Supabase (the local stack: `pnpm supabase start`), proving issue #8:
// two signed-in users see each other's writes, a viewer cannot write, and another team sees nothing.
// Needs SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY (the local stack prints them);
// skipped without them. The service-role key is used only here, to create test users and teams.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { memberships, supabaseBackend } from '../../src/kernel/providers/supabase';
import type { Backend, RawDoc } from '../../src/kernel/store';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const run = !!(URL && ANON && SERVICE);
const tag = Math.random().toString(36).slice(2, 8);

const until = async (cond: () => boolean, ms = 8000) => {
  const t = Date.now();
  while (!cond()) {
    if (Date.now() - t > ms) return false;
    await new Promise((r) => setTimeout(r, 50));
  }
  return true;
};

describe.skipIf(!run)('Supabase backend', () => {
  let admin: SupabaseClient;
  const users: Record<string, { sb: SupabaseClient; id: string; backend?: Backend }> = {};
  let team = '';
  let other = '';

  const signIn = async (name: string) => {
    const email = `${name}-${tag}@example.test`;
    const password = `pw-${tag}-${name}-0123456789`;
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    const sb = createClient(URL!, ANON!, { auth: { persistSession: false, autoRefreshToken: false } });
    const s = await sb.auth.signInWithPassword({ email, password });
    if (s.error) throw s.error;
    await sb.realtime.setAuth(s.data.session!.access_token);
    users[name] = { sb, id: data.user!.id };
    return users[name];
  };

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    const [a, b, v, x] = [await signIn('ana'), await signIn('ben'), await signIn('vic'), await signIn('xan')];
    // ana creates the team (and so is its admin); the others are added the way an admin would
    // only an admin of a team, or someone the owner lists in team_founders, starts a team
    await admin.from('team_founders').upsert({ user_id: (await a.sb.auth.getSession()).data.session!.user.id });
    const t = await a.sb.rpc('create_team', { team_name: `Team ${tag}` });
    if (t.error) throw t.error;
    team = t.data as string;
    const add = await a.sb.from('memberships').insert([
      { team_id: team, user_id: b.id, role: 'contributor' },
      { team_id: team, user_id: v.id, role: 'viewer' },
    ]);
    if (add.error) throw add.error;
    // only an admin of a team, or someone the owner lists in team_founders, starts a team
    await admin.from('team_founders').upsert({ user_id: (await x.sb.auth.getSession()).data.session!.user.id });
    const o = await x.sb.rpc('create_team', { team_name: `Other ${tag}` });
    if (o.error) throw o.error;
    other = o.data as string;
    for (const n of ['ana', 'ben', 'vic', 'xan']) {
      const ms = await memberships(users[n].sb);
      expect(ms.length).toBe(1);
      users[n].backend = supabaseBackend(users[n].sb, ms[0]);
    }
  }, 60_000);

  afterAll(async () => {
    if (!admin) return;
    for (const u of Object.values(users)) {
      await u.sb.removeAllChannels();
      await admin.auth.admin.deleteUser(u.id);
    }
    await admin.from('teams').delete().in('id', [team, other].filter(Boolean));
  });

  const watch = (b: Backend, col: string) => {
    const box = { docs: [] as RawDoc[], loaded: false };
    const stop = b.subscribe(col, (d) => ((box.docs = d), (box.loaded = true)), () => {});
    return { box, stop };
  };
  // A live subscription takes a few seconds to attach; write throwaway telemetry until one arrives.
  let probe = 0;
  const live = async (b: Backend, writer: Backend) => {
    const w = watch(b, 'telemetry');
    const ok = await until(() => {
      if (w.box.docs.some((d) => d.id.startsWith('probe'))) return true;
      if (Date.now() % 1000 < 60) void writer.set(`telemetry/probe${++probe}`, { at: Date.now() });
      return false;
    }, 20_000);
    w.stop();
    return ok;
  };
  const ev = (id: string, shipmentId: string, extra: Record<string, unknown> = {}) => ({
    kind: 'event',
    event: { id, type: 'EXC_ACK', shipmentId, aggregateId: shipmentId, occurredAt: 1, recordedAt: 1, source: 'manual', actor: 'x', ws: 'live', ...extra },
  });

  test('two signed-in users see each other\'s writes, live', async () => {
    expect(await live(users.ben.backend!, users.ana.backend!)).toBe(true);
    const seen = watch(users.ben.backend!, 'events');
    expect(await until(() => seen.box.loaded)).toBe(true);
    await new Promise((r) => setTimeout(r, 3000)); // this channel's own subscription
    await users.ana.backend!.set('events/e1', ev('e1', 'S1'));
    expect(await until(() => seen.box.docs.some((d) => d.id === 'e1'))).toBe(true);
    seen.stop();
    const back = watch(users.ana.backend!, 'events');
    await new Promise((r) => setTimeout(r, 3000));
    await users.ben.backend!.set('events/e2', ev('e2', 'S2'));
    expect(await until(() => back.box.docs.some((d) => d.id === 'e2'))).toBe(true);
    back.stop();
  });

  test('the ws field comes back unchanged', async () => {
    const r = await users.vic.sb.from('docs').select('data').eq('team_id', team).eq('collection', 'events').eq('id', 'e1').single();
    expect((r.data!.data as { event: { ws: string } }).event.ws).toBe('live');
  });

  test('events are append-only: a repeat of an id is harmless and changes nothing', async () => {
    await users.ana.backend!.set('events/e1', ev('e1', 'S1'));
    await users.ben.backend!.set('events/e1', ev('e1', 'S1', { type: 'FORGED' }));
    const r = await users.ana.sb.from('docs').select('data').eq('team_id', team).eq('id', 'e1').single();
    expect((r.data!.data as { event: { type: string } }).event.type).toBe('EXC_ACK');
  });

  test('other collections can be updated by a contributor', async () => {
    await users.ana.backend!.set('staging/s1', { id: 's1', status: 'pending' });
    await users.ben.backend!.set('staging/s1', { id: 's1', status: 'posted' });
    const r = await users.ana.sb.from('docs').select('data').eq('team_id', team).eq('id', 's1').single();
    expect((r.data!.data as { status: string }).status).toBe('posted');
  });

  test('a viewer reads but cannot write or delete', async () => {
    const seen = watch(users.vic.backend!, 'events');
    expect(await until(() => seen.box.docs.some((d) => d.id === 'e1'))).toBe(true);
    seen.stop();
    await expect(users.vic.backend!.set('events/v1', ev('v1', 'S1'))).rejects.toMatchObject({ code: 'invalid_argument' });
    await expect(users.vic.backend!.set('staging/s1', { id: 's1', status: 'hacked' })).rejects.toMatchObject({ code: 'invalid_argument' });
    await expect(users.vic.backend!.del('staging/s1')).rejects.toMatchObject({ code: 'invalid_argument' });
  });

  test('another team sees nothing and cannot write into this one', async () => {
    const seen = watch(users.xan.backend!, 'events');
    expect(await until(() => seen.box.loaded)).toBe(true);
    // xan sees only his own team's log: the event of his joining it (#377), nothing of this team
    expect(seen.box.docs.every((d) => d.id.startsWith('live_evt_team_') && !JSON.stringify(d.data).includes(team))).toBe(true);
    seen.stop();
    const direct = await users.xan.sb.from('docs').select('id').eq('team_id', team);
    expect(direct.data).toEqual([]);
    const forged = await users.xan.sb.from('docs').insert({ team_id: team, collection: 'events', id: 'x1', data: ev('x1', 'S1') });
    expect(forged.error?.code).toBe('42501');
    const peek = await users.xan.sb.from('memberships').select('user_id').eq('team_id', team);
    expect(peek.data).toEqual([]);
  });

  test('someone not signed in sees nothing', async () => {
    const anon = createClient(URL!, ANON!, { auth: { persistSession: false } });
    const r = await anon.from('docs').select('id');
    expect(r.data ?? []).toEqual([]);
  });

  test('an event document is deleted only by an admin, once its shipment is archived with that event', async () => {
    await expect(users.ben.backend!.del('events/e2')).rejects.toMatchObject({ code: 'invalid_argument' });
    // a contributor neither writes archives nor compacts
    await expect(users.ben.backend!.set('archive/S2', { shipmentId: 'S2', events: [ev('e2', 'S2').event] })).rejects.toBeTruthy();
    // an archive that leaves the event out does not let even an admin delete it
    await users.ana.backend!.set('archive/S2', { shipmentId: 'S2', events: [] });
    await expect(users.ana.backend!.del('events/e2')).rejects.toMatchObject({ code: 'invalid_argument' });
    await users.ana.backend!.set('archive/S2', { shipmentId: 'S2', events: [ev('e2', 'S2').event] });
    await expect(users.ben.backend!.del('events/e2')).rejects.toMatchObject({ code: 'invalid_argument' });
    await users.ana.backend!.del('events/e2');
    const r = await users.ana.sb.from('docs').select('id').eq('team_id', team).eq('id', 'e2');
    expect(r.data).toEqual([]);
  });

  test('a viewer cannot promote themselves', async () => {
    const r = await users.vic.sb.from('memberships').update({ role: 'admin' }).eq('team_id', team).eq('user_id', users.vic.id).select();
    expect(r.data ?? []).toEqual([]);
    const ms = await memberships(users.vic.sb);
    expect(ms[0].role).toBe('viewer');
  });
});
