// Corrective and preventive action (#724). The case and each decision are events; nothing here contacts anyone.
import type { FamilyId } from './eventfamily';
import type { ProcessCard } from './processhub';

export type CapaSource = 'exception' | 'claim' | 'audit' | 'complaint';
export type CapaKind = 'corrective' | 'preventive';
export interface CapaAction { id: string; text: string; owner: string; dueAt: number; kind: CapaKind; closedAt?: number; closedBy?: string }
export interface CapaObservation { total: number; affected: number; evidence: string }
export interface CapaCase {
  id: string; title: string; source: CapaSource; sourceRef: string; openedAt: number; openedBy: string;
  simulated: boolean; whys: string[]; fishbone: string; actions: CapaAction[];
  plan: string; doText: string; check: string; act: string;
  review?: { before: CapaObservation; after: CapaObservation; at: number; by: string };
}
export type CapaEvent =
  | { type: 'CAPA_OPENED'; caseId: string; title: string; sourceKind: CapaSource; sourceRef: string; simulated: boolean }
  | { type: 'CAPA_CAUSE_SET'; caseId: string; whys: string[]; fishbone: string }
  | { type: 'CAPA_ACTION_ADDED'; caseId: string; action: Omit<CapaAction, 'closedAt' | 'closedBy'> }
  | { type: 'CAPA_ACTION_CLOSED'; caseId: string; actionId: string }
  | { type: 'CAPA_A3_SET'; caseId: string; plan: string; doText: string; check: string; act: string }
  | { type: 'CAPA_REVIEWED'; caseId: string; before: CapaObservation; after: CapaObservation };

export const CAPA_EVENT_FAMILY: Record<CapaEvent['type'], FamilyId> = {
  CAPA_OPENED: 'exceptions', CAPA_CAUSE_SET: 'exceptions', CAPA_ACTION_ADDED: 'exceptions',
  CAPA_ACTION_CLOSED: 'exceptions', CAPA_A3_SET: 'exceptions', CAPA_REVIEWED: 'exceptions',
};
type Recorded = { type: string; actor: string; recordedAt: number } & Record<string, unknown>;
const text = (v: unknown, max = 400) => typeof v === 'string' ? v.trim().slice(0, max) : '';
export function observationProblem(o: CapaObservation): string | null {
  if (!Number.isInteger(o.total) || o.total < 1 || o.total > 100000 || !Number.isInteger(o.affected) || o.affected < 0 || o.affected > o.total) return 'Enter whole counts: affected must be between zero and the total.';
  if (!text(o.evidence)) return 'Give the source for each count.';
  return null;
}
/** Fold only valid events. Unrecognised cases and duplicate actions do not create facts. */
export function projectCapa(events: readonly { type: string; actor: string; recordedAt: number }[]): Map<string, CapaCase> {
  const out = new Map<string, CapaCase>();
  // The event log breaks equal-millisecond ties by event id, not by write order.
  // Fold a case opening before its dependent events at the same timestamp, and
  // preserve the log order for every other tie (especially close and review).
  // only CAPA types are read below; filtering first keeps their order and
  // avoids sorting the whole log (#1472)
  const ordered = events
    .map((e, i) => ({ e, i }))
    .filter(({ e }) => e.type.startsWith('CAPA_'))
    .sort((a, b) =>
      a.e.recordedAt - b.e.recordedAt || Number(b.e.type === 'CAPA_OPENED') - Number(a.e.type === 'CAPA_OPENED') || a.i - b.i);
  for (const { e: raw } of ordered) {
    const e = raw as unknown as Recorded; const id = text(e.caseId, 100); if (!id) continue;
    if (e.type === 'CAPA_OPENED') {
      const title = text(e.title, 160), sourceRef = text(e.sourceRef, 200), source = e.sourceKind as CapaSource;
      if (!out.has(id) && title && sourceRef && ['exception', 'claim', 'audit', 'complaint'].includes(source))
        out.set(id, { id, title, source, sourceRef, openedAt: e.recordedAt, openedBy: e.actor, simulated: e.simulated === true, whys: [], fishbone: '', actions: [], plan: '', doText: '', check: '', act: '' });
      continue;
    }
    const c = out.get(id); if (!c) continue;
    if (e.type === 'CAPA_CAUSE_SET' && Array.isArray(e.whys)) { c.whys = e.whys.map((v) => text(v)).filter(Boolean).slice(0, 5); c.fishbone = text(e.fishbone, 1200); }
    else if (e.type === 'CAPA_ACTION_ADDED') {
      const a = e.action as CapaAction | undefined;
      if (a && text(a.id, 100) && text(a.text) && text(a.owner, 120) && Number.isFinite(a.dueAt) && Math.abs(a.dueAt) <= 8640000000000000 && (a.kind === 'corrective' || a.kind === 'preventive') && !c.actions.some((x) => x.id === a.id))
        c.actions.push({ id: text(a.id, 100), text: text(a.text), owner: text(a.owner, 120), dueAt: a.dueAt, kind: a.kind });
    } else if (e.type === 'CAPA_ACTION_CLOSED') {
      const a = c.actions.find((x) => x.id === e.actionId); if (a && a.closedAt == null) { a.closedAt = e.recordedAt; a.closedBy = e.actor; }
    } else if (e.type === 'CAPA_A3_SET') { c.plan = text(e.plan, 1200); c.doText = text(e.doText, 1200); c.check = text(e.check, 1200); c.act = text(e.act, 1200); }
    else if (e.type === 'CAPA_REVIEWED') {
      const before = e.before as CapaObservation, after = e.after as CapaObservation;
      if (before && after && !observationProblem(before) && !observationProblem(after) && c.actions.some((a) => a.closedAt != null && a.closedAt <= e.recordedAt))
        c.review = { before: { ...before, evidence: text(before.evidence) }, after: { ...after, evidence: text(after.evidence) }, at: e.recordedAt, by: e.actor };
    }
  }
  return out;
}

export type CapaQueue = 'all' | 'awaiting' | 'overdue' | 'reviewed';
/** One queue at a time (#1842): awaiting and overdue mean what the CAPA summary counts. */
export function filterCapaCases(cases: readonly CapaCase[], queue: CapaQueue, now: number): CapaCase[] {
  if (queue === 'awaiting') return cases.filter((c) => !c.review);
  if (queue === 'reviewed') return cases.filter((c) => c.review);
  if (queue === 'overdue') return Number.isFinite(now) ? cases.filter((c) => c.actions.some((a) => a.closedAt == null && a.dueAt < now)) : [];
  return [...cases];
}

/** The processes hub card belongs to this module. */
export function capaCard(health: string, attention: boolean): ProcessCard {
  return { id: 'quality-capa', issue: 724, title: 'Quality and continuous improvement',
    framework: 'ISO 9001 aligned corrective and preventive action, with a later evidence-based effectiveness check.',
    what: 'Record problems, root causes, corrective and preventive actions, and an improvement project. Compare person-entered counts and their ranges before and after an action.',
    stages: ['Record a problem', 'Find its cause', 'Assign an action', 'Close the action', 'Check effectiveness'],
    route: 'analytics', click: ['Quality improvement'], academyTrack: 'quality-capa', health, attention };
}
