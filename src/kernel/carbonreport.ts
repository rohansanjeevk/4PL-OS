// Emissions reporting and targets (#134): a client's report for a period on the ISO 14083 structure, its
// emissions target and the trend against it, and what moving part of a lane to another mode would save.
//
// Everything here is an estimate from the factors in kernel/carbon.ts. Those factors are indicative placeholders;
// the range shown with each figure comes from INTENSITY_RANGE below, the spread of published well-to-wheel
// intensities for each mode, and is itself an assumption. Hub handling uses one factor and has no range.
// A target is the one stored fact: EMISSIONS_TARGET_SET, written by a person.
import type { KernelEvent, Mode, ShipmentState } from './types';
import { INTENSITY, carrierIndex, isSourced, type LegCo2, legCo2, quoteCo2 } from './carbon';
import { LOC, PARTY } from './ref';
import { optionStats, type Option, type OptionStats, type OptionStatsCache } from './netchange';
import type { CardState } from './audit';
import type { LoadState } from './orders';
import type { FamilyId } from './eventfamily';

const D = 864e5;
type Moving = Exclude<Mode, 'warehouse'>;
/** low and high well-to-wheel intensity, g CO2e per tonne-km: the spread of published defaults, an assumption */
export const INTENSITY_RANGE: Record<Moving, [number, number]> = { ocean: [8, 20], air: [500, 800], road: [62, 120] };
const lowOf = (mode: Mode) => (mode === 'warehouse' ? 1 : INTENSITY_RANGE[mode][0] / INTENSITY[mode]);
const highOf = (mode: Mode) => (mode === 'warehouse' ? 1 : INTENSITY_RANGE[mode][1] / INTENSITY[mode]);

export interface Est {
  kg: number;
  lo: number;
  hi: number;
}
const est = (): Est => ({ kg: 0, lo: 0, hi: 0 });
const addLeg = (e: Est, transportKg: number, hubKg: number, mode: Mode) => {
  e.kg += transportKg + hubKg;
  e.lo += transportKg * lowOf(mode) + hubKg;
  e.hi += transportKg * highOf(mode) + hubKg;
};
/** The same intensity range as the client report, before whole-shipment rounding. */
export function legEstimate(s: ShipmentState, leg: ShipmentState['legs'][number]): Est {
  const c = legCo2(s, leg);
  const range = est();
  addLeg(range, c.transportKg, c.hubKg, leg.mode);
  return { kg: c.kg, lo: Math.min(c.kg, range.lo), hi: Math.max(c.kg, range.hi) };
}
/** The two bases of a figure, each with its range; never added together (carbon.ts Co2Parts). */
export interface EstParts {
  estimated: Est;
  measured: Est;
}
const parts = (): EstParts => ({ estimated: est(), measured: est() });
function addSplit(p: EstParts, c: Pick<LegCo2, 'factor' | 'transportKg' | 'hubKg'>, mode: Mode) {
  addLeg(isSourced(c) ? p.measured : p.estimated, c.transportKg, 0, mode);
  addLeg(p.estimated, 0, c.hubKg, mode);
}
/** One leg on its two bases, with the same range as `legEstimate`. */
export function legSplit(s: ShipmentState, leg: ShipmentState['legs'][number]): EstParts {
  const p = parts();
  addSplit(p, legCo2(s, leg), leg.mode);
  return p;
}

const round = (e: Est): Est => ({ kg: Math.round(e.kg), lo: Math.round(e.lo), hi: Math.round(e.hi) });

