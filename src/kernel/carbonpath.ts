// Pathways to a client's carbon target (#183): which levers would bring a client's emissions intensity down to its
// target, month by month, with each lever's share, its range, its internal cost and its effect on transit.
//
// Everything here is an estimate. The starting point is the client's last 90 days of delivered shipments, worked
// out with the same factors as the emissions report (kernel/carbonreport.ts); volume and the mix of lanes are held
// at that level for every month ahead, and tonne-km are held too. Each lever states its own assumption in
// PATH_ASSUMPTIONS. Emissions are estimated; cost is internal and is never added to emissions, and the client-safe
// version (clientPathway) drops it.
import type { Mode, ShipmentState } from './types';
import { INTENSITY, carrierIndex, legCo2, legKm } from './carbon';
import { INTENSITY_RANGE, clientReport, modalShift, pathAt, type EmissionsTarget, type Est } from './carbonreport';
import { optionStats, type OptionStatsCache } from './netchange';
import { PARTY } from './ref';
import type { CardState } from './audit';
import type { LoadState } from './orders';
import { PAYLOAD, type ElectricModel } from './electric';

const D = 864e5;
type Moving = Exclude<Mode, 'warehouse'>;

export type LeverId = 'modeShift' | 'fullerLoads' | 'electricTrucks' | 'carriers';
/** the order in which levers apply: each later lever works on what the earlier ones leave */
export const LEVERS: LeverId[] = ['modeShift', 'fullerLoads', 'electricTrucks', 'carriers'];
export const LEVER_LABEL: Record<LeverId, string> = {
  modeShift: 'Move freight to another mode',
  fullerLoads: 'Fuller trucks',
  electricTrucks: 'Electric trucks on reachable road lanes',
  carriers: 'Lower-carbon carriers',
};

/** Every assumption the pathway rests on. Each is shown with the lever it belongs to. */
export const PATH_ASSUMPTIONS = {
  /** the period the starting point is worked out from */
  windowDays: 90,
  /** months to full effect once a lever starts, the month after now */
  rampMonths: { modeShift: 3, fullerLoads: 2, electricTrucks: 6, carriers: 1 } as Record<LeverId, number>,
  /** road fill when the client has no road loads planned in the window */
  fillDefault: 0.65,
  /** a fuller truck burns somewhat more per km, so the emissions saved are this share of the trucks saved */
  fillSaving: { kg: 0.75, lo: 0.5, hi: 1 },
  /** cut in well-to-wheel emissions from an electric truck on today's grid */
  evCut: { kg: 0.3, lo: 0.1, hi: 0.5 },
  /** the longest road leg counted as short */
  evMaxKm: 300,
  /** extra cost of an electric truck, as a share of the road spend it replaces */
  evPremium: 0.15,
  /** the furthest ahead a pathway runs */
  maxMonths: 36,
  /** months shown when the client has no target */
  noTargetMonths: 12,
};

export interface PathSettings {
  levers: LeverId[];
  /** share of each lane's shipments moved to the better mode */
  shiftShare: number;
  /** road fill to reach, 0 to 1 */
  fillTarget: number;
}
export const DEFAULT_PATH_SETTINGS: PathSettings = { levers: [...LEVERS], shiftShare: 0.5, fillTarget: 0.85 };

export interface LeverResult {
  id: LeverId;
  label: string;
  /** part of the chosen pathway; when false the figures show what it would add on top of the chosen levers */
  on: boolean;
  /** CO2e saved a month at full effect, with its range */
  savedKgMonth: Est;
  /** the same saving in g CO2e per tonne-km of the client's freight */
  gPerTkm: Est;
  /** what the lever touches, in words */
  scope: string;
  /** the assumption it rests on, in words */
  assumption: string;
  rampMonths: number;
  /** change in median transit days on the freight it touches; null when not measured */
  transitDays: number | null;
  transitNote: string;
  /** INTERNAL: change in cost a month, INR (negative is a saving); null when there is no rate */
  costInrMonth: number | null;
  /** INTERNAL: how the cost was worked out */
  costNote: string;
}
export interface PathMonth {
  /** first day of the month, UTC */
  month: number;
  /** where the straight path to the target stands at the month's end; null with no target */
  path: number | null;
  /** projected intensity with the chosen levers, g CO2e per tonne-km, with the range from the levers */
  projected: Est;
}
export interface Pathway {
  clientId: string;
  from: number;
  to: number;
  shipments: number;
  /** the starting point a month: CO2e and tonne-km */
  kgMonth: number;
  tkmMonth: number;
  /** intensity now, g CO2e per tonne-km, from the factor range */
  current: Est;
  levers: LeverResult[];
  months: PathMonth[];
  /** the goal intensity, g per tonne-km; null with no target */
  goal: number | null;
  /** at the last month, by the central estimate, the pathway is at or under the goal */
  meets: boolean | null;
  /** first month whose central projection is at or under the goal */
  reachesGoal: number | null;
  settings: PathSettings;
}

