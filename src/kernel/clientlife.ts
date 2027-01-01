// Client lifecycle and governance (#720): the core 4PL workflow per client — solution design
// (requirements, network and cost baseline), proposal and tender, contract, implementation
// (go-live checklist, data and connector set-up, hypercare with daily KPIs), run, quarterly
// business reviews, renewal or exit with a handover pack. Governance: steering committee and
// operational review cadences, KPI/SLA reviews against the contract, change requests with impact
// and approval, continuous-improvement commitments tracked to delivery.
//
// Every stage move, review, decision and change is an event; state is projected, never stored.
// Reuse, not recomputation: the contract and its renewal arithmetic are clientcontract.ts (#126),
// the QBR service section is its `quarterReview` (#489), value lines are value.ts
// `valueDelivered`, carrier lines come from carrierreview.ts packs, and the security section
// cites securitypack.ts. This module assembles those into the QBR and handover packs; it never
// prices anything itself, and no margin, revenue or cost of ours reaches a client pack (rule 11) —
// the cost baseline recorded at design is the client's own baseline, stated as such.
import type { KernelEvent } from './types';
import type { FamilyId } from './eventfamily';
import { renewalOf, type ContractState, type RenewalState } from './clientcontract';
import { CLIENT } from './ref';

const D = 864e5;

export const CLIENT_STAGES = ['design', 'proposal', 'contract', 'implementation', 'hypercare', 'run', 'renewal', 'exit'] as const;
export type ClientStage = (typeof CLIENT_STAGES)[number];
export const STAGE_LABEL: Record<ClientStage, string> = {
  design: 'Solution design', proposal: 'Proposal and tender', contract: 'Contract',
  implementation: 'Implementation', hypercare: 'Hypercare', run: 'Run', renewal: 'Renewal', exit: 'Exit',
};

/** The go-live checklist implementation must finish before hypercare: data and connectors first. */
export const GO_LIVE_ITEMS = [
  ['data-loaded', 'Client data loaded (places, items, open orders)'],
  ['connectors-set', 'Data and connector set-up done (ERP/TMS/WMS feeds tested)'],
  ['rates-loaded', 'Rates and contract terms loaded'],
  ['users-invited', 'Client and team users invited, roles agreed'],
  ['sla-agreed', 'KPI and SLA targets agreed against the contract'],
  ['hypercare-rota', 'Hypercare rota and daily KPI review agreed'],
] as const;
export type GoLiveItem = (typeof GO_LIVE_ITEMS)[number][0];

export interface DesignBaseline {
  requirements: string;
  network: string;
  /** the client's own cost baseline from the design, rupees a year; stated, never our cost */
  costBaselineInr?: number;
}

export const REVIEW_KINDS = ['steering', 'operational', 'qbr', 'hypercare'] as const;
export type ReviewKind = (typeof REVIEW_KINDS)[number];
export const REVIEW_LABEL: Record<ReviewKind, string> = {
  steering: 'Steering committee', operational: 'Operational review',
  qbr: 'Quarterly business review', hypercare: 'Hypercare daily KPI review',
};
/** Governance cadences in days: steering and QBR quarterly, operational monthly, hypercare daily. */
export const REVIEW_CADENCE_D: Record<ReviewKind, number> = { steering: 90, operational: 30, qbr: 90, hypercare: 1 };

export interface ClientReview {
  id: string;
  clientId: string;
  kind: ReviewKind;
  heldAt: number;
  /** decisions taken at the review, in words */
  decisions: string[];
  note?: string;
  /** when the QBR pack for this review was generated */
  packAt?: number;
  simulated?: boolean;
}

export interface ChangeRequest {
  id: string;
  clientId: string;
  title: string;
  /** impact in words: scope, service, systems */
  impact: string;
  /** priced impact where known, rupees; absent means not priced, never a guess */
  costInr?: number;
  slaImpact?: string;
  simulated?: boolean;
}

export interface CiCommitment {
  id: string;
  clientId: string;
  title: string;
  dueAt: number;
  doneAt?: number;
  /** where it was committed, e.g. the QBR that agreed it */
  source?: string;
  simulated?: boolean;
}

