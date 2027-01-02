// Current recorded active legs by their own lane and carrier; no availability is inferred.
import type { Mode, ShipmentState } from './types';
import { canonicalRef } from './ref';

export interface ExposureCarrier { partyId: string; legs: number; shipmentIds: string[] }
export interface ExposureLane { from: string; to: string; mode: Mode; legs: number; unknownCarrier: number; carriers: ExposureCarrier[]; shipmentIds: string[]; oneKnownCarrier: boolean }
export interface CarrierExposure { lanes: ExposureLane[]; unlocatedLegs: number }

/** Each active leg counts once, including legs with no assigned carrier. Missing routes are not grouped. */
export function carrierLaneExposure(ships: Iterable<ShipmentState>, filter: { client?: string; mode?: Mode } = {}): CarrierExposure {
  const lanes = new Map<string, { from: string; to: string; mode: Mode; legs: number; unknown: number; carriers: Map<string, { legs: number; ids: Set<string> }>; ids: Set<string> }>();
  let unlocatedLegs = 0;
  for (const s of ships) {
    if (s.actualDelivery != null || (filter.client && s.plan.clientId !== filter.client)) continue;
    for (const l of s.legs) {
      if (l.status !== 'active' || (filter.mode && l.mode !== filter.mode)) continue;
      const from = typeof l.from === 'string' ? l.from.trim() : '';
      const to = typeof l.to === 'string' ? l.to.trim() : '';
      if (!from || !to) { unlocatedLegs++; continue; }
      const key = JSON.stringify([from, to, l.mode]);
      const row = lanes.get(key) ?? { from, to, mode: l.mode, legs: 0, unknown: 0, carriers: new Map(), ids: new Set() };
      row.legs++; row.ids.add(s.id);
      const raw = typeof l.partyId === 'string' ? l.partyId.trim() : '';
      if (!raw) row.unknown++;
      else {
        const id = canonicalRef('party', raw);
        const carrier = row.carriers.get(id) ?? { legs: 0, ids: new Set<string>() };
        carrier.legs++; carrier.ids.add(s.id); row.carriers.set(id, carrier);
      }
      lanes.set(key, row);
    }
  }
  return { unlocatedLegs, lanes: [...lanes.values()].map((r): ExposureLane => ({
    from: r.from, to: r.to, mode: r.mode, legs: r.legs, unknownCarrier: r.unknown,
    carriers: [...r.carriers].map(([partyId, c]) => ({ partyId, legs: c.legs, shipmentIds: [...c.ids].sort() })).sort((a, b) => b.legs - a.legs || a.partyId.localeCompare(b.partyId)),
    shipmentIds: [...r.ids].sort(), oneKnownCarrier: r.carriers.size === 1 && r.unknown === 0,
  })).sort((a, b) => Number(b.oneKnownCarrier) - Number(a.oneKnownCarrier) || b.legs - a.legs || a.from.localeCompare(b.from) || a.to.localeCompare(b.to) || a.mode.localeCompare(b.mode)) };
}
