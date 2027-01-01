// Running the team in the app (#377): an admin invites people, sets their roles, removes them and adds client
// users, in the standalone app signed in to Supabase. The people themselves live in Supabase (memberships,
// client_members, team_invites: supabase/migrations/…_team_admin.sql), because sign-in needs them before any event
// is read. Every change to them is still an event in the team's live log, written by database triggers whoever
// made the change, so the log says who changed what and when (rule 1). These are the events and their history.
//
// The page never holds the service-role key: an invitation to someone with no account goes through the "team" Edge
// Function (server/team), which checks the admin by calling `invite_person` as them and then asks Supabase Auth
// to send its own invitation email. The artifact shows none of this: identity comes from Claude there.
import type { KernelEvent } from './types';
import type { Role } from './roles';
import type { FamilyId } from './eventfamily';

export type TeamEvent =
  | { type: 'TEAM_MEMBER_SET'; userId: string; role: Role; previous?: Role }
  | { type: 'TEAM_MEMBER_REMOVED'; userId: string; role: Role }
  | { type: 'CLIENT_USER_SET'; userId: string; clientId: string }
  | { type: 'CLIENT_USER_REMOVED'; userId: string; clientId: string }
  | { type: 'TEAM_INVITED'; email: string; role?: Role; clientId?: string }
  | { type: 'TEAM_INVITE_CANCELLED'; email: string };

/** Security-pack family of each TeamEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const TEAM_EVENT_FAMILY: Record<TeamEvent['type'], FamilyId> = {
  TEAM_MEMBER_SET: 'people',
  TEAM_MEMBER_REMOVED: 'people',
  CLIENT_USER_SET: 'people',
  CLIENT_USER_REMOVED: 'people',
  TEAM_INVITED: 'people',
  TEAM_INVITE_CANCELLED: 'people',
};

export const TEAM_EVENT_TYPES = ['TEAM_MEMBER_SET', 'TEAM_MEMBER_REMOVED', 'CLIENT_USER_SET', 'CLIENT_USER_REMOVED', 'TEAM_INVITED', 'TEAM_INVITE_CANCELLED'] as const;

/** What `team_people(team)` gives an admin. Times are epoch milliseconds. */
export interface TeamMember {
  userId: string;
  email: string;
  name?: string;
  role: Role;
  joinedAt?: number;
  lastSignInAt?: number;
}
export interface ClientUser {
  userId: string;
  email: string;
  name?: string;
  clientId: string;
  joinedAt?: number;
  lastSignInAt?: number;
}
export interface TeamInvite {
  email: string;
  role?: Role;
  clientId?: string;
  invitedAt: number;
}
export interface TeamPeople {
  members: TeamMember[];
  clientUsers: ClientUser[];
  invites: TeamInvite[];
}
/** Who to invite: a team member with a role, or a client user for one client. */
export type InviteInput = { email: string; role: Role; clientId?: undefined } | { email: string; clientId: string; role?: undefined };
/** 'added' when the person already had an account and joined at once; 'invited' when an invitation email went out. */
export type InviteResult = 'added' | 'invited';

const ROLES: Role[] = ['viewer', 'contributor', 'admin'];
export const ROLE_WORDS: Record<Role, string> = { viewer: 'Viewer', contributor: 'Contributor', admin: 'Admin' };
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const CLIENT_ID = /^[A-Za-z0-9_-]{1,40}$/;

/** Why an invitation would be refused: the same checks as `invite_person`. */
export function inviteErrors(x: Partial<{ email: string; role: string; clientId: string }>): string[] {
  const out: string[] = [];
  const e = (x.email ?? '').trim().toLowerCase();
  if (e.length > 254 || !EMAIL.test(e)) out.push('Enter a valid email address.');
  if (!x.role === !x.clientId) out.push('Choose a role for a team member, or the client for a client user.');
  else if (x.role && !ROLES.includes(x.role as Role)) out.push('Choose viewer, contributor or admin.');
  else if (x.clientId && !CLIENT_ID.test(x.clientId)) out.push('Choose the client.');
  return out;
}

export type MemberQueue = 'admin' | 'contributor' | 'viewer' | 'not-signed-in' | 'all';
/** The members in one queue (#1950): one role, those who have not signed in yet, or all members, using the
 *  same role and last-signed-in facts each member row states. Order is kept. */