export type ClientLifeEvent =
  | { type: 'CLIENT_STAGE_SET'; clientId: string; stage: ClientStage; note?: string; design?: DesignBaseline; checklist?: GoLiveItem[]; simulated?: boolean }
  | { type: 'CLIENT_REVIEW_SET'; review: ClientReview | null; reviewId?: string }
  | { type: 'CLIENT_CHANGE_SET'; change: ChangeRequest | null; changeId?: string }
  | { type: 'CLIENT_CHANGE_DECIDED'; changeId: string; decision: 'approved' | 'rejected'; note?: string }
  | { type: 'CLIENT_CI_SET'; commitment: CiCommitment | null; commitmentId?: string };

export const CLIENT_LIFE_EVENT_FAMILY: Record<ClientLifeEvent['type'], FamilyId> = {
  CLIENT_STAGE_SET: 'terms', CLIENT_REVIEW_SET: 'terms', CLIENT_CHANGE_SET: 'terms',
  CLIENT_CHANGE_DECIDED: 'terms', CLIENT_CI_SET: 'terms',
};

const text = (s: unknown, max: number) => typeof s === 'string' && s.trim().length > 0 && s.trim().length <= max;
const dateOk = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n > 0 && n < 4e12;

export function designErrors(d: Partial<DesignBaseline>): string[] {
  const e: string[] = [];
  if (!text(d.requirements, 500)) e.push('Record the requirements from solution design.');
  if (!text(d.network, 500)) e.push('Record the network design (places, lanes, modes).');
  if (d.costBaselineInr != null && !(d.costBaselineInr >= 0 && d.costBaselineInr < 1e13)) e.push('The cost baseline is not a real figure.');
  return e;
}
export function reviewErrors(r: Partial<ClientReview>): string[] {
  const e: string[] = [];
  if (!text(r.id, 80)) e.push('The review needs an id.');
  if (!text(r.clientId, 40)) e.push('Say which client the review is for.');
  if (!r.kind || !REVIEW_KINDS.includes(r.kind)) e.push('Say which review this is: steering, operational, QBR or hypercare.');
  if (!dateOk(r.heldAt)) e.push('Give the date the review was held.');
  if (!Array.isArray(r.decisions) || r.decisions.some((x) => !text(x, 300))) e.push('Decisions are short lines of text.');
  return e;
}
export function changeErrors(c: Partial<ChangeRequest>): string[] {
  const e: string[] = [];
  if (!text(c.id, 80)) e.push('The change request needs an id.');
  if (!text(c.clientId, 40)) e.push('Say which client the change is for.');
  if (!text(c.title, 200)) e.push('Say what change is asked for.');
  if (!text(c.impact, 500)) e.push('State the impact before anyone can approve it.');
  if (c.costInr != null && !(c.costInr >= 0 && c.costInr < 1e13)) e.push('The priced impact is not a real figure.');
  return e;
}
export function ciErrors(c: Partial<CiCommitment>): string[] {
  const e: string[] = [];
  if (!text(c.id, 80)) e.push('The commitment needs an id.');
  if (!text(c.clientId, 40)) e.push('Say which client it was committed to.');
  if (!text(c.title, 300)) e.push('Say what was committed.');
  if (!dateOk(c.dueAt)) e.push('Give it a due date.');
  return e;
}

/** Stage moves go forward; renewal may return to run (renewed) or go to exit, and any live stage
 *  may go to exit. Leaving design needs the design baseline on record; hypercare and run need the
 *  go-live checklist complete. Returns the reasons a move is refused, empty when it may proceed. */
export function stageMoveErrors(
  current: { stage: ClientStage; design?: DesignBaseline; checklist: GoLiveItem[] } | undefined,
  to: ClientStage,
  payload: { design?: DesignBaseline; checklist?: GoLiveItem[] } = {},
): string[] {
  const e: string[] = [];
  if (!CLIENT_STAGES.includes(to)) return ['That is not a lifecycle stage.'];
  if (payload.design) e.push(...designErrors(payload.design));
  const checklist = payload.checklist ?? current?.checklist ?? [];
  if (checklist.some((x) => !GO_LIVE_ITEMS.some(([id]) => id === x))) e.push('The go-live checklist names an unknown item.');
  if (!current) {
    if (to !== 'design' && to !== 'run') e.push('A client starts at solution design (or is recorded straight into run when the contract already exists).');
    return e;
  }
  if (to === current.stage) return e; // a checklist or baseline update in place
  const from = CLIENT_STAGES.indexOf(current.stage);
  const dest = CLIENT_STAGES.indexOf(to);
  const allowed = to === 'exit' ? current.stage !== 'exit'
    : current.stage === 'renewal' && to === 'run' ? true
    : dest > from && !(current.stage === 'run' && to !== 'renewal');
  if (!allowed) e.push(`A client in ${STAGE_LABEL[current.stage]} cannot move to ${STAGE_LABEL[to]}.`);
  if (current.stage === 'design' && !(payload.design ?? current.design)) e.push('Record the design baseline (requirements, network, cost baseline) before leaving solution design.');
  if ((to === 'hypercare' || to === 'run') && current.stage !== 'renewal' && checklist.length < GO_LIVE_ITEMS.length)
    e.push('Finish the go-live checklist (data, connectors, rates, users, SLA targets, hypercare rota) first.');
  return e;
}

