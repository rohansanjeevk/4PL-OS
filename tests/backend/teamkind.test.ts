// The kind of team (issue #494) against the local Supabase, with 20261220100000_team_kind.sql applied. A team is a
// 4PL unless made as a shipper; create_team takes the kind and refuses any other; a member reads the kind through the
// provider's `teamKind`, which reads a 4PL team when the row cannot be read; members cannot change it.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { teamKind } from '../../src/kernel/providers/supabase';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);

describe.skipIf(!(URL && ANON && SERVICE))('team kind', () => {
  let admin: SupabaseClient;
  let ana: SupabaseClient; // a founder
  const users: string[] = [];
  const teams: string[] = [];

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    const email = `tk-ana-${tag}@example.test`;
    const password = `pw-${tag}-${Math.random().toString(36).slice(2)}`;
    const u = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (u.error) throw u.error;
    users.push(u.data.user.id);
    await admin.from('team_founders').insert({ user_id: u.data.user.id });
    ana = createClient(URL!, ANON!, { auth: { persistSession: false } });
    const s = await ana.auth.signInWithPassword({ email, password });
    if (s.error) throw s.error;
  }, 60_000);

  afterAll(async () => {
    if (!admin) return;
    for (const t of teams) await admin.from('teams').delete().eq('id', t);
    for (const u of users) await admin.auth.admin.deleteUser(u);
  });

  test('a team is a 4PL by default, a shipper when made as one, and nothing else', async () => {
    const a = await ana.rpc('create_team', { team_name: `Kind 4pl ${tag}` });
    expect(a.error).toBeNull();
    teams.push(a.data as string);
    const b = await ana.rpc('create_team', { team_name: `Kind shipper ${tag}`, team_kind: 'shipper' });
    expect(b.error).toBeNull();
    teams.push(b.data as string);
    expect((await ana.rpc('create_team', { team_name: `Kind bad ${tag}`, team_kind: 'carrier' })).error).not.toBeNull();
    expect(await teamKind(ana, a.data as string)).toBe('4pl');
    expect(await teamKind(ana, b.data as string)).toBe('shipper');
  });

  test('a team that cannot be read reads as a 4PL; members cannot change the kind', async () => {
    const outsider = createClient(URL!, ANON!, { auth: { persistSession: false } });
    expect(await teamKind(outsider, teams[1])).toBe('4pl');
    await ana.from('teams').update({ kind: '4pl' }).eq('id', teams[1]);
    expect(await teamKind(ana, teams[1])).toBe('shipper');
  });
});