export function filterMembers<T extends Pick<TeamMember, 'role' | 'lastSignInAt'>>(members: T[], queue: MemberQueue): T[] {
  if (queue === 'all') return members;
  return members.filter((m) => (queue === 'not-signed-in' ? !m.lastSignInAt : m.role === queue));
}

/** Whether a change would leave the team with no admin: refused in the database too, for anyone signed in. */
export function leavesNoAdmin(members: TeamMember[], userId: string, newRole: Role | null): boolean {
  const target = members.find((m) => m.userId === userId);
  if (!target || target.role !== 'admin' || newRole === 'admin') return false;
  return !members.some((m) => m.userId !== userId && m.role === 'admin');
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
/** Read a `team_people` reply, keeping only well-formed rows. */
export function readTeamPeople(x: unknown): TeamPeople {
  const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const rows = (k: string) => (Array.isArray(o[k]) ? (o[k] as Record<string, unknown>[]) : []);
  const members = rows('members').flatMap((r): TeamMember[] => {
    const userId = str(r?.userId);
    const role = ROLES.find((x) => x === r?.role);
    return userId && role ? [{ userId, email: str(r.email) ?? '', name: str(r.name), role, joinedAt: num(r.joinedAt), lastSignInAt: num(r.lastSignInAt) }] : [];
  });
  const clientUsers = rows('clientUsers').flatMap((r): ClientUser[] => {
    const userId = str(r?.userId);
    const clientId = str(r?.clientId);
    return userId && clientId ? [{ userId, email: str(r.email) ?? '', name: str(r.name), clientId, joinedAt: num(r.joinedAt), lastSignInAt: num(r.lastSignInAt) }] : [];
  });
  const invites = rows('invites').flatMap((r): TeamInvite[] => {
    const email = str(r?.email);
    if (!email) return [];
    const role = ROLES.find((x) => x === r.role);
    const clientId = str(r.clientId);
    return [{ email, ...(role ? { role } : {}), ...(clientId ? { clientId } : {}), invitedAt: num(r.invitedAt) ?? 0 }];
  });
  return { members, clientUsers, invites };
}

/** One line of the team's history, newest first. */
export interface TeamChange {
  id: string;
  at: number;
  /** the person who made the change: a user id, or 'system' for the service role */
  by: string;
  text: string;
}
/** The history of the team's people from the log, newest first. Only live events: the sandbox has no people. The
 *  member events name a person by user id only (every member can read the log); `personName` turns one into an
 *  email from `team_people`, for an admin. */
export function teamChanges(events: KernelEvent[], clientName: (id: string) => string = (id) => id, personName: (userId: string) => string | undefined = () => undefined): TeamChange[] {
  const who = (e: { userId: string }) => personName(e.userId) ?? `a former member (${e.userId.slice(0, 8)})`;
  const out: TeamChange[] = [];
  for (const e of events) {
    if (e.ws !== 'live') continue;
    let text = '';
    if (e.type === 'TEAM_MEMBER_SET') text = e.previous ? `${who(e)}: ${ROLE_WORDS[e.previous]} to ${ROLE_WORDS[e.role]}` : `${who(e)} joined as ${ROLE_WORDS[e.role]?.toLowerCase() ?? e.role}`;
    else if (e.type === 'TEAM_MEMBER_REMOVED') text = `${who(e)} removed from the team`;
    else if (e.type === 'CLIENT_USER_SET') text = `${who(e)} added as a client user for ${clientName(e.clientId)}`;
    else if (e.type === 'CLIENT_USER_REMOVED') text = `${who(e)} removed as a client user for ${clientName(e.clientId)}`;
    else if (e.type === 'TEAM_INVITED') text = `${e.email} invited as ${e.role ? ROLE_WORDS[e.role].toLowerCase() : `a client user for ${clientName(e.clientId ?? '')}`}`;
    else if (e.type === 'TEAM_INVITE_CANCELLED') text = `Invitation to ${e.email} cancelled`;
    else continue;
    out.push({ id: e.id, at: e.recordedAt, by: e.actor, text });
  }
  return out.sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1));
}
