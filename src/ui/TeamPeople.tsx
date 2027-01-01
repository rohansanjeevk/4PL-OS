// Team (#377), under the team settings in Sim & data: an admin lists the team's members and client users with role
// and last sign-in, invites someone by email (Supabase Auth's own invitation email, sent by the "team" Edge
// Function), changes a role, removes someone, and adds a client user for one client. Only in the standalone app
// signed in to Supabase, and only for admins; the database refuses anyone else, and refuses to remove or demote the
// last admin. Every change is an event in the live log, listed below the people.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENTS, CLIENT } from '@/kernel/ref';
import type { Role } from '@/kernel/roles';
import { filterMembers, inviteErrors, leavesNoAdmin, ROLE_WORDS, teamChanges, type MemberQueue, type TeamPeople as People } from '@/kernel/team';
import { planRefusal, planUsage, projectPlan } from '@/kernel/plans';
import { Btn, cx, Waiting } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { abs } from './format';

const field = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const ROLES: Role[] = ['viewer', 'contributor', 'admin'];
const clientName = (id: string) => CLIENT[id]?.name ?? id;
const seen = (t?: number) => (t ? abs(t) : 'not yet');

function Invite({ onInvite }: { onInvite: (x: { email: string; role?: Role; clientId?: string }) => Promise<string> }) {
  const [email, setEmail] = useState('');
  const [kind, setKind] = useState<'member' | 'client'>('member');
  const [role, setRole] = useState<Role>('contributor');
  const [client, setClient] = useState('');
  const [errs, setErrs] = useState<string[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    const x = kind === 'member' ? { email, role } : { email, clientId: client };
    const e = inviteErrors(x);
    setErrs(e);
    setNote(null);
    if (e.length) return;
    setBusy(true);
    try {
      setNote(await onInvite(x));
      setEmail('');
    } catch (err) {
      setErrs([msg(err)]);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      aria-label="Invite someone"
      className="mt-2 flex flex-wrap items-end gap-2 text-[12.5px]"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <label className="flex flex-col gap-0.5 text-[11.5px] text-muted">
        Email
        <input type="email" className={cx(field, 'w-64')} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" />
      </label>
      <label className="flex flex-col gap-0.5 text-[11.5px] text-muted">
        As
        <select className={field} value={kind} onChange={(e) => setKind(e.target.value as 'member' | 'client')}>
          <option value="member">Team member</option>
          <option value="client">Client user (sees the client portal)</option>
        </select>
      </label>
      {kind === 'member' ? (
        <label className="flex flex-col gap-0.5 text-[11.5px] text-muted">
          Role
          <select className={field} value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_WORDS[r]}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <label className="flex flex-col gap-0.5 text-[11.5px] text-muted">
          Client
          <select className={field} value={client} onChange={(e) => setClient(e.target.value)}>
            <option value="">Choose…</option>
            {CLIENTS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <Btn busy={!!busy} kind="solid" type="submit" disabled={busy}>
        {busy ? 'Inviting…' : 'Invite'}
      </Btn>
      {errs.length > 0 && (
        <p role="alert" className="w-full text-[12px] text-red">
          {errs.join(' ')}
        </p>
      )}
      {note && (
        <p role="status" className="w-full text-[12px] text-ok">
          {note}
        </p>
      )}
    </form>
  );
}

export function TeamPeople() {
  const k = useKernel();
  const t = k.team;
  const show = !!t && k.isAdmin;
  const [people, setPeople] = useState<People | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [queue, setQueue] = useState<MemberQueue>('all');
  const queueOptions: readonly QueueOption<MemberQueue>[] = [
    ['admin', 'Admins', 'Queue: admin members', filterMembers(people?.members ?? [], 'admin').length],
    ['contributor', 'Contributors', 'Queue: contributor members', filterMembers(people?.members ?? [], 'contributor').length],
    ['viewer', 'Viewers', 'Queue: viewer members', filterMembers(people?.members ?? [], 'viewer').length],
    ['not-signed-in', 'Not signed in yet', 'Queue: members not signed in yet', filterMembers(people?.members ?? [], 'not-signed-in').length],
    ['all', 'All members', 'Queue: every team member', filterMembers(people?.members ?? [], 'all').length],
  ];
  const shownMembers = queueShown(people?.members ?? [], filterMembers(people?.members ?? [], queue), queueOptions.map(([, , , count]) => count));
  const load = useCallback(async () => {
    if (!t) return;
    try {
      setPeople(await t.people());
      setErr(null);
    } catch (e) {
      setErr(msg(e));
    }
  }, [t]);
  useEffect(() => {
    if (show) void load();
  }, [show, load]);
  const history = useMemo(() => {
    if (!show) return [];
    const emails = new Map([...(people?.members ?? []), ...(people?.clientUsers ?? [])].map((p) => [p.userId, p.email]));
    return teamChanges(k.events, clientName, (id) => emails.get(id)).slice(0, 20);
  }, [show, k.events, people]);
  if (!show || !t) return null;
  const act = async (id: string, f: () => Promise<void>) => {
    setBusy(id);
    try {
      await f();
      setErr(null);
    } catch (e) {
      setErr(msg(e));
    } finally {
      setBusy(null);
      await load();
    }
  };
  const nameOf = (id: string) => (id === 'system' ? 'the database' : id === k.me ? 'you' : (people?.members.find((m) => m.userId === id)?.email ?? `user ${id.slice(0, 8)}`));
  const th = 'py-1 pr-3 text-left font-normal text-muted';
  return (
    <section aria-label="Team" className="mt-5">
      <h2 className="text-[13px] font-semibold">Team</h2>
      <p className="mt-0.5 max-w-[860px] text-[12px] text-muted">
        Invite people by email: someone new gets an invitation email from the sign-in service and joins with the role you chose; someone who already has an account joins at once. A client user sees only the client portal for their client. A team always keeps at least one admin. Every change is recorded in the log.
      </p>
      <Invite
        onInvite={async (x) => {
          // the plan's room for people (#495): the database refuses past it too
          if (x.role && people && k.workspace === 'live') {
            const used = people.members.length + people.invites.filter((i) => i.role && i.email !== x.email.trim().toLowerCase()).length;
            const why = planRefusal(projectPlan(k.events), planUsage([], [], k.now), 'person', { people: used });
            if (why) throw new Error(why);
          }
          const r = await t.invite(x.role ? { email: x.email, role: x.role } : { email: x.email, clientId: x.clientId! });
          await load();
          return r === 'added' ? `${x.email.trim()} already had an account and is on the team now.` : `Invitation sent to ${x.email.trim()}.`;
        }}
      />
      {err && (
        <p role="alert" className="mt-2 text-[12px] text-red">
          {err}
        </p>
      )}
      {!people ? (
        !err && <Waiting className="mt-2 text-[12px]">Loading the team…</Waiting>
      ) : (
        <>
          <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={people.members.length} shown={shownMembers.length} groupLabel="Team members queue" countTestId="team-members-queue-count" className="mt-3" />
          {!!people.members.length && !shownMembers.length && <p className="mt-1 text-[12px] text-muted">No members in this queue.</p>}
          <div className="overflow-x-auto">
          <table aria-label="Team members" className="mt-1 w-full min-w-[560px] max-w-[860px] text-[12.5px]">
            <thead>
              <tr>
                <th className={th}>Member</th>
                <th className={th}>Role</th>
                <th className={th}>Last signed in</th>
                <th className={th} />
              </tr>
            </thead>
            <tbody>
              {shownMembers.map((m) => (
                <tr key={m.userId} className="border-t border-line2">
                  <td className="py-1 pr-3">
                    {m.email}
                    {m.name ? <span className="text-muted"> · {m.name}</span> : null}
                    {m.userId === k.me ? <span className="text-muted"> (you)</span> : null}
                  </td>
                  <td className="py-1 pr-3">
                    <select
                      aria-label={`Role of ${m.email}`}
                      className={field}
                      value={m.role}
                      disabled={busy === m.userId}
                      onChange={(e) => {
                        const r = e.target.value as Role;
                        if (leavesNoAdmin(people.members, m.userId, r)) return setErr('A team needs at least one admin. Make someone else an admin first.');
                        void act(m.userId, () => t.setRole(m.userId, r));
                      }}
                    >
                      {ROLES.map((r) => (
                        <option key={r} value={r}>
                          {ROLE_WORDS[r]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-1 pr-3 text-muted">{seen(m.lastSignInAt)}</td>
                  <td className="py-1 text-right">
                    <Btn
                      kind="line"
                      disabled={busy === m.userId || leavesNoAdmin(people.members, m.userId, null)}
                      title={leavesNoAdmin(people.members, m.userId, null) ? 'The last admin cannot be removed' : undefined}
                      onClick={() => confirm(`Remove ${m.email} from the team?`) && void act(m.userId, () => t.remove(m.userId))}
                    >
                      Remove
                    </Btn>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          <h3 className="mt-4 text-[12.5px] font-semibold">Client users</h3>
          {people.clientUsers.length === 0 ? (
            <p className="text-[12px] text-muted">None yet. Invite one above as a client user.</p>
          ) : (
            <table aria-label="Client users" className="mt-1 w-full max-w-[860px] text-[12.5px]">
              <tbody>
                {people.clientUsers.map((c) => (
                  <tr key={c.userId} className="border-t border-line2">
                    <td className="py-1 pr-3">{c.email}</td>
                    <td className="py-1 pr-3">{clientName(c.clientId)}</td>
                    <td className="py-1 pr-3 text-muted">{seen(c.lastSignInAt)}</td>
                    <td className="py-1 text-right">
                      <Btn kind="line" disabled={busy === c.userId} onClick={() => confirm(`Remove ${c.email} as a client user?`) && void act(c.userId, () => t.remove(c.userId))}>
                        Remove
                      </Btn>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {people.invites.length > 0 && (
            <>
              <h3 className="mt-4 text-[12.5px] font-semibold">Waiting for their first sign-in</h3>
              <table aria-label="Invitations" className="mt-1 w-full max-w-[860px] text-[12.5px]">
                <tbody>
                  {people.invites.map((i) => (
                    <tr key={i.email} className="border-t border-line2">
                      <td className="py-1 pr-3">{i.email}</td>
                      <td className="py-1 pr-3">{i.role ? ROLE_WORDS[i.role] : `Client user, ${clientName(i.clientId ?? '')}`}</td>
                      <td className="py-1 pr-3 text-muted">invited {abs(i.invitedAt)}</td>
                      <td className="py-1 text-right">
                        <Btn kind="line" disabled={busy === i.email} onClick={() => void act(i.email, () => t.cancelInvite(i.email))}>
                          Cancel
                        </Btn>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </>
      )}
      {history.length > 0 && (
        <>
          <h3 className="mt-4 text-[12.5px] font-semibold">Changes</h3>
          <ul aria-label="Team changes" className="mt-1 max-w-[860px] text-[12px]">
            {history.map((h) => (
              <li key={h.id} className="border-t border-line2 py-1">
                <span className="text-muted">{abs(h.at)}</span> · {h.text} <span className="text-muted">by {nameOf(h.by)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
