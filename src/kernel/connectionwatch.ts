// Connection watch (#2343): the hand-overs between two legs of a shipment that are
// still to come, tightest first, so a connection that will be missed is seen before
// it happens rather than after.
//
//   inbound        the last milestone of the earlier leg: its actual time where it
//                  has happened, else its latest estimate, else its plan. The basis
//                  is named on every row — an estimate is never shown as a fact
//   outbound       the first milestone of the next leg, on the same basis. A leg
//                  that has already left is not watched: that connection is history
//   slack          outbound less inbound, in hours. A subtraction of recorded
//                  times, not a promise. The planned slack stands beside it, so
//                  how much of the hand-over the delay has eaten is plain
//   tight          under TIGHT_H hours. That line is an assumption, stated wherever
//                  the figure is shown; it is not a carrier's minimum connect time,
//                  which is not in the log
//   missed         negative slack: as the times now stand, the goods arrive after
//                  the next leg leaves
//
// Hand-overs where the two legs meet at different places are counted apart and
// never judged: the transfer between them is not recorded, so its time is unknown,
// not zero. Unreadable times are counted apart the same way.
//
// Advice only for a person: nothing is rebooked, tendered, booked or contacted, and
// whether to rebook the next leg or expedite the inbound one is a person's decision.
// Practice figures in the sandbox are simulated.
import type { Mode, ShipmentState } from './types';

const H = 3600_000;
const D = 24 * H;
/** Assumption: a hand-over with less slack than this is called tight. Not a carrier minimum. */
export const TIGHT_H = 12;
/** Hand-overs whose outbound leg leaves within this window are watched. */
export const WATCH_D = 14;

export type TimeBasis = 'actual' | 'estimate' | 'plan';
export type ConnectionState = 'missed as planned' | 'tight' | 'ok';

export interface ConnectionRow {
  key: string;
  shipmentId: string;
  shipmentRef: string;
  clientId: string;
  place: string;
  inboundMode: Mode;
  outboundMode: Mode;
  inboundAt: number;
  inboundBasis: TimeBasis;
  outboundAt: number;
  outboundBasis: TimeBasis;
  slackH: number; // outbound less inbound on the times as they now stand
  plannedSlackH: number; // the same subtraction on the planned times, for context
  state: ConnectionState;
}

export interface ConnectionWatch {
  rows: ConnectionRow[]; // tightest first
  missed: number;
  tight: number;
  ok: number;
  differentPlace: number; // hand-overs not judged: the transfer between places is not recorded
  unreadable: number; // hand-overs with a time that cannot be read, counted apart
  tightH: number; // the assumption behind 'tight', carried so a screen can state it
}

const basisOf = (m: { act?: number; est?: number; plannedAt: number }): { at: number; basis: TimeBasis } | null => {
  if (m.act != null) return Number.isFinite(m.act) ? { at: m.act, basis: 'actual' } : null;
  if (m.est != null) return Number.isFinite(m.est) ? { at: m.est, basis: 'estimate' } : null;
  return Number.isFinite(m.plannedAt) ? { at: m.plannedAt, basis: 'plan' } : null;
};

/** Every leg-to-leg hand-over still to come within the watch window, tightest first. */
export function connectionWatch(shipments: Iterable<ShipmentState>, now: number): ConnectionWatch {
  const rows: ConnectionRow[] = [];
  let differentPlace = 0;
  let unreadable = 0;
  for (const s of shipments) {
    if (s.actualDelivery != null || s.status === 'Delivered') continue;
    const legs = [...s.legs].sort((a, b) => a.seq - b.seq);
    for (let i = 0; i + 1 < legs.length; i++) {
      const inbound = legs[i];
      const outbound = legs[i + 1];
      const first = outbound.milestones[0];
      const last = inbound.milestones[inbound.milestones.length - 1];
      if (!first || !last) continue;
      if (first.act != null) continue; // already left: history, not a watch
      const out = basisOf(first);
      const inn = basisOf(last);
      if (!out || !inn || !Number.isFinite(first.plannedAt) || !Number.isFinite(last.plannedAt)) {
        unreadable++;
        continue;
      }
      if (out.at > now + WATCH_D * D) continue; // beyond the window: not yet a watch
      if (inbound.to !== outbound.from) {
        differentPlace++;
        continue;
      }
      const slackH = (out.at - inn.at) / H;
      rows.push({
        key: `${s.id}:${inbound.seq}-${outbound.seq}`,
        shipmentId: s.id,
        shipmentRef: s.plan.ref,
        clientId: s.plan.clientId,
        place: inbound.to,
        inboundMode: inbound.mode,
        outboundMode: outbound.mode,
        inboundAt: inn.at,
        inboundBasis: inn.basis,
        outboundAt: out.at,
        outboundBasis: out.basis,
        slackH,
        plannedSlackH: (first.plannedAt - last.plannedAt) / H,
        state: slackH < 0 ? 'missed as planned' : slackH < TIGHT_H ? 'tight' : 'ok',
      });
    }
  }
  rows.sort((a, b) => a.slackH - b.slackH || a.outboundAt - b.outboundAt || a.key.localeCompare(b.key));
  return {
    rows,
    missed: rows.filter((r) => r.state === 'missed as planned').length,
    tight: rows.filter((r) => r.state === 'tight').length,
    ok: rows.filter((r) => r.state === 'ok').length,
    differentPlace,
    unreadable,
    tightH: TIGHT_H,
  };
}