export interface StageEntry { stage: ClientStage; by: string; at: number; note?: string }
export interface ChangeState extends ChangeRequest {
  proposedBy: string;
  proposedAt: number;
  status: 'proposed' | 'approved' | 'rejected';
  decidedBy?: string;
  decidedAt?: number;
  decisionNote?: string;
}
export interface ClientLifeState {
  stage: Map<string, { stage: ClientStage; since: number; design?: DesignBaseline; checklist: GoLiveItem[]; history: StageEntry[]; simulated?: boolean }>;
  reviews: Map<string, ClientReview>;
  changes: Map<string, ChangeState>;
  commitments: Map<string, CiCommitment>;
}

export function projectClientLife(events: KernelEvent[]): ClientLifeState {
  const stage: ClientLifeState['stage'] = new Map();
  const reviews = new Map<string, ClientReview>();
  const changes = new Map<string, ChangeState>();
  const commitments = new Map<string, CiCommitment>();
  // only these types are read below; filtering first keeps their order and
  // avoids sorting the whole log (#1472)
  const sorted = events
    .filter((e) => e.type === 'CLIENT_STAGE_SET' || e.type === 'CLIENT_REVIEW_SET' || e.type === 'CLIENT_CHANGE_SET' || e.type === 'CLIENT_CHANGE_DECIDED' || e.type === 'CLIENT_CI_SET')
    .sort((x, y) => x.recordedAt - y.recordedAt || x.id.localeCompare(y.id));
  for (const e of sorted) {
    if (e.type === 'CLIENT_STAGE_SET') {
      const cur = stage.get(e.clientId);
      if (stageMoveErrors(cur, e.stage, e).length) continue; // a refused move never lands
      const history = [...(cur?.history ?? [])];
      if (!cur || cur.stage !== e.stage) history.push({ stage: e.stage, by: e.actor, at: e.recordedAt, note: e.note });
      stage.set(e.clientId, {
        stage: e.stage,
        since: cur && cur.stage === e.stage ? cur.since : e.recordedAt,
        design: e.design ?? cur?.design,
        checklist: e.checklist ?? cur?.checklist ?? [],
        history,
        simulated: e.simulated ?? cur?.simulated,
      });
    } else if (e.type === 'CLIENT_REVIEW_SET') {
      const id = e.review?.id ?? e.reviewId;
      if (!id) continue;
      if (!e.review) reviews.delete(id);
      else if (!reviewErrors(e.review).length) reviews.set(id, e.review);
    } else if (e.type === 'CLIENT_CHANGE_SET') {
      const id = e.change?.id ?? e.changeId;
      if (!id) continue;
      if (!e.change) { if (changes.get(id)?.status === 'proposed') changes.delete(id); }
      else if (!changeErrors(e.change).length && !changes.has(id))
        changes.set(id, { ...e.change, proposedBy: e.actor, proposedAt: e.recordedAt, status: 'proposed' });
    } else if (e.type === 'CLIENT_CHANGE_DECIDED') {
      const c = changes.get(e.changeId);
      if (!c || c.status !== 'proposed') continue; // one decision, recorded once
      changes.set(c.id, { ...c, status: e.decision, decidedBy: e.actor, decidedAt: e.recordedAt, decisionNote: e.note });
    } else if (e.type === 'CLIENT_CI_SET') {
      const id = e.commitment?.id ?? e.commitmentId;
      if (!id) continue;
      if (!e.commitment) commitments.delete(id);
      else if (!ciErrors(e.commitment).length) commitments.set(id, e.commitment);
    }
  }
  return { stage, reviews, changes, commitments };
}

