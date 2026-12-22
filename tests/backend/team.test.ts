// Running the team in the app (issue #377) against the local Supabase, with 20261219010000_team_admin.sql applied.
// An admin invites a person, who gets the role given when their account is made; someone with an account joins at
// once; a contributor cannot see the people or call the functions; the last admin cannot be removed or demoted;
// every change is an event in the live log. The Edge Function's handler runs here against the same database.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { readTeamPeople } from '../../src/kernel/team';
import { handleTeam } from '../../server/team/edge';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);

describe.skipIf(!(URL && ANON && SERVICE))('the team panel: invite, roles, removal', () => {
  let admin: SupabaseClient;
  let ana: SupabaseClient; // the team's admin
  let anaToken = '';
  let cy: SupabaseClient; // a contributor
  let team = '';
  const ids: Record<string, string> = {};
  const emailOf = (who: string) => `team-${who}-${tag}@example.test`;

  const account = async (who: string) => {
    const password = `pw-${tag}-${Math.random().toString(36).slice(2)}`;
    const u = await admin.auth.admin.createUser({ email: emailOf(who), password, email_confirm: true });
    if (u.error) throw u.error;
    ids[who] = u.data.user.id;
    const c = createClient(URL!, ANON!, { auth: { persistSession: false } });
    const s = await c.auth.signInWithPassword({ email: emailOf(who), password });
    if (s.error) throw s.error;
    return { c, token: s.data.session!.access_token };
  };
  const people = async (c: SupabaseClient) => readTeamPeople((await c.rpc('team_people', { team })).data);
  const log = async () => {
    const r = await admin.from('docs').select('id, data').eq('team_id', team).eq('collection', 'events').like('id', 'live_evt_team_%');
    return (r.data ?? []).map((d) => d.data.event as { type: string; email?: string; role?: string; previous?: string; clientId?: string; ws: string; actor: string; id: string }).sort((a, b) => (a.id < b.id ? -1 : 1));
  };

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    const a = await account('ana');
    ana = a.c;
    anaToken = a.token;
    // only an admin of a team, or someone the owner lists in team_founders, starts a team
    await admin.from('team_founders').upsert({ user_id: (await ana.auth.getSession()).data.session!.user.id });
    const t = await ana.rpc('create_team', { team_name: `Team admin ${tag}` });
    if (t.error) throw t.error;
    team = t.data as string;
    cy = (await account('cy')).c;
    await account('dee'); // has an account, not on the team
    const add = await ana.rpc('invite_person', { team, email: emailOf('cy'), role: 'contributor' });
    expect(add.error).toBeNull();
    expect(add.data).toBe('added');
  }, 60_000);

  afterAll(async () => {
    if (!admin) return;
    if (team) await admin.from('teams').delete().eq('id', team);
    const all = await admin.auth.admin.listUsers({ perPage: 1000 });
    for (const u of all.data?.users ?? []) if (u.email?.endsWith(`-${tag}@example.test`)) await admin.auth.admin.deleteUser(u.id);
  });

  test('an admin sees the people with email, role and last sign-in; a contributor sees nothing and can change nothing', async () => {
    const p = await people(ana);
    expect(p.members.map((m) => [m.email, m.role]).sort()).toEqual([[emailOf('ana'), 'admin'], [emailOf('cy'), 'contributor']]);
    expect(p.members.find((m) => m.email === emailOf('ana'))?.lastSignInAt).toBeGreaterThan(0);
    expect((await cy.rpc('team_people', { team })).error).not.toBeNull();
    expect((await cy.rpc('invite_person', { team, email: emailOf('zed'), role: 'admin' })).error).not.toBeNull();
    expect((await cy.rpc('set_member_role', { team, member: ids.cy, role: 'admin' })).error).not.toBeNull();
    expect((await cy.rpc('remove_person', { team, person: ids.ana })).error).not.toBeNull();
    expect((await cy.rpc('cancel_invite', { team, email: emailOf('zed') })).error).not.toBeNull();
    expect((await cy.from('team_invites').select('*').eq('team_id', team)).data ?? []).toEqual([]);
  });

  test('someone with an account joins at once; a new person is invited and lands with the role given', async () => {
    expect((await ana.rpc('invite_person', { team, email: emailOf('dee').toUpperCase(), client: 'KES' })).data).toBe('added');
    expect((await admin.from('client_members').select('client_id').eq('team_id', team).eq('user_id', ids.dee)).data).toEqual([{ client_id: 'KES' }]);
    expect((await ana.rpc('invite_person', { team, email: emailOf('dee'), role: 'viewer' })).error?.message).toContain('already');

    // the Edge Function's handler, as the admin: the database records it, then Supabase Auth makes the account.
    // The local stack runs no mail server, so the invitation call is stood in for by making the account, which is
    // what Supabase Auth's invite does before it sends the email; every other request goes to the real database.
    const invited: string[] = [];
    const viaAuth: typeof fetch = async (input, init) => {
      if (!String(input).includes('/auth/v1/invite')) return fetch(input, init);
      const { email } = JSON.parse(String(init?.body)) as { email: string };
      invited.push(email);
      const u = await admin.auth.admin.createUser({ email });
      return new Response(JSON.stringify(u.data.user ?? {}), { status: u.error ? 500 : 200 });
    };
    const res = await handleTeam(new Request('https://f/team', { method: 'POST', headers: { authorization: `Bearer ${anaToken}` }, body: JSON.stringify({ team, email: emailOf('eve'), role: 'contributor', redirectTo: 'http://localhost:5173/' }) }), { SUPABASE_URL: URL, SUPABASE_SERVICE_ROLE_KEY: SERVICE }, viaAuth);
    const body = (await res.json()) as { ok: boolean; result?: string; reason?: string };
    expect(body.reason ?? '').toBe('');
    expect(invited).toEqual([emailOf('eve')]);
    expect(body).toMatchObject({ ok: true, result: 'invited' });
    const eve = (await admin.auth.admin.listUsers({ perPage: 1000 })).data.users.find((u) => u.email === emailOf('eve'));
    expect(eve).toBeTruthy();
    expect((await admin.from('memberships').select('role').eq('team_id', team).eq('user_id', eve!.id)).data).toEqual([{ role: 'contributor' }]);
    expect((await people(ana)).invites).toEqual([]);

    // a contributor's call through the function is refused by the database, and no email goes out
    const cyToken = (await cy.auth.getSession()).data.session!.access_token;
    const no = await handleTeam(new Request('https://f/team', { method: 'POST', headers: { authorization: `Bearer ${cyToken}` }, body: JSON.stringify({ team, email: emailOf('fay'), role: 'admin' }) }), { SUPABASE_URL: URL, SUPABASE_SERVICE_ROLE_KEY: SERVICE }, viaAuth);
    expect(no.status).toBe(403);
    expect(invited).toEqual([emailOf('eve')]);
    expect((await admin.auth.admin.listUsers({ perPage: 1000 })).data.users.some((u) => u.email === emailOf('fay'))).toBe(false);

    // an invitation still waiting can be cancelled
    expect((await ana.rpc('invite_person', { team, email: emailOf('gus'), role: 'viewer' })).data).toBe('invited');
    expect((await people(ana)).invites.map((i) => i.email)).toEqual([emailOf('gus')]);
    expect((await ana.rpc('cancel_invite', { team, email: emailOf('gus') })).error).toBeNull();
    expect((await people(ana)).invites).toEqual([]);
  });

  test('the last admin cannot be removed or demoted, by the functions or the table; with a second admin they can', async () => {
    expect((await ana.rpc('set_member_role', { team, member: ids.ana, role: 'viewer' })).error?.message).toContain('at least one admin');
    expect((await ana.rpc('remove_person', { team, person: ids.ana })).error?.message).toContain('at least one admin');
    expect((await ana.from('memberships').delete().eq('team_id', team).eq('user_id', ids.ana)).error?.message).toContain('at least one admin');
    expect((await ana.from('memberships').update({ role: 'contributor' }).eq('team_id', team).eq('user_id', ids.ana)).error?.message).toContain('at least one admin');
    expect((await ana.rpc('set_member_role', { team, member: ids.cy, role: 'admin' })).error).toBeNull();
    expect((await ana.rpc('set_member_role', { team, member: ids.ana, role: 'viewer' })).error).toBeNull();
    expect((await cy.rpc('remove_person', { team, person: ids.dee })).error).toBeNull();
    expect((await people(cy)).clientUsers).toEqual([]);
  });

  test('every change is an event in the live log', async () => {
    const evs = await log();
    expect(evs.every((e) => e.ws === 'live')).toBe(true);
    const types = evs.map((e) => e.type);
    for (const t of ['TEAM_MEMBER_SET', 'CLIENT_USER_SET', 'CLIENT_USER_REMOVED', 'TEAM_INVITED', 'TEAM_INVITE_CANCELLED']) expect(types).toContain(t);
    expect(evs.some((e) => e.type === 'TEAM_MEMBER_SET' && (e as { userId?: string }).userId === ids.ana && e.role === 'viewer' && e.previous === 'admin' && e.actor === ids.ana)).toBe(true);
    // a member event names the person by id only; the address appears only on invitations
    expect(evs.filter((e) => e.type !== 'TEAM_INVITED' && e.type !== 'TEAM_INVITE_CANCELLED').every((e) => !('email' in e))).toBe(true);
    expect(evs.some((e) => e.type === 'CLIENT_USER_REMOVED' && e.clientId === 'KES' && e.actor === ids.cy)).toBe(true);
  });
});
