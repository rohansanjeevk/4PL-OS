// The team's people (#377): the invitation checks agree with the database function, the last admin is kept, the
// history reads from the log, and the Edge Function invites only after the database accepted the admin's call.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ok, done } from './_ok';
import { inviteErrors, leavesNoAdmin, readTeamPeople, teamChanges, TEAM_EVENT_TYPES, type TeamMember } from '../../src/kernel/team';
import { ADMIN_ONLY } from '../../src/kernel/roles';
import { handleTeam, safeRedirect } from '../../server/team/edge';
import type { KernelEvent } from '../../src/kernel/types';

// ---------- invitations ----------
ok('a member with a role passes', inviteErrors({ email: ' Ana@Example.com ', role: 'contributor' }).length === 0);
ok('a client user for one client passes', inviteErrors({ email: 'buyer@client.in', clientId: 'KES' }).length === 0);
ok('a bad email is refused', inviteErrors({ email: 'ana@', role: 'viewer' }).length === 1);
ok('both a role and a client, or neither, is refused', inviteErrors({ email: 'a@b.co', role: 'viewer', clientId: 'KES' }).length === 1 && inviteErrors({ email: 'a@b.co' }).length === 1);
ok('an unknown role is refused', inviteErrors({ email: 'a@b.co', role: 'owner' }).length === 1);
const sql = readFileSync(join(process.cwd(), 'supabase/migrations/20261219010000_team_admin.sql'), 'utf8');
ok('the database checks the same email pattern and client id', sql.includes("'^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$'") && sql.includes("'^[A-Za-z0-9_-]{1,40}$'"));
ok('the database writes every team event type the kernel knows', TEAM_EVENT_TYPES.every((t) => sql.includes(`'${t}'`)));
ok('the page cannot write team events through the kernel unless admin', TEAM_EVENT_TYPES.every((t) => ADMIN_ONLY.has(t)));

// ---------- the last admin ----------
const m = (userId: string, role: TeamMember['role']): TeamMember => ({ userId, email: `${userId}@x.co`, role });
const one = [m('a', 'admin'), m('b', 'contributor')];
ok('the only admin cannot be demoted or removed', leavesNoAdmin(one, 'a', 'viewer') && leavesNoAdmin(one, 'a', null));
ok('another member can be', !leavesNoAdmin(one, 'b', null) && !leavesNoAdmin(one, 'b', 'admin'));
ok('with two admins either may go', !leavesNoAdmin([...one, m('c', 'admin')], 'a', null));
ok('the database keeps the last admin too, for anyone signed in', sql.includes('A team needs at least one admin. Make someone else an admin first.') && sql.includes('auth.uid() is not null and old.role = \'admin\''));

// ---------- reading what the database sends ----------
const p = readTeamPeople({ members: [{ userId: 'u1', email: 'a@x.co', role: 'admin', lastSignInAt: 5 }, { userId: 'u2', role: 'owner' }], clientUsers: [{ userId: 'u3', email: 'b@y.co', clientId: 'KES' }, { userId: 'u4' }], invites: [{ email: 'c@z.co', role: 'viewer', invitedAt: 9 }, {}] });
ok('only well-formed rows are kept', p.members.length === 1 && p.clientUsers.length === 1 && p.invites.length === 1 && p.members[0].lastSignInAt === 5);
ok('nothing comes of a broken reply', readTeamPeople(null).members.length === 0);

// ---------- history ----------
let t = 1000;
const E = (x: Record<string, unknown>, live = true) => ({ id: `e${t}`, aggregateId: '_team:x', shipmentId: '_team', occurredAt: t, recordedAt: (t += 1000), source: 'system', actor: 'u1', ...(live ? { ws: 'live' } : {}), ...x }) as unknown as KernelEvent;
const log = [
  E({ type: 'TEAM_INVITED', email: 'new@x.co', role: 'contributor' }),
  E({ type: 'TEAM_MEMBER_SET', userId: 'u9', role: 'contributor' }),
  E({ type: 'TEAM_MEMBER_SET', userId: 'u9', role: 'admin', previous: 'contributor' }),
  E({ type: 'CLIENT_USER_SET', userId: 'u8', clientId: 'KES' }),
  E({ type: 'TEAM_MEMBER_REMOVED', userId: 'u9', role: 'admin' }),
  E({ type: 'TEAM_MEMBER_SET', userId: 'gone-user-1', role: 'viewer' }),
  E({ type: 'TEAM_INVITED', email: 'sandbox@x.co', role: 'viewer' }, false),
  E({ type: 'MILESTONE' }),
];
const emails: Record<string, string> = { u9: 'new@x.co', u8: 'buyer@k.in' };
const h = teamChanges(log, (id) => (id === 'KES' ? 'Kestrel' : id), (id) => emails[id]);
ok('the history lists the live team changes, newest first', h.length === 6 && h[1].text === 'new@x.co removed from the team' && h[5].text === 'new@x.co invited as contributor', h.map((x) => x.text).join(' | '));
ok('someone no longer on the team is named by a short id', h[0].text === 'a former member (gone-use) joined as viewer', h[0].text);
ok('the member events carry no email address', !/'email', public\.email_of|'userId', new\.user_id, 'email'/.test(sql) && !sql.includes('email_of'));
ok('a role change and a client user read plainly', h.some((x) => x.text === 'new@x.co: Contributor to Admin') && h.some((x) => x.text === 'buyer@k.in added as a client user for Kestrel'));