const monthStart = (t: number) => {
  const d = new Date(t);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
};
const nextMonth = (m: number) => {
  const d = new Date(m);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
};
const r1 = (x: number) => +x.toFixed(1);
const lowOf = (m: Moving) => INTENSITY_RANGE[m][0] / INTENSITY[m];
const highOf = (m: Moving) => INTENSITY_RANGE[m][1] / INTENSITY[m];
const delivered = (s: ShipmentState, clientId: string, from: number, to: number) => s.plan.clientId === clientId && !!s.actualDelivery && s.actualDelivery >= from && s.actualDelivery < to;

interface Lane {
  key: string;
  mode: Moving;
  from: string;
  to: string;
  km: number;
  legsMonth: number;
  eligibleKg: number;
  eligibleLegs: number;
  /** transport CO2e a month (no hubs), central, low and high */
  T: Est;
  sourced: boolean;
  topCarrier: string;
  carriers: Set<string>;
  carrierLegs: Map<string, number>;
  weights: number[];
  /** share still on the lane after the levers before, for the central, low and high estimates */
  rem: Est;
  /** share of the lane's shipments still on it after mode shift */
  share: number;
}
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0;
};
const zero = (): Est => ({ kg: 0, lo: 0, hi: 0 });
const add = (a: Est, b: Est) => {
  a.kg += b.kg;
  a.lo += b.lo;
  a.hi += b.hi;
};
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Road fill from the client's road loads that started in [from, to): the larger of volume and weight use, averaged. */
export function roadFill(loads: Map<string, LoadState>, clientId: string, from: number, to: number): { fill: number; loads: number } | null {
  const xs = [...loads.values()].filter((l) => l.clientId === clientId && l.equipment?.mode === 'road' && l.startAt >= from && l.startAt < to && l.status !== 'Cancelled');
  if (!xs.length) return null;
  const fill = xs.reduce((a, l) => a + Math.min(1, Math.max(l.equipment.utilVol ?? 0, l.equipment.utilWt ?? 0)), 0) / xs.length;
  return fill > 0 ? { fill, loads: xs.length } : null;
}

/**
 * A pathway for one client: the four levers at full effect, applied in order, each on what the levers before it
 * leave; then the chosen levers ramped in month by month from the month after `now` to the target date.
 */
