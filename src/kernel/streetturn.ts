// Street-turn matching (#2314, part of #564): pair an import container arriving at a place
// with a waiting export order starting there, so the empty need not go back to a depot and
// another empty be released for the export.
//
// A candidate is only a suggestion for a person. Nothing here records, books, tenders or
// contacts anyone: the shipping line has to approve reusing its container, and whether the
// box is empty, clean, undamaged and cleared is not in the log. The empty moves avoided are
// counted, not measured: one depot return and one empty release that a reuse would not need.
import type { ShipmentState } from './types';
import { oceanUnit, type OrderState } from './orders';
import { LOC } from './ref';

const H = 3600_000;
const ARRIVE_WITHIN_H = 7 * 24; // an arrival further out than this is not yet a reuse to plan
const ARRIVED_WITHIN_H = 48; // arrived longer ago than this, the empty has probably already gone back
const READY_WITHIN_H = 72; // goods ready later than this after arrival would keep the box waiting
const BOX_TYPES = ['20GP', '40GP', '40HC'];

export interface StreetTurnMatch {
  shipmentId: string;
  legSeq: number;
  partyId: string; // the arriving leg's shipping line, whose approval a reuse needs
  orderId: string;
  place: string; // where the container arrives and the order waits
  equipment: string; // the arriving box type, which the order must fit in one unit of
  arriveAt: number; // actual, latest estimate or plan for the leg's arrival step
  readyAt: number; // when the export goods are ready
  waitH: number; // how long the empty would wait for the goods, never negative
  slackH: number; // requiredAt less the later of arrival and ready: time in hand, not a promise
  emptyMovesAvoided: number; // counted: the depot return and the empty release a reuse skips
}

/** When an ocean leg's box reaches its destination: the arrival step's actual, estimate or plan. */
function arrivalAt(leg: ShipmentState['legs'][number]): number | null {
  const step =
    leg.milestones.find((m) => m.code === 'DISCHARGED') ??
    leg.milestones.find((m) => m.code === 'ARRIVED') ??
    leg.milestones[leg.milestones.length - 1];
  if (!step) return null;
  const at = step.act ?? step.est ?? step.plannedAt;
  return Number.isFinite(at) ? at : null;
}

/**
 * Reuse candidates: a shipment whose last leg is ocean, arriving at a place within the window
 * above, its box type on the leg, paired with a waiting open order starting at that place,
 * bound for another country, fitting in one box of that type, its goods ready within 72 hours
 * of the arrival and time still in hand against its required date. Pooled orders are left out:
 * their equipment is already shared. One match per shipment and per order, the shortest wait
 * for the goods first.
 */
export function streetTurnMatches(
  shipments: Iterable<ShipmentState>,
  orders: Iterable<OrderState>,
  now: number,
): StreetTurnMatch[] {
  const waiting = [...orders].filter(
    (o) =>
      o.status === 'Open' &&
      !o.poolId &&
      o.origin !== o.destination &&
      LOC[o.origin] &&
      LOC[o.destination] &&
      LOC[o.origin].country !== LOC[o.destination].country &&
      o.weightKg > 0 &&
      o.volumeCbm > 0,
  );
  const candidates: StreetTurnMatch[] = [];
  for (const s of shipments) {
    if (s.status === 'Delivered') continue;
    const leg = s.legs[s.legs.length - 1];
    if (!leg || leg.mode !== 'ocean' || leg.status === 'done') continue;
    const equipment = String(leg.details.equipment ?? '');
    if (!BOX_TYPES.includes(equipment)) continue;
    const arriveAt = arrivalAt(leg);
    if (arriveAt == null || arriveAt < now - ARRIVED_WITHIN_H * H || arriveAt > now + ARRIVE_WITHIN_H * H) continue;
    const unit = oceanUnit(equipment);
    for (const o of waiting) {
      if (o.origin !== leg.to) continue;
      if (o.weightKg > unit.kg || o.volumeCbm > unit.cbm) continue;
      if (o.readyAt > arriveAt + READY_WITHIN_H * H) continue;
      const from = Math.max(arriveAt, o.readyAt);
      if (o.requiredAt <= from) continue;
      candidates.push({
        shipmentId: s.id,
        legSeq: leg.seq,
        partyId: leg.partyId,
        orderId: o.id,
        place: leg.to,
        equipment,
        arriveAt,
        readyAt: o.readyAt,
        waitH: Math.max(0, (o.readyAt - arriveAt) / H),
        slackH: (o.requiredAt - from) / H,
        emptyMovesAvoided: 2,
      });
    }
  }
  candidates.sort((a, b) => a.waitH - b.waitH || a.arriveAt - b.arriveAt || a.shipmentId.localeCompare(b.shipmentId));
  const usedShipments = new Set<string>();
  const usedOrders = new Set<string>();
  return candidates.filter((c) => {
    if (usedShipments.has(c.shipmentId) || usedOrders.has(c.orderId)) return false;
    usedShipments.add(c.shipmentId);
    usedOrders.add(c.orderId);
    return true;
  });
}
