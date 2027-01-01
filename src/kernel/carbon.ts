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
// both are pure in their arguments and asked per leg (#1472); places and
// carriers are few, so the caches stay small
const carrierIndexCache = new Map<string, number>();
export function carrierIndex(partyId: string): number {
  let v = carrierIndexCache.get(partyId);
  if (v == null) {
    const u = (parseInt(hash(`co2|${partyId}`).slice(0, 6), 36) % 1000) / 1000;
    carrierIndexCache.set(partyId, (v = +(0.86 + u * 0.3).toFixed(2)));
  }
  return v;
}
const legKmCache = new Map<string, number>();
export function legKm(mode: Mode, from: string, to: string): number {
  if (mode === 'warehouse' || from === to) return 0;
  const key = `${mode}|${from}|${to}`;
  const hit = legKmCache.get(key);
  if (hit != null) return hit;
  const km = legKmUncached(mode, from, to);
  legKmCache.set(key, km);
  return km;
}
function legKmUncached(mode: Mode, from: string, to: string): number {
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
/**
 * Tonnes on the two bases, which are never added together (rule 10). Measured: moving the goods on a carrier figure or
 * a team-entered GLEC default. Estimated: moving them on the indicative placeholder, and all hub handling.
 * This is the one place that split is made for emissions; every reader below and in carbonreport.ts goes through it.
 */
export interface Co2Parts {
  estimatedKg: number;
  measuredKg: number;
}
export const isSourced = (c: Pick<LegCo2, 'factor'>) => !!c.factor && !c.factor.simulated;
export function legParts(c: Pick<LegCo2, 'factor' | 'transportKg' | 'hubKg'>): Co2Parts {
  return isSourced(c) ? { estimatedKg: c.hubKg, measuredKg: c.transportKg } : { estimatedKg: c.transportKg + c.hubKg, measuredKg: 0 };
}
/**
 * The whole chain, for a ratio only: an emission intensity divides everything a chain emits by its tonne-km, whichever
 * factor each leg had, and a projection scales it. Never show it as tonnes; show the two parts.
 */
export const chainKg = (c: Co2Parts) => c.estimatedKg + c.measuredKg;
/** The parts in words, for a sentence or a cell: "3.2 t estimated, 1.1 t measured"; one basis alone when that is all. */
export const partsText = (c: Co2Parts) => [c.estimatedKg > 0 || !(c.measuredKg > 0) ? `${fmtKg(c.estimatedKg)} estimated` : '', c.measuredKg > 0 ? `${fmtKg(c.measuredKg)} measured` : ''].filter(Boolean).join(', ');

export interface ShipCo2 extends Co2Parts {
  tkm: number;
  intensity: number; // g CO2e per tonne-km over the whole chain
  legs: LegCo2[];
}
const perTkm = (c: Co2Parts, tkm: number) => (tkm ? +((chainKg(c) * 1000) / tkm).toFixed(1) : 0);
export function shipmentCo2(s: ShipmentState): ShipCo2 {
  const legs = s.legs.map((l) => legCo2(s, l));
  const sum = { estimatedKg: 0, measuredKg: 0 };
  for (const l of legs) addParts(sum, legParts(l));
  const tkm = legs.reduce((a, l) => a + l.tkm, 0);
  return { estimatedKg: +sum.estimatedKg.toFixed(1), measuredKg: +sum.measuredKg.toFixed(1), tkm, intensity: perTkm(sum, tkm), legs };
}
function addParts(to: Co2Parts, c: Co2Parts) {
  to.estimatedKg += c.estimatedKg;
  to.measuredKg += c.measuredKg;
}

export interface Emissions extends Co2Parts {
  methods: string[];
  shipments: number;
  tkm: number;
  /** tonne-km behind the measured tonnes */
  measuredTkm: number;
  intensity: number;
  byMode: ({ mode: Mode; tkm: number; intensity: number } & Co2Parts)[];
  byClient: ({ clientId: string; shipments: number } & Co2Parts)[];
  byLane: ({ lane: string; shipments: number } & Co2Parts)[];
  byCarrier: ({ partyId: string; name: string; tkm: number; intensity: number; index: number } & Co2Parts)[];
}
/** emissions of everything delivered in a period (the same scope the service analytics use), estimated and measured apart */
export function emissions(shipments: Iterable<ShipmentState>, f: { from: number; to: number; client?: string; mode?: Mode }): Emissions {
  type Sum = Co2Parts & { tkm: number; n: number };
  const methods = new Set<string>();
  const all: Sum = { estimatedKg: 0, measuredKg: 0, tkm: 0, n: 0 };
  const modes = new Map<Mode, Sum>(),
    clients = new Map<string, Sum>(),
    lanes = new Map<string, Sum>(),
    carriers = new Map<string, Sum>();
  const at = <K,>(m: Map<K, Sum>, k: K) => m.get(k) ?? m.set(k, { estimatedKg: 0, measuredKg: 0, tkm: 0, n: 0 }).get(k)!;
  let measuredTkm = 0;
  const laneLabels = new Map<string, string>();
  const laneLabel = (profile?: string) => {
    const k = profile ?? '';
    let v = laneLabels.get(k);
    if (v == null) laneLabels.set(k, (v = profileLabel(profile)));
    return v;
  };
  for (const s of shipments) {
    if (!s.actualDelivery || s.actualDelivery < f.from || s.actualDelivery >= f.to) continue;
    if (f.client && s.plan.clientId !== f.client) continue;
    if (f.mode && !s.modes.includes(f.mode)) continue;
    const c = shipmentCo2(s);
    for (const x of [all, at(clients, s.plan.clientId), at(lanes, laneLabel(s.plan.sim?.profile))]) {
      addParts(x, c);
      x.tkm += c.tkm;
      x.n++;
    }
    for (let i = 0; i < c.legs.length; i++) {
      const l = c.legs[i];
      if (l.factor) methods.add(l.factor.publicMethod);
      if (isSourced(l)) measuredTkm += l.tkm;
      const parts = legParts(l);
      for (const x of [at(modes, l.mode), at(carriers, s.legs[i].partyId)]) {
        addParts(x, parts);
        x.tkm += l.tkm;
      }
    }
  }
  const parts = (x: Co2Parts): Co2Parts => ({ estimatedKg: Math.round(x.estimatedKg), measuredKg: Math.round(x.measuredKg) });
  // the largest first, by the larger of the two parts, so a carrier with only measured legs is not last
  const most = (a: Co2Parts, b: Co2Parts) => Math.max(b.estimatedKg, b.measuredKg) - Math.max(a.estimatedKg, a.measuredKg);
  return {
    methods: [...methods],
    shipments: all.n,
    ...parts(all),
    tkm: Math.round(all.tkm),
    measuredTkm: Math.round(measuredTkm),
    intensity: perTkm(all, all.tkm),
    byMode: [...modes].map(([mode, v]) => ({ mode, ...parts(v), tkm: Math.round(v.tkm), intensity: perTkm(v, v.tkm) })).sort(most),
    byClient: [...clients].map(([clientId, v]) => ({ clientId, ...parts(v), shipments: v.n })).sort(most),
    byLane: [...lanes].map(([lane, v]) => ({ lane, ...parts(v), shipments: v.n })).sort(most),
    byCarrier: [...carriers].filter(([, v]) => v.tkm > 0).map(([partyId, v]) => ({ partyId, name: PARTY[partyId]?.name ?? partyId, ...parts(v), tkm: Math.round(v.tkm), intensity: perTkm(v, v.tkm), index: carrierIndex(partyId) })).sort(most),
  };
}
export const fmtKg = (kg: number) => (Math.abs(kg) >= 10000 ? `${(kg / 1000).toFixed(1)} t` : `${Math.round(kg).toLocaleString('en-IN')} kg`);