export interface ModeRow extends EstParts {
  mode: Mode;
  tkm: number;
  /** moving the goods, well-to-wheel */
  transport: Est;
  /** handling at ports, airports and warehouses */
  hubs: number;
  total: Est;
}
export interface LaneRow extends EstParts {
  mode: Mode;
  from: string;
  to: string;
  legs: number;
  total: Est;
}
export interface CarrierRow extends EstParts {
  partyId: string;
  name: string;
  tkm: number;
  total: Est;
  /** g CO2e per tonne-km */
  intensity: number;
  /** the carrier's efficiency against the mode average, simulated here */
  index: number;
}
export interface ClientReport extends EstParts {
  methods: string[];
  clientId: string;
  from: number;
  to: number;
  shipments: number;
  tkm: number;
  /** the whole chain on either basis: for the intensity, the pathway's share and a form that asks for one total (BRSR). On a
   *  screen or in a report show `estimated` and `measured` apart */
  total: Est;
  /** g CO2e per tonne-km, whole chain, with its range */
  intensity: Est;
  byMode: ModeRow[];
  byLane: LaneRow[];
  byCarrier: CarrierRow[];
}
/** `clientId` '' is the whole book: every client's shipments, or a shipper team's own freight (#502) */
const delivered = (s: ShipmentState, clientId: string, from: number, to: number) => (!clientId || s.plan.clientId === clientId) && !!s.actualDelivery && s.actualDelivery >= from && s.actualDelivery < to;
const perTkm = (e: Est, tkm: number): Est => (tkm ? { kg: +((e.kg * 1000) / tkm).toFixed(1), lo: +((e.lo * 1000) / tkm).toFixed(1), hi: +((e.hi * 1000) / tkm).toFixed(1) } : { kg: 0, lo: 0, hi: 0 });

/** A client's emissions for the shipments delivered in [from, to), by mode, lane and carrier; '' for the whole book. */
export function clientReport(ships: Iterable<ShipmentState>, clientId: string, from: number, to: number): ClientReport {
  const total = est();
  const split = parts();
  const methods = new Set<string>();
  const modes = new Map<Mode, { tkm: number; transport: Est; hubs: number; total: Est } & EstParts>();
  const lanes = new Map<string, LaneRow>();
  const carriers = new Map<string, { tkm: number; total: Est } & EstParts>();
  let tkm = 0,
    n = 0;
  for (const s of ships) {
    if (!delivered(s, clientId, from, to)) continue;
    n++;
    for (const l of s.legs) {
      const c = legCo2(s, l);
      if (c.factor) methods.add(c.factor.publicMethod);
      tkm += c.tkm;
      addLeg(total, c.transportKg, c.hubKg, l.mode);
      addSplit(split, c, l.mode);
      const m = modes.get(l.mode) ?? modes.set(l.mode, { tkm: 0, transport: est(), hubs: 0, total: est(), ...parts() }).get(l.mode)!;
      m.tkm += c.tkm;
      addLeg(m.transport, c.transportKg, 0, l.mode);
      m.hubs += c.hubKg;
      addLeg(m.total, c.transportKg, c.hubKg, l.mode);
      addSplit(m, c, l.mode);
      const lk = `${l.mode}|${l.from}|${l.to}`;
      const ln = lanes.get(lk) ?? lanes.set(lk, { mode: l.mode, from: l.from, to: l.to, legs: 0, total: est(), ...parts() }).get(lk)!;
      ln.legs++;
      addLeg(ln.total, c.transportKg, c.hubKg, l.mode);
      addSplit(ln, c, l.mode);
      if (l.mode !== 'warehouse') {
        const cr = carriers.get(l.partyId) ?? carriers.set(l.partyId, { tkm: 0, total: est(), ...parts() }).get(l.partyId)!;
        cr.tkm += c.tkm;
        addLeg(cr.total, c.transportKg, c.hubKg, l.mode);
        addSplit(cr, c, l.mode);
      }
    }
  }
  const apart = (p: EstParts): EstParts => ({ estimated: round(p.estimated), measured: round(p.measured) });
  return {
    clientId,
    from,
    to,
    methods: [...methods],
    shipments: n,
    tkm: Math.round(tkm),
    total: round(total),
    ...apart(split),
    intensity: perTkm(total, tkm),
    byMode: [...modes].map(([mode, v]) => ({ mode, tkm: Math.round(v.tkm), transport: round(v.transport), hubs: Math.round(v.hubs), total: round(v.total), ...apart(v) })).sort((a, b) => b.total.kg - a.total.kg),
    byLane: [...lanes.values()].map((l) => ({ ...l, total: round(l.total), ...apart(l) })).sort((a, b) => b.total.kg - a.total.kg),
    byCarrier: [...carriers]
      .filter(([, v]) => v.tkm > 0)
      .map(([partyId, v]) => ({ partyId, name: PARTY[partyId]?.name ?? partyId, tkm: Math.round(v.tkm), total: round(v.total), ...apart(v), intensity: +((v.total.kg * 1000) / v.tkm).toFixed(1), index: carrierIndex(partyId) }))
      .sort((a, b) => b.total.kg - a.total.kg),
  };
}