export function pathway(ships: ShipmentState[], clientId: string, now: number, target: EmissionsTarget | null, settings: PathSettings, cards: Map<string, CardState>, loads: Map<string, LoadState>, electric?: ElectricModel, cache: OptionStatsCache = new Map()): Pathway {
  const A = PATH_ASSUMPTIONS;
  const from = now - A.windowDays * D;
  const months = A.windowDays / 30;
  const rep = clientReport(ships, clientId, from, now);
  const kgMonth = rep.total.kg / months;
  const tkmMonth = rep.tkm / months;
  const since = now - 180 * D;
  const on = new Set(settings.levers);

  // the client's moving lanes in the window
  const lanes = new Map<string, Lane>();
  const network = new Map<string, Set<string>>(); // lane key -> carriers with delivered legs there
  const laneShips = new Map<string, ShipmentState[]>(); // lane key -> shipments with a leg there (#1472)
  for (const s of ships) {
    const seen = new Set<string>();
    for (const l of s.legs) {
      if (l.mode === 'warehouse') continue;
      const key = `${l.mode}|${l.from}|${l.to}`;
      if (!seen.has(key)) { seen.add(key); (laneShips.get(key) ?? laneShips.set(key, []).get(key)!).push(s); }
      if (l.milestones[l.milestones.length - 1]?.act != null) (network.get(key) ?? network.set(key, new Set()).get(key)!).add(l.partyId);
      if (!delivered(s, clientId, from, now)) continue;
      const c = legCo2(s, l);
      const ln =
        lanes.get(key) ??
        lanes.set(key, { key, mode: l.mode, from: l.from, to: l.to, km: legKm(l.mode, l.from, l.to), legsMonth: 0, eligibleKg: 0, eligibleLegs: 0, T: zero(), sourced: false, topCarrier: l.partyId, carriers: new Set(), carrierLegs: new Map(), weights: [], rem: { kg: 1, lo: 1, hi: 1 }, share: 1 }).get(key)!;
      if (c.factor && !c.factor.simulated) ln.sourced = true;
      ln.legsMonth += 1 / months;
      if (electric && s.plan.weightKg > 0 && s.plan.weightKg <= PAYLOAD[electric.plan.truck]) {
        ln.eligibleKg += c.transportKg / months;
        ln.eligibleLegs++;
      }
      ln.T.kg += c.transportKg / months;
      ln.T.lo += (c.transportKg * lowOf(l.mode)) / months;
      ln.T.hi += (c.transportKg * highOf(l.mode)) / months;
      ln.carriers.add(l.partyId);
      ln.carrierLegs.set(l.partyId, (ln.carrierLegs.get(l.partyId) ?? 0) + 1);
      ln.weights.push(s.plan.weightKg);
    }
  }
  // the carrier that ran most of each lane, counted while the lanes were built (#1472: rescanning
  // every shipment per lane was quadratic at 10,000 shipments)
  for (const ln of lanes.values())
    ln.topCarrier = [...ln.carrierLegs].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? ln.topCarrier;
  const stats = new Map<string, ReturnType<typeof optionStats>>();
  const statOf = (ln: Lane, partyId?: string) => {
    const k = `${ln.key}|${partyId ?? ''}`;
    if (!stats.has(k)) stats.set(k, optionStats(laneShips.get(ln.key) ?? [], { mode: ln.mode, from: ln.from, to: ln.to, partyId }, since, cards, loads, median(ln.weights), cache));
    return stats.get(k)!;
  };
  const road = [...lanes.values()].filter((l) => l.mode === 'road');
  const out: LeverResult[] = [];
  const perTkm = (e: Est): Est => (tkmMonth > 0 ? { kg: r1((e.kg * 1000) / tkmMonth), lo: r1((e.lo * 1000) / tkmMonth), hi: r1((e.hi * 1000) / tkmMonth) } : zero());
  const rounded = (e: Est): Est => ({ kg: Math.round(e.kg), lo: Math.round(e.lo), hi: Math.round(e.hi) });
  const push = (r: Omit<LeverResult, 'label' | 'on' | 'gPerTkm' | 'rampMonths' | 'savedKgMonth'> & { savedKgMonth: Est }) =>
    out.push({ ...r, label: LEVER_LABEL[r.id], on: on.has(r.id), savedKgMonth: rounded(r.savedKgMonth), gPerTkm: perTkm(r.savedKgMonth), rampMonths: A.rampMonths[r.id] });
  /** take a fraction (central, low, high) off what is left on a lane; returns the saving. Applied only when the lever is on. */
  const take = (ln: Lane, f: Est, apply: boolean): Est => {
    const s = { kg: ln.T.kg * ln.rem.kg * f.kg, lo: ln.T.lo * ln.rem.lo * f.lo, hi: ln.T.hi * ln.rem.hi * f.hi };
    if (apply) {
      ln.rem.kg *= 1 - f.kg;
      ln.rem.lo *= 1 - f.hi; // the low estimate of later levers starts from the least that could be left
      ln.rem.hi *= 1 - f.lo;
    }
    return s;
  };

  // 1. mode shift, from the emissions report's own tool
  {
    const shifts = modalShift(ships, clientId, from, now, settings.shiftShare, since, cards, loads, cache);
    const saved = zero();
    let cost = 0,
      priced = 0,
      unpriced = 0,
      moved = 0,
      tw = 0,
      tsum = 0;
    for (const s of shifts) {
      const o = s.options[0];
      if (!o || o.savedKgMonth.kg <= 0) continue;
      add(saved, o.savedKgMonth);
      const m = s.perMonth * settings.shiftShare;
      moved += m;
      if (s.base.costInr != null && o.alt.costInr != null) (cost += (o.alt.costInr - s.base.costInr) * m), priced++;
      else unpriced++;
      if (o.transitDelta != null) (tw += m), (tsum += m * o.transitDelta);
      const ln = lanes.get(`${s.base.option.mode}|${s.base.option.from}|${s.base.option.to}`);
      if (ln && on.has('modeShift')) {
        ln.share = 1 - settings.shiftShare;
        ln.rem = { kg: ln.rem.kg * ln.share, lo: ln.rem.lo * ln.share, hi: ln.rem.hi * ln.share };
      }
    }
    const lanesN = priced + unpriced;
    push({
      id: 'modeShift',
      savedKgMonth: saved,
      scope: lanesN ? `${plural(lanesN, 'lane')}, about ${r1(moved)} shipments a month moved` : 'No lane has another mode that would cut emissions',
      assumption: `${Math.round(settings.shiftShare * 100)}% of each lane moved to the mode that saves the most between the same regions, at the client's typical weight. Legs before and after are unchanged.`,
      transitDays: tw ? r1(tsum / tw) : null,
      transitNote: tw ? 'Median transit on the moved shipments, from delivered legs in the last 180 days' : 'No transit history on the other mode',
      costInrMonth: priced ? Math.round(cost) : null,
      costNote: priced ? `Median contract cost a leg on each mode × shipments moved${unpriced ? `; ${plural(unpriced, 'lane')} without a rate left out` : ''}` : 'No rate on the lanes moved',
    });
  }

  let fewerTrucks = 0;
  // 2. fuller trucks
  {
    const measured = roadFill(loads, clientId, from, now);
    const cur = measured?.fill ?? A.fillDefault;
    const ratio = settings.fillTarget > cur ? 1 - cur / settings.fillTarget : 0;
    fewerTrucks = ratio;
    const f: Est = { kg: ratio * A.fillSaving.kg, lo: ratio * A.fillSaving.lo, hi: ratio * A.fillSaving.hi };
    const saved = zero();
    let cost = 0,
      priced = 0;
    for (const ln of road) {
      const spend = statOf(ln).costInr;
      if (spend != null) (cost -= ratio * spend * ln.legsMonth * ln.share), priced++;
      add(saved, take(ln, f, on.has('fullerLoads')));
    }
    push({
      id: 'fullerLoads',
      savedKgMonth: saved,
      scope: road.length ? `${plural(road.length, 'road lane')}; fill from ${Math.round(cur * 100)}% to ${Math.round(settings.fillTarget * 100)}%` : 'No road legs in the period',
      assumption: `${measured ? `Fill today is the average of ${plural(measured.loads, 'road load')} planned in the last ${A.windowDays} days` : `No road loads planned in the last ${A.windowDays} days, so fill today is taken as ${Math.round(A.fillDefault * 100)}%`}. The same goods need ${Math.round(ratio * 100)}% fewer trucks; a fuller truck burns more per km, so between ${Math.round(A.fillSaving.lo * 100)}% and ${Math.round(A.fillSaving.hi * 100)}% of that is saved.`,
      transitDays: null,
      transitNote: 'Waiting to fill a truck can add time; not measured',
      costInrMonth: road.length && priced ? Math.round(cost) : null,
      costNote: priced ? 'Road spend (median contract cost a leg × legs a month) × the share of trucks saved' : 'No rate on the road lanes',
    });
  }

  // 3. Apply the electric/diesel ratio to eligible transport emissions only. Keep the
  // pathway's tonne-km and hub accounting intact even when the road factor changes.
  if (electric) {
    const saved = zero();
    let switched = 0, legs = 0, hours = 0, cost = 0, unpriced = 0;
    const byLane = new Map(electric.rows.map(row => [`road|${row.from}|${row.to}`, row]));
    for (const ln of road) {
      const row = byLane.get(ln.key);
      if (!row || !row.feasible || row.minutes == null || !ln.eligibleKg || !(row.savedKg && row.savedKg > 0) || !ln.share) continue;
      const fraction = ln.eligibleKg / ln.T.kg;
      const ratio = row.electricKgKm / row.dieselKgKm;
      const cut = (scale: number) => Math.max(0, 1 - ratio * scale) * fraction;
      const trips = (ln.eligibleLegs / months) * ln.share * (on.has('fullerLoads') ? 1 - fewerTrucks : 1);
      add(saved, take(ln, { kg: cut(1), lo: cut(1.1), hi: cut(0.9) }, on.has('electricTrucks')));
      if (row.savedInr == null) unpriced++;
      else cost -= row.savedInr * trips;
      legs += trips;
      hours += (row.minutes / 60) * trips;
      switched++;
    }
    const p = electric.plan;
    push({
      id: 'electricTrucks',
      savedKgMonth: saved,
      scope: `${switched} of ${road.length} road lanes with reachable stops, loads within payload and a carbon saving`,
      assumption: `${p.truck}, ${p.rangeKm} km usable range from a full start on each road leg. Apply the percentage reduction per km to eligible transport emissions. Assume ${p.kwhKm} kWh/km at ${p.gridKg} kg CO2e/kWh (grid intensity ±10%, no switch if dirtier), and ${p.dieselKg} kg CO2e per litre of diesel at ${electric.kmPerL} km/L.`,
      transitDays: legs ? +(hours / legs / 24).toFixed(3) : null,
      transitNote: legs ? `Average ${r1(hours / legs * 60)} minutes of charging per converted trip at entered power. No queues or detours` : 'No trips converted',
      costInrMonth: switched && !unpriced ? Math.round(cost) : null,
      costNote: unpriced ? 'Missing a current diesel price on at least one converted lane' : 'Difference in energy, vehicle and running costs per trip, at the remaining monthly volume',
    });
  } else {
    // Compatibility for callers without a lane model. Both the planner and client report pass one.
    const short = road.filter((l) => l.km > 0 && l.km <= A.evMaxKm);
    const saved = zero();
    let cost = 0,
      priced = 0;
    for (const ln of short) {
      const spend = statOf(ln).costInr;
      if (spend != null) (cost += A.evPremium * spend * ln.legsMonth * ln.share), priced++;
      add(saved, take(ln, A.evCut, on.has('electricTrucks')));
    }
    push({
      id: 'electricTrucks',
      savedKgMonth: saved,
      scope: short.length ? `${plural(short.length, 'road lane')} of ${A.evMaxKm} km or less` : `No road lane of ${A.evMaxKm} km or less`,
      assumption: `An electric truck cuts well-to-wheel emissions by ${Math.round(A.evCut.kg * 100)}% (${Math.round(A.evCut.lo * 100)}% to ${Math.round(A.evCut.hi * 100)}%) on today's grid, on lanes up to ${A.evMaxKm} km where one charge covers the trip.`,
      transitDays: short.length ? 0 : null,
      transitNote: short.length ? `No change assumed on lanes this short` : 'No lane to change',
      costInrMonth: short.length && priced ? Math.round(cost) : null,
      costNote: priced ? `An assumed ${Math.round(A.evPremium * 100)}% on the road spend of those lanes` : 'No rate on those lanes',
    });
  }

  // 4. lower-carbon carriers on the same lane
  {
    const saved = zero();
    let cost = 0,
      priced = 0,
      tw = 0,
      tsum = 0;
    const switched: string[] = [];
    for (const ln of lanes.values()) {
      if (ln.sourced) continue; // A simulated switch cannot improve a sourced baseline.
      const idx = carrierIndex(ln.topCarrier);
      const alt = [...(network.get(ln.key) ?? [])]
        .filter((p) => p !== ln.topCarrier && carrierIndex(p) < idx)
        .sort((a, b) => carrierIndex(a) - carrierIndex(b) || (a < b ? -1 : 1))
        .find((p) => statOf(ln, p).legs > 0);
      if (!alt) continue;
      const fr = 1 - carrierIndex(alt) / idx;
      add(saved, take(ln, { kg: fr, lo: fr, hi: fr }, on.has('carriers')));
      switched.push(PARTY[alt]?.name ?? alt);
      const a = statOf(ln, alt),
        c = statOf(ln, ln.topCarrier);
      if (a.costInr != null && c.costInr != null) (cost += (a.costInr - c.costInr) * ln.legsMonth * ln.share), priced++;
      if (a.transitP50 != null && c.transitP50 != null) (tw += ln.legsMonth), (tsum += ln.legsMonth * (a.transitP50 - c.transitP50));
    }
    push({
      id: 'carriers',
      savedKgMonth: saved,
      scope: switched.length ? `${plural(switched.length, 'lane')} moved to ${[...new Set(switched)].slice(0, 3).join(', ')}${new Set(switched).size > 3 ? ' and others' : ''}` : 'No carrier with lower emissions runs the same lanes',
      assumption: 'Each lane moves from the carrier that ran most of it to the carrier with the lowest emissions index that has delivered on the same lane. The carrier index is simulated, not carrier-reported.',
      transitDays: tw ? r1(tsum / tw) : null,
      transitNote: tw ? 'Median transit of the new carrier against the old, from delivered legs in the last 180 days' : 'No transit history for both carriers',
      costInrMonth: priced ? Math.round(cost) : null,
      costNote: priced ? 'Median contract cost a leg, new carrier against old × legs a month' : 'No rate for both carriers',
    });
  }

  // month by month
  const end = target ? Math.min(target.byDate, nextMonth(monthStart(now)) + A.maxMonths * 31 * D) : 0;
  const series: PathMonth[] = [];
  const current: Est = tkmMonth > 0 ? { kg: r1((kgMonth * 1000) / tkmMonth), lo: r1((rep.total.lo * 1000) / rep.tkm), hi: r1((rep.total.hi * 1000) / rep.tkm) } : zero();
  if (rep.shipments && tkmMonth > 0) {
    let m = nextMonth(monthStart(now));
    for (let i = 1; i <= A.maxMonths; i++) {
      if (target ? m >= end && i > 1 : i > A.noTargetMonths) break;
      const saved = zero();
      for (const l of out)
        if (l.on) {
          const ramp = Math.min(1, i / l.rampMonths);
          saved.kg += l.savedKgMonth.kg * ramp;
          saved.lo += l.savedKgMonth.lo * ramp;
          saved.hi += l.savedKgMonth.hi * ramp;
        }
      const at = (kg: number) => r1(Math.max(0, (kg * 1000) / tkmMonth));
      series.push({ month: m, path: target ? r1(pathAt(target, nextMonth(m))) : null, projected: { kg: at(kgMonth - saved.kg), lo: at(kgMonth - saved.hi), hi: at(kgMonth - saved.lo) } });
      m = nextMonth(m);
    }
  }
  const goal = target ? r1(target.baseIntensity * (1 - target.cutPct / 100)) : null;
  const last = series[series.length - 1];
  return {
    clientId,
    from,
    to: now,
    shipments: rep.shipments,
    kgMonth: Math.round(kgMonth),
    tkmMonth: Math.round(tkmMonth),
    current,
    levers: out,
    months: series,
    goal,
    meets: goal != null && last ? last.projected.kg <= goal : null,
    reachesGoal: goal != null ? (series.find((x) => x.projected.kg <= goal)?.month ?? null) : null,
    settings,
  };
}

export type ClientLever = Omit<LeverResult, 'costInrMonth' | 'costNote'>;
export type ClientPathway = Omit<Pathway, 'levers'> & { levers: ClientLever[] };
/** The pathway a client may see: every cost field removed. */
export function clientPathway(p: Pathway): ClientPathway {
  return { ...p, levers: p.levers.map(({ costInrMonth: _c, costNote: _n, ...rest }) => rest) };
}