export interface ReviewDue { kind: ReviewKind; lastAt?: number; dueAt: number; overdueDays: number }
export interface HealthDriver { label: string; points: number }
export interface ClientLifeView {
  clientId: string;
  name: string;
  stage: ClientStage;
  /** where the stage comes from: recorded events, or inferred from a contract already on file */
  stageSource: 'recorded' | 'contract' | 'not started';
  since?: number;
  daysInStage?: number;
  design?: DesignBaseline;
  checklist: { id: GoLiveItem; label: string; done: boolean }[];
  history: StageEntry[];
  reviews: ClientReview[];
  due: ReviewDue[];
  changes: ChangeState[];
  commitments: (CiCommitment & { state: 'done' | 'overdue' | 'open' })[];
  renewal?: { state: RenewalState; noticeBy: number; days: number };
  health: { score: number; drivers: HealthDriver[] };
  simulated?: boolean;
}

/** Client health, 0 to 100, with every driver named: service against the agreed (or standard) target where
 *  measured, governance kept or missed, commitments delivered or overdue, changes waiting, and
 *  the renewal clock. Only known facts move the score; an unmeasured driver says so at 0. */
export function healthScore(x: {
  stage: ClientStage;
  onTime?: number | null;
  onTimeTarget?: number;
  /** false when the target is the standard one, not agreed with the client */
  targetAgreed?: boolean;
  overdueReviews: number;
  overdueCi: number;
  pendingChanges: number;
  renewalState?: RenewalState;
  daysInStage?: number;
}): { score: number; drivers: HealthDriver[] } {
  const drivers: HealthDriver[] = [{ label: 'Starts at 100; each driver below moves it', points: 100 }];
  const add = (label: string, points: number) => { if (points !== 0) drivers.push({ label, points }); };
  if (x.onTime != null && x.onTimeTarget != null) {
    const gap = x.onTime - x.onTimeTarget;
    add(`On time ${(x.onTime * 100).toFixed(1)}% against a ${(x.onTimeTarget * 100).toFixed(0)}% ${x.targetAgreed === false ? 'standard target, none agreed yet' : 'agreed target'}`,
      gap >= 0 ? 0 : Math.max(-30, Math.round(gap * 200)));
  } else if (x.stage === 'run' || x.stage === 'hypercare' || x.stage === 'renewal') {
    drivers.push({ label: 'On-time service not measured yet: no points either way', points: 0 });
  }
  add(`${x.overdueReviews} governance review${x.overdueReviews === 1 ? '' : 's'} overdue`, -Math.min(24, x.overdueReviews * 8));
  add(`${x.overdueCi} improvement commitment${x.overdueCi === 1 ? '' : 's'} overdue`, -Math.min(20, x.overdueCi * 5));
  add(`${x.pendingChanges} change request${x.pendingChanges === 1 ? '' : 's'} waiting for a decision`, -Math.min(12, x.pendingChanges * 4));
  if (x.renewalState === 'notice passed' || x.renewalState === 'ended') add('Renewal notice deadline has passed', -15);
  else if (x.renewalState === 'notice due') add('Renewal notice is due soon', -7);
  if (x.daysInStage != null && x.stage !== 'run' && x.stage !== 'exit' && x.daysInStage > 90)
    add(`${x.daysInStage} days in ${STAGE_LABEL[x.stage]} without moving on`, -10);
  const score = Math.max(0, Math.min(100, drivers.reduce((s, d) => s + d.points, 0)));
  return { score, drivers };
}

/** One view per client: recorded stage, or run inferred from a contract on file (#126), or not
 *  started. Governance due dates run from the last review of each kind, or from entering run /
 *  hypercare when none is recorded yet. */