// ---------- targets ----------
export interface EmissionsTarget {
  /** the baseline: shipments delivered in [baseFrom, baseTo) */
  baseFrom: number;
  baseTo: number;
  /** g CO2e per tonne-km over the baseline, as worked out when the target was set */
  baseIntensity: number;
  /** the cut in intensity to reach, percent of the baseline */
  cutPct: number;
  byDate: number;
}
export type EmissionsTargetEvent = { type: 'EMISSIONS_TARGET_SET'; clientId: string; target: EmissionsTarget | null };

/** Security-pack family of each EmissionsTargetEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const EMISSIONS_TARGET_EVENT_FAMILY: Record<EmissionsTargetEvent['type'], FamilyId> = {
  EMISSIONS_TARGET_SET: 'terms',
};

export interface TargetState extends EmissionsTarget {
  clientId: string;
  by: string;
  at: number;
}
/** The current target of each client; a null target removes it. */
export function projectEmissionTargets(events: KernelEvent[]): Map<string, TargetState> {
  const m = new Map<string, TargetState>();
  for (const e of events) {
    if (e.type !== 'EMISSIONS_TARGET_SET') continue;
    const x = e as Extract<KernelEvent, { type: 'EMISSIONS_TARGET_SET' }>;
    if (!x.clientId) continue;
    if (!x.target) m.delete(x.clientId);
    else if (checkTarget(x.target).length === 0) m.set(x.clientId, { ...x.target, clientId: x.clientId, by: e.actor, at: e.recordedAt });
  }
  return m;
}
export const MIN_BASELINE = 5;
export const BASELINE_DAYS = 90;
export function checkTarget(t: EmissionsTarget): string[] {
  const out: string[] = [];
  if (!(t.cutPct > 0 && t.cutPct < 100)) out.push('The cut must be more than 0% and less than 100%.');
  if (!(t.baseIntensity > 0)) out.push('The baseline has no emissions to measure against.');
  if (!(t.baseTo > t.baseFrom)) out.push('The baseline period is empty.');
  if (!(t.byDate > t.baseTo)) out.push('The target date must come after the baseline.');
  return out;
}
/** A target drafted from the BASELINE_DAYS before `now`. Null with fewer than MIN_BASELINE shipments. */
export function draftTarget(ships: Iterable<ShipmentState>, clientId: string, now: number, cutPct: number, byDate: number): { target: EmissionsTarget; shipments: number } | { target: null; shipments: number } {
  const r = clientReport(ships, clientId, now - BASELINE_DAYS * D, now);
  if (r.shipments < MIN_BASELINE || !r.intensity.kg) return { target: null, shipments: r.shipments };
  return { target: { baseFrom: r.from, baseTo: r.to, baseIntensity: r.intensity.kg, cutPct, byDate }, shipments: r.shipments };
}

