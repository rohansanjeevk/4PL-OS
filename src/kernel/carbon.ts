// Carbon accounting for freight, following the structure of ISO 14083 and the GLEC Framework:
// each transport leg is tonne-km x a well-to-wheel emission intensity for its mode, plus a handling
// amount for each hub the cargo passes through. Distances: sea legs use the sailing route (searoutes.ts seaLeg),
// air legs the great-circle distance plus 95 km, road legs the routed road km (kernel/roadkm.gen.ts, #536).
// The intensities below are INDICATIVE PLACEHOLDERS in the range the industry publishes, not official
// defaults: replace them with the current GLEC default values or, better, carriers' primary data.
import { factorLabel, matchFactor } from './carbonfactors';
import type { LegState, Mode, ShipmentState } from './types';
import { LOC, PARTY } from './ref';
import { seaLeg, type SeaSource } from './searoutes';
import { distanceKm } from './sim';
import { profileLabel } from './lanes';
import { hash } from './ids';

/** grams CO2e per tonne-km, well-to-wheel */
export const INTENSITY: Record<Exclude<Mode, 'warehouse'>, number> = { ocean: 13, air: 640, road: 92 };
export const HUB_KG_PER_T = 1.1; // each port, airport or cross-dock handling
export const WAREHOUSE_KG_PER_T_DAY = 0.45;
export const EXPRESS_UPLIFT = 0.12; // an express road leg burns more
export const CARBON_PRICE_DEFAULT = 2500; // internal price, INR per tonne CO2e (an assumption)
const EARTH_KM = 6371;

/** a carrier's fleet efficiency against the mode average (1 = average). Simulated here; in production, carriers' reported intensities. */
export function carrierIndex(partyId: string): number {
  const u = (parseInt(hash(`co2|${partyId}`).slice(0, 6), 36) % 1000) / 1000;
  return +(0.86 + u * 0.3).toFixed(2);
}
export function legKm(mode: Mode, from: string, to: string): number {
  if (mode === 'warehouse' || from === to) return 0;
  if (mode === 'ocean') return seaLeg(from, to).km;
  if (mode === 'air') {
    const A = LOC[from],
      B = LOC[to];
    const r = Math.PI / 180;
    const x = Math.sin(((B.lat - A.lat) * r) / 2) ** 2 + Math.cos(A.lat * r) * Math.cos(B.lat * r) * Math.sin(((B.lon - A.lon) * r) / 2) ** 2;
    return EARTH_KM * 2 * Math.asin(Math.sqrt(x)) + 95;
  }
  return distanceKm(from, to);
}
export interface LegCo2 {
  seq: number;
  mode: Mode;
  km: number;
  tkm: number;
  kg: number;
  transportKg: number;
  hubKg: number;
  /** for a sea leg, where its distance comes from (searoutes.ts) */
  factor?: { grams: number; label: string; publicMethod: string; simulated: boolean };
  seaSource?: SeaSource;
}
/** emissions of moving `weightKg` over one leg with one carrier */
export function quoteCo2(partyId: string, mode: Mode, from: string, to: string, weightKg: number, dwellDays = 0, express = false, details: LegState['details'] = {}): Omit<LegCo2, 'seq' | 'mode'> {
  const t = weightKg / 1000;
  const km = legKm(mode, from, to);
  const tkm = t * km;
  const trade = LOC[from]?.country + '-' + LOC[to]?.country;
  const row = matchFactor(mode, partyId, trade, details);
  const grams = row?.grams ?? (mode === 'warehouse' ? 0 : INTENSITY[mode] * carrierIndex(partyId) * (express ? 1 + EXPRESS_UPLIFT : 1));
  const transportKg = tkm * grams / 1000;
  // Only controlled provenance goes into client exports, never private source references.
  const publicMethod = row ? (row.partyId ? 'Carrier' : 'GLEC') + ' v' + row.version + ' · ' + row.month : 'Simulated carrier index and indicative ' + mode + ' factor' + (express ? ' with express uplift' : '');
  const factor = mode === 'warehouse' ? undefined : { grams, label: row ? factorLabel(row) : publicMethod, publicMethod, simulated: !row };
  const hubKg = mode === 'warehouse' ? t * WAREHOUSE_KG_PER_T_DAY * dwellDays : mode === 'road' ? 0 : t * HUB_KG_PER_T * 2; // loaded and discharged
  const out = { factor, km: Math.round(km), tkm: Math.round(tkm), kg: +(transportKg + hubKg).toFixed(1), transportKg: +transportKg.toFixed(1), hubKg: +hubKg.toFixed(1) };
  return mode === 'ocean' && from !== to ? { ...out, seaSource: seaLeg(from, to).source } : out;
}
export function legCo2(s: ShipmentState, l: LegState): LegCo2 {
  const dwell = l.mode === 'warehouse' ? Math.max(0, (l.milestones[l.milestones.length - 1].plannedAt - l.milestones[0].plannedAt) / 864e5) : 0;
  const express = (s.mitigations ?? []).some((g) => g.kind === 'EXPRESS_ROAD' && g.legSeq === l.seq);
  return { seq: l.seq, mode: l.mode, ...quoteCo2(l.partyId, l.mode, l.from, l.to, s.plan.weightKg, dwell, express, l.details) };
}
export interface ShipCo2 {
  kg: number;
  tkm: number;
  intensity: number; // g CO2e per tonne-km over the whole chain
  legs: LegCo2[];
}
export function shipmentCo2(s: ShipmentState): ShipCo2 {
  const legs = s.legs.map((l) => legCo2(s, l));
  const kg = legs.reduce((a, l) => a + l.kg, 0);
  const tkm = legs.reduce((a, l) => a + l.tkm, 0);
  return { kg: +kg.toFixed(1), tkm, intensity: tkm ? +((kg * 1000) / tkm).toFixed(1) : 0, legs };
}