export function clientLifeViews(input: {
  clientIds: string[];
  state: ClientLifeState;
  contracts: Map<string, ContractState>;
  now: number;
  /** measured on-time per client where the caller has it (metrics), with its target and whether that was agreed */
  service?: Map<string, { onTime: number | null; target: number; agreed?: boolean }>;
}): ClientLifeView[] {
  const { state, now } = input;
  return input.clientIds.map((clientId) => {
    const rec = state.stage.get(clientId);
    const contract = input.contracts.get(clientId);
    const stage: ClientStage = rec?.stage ?? (contract ? 'run' : 'design');
    const stageSource = rec ? 'recorded' as const : contract ? 'contract' as const : 'not started' as const;
    const reviews = [...state.reviews.values()].filter((r) => r.clientId === clientId).sort((a, b) => b.heldAt - a.heldAt);
    const changes = [...state.changes.values()].filter((c) => c.clientId === clientId).sort((a, b) => b.proposedAt - a.proposedAt);
    const commitments = [...state.commitments.values()]
      .filter((c) => c.clientId === clientId)
      .sort((a, b) => a.dueAt - b.dueAt)
      .map((c) => ({ ...c, state: c.doneAt ? 'done' as const : c.dueAt < now ? 'overdue' as const : 'open' as const }));
    const kinds: ReviewKind[] = stage === 'hypercare' ? ['hypercare', 'operational', 'steering']
      : stage === 'run' || stage === 'renewal' ? ['operational', 'qbr', 'steering'] : [];
    const due: ReviewDue[] = kinds.map((kind) => {
      const last = reviews.find((r) => r.kind === kind);
      const base = last?.heldAt ?? rec?.since ?? contract?.at ?? now;
      const dueAt = base + REVIEW_CADENCE_D[kind] * D;
      return { kind, lastAt: last?.heldAt, dueAt, overdueDays: Math.max(0, Math.floor((now - dueAt) / D)) };
    });
    const renewal = contract?.terms.renewalAt != null
      ? renewalOf(contract.terms.renewalAt, contract.terms.noticeDays, now) : undefined;
    const daysInStage = rec ? Math.max(0, Math.floor((now - rec.since) / D)) : undefined;
    const svc = input.service?.get(clientId);
    return {
      clientId,
      name: CLIENT[clientId]?.name ?? clientId,
      stage, stageSource,
      since: rec?.since, daysInStage,
      design: rec?.design,
      checklist: GO_LIVE_ITEMS.map(([id, label]) => ({ id, label, done: (rec?.checklist ?? []).includes(id) })),
      history: rec?.history ?? [],
      reviews, due, changes, commitments,
      renewal: renewal ? { state: renewal.state, noticeBy: renewal.noticeBy, days: renewal.days } : undefined,
      health: healthScore({
        stage, onTime: svc?.onTime, onTimeTarget: svc?.target, targetAgreed: svc?.agreed,
        overdueReviews: due.filter((d) => d.overdueDays > 0).length,
        overdueCi: commitments.filter((c) => c.state === 'overdue').length,
        pendingChanges: changes.filter((c) => c.status === 'proposed').length,
        renewalState: renewal?.state, daysInStage,
      }),
      simulated: rec?.simulated,
    };
  }).sort((a, b) => a.health.score - b.health.score || a.name.localeCompare(b.name));
}

/** The queues the Client lifecycle clients-by-health list can be filtered to (#1930):
 *  overdue governance has a review overdue, change requests waiting has one proposed,
 *  needs attention is either of those or an overdue improvement commitment, and clear
 *  is none of them — the same facts each client already states. Filtering changes only
 *  what is shown. */
export type ClientQueue = 'attention' | 'overdue' | 'waiting' | 'clear' | 'all';
export function filterClients<T extends Pick<ClientLifeView, 'changes' | 'commitments' | 'due'>>(rows: readonly T[], queue: ClientQueue): T[] {
  if (queue === 'all') return [...rows];
  const overdue = (x: T) => x.due.some((d) => d.overdueDays > 0);
  const waiting = (x: T) => x.changes.some((c) => c.status === 'proposed');
  const attention = (x: T) => overdue(x) || waiting(x) || x.commitments.some((c) => c.state === 'overdue');
  if (queue === 'overdue') return rows.filter(overdue);
  if (queue === 'waiting') return rows.filter(waiting);
  return rows.filter((x) => attention(x) === (queue === 'attention'));
}

const ymd = (t: number) => new Date(t).toISOString().slice(0, 10);
const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;

/** The QBR pack: service against the contract or the standard target (clientcontract `quarterReview`, #489), value
 *  delivered (value.ts lines, measured and estimated kept apart), carrier review lines
 *  (carrierreview.ts), governance and decisions, change requests, improvement commitments,
 *  health with its drivers, and the security pack reference. Assembled, never recomputed;
 *  nothing internal (rule 11). A person shares it; nothing is sent from here. */