export interface TrendMonth {
  /** first day of the month, UTC */
  month: number;
  shipments: number;
  intensity: Est;
  kg: number;
  /** where the straight path from baseline to target stands at the month's end; null before the target was set */
  path: number | null;
  /** the month is still running */
  partial: boolean;
}
const monthStart = (t: number) => {
  const d = new Date(t);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
};
const nextMonth = (m: number) => {
  const d = new Date(m);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
};
/** The goal at time t on the straight path from the baseline (at the end of the baseline period) to the target. */
export function pathAt(t: EmissionsTarget, at: number): number {
  const goal = t.baseIntensity * (1 - t.cutPct / 100);
  if (at <= t.baseTo) return t.baseIntensity;
  if (at >= t.byDate) return goal;
  return t.baseIntensity + ((goal - t.baseIntensity) * (at - t.baseTo)) / (t.byDate - t.baseTo);
}
/** Intensity month by month, the last `months` calendar months including the one now running. */
export function trend(ships: ShipmentState[], clientId: string, now: number, target: EmissionsTarget | null, months = 6): TrendMonth[] {
  const out: TrendMonth[] = [];
  let m = monthStart(now);
  for (let i = 1; i < months; i++) m = monthStart(m - 1);
  for (let i = 0; i < months; i++) {
    const end = nextMonth(m);
    const r = clientReport(ships, clientId, m, Math.min(end, now + 1));
    out.push({ month: m, shipments: r.shipments, intensity: r.intensity, kg: r.total.kg, path: target && end > target.baseTo ? +pathAt(target, Math.min(end, now)).toFixed(1) : null, partial: end > now });
    m = end;
  }
  return out;
}
export interface TargetStatus {
  /** the latest complete month with shipments */
  month: TrendMonth | null;
  goal: number;
  /** at or under the path in that month, by the central estimate */
  onPath: boolean | null;
}
/** How the latest complete month compares with the path. The factor range moves the month and the baseline together, so the comparison uses the central estimate. */
export function targetStatus(months: TrendMonth[], t: EmissionsTarget): TargetStatus {
  const done = months.filter((x) => !x.partial && x.shipments > 0 && x.path != null);
  const last = done[done.length - 1] ?? null;
  return { month: last, goal: +(t.baseIntensity * (1 - t.cutPct / 100)).toFixed(1), onPath: last ? last.intensity.kg <= last.path! : null };
}

// ---------- modal shift ----------
/** Regions for matching a lane with another mode: Europe counts as one, so air to Frankfurt and sea to Rotterdam compare. */
const REGION: Record<string, string> = { NL: 'Europe', DE: 'Europe', BE: 'Europe', FR: 'Europe', GB: 'Europe', IT: 'Europe', ES: 'Europe', US: 'North America', CA: 'North America' };
export const regionOf = (country?: string) => (country ? (REGION[country] ?? country) : undefined);
export interface ShiftOption {
  alt: OptionStats;
  /** CO2e of a typical shipment on the alternative, with its range */
  altKg: Est;
  /** saved a month by moving `share` of the lane's shipments, with its range; negative means more emissions */
  savedKgMonth: Est;
  /** median transit days, alternative minus current; null when either has no history */
  transitDelta: number | null;
}
export interface LaneShift {
  base: OptionStats;
  baseKg: Est;
  /** the client's shipments a month on the lane, from the period */
  perMonth: number;
  weightKg: number;
  options: ShiftOption[];
}
/** CO2e of one shipment of `weightKg` on a leg with one carrier, from the same factors as every other emissions figure. */
const shipKg = (partyId: string, mode: Mode, from: string, to: string, weightKg: number): Est => {
  const e = est();
  const c = quoteCo2(partyId, mode, from, to, weightKg);
  addLeg(e, c.transportKg, c.hubKg, mode);
  return round(e);
};
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0;
};
/**
 * Every moving lane in the network, in first-seen order: the shipments with a leg there (once
 * each, in order), the first carrier seen on it, and the carriers with a delivered leg there.
 * A programme asks this of the same shipments for every client, so it is built once and shared
 * (#1472: each client's pathway and modal shift rescanned every leg to rebuild it).
 */
