// Backhaul matching (#2306, part of #564): pair a road truck arriving at a place with a waiting
// order leaving that place, so the truck need not return empty.
//
// A candidate is only a suggestion for a person. Nothing here records, tenders, books or contacts
// anyone: whether that carrier's truck is free after delivery, the right size for the order and
// willing to take it is not in the log and must be checked with the carrier. The empty km avoided
// is an estimate from place distance (kernel/sim.ts distanceKm): the empty drive back to where the
// arriving leg started, less the empty drive still needed from the order's destination to there.
import type { ShipmentState } from './types';
import type { OrderState } from './orders';
import { distanceKm } from './sim';

const H = 3600_000;

export interface BackhaulMatch {
  shipmentId: string;
  legSeq: number;
  partyId: string; // the arriving leg's carrier
  orderId: string;
  place: string; // where the truck arrives and the order waits
  arriveAt: number; // latest estimate for the leg's last step, else its plan
  departAt: number; // the later of arriving and the order being ready
  waitH: number; // departAt less arriveAt
  slackH: number; // requiredAt less departAt: time in hand at departure, not a delivery promise
  loadedKm: number; // estimate, place distance
  emptyKmAvoided: number; // estimate, see the header
  returnsHome: boolean; // the order goes back to where the arriving leg started
}

export interface BackhaulOptions {
  windowH?: number; // arrivals further ahead than this are not matched yet
  maxWaitH?: number; // a truck is not asked to wait longer than this for the goods
}

/**
 * Matches, best first, one per waiting order and one per arriving leg. Only a shipment's last leg
 * counts, and only while it is a road leg not yet done: a truck with a leg still to run after this
 * one is already committed onward. Only open orders not already approved into a shared pool count.
 */
export function backhaulMatches(
  shipments: Iterable<ShipmentState>,
  orders: Iterable<OrderState>,
  now: number,
  opts: BackhaulOptions = {},
): BackhaulMatch[] {
  const windowH = opts.windowH ?? 96;
  const maxWaitH = opts.maxWaitH ?? 48;
  const waiting = [...orders].filter(
    (o) => o.status === 'Open' && !o.poolId && o.origin !== o.destination && o.weightKg > 0 && o.volumeCbm > 0,
  );
  const found: BackhaulMatch[] = [];
  for (const s of shipments) {
    if (s.actualDelivery) continue;
    const leg = s.legs[s.legs.length - 1];
    if (!leg || leg.mode !== 'road' || leg.status === 'done') continue;
    const end = leg.milestones[leg.milestones.length - 1];
    if (!end || end.act != null) continue;
    const arriveAt = end.est ?? end.plannedAt;
    if (arriveAt < now || arriveAt > now + windowH * H) continue;
    for (const o of waiting) {
      if (o.origin !== leg.to) continue;
      const departAt = Math.max(arriveAt, o.readyAt);
      const waitH = (departAt - arriveAt) / H;
      if (waitH > maxWaitH) continue;
      const slackH = (o.requiredAt - departAt) / H;
      if (slackH <= 0) continue;
      const emptyKmAvoided = Math.max(0, distanceKm(leg.to, leg.from) - distanceKm(o.destination, leg.from));
      found.push({
        shipmentId: s.id,
        legSeq: leg.seq,
        partyId: leg.partyId,
        orderId: o.id,
        place: leg.to,
        arriveAt,
        departAt,
        waitH,
        slackH,
        loadedKm: distanceKm(o.origin, o.destination),
        emptyKmAvoided,
        returnsHome: o.destination === leg.from,
      });
    }
  }
  found.sort(
    (a, b) =>
      Number(b.returnsHome) - Number(a.returnsHome) ||
      b.emptyKmAvoided - a.emptyKmAvoided ||
      a.waitH - b.waitH ||
      a.orderId.localeCompare(b.orderId) ||
      a.shipmentId.localeCompare(b.shipmentId),
  );
  const usedOrders = new Set<string>();
  const usedLegs = new Set<string>();
  return found.filter((m) => {
    const legKey = `${m.shipmentId}|${m.legSeq}`;
    if (usedOrders.has(m.orderId) || usedLegs.has(legKey)) return false;
    usedOrders.add(m.orderId);
    usedLegs.add(legKey);
    return true;
  });
}