export function qbrPack(x: {
  view: ClientLifeView;
  quarterLabel: string;
  serviceMd: string;
  valueLines: { title: string; headline: string; basis: 'measured' | 'estimated' }[];
  carrierLines: string[];
  securityLines: string[];
  simulated: boolean;
}): string {
  const v = x.view;
  const L: string[] = [`# ${v.name}: quarterly business review, ${x.quarterLabel}`, ''];
  if (x.simulated) L.push('_Practice data: every figure in this pack is simulated._', '');
  L.push(`Lifecycle stage: ${STAGE_LABEL[v.stage]}. Client health ${v.health.score} of 100.`, '');
  L.push('## Health and what drives it', '');
  for (const d of v.health.drivers) L.push(`- ${d.label}${d.points ? ` (${d.points > 0 ? '+' : ''}${d.points})` : ''}`);
  L.push('', '## Service', '', x.serviceMd.trim(), '');
  L.push('## Value delivered', '');
  if (!x.valueLines.length) L.push('No value lines for this period.');
  for (const l of x.valueLines) L.push(`- **${l.title}** (${l.basis}): ${l.headline}`);
  L.push('', '## Carriers serving you', '');
  if (!x.carrierLines.length) L.push('No carrier review lines for this period.');
  for (const l of x.carrierLines) L.push(`- ${l}`);
  L.push('', '## Governance', '');
  for (const d of v.due) L.push(`- ${REVIEW_LABEL[d.kind]}: ${d.lastAt ? `last held ${ymd(d.lastAt)}, ` : 'none recorded yet, '}next due ${ymd(d.dueAt)}${d.overdueDays ? ` (${d.overdueDays} days overdue)` : ''}.`);
  const decided = v.reviews.flatMap((r) => r.decisions.map((t) => `${REVIEW_LABEL[r.kind]} ${ymd(r.heldAt)}: ${t}`));
  if (decided.length) { L.push('', 'Decisions recorded:', ''); for (const t of decided.slice(0, 12)) L.push(`- ${t}`); }
  L.push('', '## Change requests', '');
  if (!v.changes.length) L.push('None.');
  for (const c of v.changes) L.push(`- ${c.title}: ${c.status}${c.costInr != null ? `, priced impact ${inr(c.costInr)}` : ', impact not priced'}${c.slaImpact ? `; SLA: ${c.slaImpact}` : ''}. Impact: ${c.impact}`);
  L.push('', '## Continuous-improvement commitments', '');
  if (!v.commitments.length) L.push('None committed.');
  for (const c of v.commitments) L.push(`- ${c.title}: ${c.state}, due ${ymd(c.dueAt)}${c.source ? ` (committed at ${c.source})` : ''}.`);
  if (v.renewal) L.push('', '## Renewal', '', `Contract renewal state: ${v.renewal.state}; notice by ${ymd(v.renewal.noticeBy)}.`);
  L.push('', '## Security and data', '');
  if (!x.securityLines.length) L.push('The security pack is available on request.');
  for (const l of x.securityLines) L.push(`- ${l}`);
  L.push('', '_Prepared for the quarterly business review. A person shares this pack; nothing was sent automatically._');
  return L.join('\n');
}

/** The exit handover pack: stage history, design baseline, open changes and commitments, and the
 *  last reviews, so the client (or the next provider) can take over without archaeology. */
