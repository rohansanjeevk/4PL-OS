// Cut-off watch (#2354): ocean and air legs leaving soon, against the document,
// VGM and gate cut-offs a person recorded for them, soonest cut-off first, so a
// cut-off is seen before it passes rather than after.
//
//   recorded     a cut-off exists only where a person recorded it for that leg
//                (CUT_OFF_SET). It is never assumed from the departure time,
//                the mode, the place or a past leg, and a leg with no cut-off
//                recorded is not checked, not safe. The latest record for a
//                leg and kind stands; an earlier one is history
//   departure    the leg's DEPARTED milestone: its actual time where it has
//                happened, else its latest estimate, else its plan, labelled
//                on every row — the same times the shipment screen shows. A leg
//                that has already left is not watched
//   due soon     a cut-off within DUE_SOON_H hours. That line is an assumption,
//                stated wherever the figure is shown; it is not a carrier rule
//   passed       the recorded cut-off is behind us and the leg has not left:
//                as the records stand, that cut-off has been missed. Whether
//                the carrier will still accept the filing or the box is not
//                in the log and is never guessed
//
// Unreadable cut-off records are counted apart and never judged. Advice only
// for a person: nothing is filed, submitted, booked, rebooked or contacted,
// and whether to file, gate in or roll to a later sailing or flight is a
// person's decision. Practice figures in the sandbox are simulated.
import type { FamilyId } from './eventfamily';
import type { Mode, ShipmentState } from './types';

const H = 3600_000;
const D = 24 * H;
/** Assumption: a recorded cut-off this close is called due soon. Not a carrier rule. */
export const DUE_SOON_H = 24;
/** Legs departing within this window are watched. */
export const WATCH_D = 14;

export const CUT_OFF_KINDS = ['document', 'vgm', 'gate', 'customs', 'other'] as const;
export type CutOffKind = (typeof CUT_OFF_KINDS)[number];
export const CUT_OFF_KIND_LABEL: Record<string, string> = {
  document: 'Document cut-off',
  vgm: 'VGM cut-off',
  gate: 'Gate cut-off',
  customs: 'Customs cut-off',
  other: 'Other cut-off',
};

export type CutOffEvent = {
  type: 'CUT_OFF_SET';
  /** the leg the cut-off belongs to, by its sequence on the shipment */
  legSeq: number;
  /** what must be done by then, as recorded; kept as recorded, never renamed */
  kind: string;
  /** when it must be done by, epoch ms, as the carrier told the person who recorded it */
  cutoffAt: number;
  note?: string;
};

/** Security-pack family of each CutOffEvent event (#487): a new type above does not type-check until it is
 *  mapped here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const CUT_OFF_EVENT_FAMILY: Record<CutOffEvent['type'], FamilyId> = {
  CUT_OFF_SET: 'shipments',
};

export type TimeBasis = 'actual' | 'estimate' | 'plan';
export type CutOffState = 'passed' | 'due soon' | 'ok';

export interface CutOffRow {
  key: string; // shipmentId|legSeq|kind
  shipmentId: string;
  shipmentRef: string;
  clientId: string;
  legSeq: number;
  mode: Mode;
  from: string;
  to: string;
  kind: string;
  cutoffAt: number;
  hoursLeft: number; // cutoffAt less now; negative once passed
  departureAt: number;
  departureBasis: TimeBasis;
  state: CutOffState;
}

export interface CutOffWatch {
  rows: CutOffRow[]; // soonest cut-off first
  passed: number;
  dueSoon: number;
  ok: number;
  /** departing ocean/air legs in the window with no cut-off recorded: not checked, not safe */
  notChecked: number;
  /** cut-off records that cannot be read, counted apart and never judged */
  unreadable: number;
  dueSoonH: number; // the assumption behind 'due soon', carried so a screen can state it
}

/** What is wrong with a cut-off a person is about to record, in plain words; empty means it can be written. */
export function cutOffErrors(kind: string, cutoffAt: number): string[] {
  const out: string[] = [];
  if (!kind.trim()) out.push('Say what the cut-off is for.');
  if (!Number.isFinite(cutoffAt)) out.push('Give the cut-off time the carrier stated.');
  return out;
}

