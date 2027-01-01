// Duty financing through a regulated partner (#1283, part of #564; the sandbox slice, on the #515 pattern): an
// importer whose duty is assessed can be offered short-term finance for that duty by a regulated lender (a bank or
// NBFC, under RBI’s digital lending rules). Only a regulated lender may ever lend; this slice has a simulated
// lender only, in the sandbox, with made-up illustrative terms. A person chooses to request the practice offer, and
// that request is an event. Nothing is sent, borrowed or paid anywhere, and nothing here is an offer of credit.
//
//   assessed   a simulated import whose duty is assessed (practice data, below)
//   offer      the simulated lender’s practice terms: amount, term, fee and annual rate, labelled simulated
//   request    a person asks for it (DUTYFIN_REQUESTED, deterministic id, once per assessed duty)
//   limit      the existing admin-limit pattern (kernel/ops.ts): the per-action limit starts at zero, so nothing
//              is ever requested without a person; this slice adds no way to act alone
//
// Margin never appears client-side (rule 11): the client view carries the duty, the amount, the term, the fee and
// the rate only. Every event here is refused in the live workspace: the projection ignores events written there.
import type { KernelEvent } from './types';
import type { FamilyId } from './eventfamily';
import type { Workspace } from './work';
import type { ProcessCard } from './processhub';

export const DUTYFIN_NOTE = 'Simulated lender and illustrative terms, for practice only. Not an offer of credit; nothing is sent, borrowed or paid.';
/** Made-up practice terms of the simulated lender. Illustrative only. */
export const DUTYFIN_TERMS = { annualRatePct: 14.5, termDays: 30, flatFeeInr: 500, minInr: 25_000, maxInr: 5_000_000 } as const;

export interface DutyAssessment {
  /** deterministic id of the assessed duty */
  id: string;
  /** practice import reference */
  reference: string;
  client: string;
  /** duty assessed, INR */
  dutyInr: number;
  assessedAt: number;
  simulated: true;
}

/** Practice imports with duty assessed, for the sandbox only. Dates move with `now` so the screen never looks stale. */
export function practiceDutyAssessments(now: number): DutyAssessment[] {
  const D = 864e5;
  return [
    { id: 'duty-practice-1', reference: 'IMP-PRACTICE-1 (simulated)', client: 'Practice importer A (simulated)', dutyInr: 412_000, assessedAt: now - 1 * D, simulated: true },
    { id: 'duty-practice-2', reference: 'IMP-PRACTICE-2 (simulated)', client: 'Practice importer B (simulated)', dutyInr: 96_500, assessedAt: now - 2 * D, simulated: true },
    { id: 'duty-practice-3', reference: 'IMP-PRACTICE-3 (simulated)', client: 'Practice importer C (simulated)', dutyInr: 8_000, assessedAt: now - 3 * D, simulated: true },
  ];
}

export interface DutyOffer {
  assessmentId: string;
  lenderId: string;
  amountInr: number;
  termDays: number;
  feeInr: number;
  annualRatePct: number;
  simulated: true;
  illustrative: true;
}

/** The simulated lender’s practice offer for one assessed duty, or the reason it makes none. */
export function dutyOffer(a: DutyAssessment): DutyOffer | { refused: string } {
  const t = DUTYFIN_TERMS;
  if (!a.simulated) return { refused: 'only a simulated assessment can be shown a practice offer' };
  if (!Number.isFinite(a.dutyInr) || a.dutyInr <= 0) return { refused: 'no duty assessed' };
  if (a.dutyInr < t.minInr) return { refused: `duty under ₹${t.minInr.toLocaleString('en-IN')}` };
  if (a.dutyInr > t.maxInr) return { refused: `duty over ₹${t.maxInr.toLocaleString('en-IN')}` };
  const feeInr = Math.round((a.dutyInr * t.annualRatePct * t.termDays) / 365 / 100 + t.flatFeeInr);
  return { assessmentId: a.id, lenderId: 'sim-lender', amountInr: a.dutyInr, termDays: t.termDays, feeInr, annualRatePct: t.annualRatePct, simulated: true, illustrative: true };
}

export type DutyFinEvent = {
  type: 'DUTYFIN_REQUESTED';
  requestId: string;
  assessmentId: string;
  lenderId: string;
  amountInr: number;
  termDays: number;
  feeInr: number;
  annualRatePct: number;
  simulated: true;
};

/** Security-pack family of each DutyFinEvent (#487). */
export const DUTYFIN_EVENT_FAMILY: Record<DutyFinEvent['type'], FamilyId> = {
  DUTYFIN_REQUESTED: 'billing',
};

export interface DutyFinState {
  requestId: string;
  assessmentId: string;
  status: 'requested';
  requestedAt: number;
  requestedBy: string;
  offer: DutyOffer;
}

type Ev = KernelEvent & { ws?: 'live' };

/** Every request, by assessment id, as the log tells it. Live-workspace and malformed events are ignored, and a
 *  second request for the same assessed duty changes nothing (the id is deterministic). */