export function handoverPack(x: { view: ClientLifeView; simulated: boolean }): string {
  const v = x.view;
  const L: string[] = [`# ${v.name}: exit handover pack`, ''];
  if (x.simulated) L.push('_Practice data: this pack is simulated._', '');
  L.push(`Stage: ${STAGE_LABEL[v.stage]}. Health at handover: ${v.health.score} of 100.`, '');
  if (v.design) {
    L.push('## Solution design baseline', '', `- Requirements: ${v.design.requirements}`, `- Network: ${v.design.network}`);
    if (v.design.costBaselineInr != null) L.push(`- Cost baseline agreed at design: ${inr(v.design.costBaselineInr)} a year (the client's own baseline).`);
    L.push('');
  }
  L.push('## Stage history', '');
  if (!v.history.length) L.push('No stage moves recorded.');
  for (const h of v.history) L.push(`- ${ymd(h.at)}: ${STAGE_LABEL[h.stage]}${h.note ? ` — ${h.note}` : ''}`);
  L.push('', '## Open at handover', '');
  const openChanges = v.changes.filter((c) => c.status === 'proposed');
  const openCi = v.commitments.filter((c) => c.state !== 'done');
  if (!openChanges.length && !openCi.length) L.push('No open change requests or improvement commitments.');
  for (const c of openChanges) L.push(`- Change waiting: ${c.title} (impact: ${c.impact})`);
  for (const c of openCi) L.push(`- Commitment ${c.state}: ${c.title}, due ${ymd(c.dueAt)}`);
  L.push('', '## Last reviews', '');
  if (!v.reviews.length) L.push('None recorded.');
  for (const r of v.reviews.slice(0, 6)) L.push(`- ${REVIEW_LABEL[r.kind]} ${ymd(r.heldAt)}${r.decisions.length ? `: ${r.decisions.join('; ')}` : ''}`);
  L.push('', '_A person shares this pack; nothing was sent automatically._');
  return L.join('\n');
}

/** Practice client for the sandbox (#720 done-when): Velo moves design to run — baseline recorded,
 *  go-live checklist finished, hypercare held — with a QBR recorded, an improvement commitment
 *  committed, and a change request waiting for approval. Written by a person in the sandbox and
 *  marked simulated; the QBR pack and the change approval are the person's next two clicks. */
export function practiceClientLife(now: number): ClientLifeEvent[] {
  const clientId = 'VEL';
  const all = GO_LIVE_ITEMS.map(([id]) => id);
  return [
    { type: 'CLIENT_STAGE_SET', clientId, stage: 'design', simulated: true, note: 'Practice client (sandbox)',
      design: { requirements: 'Pan-India spare-parts distribution, 48 h delivery to dealers (practice).', network: 'Two regional warehouses, road linehaul, dealer last mile (practice).', costBaselineInr: 42000000 } },
    { type: 'CLIENT_STAGE_SET', clientId, stage: 'proposal', simulated: true, note: 'Proposal and tender issued (practice)' },
    { type: 'CLIENT_STAGE_SET', clientId, stage: 'contract', simulated: true, note: 'Contract signed (practice)' },
    { type: 'CLIENT_STAGE_SET', clientId, stage: 'implementation', simulated: true, checklist: all.slice(0, 3), note: 'Implementation started (practice)' },
    { type: 'CLIENT_STAGE_SET', clientId, stage: 'implementation', simulated: true, checklist: all, note: 'Go-live checklist complete (practice)' },
    { type: 'CLIENT_STAGE_SET', clientId, stage: 'hypercare', simulated: true, note: 'Go live; hypercare with daily KPIs (practice)' },
    { type: 'CLIENT_REVIEW_SET', review: { id: 'practice-hypercare', clientId, kind: 'hypercare', heldAt: now - D, decisions: ['Daily KPI review held; two dealer lanes watched (practice).'], simulated: true } },
    { type: 'CLIENT_STAGE_SET', clientId, stage: 'run', simulated: true, note: 'Hypercare exit agreed; into run (practice)' },
    { type: 'CLIENT_REVIEW_SET', review: { id: 'practice-steering', clientId, kind: 'steering', heldAt: now - 10 * D, decisions: ['Steering committee agreed the dealer-lane improvement plan (practice).'], simulated: true } },
    { type: 'CLIENT_REVIEW_SET', review: { id: 'practice-qbr', clientId, kind: 'qbr', heldAt: now - 5 * D, decisions: ['QBR agreed a same-day dispatch cut-off pilot (practice).'], simulated: true } },
    { type: 'CLIENT_CI_SET', commitment: { id: 'practice-ci', clientId, title: 'Same-day dispatch cut-off pilot at both warehouses (practice)', dueAt: now + 30 * D, source: 'the practice QBR', simulated: true } },
    { type: 'CLIENT_CHANGE_SET', change: { id: 'practice-change', clientId, title: 'Add Saturday dealer deliveries (practice)', impact: 'One extra delivery day on 14 dealer lanes; warehouse roster and carrier capacity to confirm (practice).', costInr: 180000, slaImpact: 'Saturday orders delivered Monday instead of Tuesday (practice).', simulated: true } },
  ];
}
