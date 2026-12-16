// Alerts (issue #104): when the scheduled worker drafts an ops plan, the team's contributors and admins hear
// about it, each with their own single-use link to approve or reject it (server/notify/act.ts).
//
// Sending is behind `Sender`. No provider is chosen yet (owner, 2026-12-17), so there is no sender: every
// notification is still written, with its link, and marked 'held'. With a sender, a notification inside the
// person's quiet hours is marked 'waiting' and sent by a later run once they end.
import type { Plan } from '../../src/kernel/ops';
import { LEVER } from '../../src/kernel/mitigate';

export interface Sender {
  name: string;
  send(msg: { to: string; subject: string; text: string }): Promise<void>;
}

export interface Member {
  user_id: string;
  role: 'viewer' | 'contributor' | 'admin';
  email: string | null;
  prefs?: { plans: boolean; channel: 'email' | 'none'; quiet_from: number | null; quiet_to: number | null; tz: string } | null;
}

export interface NotifyStore {
  members(teamId: string): Promise<Member[]>;
  insertLink(row: { token_hash: string; team_id: string; user_id: string; plan_id: string; expires_at: string }): Promise<void>;
  /** the new row's id, or null when this person already has a notification for this plan */
  insertNotification(row: NotificationRow): Promise<string | null>;
  dueNotifications(now: string): Promise<(NotificationRow & { id: string })[]>;
  updateNotification(id: string, patch: Partial<NotificationRow>): Promise<void>;
}

/** What is kept of a notification. The body never holds the link: a link is made, and only its hash stored,
 *  at the moment the email is sent, so nothing in the database can be used to approve a plan. */
export interface NotificationRow {
  team_id: string;
  user_id: string;
  kind: 'plan';
  ref: string;
  channel: string;
  subject: string;
  body: string;
  status: 'held' | 'waiting' | 'sent' | 'failed';
  send_after?: string;
  sent_at?: string;
  detail?: string;
}

export const LINK_TTL_MS = 72 * 3600_000;

const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export function newToken(): string {
  return b64url(crypto.getRandomValues(new Uint8Array(32)));
}
export async function tokenHash(token: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
  return [...d].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** The hour of day for a person, in their time zone. */
function hourIn(tz: string, t: number) {
  try {
    return Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(t));
  } catch {
    return new Date(t).getUTCHours();
  }
}
/** When a notification may go: now, or the end of the person's quiet hours. */
export function sendAfter(prefs: Member['prefs'], now: number): number {
  if (!prefs || prefs.quiet_from == null || prefs.quiet_to == null || prefs.quiet_from === prefs.quiet_to) return now;
  const inQuiet = (t: number) => {
    const h = hourIn(prefs.tz, t);
    return prefs.quiet_from! < prefs.quiet_to! ? h >= prefs.quiet_from! && h < prefs.quiet_to! : h >= prefs.quiet_from! || h < prefs.quiet_to!;
  };
  let t = now;
  for (let i = 0; i < 48 && inQuiet(t); i++) t = (Math.floor(t / 1800_000) + 1) * 1800_000; // next half hour
  return t;
}

const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;

/** The email for one plan. Plain text, sentence case; costs are internal, so this goes to staff only. */
export function planMessage(plan: Plan): { subject: string; text: string } {
  const cost = plan.actions.reduce((a, x) => a + x.costInr, 0);
  const lines = [
    `The scheduled worker drafted ops plan ${plan.ref} for: ${plan.incidentTitle}.`,
    '',
    plan.summary,
    '',
    plan.actions.length
      ? `Moves proposed (${plan.actions.length}, ${inr(cost)} in total):`
      : 'No paid moves proposed: watch and inform clients.',
    ...plan.actions.map((a) => `- ${a.ref}: ${LEVER[a.kind].label.toLowerCase()} at ${a.where}, ${inr(a.costInr)}; late chance ${Math.round(a.pBase * 100)}% → ${Math.round(a.pPlan * 100)}%`),
    '',
    `If nothing is done, about ${plan.forecast.lateBase.toFixed(1)} of ${plan.forecast.ships} shipments deliver late; with the plan, about ${plan.forecast.latePlan.toFixed(1)}.`,
    plan.mode === 'rules' ? 'Drafted by the rules (no Claude in this run).' : 'Drafted by the ops room agents with Claude; the numbers come from the simulation, not the model.',
  ];
  return { subject: `Ops plan waiting: ${plan.incidentTitle}`, text: lines.join('\n') };
}

/** The lines added at sending: the person's own link. */
export const withLink = (text: string, link: string) => `${text}\n\nApprove or reject: ${link}\nThe link is yours alone, works once and expires in 72 hours. Opening it changes nothing; nothing is ordered until someone approves.`;

/** Tell the team about a drafted plan. Returns how many people were notified (or, without a sender, recorded). */
export async function notifyPlan(store: NotifyStore, teamId: string, plan: Plan, opts: { now: number; appUrl: string; sender: Sender | null }): Promise<number> {
  let n = 0;
  const msg = planMessage(plan);
  for (const m of await store.members(teamId)) {
    if (m.role === 'viewer' || m.prefs?.plans === false || m.prefs?.channel === 'none') continue;
    const after = sendAfter(m.prefs, opts.now);
    // recorded first: a repeat for the same plan and person stops here, before anything is sent
    const id = await store.insertNotification({ team_id: teamId, user_id: m.user_id, kind: 'plan', ref: plan.id, channel: 'email', subject: msg.subject, body: msg.text, status: opts.sender ? 'waiting' : 'held', send_after: new Date(after).toISOString() });
    if (!id) continue;
    n++;
    if (opts.sender && after <= opts.now) await deliver(store, opts.sender, { id, team_id: teamId, user_id: m.user_id, ref: plan.id, subject: msg.subject, body: msg.text }, m, opts);
  }
  return n;
}

async function deliver(store: NotifyStore, sender: Sender, x: { id: string; team_id: string; user_id: string; ref: string; subject: string; body: string }, m: Member | undefined, opts: { now: number; appUrl: string }) {
  if (!m || m.role === 'viewer' || !m.email) {
    await store.updateNotification(x.id, { status: 'failed', detail: !m || m.role === 'viewer' ? 'no longer allowed to decide plans' : 'no email address' });
    return false;
  }
  try {
    const token = newToken();
    await store.insertLink({ token_hash: await tokenHash(token), team_id: x.team_id, user_id: x.user_id, plan_id: x.ref, expires_at: new Date(opts.now + LINK_TTL_MS).toISOString() });
    await sender.send({ to: m.email, subject: x.subject, text: withLink(x.body, `${opts.appUrl.replace(/\/+$/, '')}/act.html#t=${token}`) });
    await store.updateNotification(x.id, { status: 'sent', sent_at: new Date().toISOString() });
    return true;
  } catch (e) {
    await store.updateNotification(x.id, { status: 'failed', detail: String((e as Error)?.message ?? e).slice(0, 200) });
    return false;
  }
}

/** Send what was waiting for quiet hours to end. Nothing to do without a sender. */
export async function flushWaiting(store: NotifyStore, sender: Sender | null, opts: { now: number; appUrl: string }): Promise<number> {
  if (!sender) return 0;
  let n = 0;
  const byTeam = new Map<string, Member[]>();
  for (const x of await store.dueNotifications(new Date(opts.now).toISOString())) {
    if (!byTeam.has(x.team_id)) byTeam.set(x.team_id, await store.members(x.team_id));
    if (await deliver(store, sender, x, byTeam.get(x.team_id)!.find((y) => y.user_id === x.user_id), opts)) n++;
  }
  return n;
}