export function projectDutyFin(events: readonly KernelEvent[]): Map<string, DutyFinState> {
  const m = new Map<string, DutyFinState>();
  for (const raw of events as readonly Ev[]) {
    if (raw.type !== 'DUTYFIN_REQUESTED' || raw.ws === 'live') continue;
    const e = raw as Ev & DutyFinEvent;
    const okNums = [e.amountInr, e.feeInr, e.annualRatePct].every((x) => Number.isFinite(x) && x > 0) && Number.isInteger(e.termDays) && e.termDays > 0;
    if (!e.simulated || !okNums || m.has(e.assessmentId)) continue;
    m.set(e.assessmentId, {
      requestId: e.requestId,
      assessmentId: e.assessmentId,
      status: 'requested',
      requestedAt: e.recordedAt,
      requestedBy: e.actor,
      offer: { assessmentId: e.assessmentId, lenderId: e.lenderId, amountInr: e.amountInr, termDays: e.termDays, feeInr: e.feeInr, annualRatePct: e.annualRatePct, simulated: true, illustrative: true },
    });
  }
  return m;
}

export type DutyFinQueue = 'all' | 'waiting' | 'requested' | 'no-offer';
/** One queue at a time (#1848): waiting, requested and no-offer mean what the duty-financing summary counts,
 *  so the queues partition the list and their counts agree with the summary. */
export function filterDutyFin(assessments: readonly DutyAssessment[], requests: ReadonlyMap<string, DutyFinState>, queue: DutyFinQueue): DutyAssessment[] {
  if (queue === 'all') return [...assessments];
  return assessments.filter((a) => {
    const refused = 'refused' in dutyOffer(a);
    if (queue === 'no-offer') return refused;
    if (refused) return false;
    return queue === 'requested' ? requests.has(a.id) : !requests.has(a.id);
  });
}

/** Why a practice offer cannot be requested, or null. `perActionLimitInr` is the admin limit in force
 *  (kernel/ops.ts projectLimits), which starts at zero: at zero, only a person’s own request counts, and a
 *  request made without a person (`byPerson: false`) is always refused in this slice. */
export function dutyFinBlock(a: DutyAssessment, st: ReadonlyMap<string, DutyFinState>, ws: Workspace, o: { byPerson: boolean; perActionLimitInr: number }): string | null {
  if (ws !== 'sandbox') return 'Duty financing is practice only, in the sandbox: no lender is connected.';
  if (!o.byPerson) return 'A person must choose to request it: the admin limit starts at zero, so nothing is requested alone.';
  if (st.has(a.id)) return 'already requested';
  const offer = dutyOffer(a);
  if ('refused' in offer) return offer.refused;
  return null;
}

/** The event for a person requesting the practice offer. Deterministic id; throws outside the sandbox or when
 *  refused. Recording it sends, borrows and pays nothing. */
export function dutyFinRequest(a: DutyAssessment, st: ReadonlyMap<string, DutyFinState>, ws: Workspace, o: { byPerson: boolean; perActionLimitInr: number }): DutyFinEvent {
  const block = dutyFinBlock(a, st, ws, o);
  if (block) throw new Error(block[0].toUpperCase() + block.slice(1) + (block.endsWith('.') ? '' : '.'));
  const offer = dutyOffer(a) as DutyOffer;
  return { type: 'DUTYFIN_REQUESTED', requestId: `dutyfin-${a.id}`, assessmentId: a.id, lenderId: offer.lenderId, amountInr: offer.amountInr, termDays: offer.termDays, feeInr: offer.feeInr, annualRatePct: offer.annualRatePct, simulated: true };
}

/** What the client may see: its duty and the practice terms. Never margin, cost or revenue (rule 11). */
export const dutyFinClientView = (a: DutyAssessment, r?: DutyFinState) => ({
  reference: a.reference,
  dutyInr: a.dutyInr,
  simulated: true as const,
  ...(r ? { status: r.status, amountInr: r.offer.amountInr, termDays: r.offer.termDays, feeInr: r.offer.feeInr, annualRatePct: r.offer.annualRatePct, illustrative: true as const } : {}),
});

/** Processes-hub card (#728). Health is filled in by the caller from `projectDutyFin`. */
export function dutyFinCard(health: string, attention: boolean): ProcessCard {
  return {
    id: 'duty-financing',
    issue: 1283,
    title: 'Duty financing (practice)',
    framework: 'Embedded finance through a regulated partner, beside early payment (#515): only a regulated lender may lend, under RBI’s digital lending rules, so the sandbox slice uses a simulated lender with illustrative terms and a person’s request is recorded as an event. Nothing is sent, borrowed or paid.',
    what: 'For a simulated import whose duty is assessed, a practice offer from a simulated lender: amount, term, fee and annual rate, labelled simulated and illustrative. A person chooses to request it; the admin limit starts at zero, so nothing is requested alone, and margin never appears client-side.',
    stages: ['Duty assessed (simulated)', 'Practice offer shown', 'A person requests it', 'Nothing sent or paid'],
    route: 'audit',
    click: ['Payables & cash'],
    academyTrack: 'money',
    health,
    attention,
  };
}
