// Approving or rejecting an ops plan from an alert link (issue #104). The link opens a page on the app
// (act.html), which shows the plan and posts the person's choice here. Opening the link changes nothing:
// mail scanners open links on their own.
//
// A decision is checked at the moment of the click, in this order: the link exists, is unused and unexpired;
// the person is still a contributor or admin of the team; the plan is in the team's live log and nobody has
// decided it yet (in the app or from another link). The link is then claimed in one conditional update, so
// a second click does nothing, and the events are written with the person as actor. Approving orders the
// plan's moves through the same `decisionEvents` as the ops room, ids and budget checked in code (rule 4).
import { project } from '../../src/kernel/projector';
import { inWorkspace } from '../../src/kernel/work';
import { computeRadar, ObsIndex, radarHits, radarRaisedAt } from '../../src/kernel/radar';
import { deriveExceptions } from '../../src/kernel/rules';
import { decisionEvents, projectPlans, rejectionEvent, type PlanState } from '../../src/kernel/ops';
import { LEVER } from '../../src/kernel/mitigate';
import type { KernelEvent } from '../../src/kernel/types';
import type { RawDoc } from '../../src/kernel/store';
import { withLiveTeam } from '../read/live';
import { tokenHash } from './notify';

export interface LinkRow {
  token_hash: string;
  team_id: string;
  user_id: string;
  plan_id: string;
  expires_at: string;
  used_at: string | null;
  decision: 'approve' | 'reject' | null;
}

export interface ActStore {
  link(hash: string): Promise<LinkRow | null>;
  /** marks the link used if it is still unused and unexpired; false if it was not, 'taken' if another link
   *  for the same plan was used first */
  claim(hash: string, decision: 'approve' | 'reject', now: string): Promise<boolean | 'taken'>;
  unclaim(hash: string): Promise<void>;
  role(teamId: string, userId: string): Promise<'viewer' | 'contributor' | 'admin' | null>;
  docs(teamId: string, collection: 'events' | 'archive'): Promise<RawDoc[]>;
  insertEvents(teamId: string, events: KernelEvent[]): Promise<void>;
}

export interface PlanView {
  ref: string;
  title: string;
  summary: string;
  moves: { ref: string; what: string; where: string; costInr: number }[];
  totalInr: number;
  late: { base: number; plan: number; ships: number };
  drafted: 'agents' | 'rules';
}

export type ActResult =
  | { ok: true; state: 'open'; plan: PlanView }
  | { ok: true; state: 'done'; decision: 'approve' | 'reject'; plan: PlanView; moves: number }
  | { ok: false; status: number; reason: string; plan?: PlanView };

const view = (p: PlanState): PlanView => ({
  ref: p.ref,
  title: p.incidentTitle,
  summary: p.summary,
  moves: p.actions.map((a) => ({ ref: a.ref, what: LEVER[a.kind].label, where: a.where, costInr: a.costInr })),
  totalInr: p.actions.reduce((s, a) => s + a.costInr, 0),
  late: { base: p.forecast.lateBase, plan: p.forecast.latePlan, ships: p.forecast.ships },
  drafted: p.mode,
});

const when = (iso: string) => new Date(iso).toUTCString().replace(/:\d\d GMT$/, ' UTC');

export async function act(store: ActStore, token: string, op: 'view' | 'approve' | 'reject', now: number): Promise<ActResult> {
  if (!/^[A-Za-z0-9_-]{32,64}$/.test(token)) return { ok: false, status: 404, reason: 'This link is not valid.' };
  const hash = await tokenHash(token);
  const link = await store.link(hash);
  if (!link) return { ok: false, status: 404, reason: 'This link is not valid.' };
  if (link.used_at) return { ok: false, status: 409, reason: `This link was already used: you ${link.decision === 'reject' ? 'rejected' : 'approved'} the plan on ${when(link.used_at)}.` };
  if (Date.parse(link.expires_at) <= now) return { ok: false, status: 410, reason: 'This link has expired. Open the ops room to decide the plan.' };
  const role = await store.role(link.team_id, link.user_id);
  if (role !== 'contributor' && role !== 'admin') return { ok: false, status: 403, reason: 'You can no longer decide plans for this team.' };

  const [docs, archive] = await Promise.all([store.docs(link.team_id, 'events'), store.docs(link.team_id, 'archive')]);
  // everything the decision needs is worked out in one synchronous block, while the team's settings are held
  const found = withLiveTeam(docs, now, ({ events, shipments }) => {
    const plan = projectPlans(events).find((p) => p.id === link.plan_id);
    if (!plan) return null;
    if (plan.decided || op === 'view') return { plan, events: [] as KernelEvent[], moves: 0 };
    if (op === 'reject') return { plan, events: [rejectionEvent(plan, link.user_id, now)], moves: 0 };
    // the exceptions the plan takes over, as the ops room sees them (radar warnings included)
    const archived = project(
      archive.flatMap((d) => ((d.data as { events?: KernelEvent[] }).events ?? [])).filter((e) => inWorkspace(e, 'live')).sort((a, b) => a.recordedAt - b.recordedAt),
      now,
    );
    const radar = computeRadar(new ObsIndex([...shipments.values(), ...archived.values()]), [...shipments.values()], now);
    const exceptions = deriveExceptions(shipments, events, now, Infinity, radarHits(radar, radarRaisedAt(events), now));
    const d = decisionEvents(plan, plan.actions.map((a) => a.id), shipments, exceptions, link.user_id, false, now);
    return { plan, events: d.events, moves: d.moves };
  });
  if (!found) return { ok: false, status: 404, reason: 'This plan is not in the live workspace any more.' };
  const plan = view(found.plan);
  if (found.plan.decided) {
    const d = found.plan.decided;
    return { ok: false, status: 409, plan, reason: `This plan was already ${d.rejected ? 'rejected' : 'approved'} on ${when(new Date(d.at).toISOString())}${d.by === link.user_id ? ' by you' : d.auto ? ' within the limits' : ''}.` };
  }
  if (op === 'view') return { ok: true, state: 'open', plan };

  const claimed = await store.claim(hash, op, new Date(now).toISOString());
  if (claimed === 'taken') return { ok: false, status: 409, plan, reason: 'Someone else on the team has just decided this plan.' };
  if (!claimed) return { ok: false, status: 409, plan, reason: 'This link was just used, or has expired.' };
  try {
    await store.insertEvents(link.team_id, found.events.map((e) => ({ ...e, ws: 'live' }) as KernelEvent));
  } catch (e) {
    await store.unclaim(hash).catch(() => {});
    throw e;
  }
  return { ok: true, state: 'done', decision: op, plan, moves: found.moves };
}