export interface Emissions {
  methods: string[];
  shipments: number;
  kg: number;
  tkm: number;
  intensity: number;
  byMode: { mode: Mode; kg: number; tkm: number }[];
  byClient: { clientId: string; kg: number; shipments: number }[];
  byLane: { lane: string; kg: number; shipments: number; perShipmentKg: number }[];
  byCarrier: { partyId: string; name: string; kg: number; tkm: number; intensity: number; index: number }[];
}
/** emissions of everything delivered in a period (the same scope the service analytics use) */
export function emissions(shipments: Iterable<ShipmentState>, f: { from: number; to: number; client?: string; mode?: Mode }): Emissions {
  const methods = new Set<string>();
  const modes = new Map<Mode, { kg: number; tkm: number }>();
  const clients = new Map<string, { kg: number; shipments: number }>();
  const lanes = new Map<string, { kg: number; shipments: number }>();
  const carriers = new Map<string, { kg: number; tkm: number }>();
  let kg = 0,
    tkm = 0,
    n = 0;
  for (const s of shipments) {
    if (!s.actualDelivery || s.actualDelivery < f.from || s.actualDelivery >= f.to) continue;
    if (f.client && s.plan.clientId !== f.client) continue;
    if (f.mode && !s.modes.includes(f.mode)) continue;
    const c = shipmentCo2(s);
    n++;
    kg += c.kg;
    tkm += c.tkm;
    c.legs.forEach((l, i) => {
      if (l.factor) methods.add(l.factor.publicMethod);
      const m = modes.get(l.mode) ?? { kg: 0, tkm: 0 };
      m.kg += l.kg;
      m.tkm += l.tkm;
      modes.set(l.mode, m);
      const p = s.legs[i].partyId;
      const cr = carriers.get(p) ?? { kg: 0, tkm: 0 };
      cr.kg += l.kg;
      cr.tkm += l.tkm;
      carriers.set(p, cr);
    });
    const cl = clients.get(s.plan.clientId) ?? { kg: 0, shipments: 0 };
    cl.kg += c.kg;
    cl.shipments++;
    clients.set(s.plan.clientId, cl);
    const lk = profileLabel(s.plan.sim?.profile);
    const ln = lanes.get(lk) ?? { kg: 0, shipments: 0 };
    ln.kg += c.kg;
    ln.shipments++;
    lanes.set(lk, ln);
  }
  return {
    methods: [...methods],
    shipments: n,
    kg: Math.round(kg),
    tkm: Math.round(tkm),
    intensity: tkm ? +((kg * 1000) / tkm).toFixed(1) : 0,
    byMode: [...modes].map(([mode, v]) => ({ mode, kg: Math.round(v.kg), tkm: Math.round(v.tkm) })).sort((a, b) => b.kg - a.kg),
    byClient: [...clients].map(([clientId, v]) => ({ clientId, kg: Math.round(v.kg), shipments: v.shipments })).sort((a, b) => b.kg - a.kg),
    byLane: [...lanes].map(([lane, v]) => ({ lane, kg: Math.round(v.kg), shipments: v.shipments, perShipmentKg: Math.round(v.kg / v.shipments) })).sort((a, b) => b.kg - a.kg),
    byCarrier: [...carriers].filter(([, v]) => v.tkm > 0).map(([partyId, v]) => ({ partyId, name: PARTY[partyId]?.name ?? partyId, kg: Math.round(v.kg), tkm: Math.round(v.tkm), intensity: +((v.kg * 1000) / v.tkm).toFixed(1), index: carrierIndex(partyId) })).sort((a, b) => b.kg - a.kg),
  };
}
export const fmtKg = (kg: number) => (Math.abs(kg) >= 10000 ? `${(kg / 1000).toFixed(1)} t` : `${Math.round(kg).toLocaleString('en-IN')} kg`);