// ---------- the Edge Function ----------
ok('only an https or local address is passed as the link target', safeRedirect('https://4pl-os.pages.dev/app/?x=1') === 'https://4pl-os.pages.dev/app/' && safeRedirect('http://evil.example') === null && safeRedirect('javascript:alert(1)') === null);
const env = { SUPABASE_URL: 'https://p.supabase.co/', SUPABASE_SERVICE_ROLE_KEY: 'service-key' };
const TEAM = '00000000-0000-4000-8000-000000000001';
const call = (body: unknown, auth = 'Bearer user-token') => new Request('https://f/team', { method: 'POST', headers: { authorization: auth, 'content-type': 'application/json' }, body: JSON.stringify(body) });
const calls: { url: string; auth: string | null; body: string }[] = [];
const fake =
  (rpcStatus: number, rpcBody: unknown, inviteStatus = 200): typeof fetch =>
  async (input, init) => {
    const url = String(input);
    calls.push({ url, auth: new Headers(init?.headers).get('authorization'), body: String(init?.body ?? '') });
    if (url.includes('/rest/v1/rpc/invite_person')) return new Response(JSON.stringify(rpcBody), { status: rpcStatus });
    return new Response(JSON.stringify(inviteStatus === 200 ? { id: 'x' } : { msg: 'Email rate limit exceeded' }), { status: inviteStatus });
  };
const run = async () => {
  let r = await handleTeam(call({ team: TEAM, email: 'new@x.co', role: 'viewer', redirectTo: 'https://4pl-os.pages.dev/' }), env, fake(200, 'invited'));
  ok('an invitation the database accepted is emailed by Supabase Auth', r.status === 200 && ((await r.json()) as { result: string }).result === 'invited');
  ok('the database is asked as the admin, the email with the service key', calls[0].auth === 'Bearer user-token' && calls[1].url.startsWith('https://p.supabase.co/auth/v1/invite?redirect_to=') && calls[1].auth === 'Bearer service-key');
  calls.length = 0;
  r = await handleTeam(call({ team: TEAM, email: 'old@x.co', role: 'viewer' }), env, fake(200, 'added'));
  ok('someone with an account is added without an email', r.status === 200 && calls.length === 1);
  calls.length = 0;
  r = await handleTeam(call({ team: TEAM, email: 'new@x.co', role: 'viewer' }), env, fake(403, { message: 'Only an admin of this team can invite people.' }));
  ok('a refusal by the database sends nothing and says why', r.status === 403 && calls.length === 1 && ((await r.json()) as { reason: string }).reason.includes('Only an admin'));
  r = await handleTeam(call({ team: TEAM, email: 'new@x.co', role: 'viewer' }), env, fake(200, 'invited', 429));
  ok('an email that could not be sent says the invitation is recorded', r.status === 502 && ((await r.json()) as { reason: string }).reason.includes('recorded'));
  calls.length = 0;
  r = await handleTeam(call({ team: TEAM, email: 'x@y.co', role: 'viewer' }, 'Bearer service-key'), env, fake(200, 'invited'));
  ok('the service key is not accepted as a sign-in', r.status === 401 && calls.length === 0);
  r = await handleTeam(call({ team: 'not-a-team', email: 'x@y.co' }), env, fake(200, 'invited'));
  ok('a bad request is refused before anything is asked', r.status === 400 && calls.length === 0);
  r = await handleTeam(call({ team: TEAM, email: 'x@y.co', role: 'viewer' }), {}, fake(200, 'invited'));
  ok('without its settings it says so', r.status === 503);
  done();
};
void run();