type RawEvent = { type: string } & Record<string, unknown>;

export interface RecordedCutOff {
  shipmentId: string;
  legSeq: number;
  kind: string;
  cutoffAt: number;
}

/**
 * The cut-offs a person recorded, latest record per shipment, leg and kind
 * standing, soonest first. This is the one reading of CUT_OFF_SET: the watch
 * and the app feed (apps/feed.ts, which feeds the cut-off starter app) both
 * use it, so neither invents a cut-off the other does not hold. Unreadable
 * records are counted apart and never judged.
 */
export function recordedCutOffs(events: Iterable<RawEvent>): { cutOffs: RecordedCutOff[]; unreadable: number } {
  const latest = new Map<string, RecordedCutOff>();
  let unreadable = 0;
  for (const e of events) {
    if (e.type !== 'CUT_OFF_SET') continue;
    const shipmentId = typeof e.shipmentId === 'string' ? e.shipmentId : '';
    const legSeq = typeof e.legSeq === 'number' ? e.legSeq : NaN;
    const kind = typeof e.kind === 'string' ? e.kind.trim() : '';
    const cutoffAt = typeof e.cutoffAt === 'number' ? e.cutoffAt : NaN;
    if (!shipmentId || !Number.isFinite(legSeq) || !kind || !Number.isFinite(cutoffAt)) { unreadable++; continue; }
    latest.set(`${shipmentId}|${legSeq}|${kind}`, { shipmentId, legSeq, kind, cutoffAt });
  }
  return { cutOffs: [...latest.values()].sort((a, b) => a.cutoffAt - b.cutoffAt || a.shipmentId.localeCompare(b.shipmentId) || a.legSeq - b.legSeq || a.kind.localeCompare(b.kind)), unreadable };
}

/** Every recorded cut-off on an ocean or air leg leaving within the watch window, soonest first. */
export function cutOffWatch(shipments: Iterable<ShipmentState>, events: Iterable<RawEvent>, now: number): CutOffWatch {
  const { cutOffs, unreadable } = recordedCutOffs(events);
  const rows: CutOffRow[] = [];
  let notChecked = 0;
  for (const s of shipments) {
    if (s.actualDelivery != null) continue;
    for (const leg of s.legs) {
      if (leg.mode !== 'ocean' && leg.mode !== 'air') continue;
      if (leg.status === 'done') continue;
      const dep = leg.milestones.find((m) => m.code === 'DEPARTED') ?? leg.milestones[0];
      if (!dep || dep.act != null) continue; // already left: history, not watched
      const departureAt = dep.est != null ? dep.est : dep.plannedAt;
      if (!Number.isFinite(departureAt) || departureAt < now - D || departureAt > now + WATCH_D * D) continue;
      const mine = cutOffs.filter((c) => c.shipmentId === s.id && c.legSeq === leg.seq);
      if (!mine.length) { notChecked++; continue; }
      for (const c of mine) {
        const hoursLeft = (c.cutoffAt - now) / H;
        rows.push({
          key: `${s.id}|${leg.seq}|${c.kind}`,
          shipmentId: s.id,
          shipmentRef: s.plan.ref,
          clientId: s.plan.clientId,
          legSeq: leg.seq,
          mode: leg.mode,
          from: leg.from,
          to: leg.to,
          kind: c.kind,
          cutoffAt: c.cutoffAt,
          hoursLeft,
          departureAt,
          departureBasis: dep.est != null ? 'estimate' : 'plan',
          state: hoursLeft < 0 ? 'passed' : hoursLeft < DUE_SOON_H ? 'due soon' : 'ok',
        });
      }
    }
  }
  rows.sort((a, b) => a.cutoffAt - b.cutoffAt || a.key.localeCompare(b.key));
  return {
    rows,
    passed: rows.filter((r) => r.state === 'passed').length,
    dueSoon: rows.filter((r) => r.state === 'due soon').length,
    ok: rows.filter((r) => r.state === 'ok').length,
    notChecked,
    unreadable,
    dueSoonH: DUE_SOON_H,
  };
}