export interface LaneIndexEntry {
  option: Option;
  ships: ShipmentState[];
  first: string;
  carriers: Set<string>;
}
export type LaneIndex = Map<string, LaneIndexEntry>;
export function laneIndex(ships: ShipmentState[]): LaneIndex {
  const index: LaneIndex = new Map();
  const last = new Map<string, number>();
  for (let i = 0; i < ships.length; i++) {
    const s = ships[i];
    for (const l of s.legs) {
      if (l.mode === 'warehouse') continue;
      const k = `${l.mode}|${l.from}|${l.to}`;
      let e = index.get(k);
      if (!e) index.set(k, (e = { option: { mode: l.mode, from: l.from, to: l.to }, ships: [], first: l.partyId, carriers: new Set() }));
      if (last.get(k) !== i) {
        last.set(k, i);
        e.ships.push(s);
      }
      if (l.milestones[l.milestones.length - 1]?.act != null) e.carriers.add(l.partyId);
    }
  }
  return index;
}

/**
 * For each of the client's moving lanes in [from, to): the other modes running between the same two regions in the
 * network, with what moving `share` of the client's shipments there would change. Transit and cost come from the
 * network-change tool (delivered legs since `since`), emissions from the factors, for the client's typical weight.
 */
export function modalShift(ships: ShipmentState[], clientId: string, from: number, to: number, share: number, since: number, cards: Map<string, CardState>, loads: Map<string, LoadState>, cache: OptionStatsCache = new Map(), index: LaneIndex = laneIndex(ships)): LaneShift[] {
  const lanes = new Map<string, { o: Option; n: number; w: number[]; carriers: Map<string, number> }>();
  // only the client's delivered shipments are walked; the network and the
  // shipments by lane come from the shared index (#1472)
  for (const s of ships) {
    if (!delivered(s, clientId, from, to)) continue;
    for (const l of s.legs) {
      if (l.mode === 'warehouse') continue;
      const k = `${l.mode}|${l.from}|${l.to}`;
      const x = lanes.get(k) ?? lanes.set(k, { o: { mode: l.mode, from: l.from, to: l.to }, n: 0, w: [], carriers: new Map() }).get(k)!;
      x.n++;
      x.w.push(s.plan.weightKg);
      x.carriers.set(l.partyId, (x.carriers.get(l.partyId) ?? 0) + 1);
    }
  }
  const months = Math.max(1, (to - from) / (30 * D));
  const region = (id: string) => regionOf(LOC[id]?.country);
  const out: LaneShift[] = [];
  for (const x of lanes.values()) {
    const weightKg = median(x.w);
    const base = optionStats(index.get(`${x.o.mode}|${x.o.from}|${x.o.to}`)?.ships ?? [], x.o, since, cards, loads, weightKg, cache);
    const topCarrier = [...x.carriers].sort((a, b) => b[1] - a[1])[0][0];
    const baseKg = shipKg(topCarrier, x.o.mode, x.o.from, x.o.to, weightKg);
    const perMonth = x.n / months;
    const options: ShiftOption[] = [];
    for (const { option: o } of index.values()) {
      if (o.mode === x.o.mode || !region(o.from) || region(o.from) !== region(x.o.from) || region(o.to) !== region(x.o.to)) continue;
      const altLane = index.get(`${o.mode}|${o.from}|${o.to}`)!;
      const alt = optionStats(altLane.ships, o, since, cards, loads, weightKg, cache);
      if (!alt.legs) continue;
      const altCarrier = altLane.first;
      const altKg = shipKg(altCarrier, o.mode, o.from, o.to, weightKg);
      const moved = perMonth * share;
      // the saving is largest when the current mode is at its high end and the alternative at its low end
      const savedKgMonth = { kg: Math.round(moved * (baseKg.kg - altKg.kg)), lo: Math.round(moved * (baseKg.lo - altKg.hi)), hi: Math.round(moved * (baseKg.hi - altKg.lo)) };
      options.push({ alt, altKg, savedKgMonth, transitDelta: base.transitP50 != null && alt.transitP50 != null ? +(alt.transitP50 - base.transitP50).toFixed(1) : null });
    }
    options.sort((a, b) => b.savedKgMonth.kg - a.savedKgMonth.kg);
    if (options.length) out.push({ base, baseKg, perMonth: +perMonth.toFixed(1), weightKg, options });
  }
  return out.sort((a, b) => (b.options[0]?.savedKgMonth.kg ?? 0) - (a.options[0]?.savedKgMonth.kg ?? 0));
}
