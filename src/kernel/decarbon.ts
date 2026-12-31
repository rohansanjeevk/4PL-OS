// Decarbonisation programme (#726): a science-based target (SBTi style) per client or for the whole team,
// the levers that could meet it on a marginal abatement cost curve, and progress against the pathway.
//
// On top of the carbon tools already here: GLEC factors (#463, carbonfactors.ts), the ISO 14083 report and
// intensity target (carbonreport.ts), BRSR (#502), CBAM (#513) and the electric truck planner (electric.ts).
// The pathway levers themselves are carbonpath.ts's, applied in its order so no tonne is counted twice;
// this module adds alternative fuels and network changes on what those leave, prices every lever per tonne
// saved, and sorts them cheapest first — the cost curve.
//
// Measured and estimated are kept apart everywhere (rule 10), never added together: a leg counts as
// measured only when its factor is a carrier figure or a team-entered GLEC default (carbon.ts
// `factor.simulated === false`); the indicative placeholder with a simulated carrier index, and all hub
// handling, are estimated. The target therefore carries its base year in two series, the pathway is drawn
// for each series separately, and progress judges each series against its own pathway. Lever savings are
// estimates, so they are set only against the estimated series' remaining gap.
//
// A target is a stored fact written by a person (DECARBON_TARGET_SET, admin); which levers the team has
// chosen is DECARBON_LEVER_SET (contributor). Choosing a lever spends nothing and contacts nobody: it is
// a plan, and the work itself still goes through the ordinary approvals. Costs are internal (rule 11):
// nothing here is client-safe, and no client screen reads this module.
import type { KernelEvent, ShipmentState } from './types';
import type { FamilyId } from './eventfamily';
import type { CardState } from './audit';
import type { LoadState } from './orders';
import { isSourced, legCo2, legParts } from './carbon';
import { laneIndex, type Est } from './carbonreport';
import { DEFAULT_PATH_SETTINGS, pathway, type LeverId, type Pathway } from './carbonpath';
import type { OptionStatsCache } from './netchange';
import type { ElectricModel } from './electric';
import type { ProcessCard } from './processhub';

const D = 864e5;
const r1 = (x: number) => +x.toFixed(1);
const r2 = (x: number) => +x.toFixed(2);

/** Every assumption this module adds on top of carbonpath.ts's. Each is shown with the figure it feeds. */
export const DECARBON_ASSUMPTIONS = {
  /** SBTi cross-sector absolute contraction for 1.5 °C, percent of base-year emissions a year (stated, not a validation) */
  sbtiAnnualPct: 4.2,
  /** share of the emissions the earlier levers leave that alternative fuels (HVO, SAF, green methanol) could cover */
  altFuelShare: 0.5,
  /** well-to-wheel cut on the covered share, with its range */
  altFuelCut: { kg: 0.65, lo: 0.4, hi: 0.85 },
  /** extra cost of the alternative fuel, INR per tonne saved — a planning assumption to replace with a quote */
  altFuelInrPerTonne: 6000,
  /** cut from network changes (fewer, fuller hubs; shorter legs) on what the other levers leave, with its range */
  networkCut: { kg: 0.05, lo: 0.02, hi: 0.09 },
  /** cost of the network change, INR per tonne saved — a planning assumption; a layout study (Twin) prices the real one */
  networkInrPerTonne: 2000,
  rampMonths: { altFuels: 12, network: 18 } as Record<'altFuels' | 'network', number>,
  /** shipments in the trailing year before a sandbox example target is drawn from them */
  exampleMinShipments: 5,
};

// ---------- the target ----------
/** 'team' is the whole book; anything else is a client id. */
export type DecarbonScope = string;
export const TEAM_SCOPE = 'team';

export interface ScienceTarget {
  baseYear: number;
  targetYear: number;
  /** absolute cut by the target year, percent of the base year */
  cutPct: number;
  /** base-year tonnes whose factor was a carrier figure or a team-entered GLEC default */
  baseMeasuredTonnes: number;
  /** base-year tonnes from the indicative placeholder and hub handling — never added to the measured series */
  baseEstimatedTonnes: number;
  note?: string;
}
export type MaccLeverId = LeverId | 'altFuels' | 'network';
export const MACC_LEVER_IDS: MaccLeverId[] = ['modeShift', 'fullerLoads', 'electricTrucks', 'carriers', 'altFuels', 'network'];
export const MACC_LEVER_LABEL: Record<MaccLeverId, string> = {
  modeShift: 'Mode shift',
  fullerLoads: 'Load factor (fuller trucks)',
  electricTrucks: 'Electric trucks',
  carriers: 'Lower-carbon carriers',
  altFuels: 'Alternative fuels',
  network: 'Network changes',
};

export type DecarbonEvent =
  | { type: 'DECARBON_TARGET_SET'; scope: DecarbonScope; target: ScienceTarget | null }
  | { type: 'DECARBON_LEVER_SET'; scope: DecarbonScope; lever: MaccLeverId; chosen: boolean };

/** Security-pack family of each DecarbonEvent event (proposal A): mapped here, beside the union, not in pack.md. */
export const DECARBON_EVENT_FAMILY: Record<DecarbonEvent['type'], FamilyId> = {
  DECARBON_TARGET_SET: 'terms',
  DECARBON_LEVER_SET: 'terms',
};

export function checkScienceTarget(t: ScienceTarget): string[] {
  const out: string[] = [];
  if (!Number.isInteger(t.baseYear) || t.baseYear < 2000 || t.baseYear > 2100) out.push('The base year must be a year between 2000 and 2100.');
  if (!Number.isInteger(t.targetYear) || !(t.targetYear > t.baseYear)) out.push('The target year must come after the base year.');
  if (t.targetYear - t.baseYear > 30) out.push('The target year is more than 30 years after the base year; set a nearer target and renew it.');
  if (!(t.cutPct > 0 && t.cutPct < 100)) out.push('The cut must be more than 0% and less than 100%.');
  if (!(t.baseMeasuredTonnes >= 0) || !(t.baseEstimatedTonnes >= 0)) out.push('Base-year tonnes cannot be negative.');
  if (!(t.baseMeasuredTonnes > 0 || t.baseEstimatedTonnes > 0)) out.push('The base year has no emissions to measure against.');
  return out;
}

export interface TargetState extends ScienceTarget {
  scope: DecarbonScope;
  by: string;
  at: number;
}
export interface DecarbonState {
  targets: Map<DecarbonScope, TargetState>;
  chosen: Map<DecarbonScope, Set<MaccLeverId>>;
}
/** The current target and chosen levers per scope; a null target removes it, invalid targets are refused. */
export function projectDecarbon(events: KernelEvent[]): DecarbonState {
  const targets = new Map<DecarbonScope, TargetState>();
  const chosen = new Map<DecarbonScope, Set<MaccLeverId>>();
  for (const e of events) {
    if (e.type === 'DECARBON_TARGET_SET') {
      const x = e as Extract<KernelEvent, { type: 'DECARBON_TARGET_SET' }>;
      if (!x.scope) continue;
      if (!x.target) targets.delete(x.scope);
      else if (checkScienceTarget(x.target).length === 0) targets.set(x.scope, { ...x.target, scope: x.scope, by: e.actor, at: e.recordedAt });
    } else if (e.type === 'DECARBON_LEVER_SET') {
      const x = e as Extract<KernelEvent, { type: 'DECARBON_LEVER_SET' }>;
      if (!x.scope || !MACC_LEVER_IDS.includes(x.lever)) continue;
      const set = chosen.get(x.scope) ?? chosen.set(x.scope, new Set()).get(x.scope)!;
      if (x.chosen) set.add(x.lever);
      else set.delete(x.lever);
    }
  }
  return { targets, chosen };
}

/** The cut each year as a percent of the base year — the SBTi-style linear absolute contraction pace. */
export const annualRatePct = (t: ScienceTarget) => r2(t.cutPct / (t.targetYear - t.baseYear));
/** Whether the pace matches the stated 1.5 °C cross-sector rate. A pace check, never a claim of SBTi validation. */
export const paceNote = (t: ScienceTarget) =>
  annualRatePct(t) >= DECARBON_ASSUMPTIONS.sbtiAnnualPct
    ? `At or faster than the ${DECARBON_ASSUMPTIONS.sbtiAnnualPct}% a year cross-sector pace used for 1.5 °C pathways (an assumption stated here, not an SBTi validation).`
    : `Slower than the ${DECARBON_ASSUMPTIONS.sbtiAnnualPct}% a year cross-sector pace used for 1.5 °C pathways (an assumption stated here, not an SBTi validation).`;

export interface PathwayYear {
  year: number;
  /** allowed tonnes that year, measured series */
  measuredTonnes: number;
  /** allowed tonnes that year, estimated series — shown beside, never added to, the measured series */
  estimatedTonnes: number;
}
/** The pathway year by year: each series falls in a straight line from its base year to the same cut. */
export function pathwayYears(t: ScienceTarget): PathwayYear[] {
  const out: PathwayYear[] = [];
  for (let y = t.baseYear; y <= t.targetYear; y++) {
    const f = 1 - (t.cutPct / 100) * ((y - t.baseYear) / (t.targetYear - t.baseYear));
    out.push({ year: y, measuredTonnes: r1(t.baseMeasuredTonnes * f), estimatedTonnes: r1(t.baseEstimatedTonnes * f) });
  }
  return out;
}
/** Allowed tonnes of one series at a moment, interpolated on the straight pathway. */
export function allowedAt(t: ScienceTarget, series: 'measured' | 'estimated', at: number): number {
  const base = series === 'measured' ? t.baseMeasuredTonnes : t.baseEstimatedTonnes;
  const yearFloat = new Date(at).getUTCFullYear() + (at - Date.UTC(new Date(at).getUTCFullYear(), 0, 1)) / (365.25 * D);
  const f = Math.min(1, Math.max(0, (yearFloat - t.baseYear) / (t.targetYear - t.baseYear)));
  return r1(base * (1 - (t.cutPct / 100) * f));
}

// ---------- measured against estimated ----------
export interface SplitEmissions {
  measuredKg: number;
  estimatedKg: number;
  shipments: number;
  measuredLegs: number;
  estimatedLegs: number;
}
/**
 * Delivered emissions in [from, to) split by factor provenance. Measured: transport on a carrier figure or a
 * team-entered GLEC default. Estimated: transport on the indicative placeholder, plus all hub handling.
 * The two are returned apart and nothing in this module adds them.
 */
export function splitEmissions(ships: Iterable<ShipmentState>, scope: DecarbonScope, from: number, to: number): SplitEmissions {
  let measuredKg = 0,
    estimatedKg = 0,
    shipments = 0,
    measuredLegs = 0,
    estimatedLegs = 0;
  for (const s of ships) {
    if (!s.actualDelivery || s.actualDelivery < from || s.actualDelivery >= to) continue;
    if (scope !== TEAM_SCOPE && s.plan.clientId !== scope) continue;
    shipments++;
    for (const l of s.legs) {
      const c = legCo2(s, l);
      const p = legParts(c);
      measuredKg += p.measuredKg;
      estimatedKg += p.estimatedKg;
      if (isSourced(c)) measuredLegs++;
      else if (l.mode !== 'warehouse') estimatedLegs++;
    }
  }
  return { measuredKg: Math.round(measuredKg), estimatedKg: Math.round(estimatedKg), shipments, measuredLegs, estimatedLegs };
}

export interface SeriesProgress {
  series: 'measured' | 'estimated';
  /** trailing twelve months, tonnes a year */
  tonnesPerYear: number;
  /** where the pathway stands now for this series */
  allowedTonnes: number;
  /** tonnesPerYear less allowed; positive is over the pathway */
  gapTonnes: number;
  /** null when the base year has none of this series, so there is no pathway to judge against */
  onPath: boolean | null;
  /** change against the base year, percent; null with no base for this series */
  vsBasePct: number | null;
}
export interface YearActual {
  year: number;
  measuredTonnes: number;
  estimatedTonnes: number;
  shipments: number;
  /** the year is still running, so its tonnes are part-year and not comparable with the pathway year */
  partial: boolean;
}
export interface Progress {
  measured: SeriesProgress;
  estimated: SeriesProgress;
  years: YearActual[];
  shipmentsTrailingYear: number;
}
/** Progress to date: the trailing year annualised, each series against its own pathway, plus calendar years. */
export function progress(ships: ShipmentState[], scope: DecarbonScope, t: ScienceTarget, now: number): Progress {
  // one pass for the trailing year and every calendar year (#1472: a splitEmissions scan per
  // window re-priced every leg's CO2e three times at 10,000 shipments). Each bucket still
  // adds its legs in shipment order, so the sums are the separate scans' sums.
  const thisYear = new Date(now).getUTCFullYear();
  const lastYear = Math.min(thisYear, t.targetYear);
  type Bucket = { measuredKg: number; estimatedKg: number; shipments: number; measuredLegs: number; estimatedLegs: number };
  const bucket = (): Bucket => ({ measuredKg: 0, estimatedKg: 0, shipments: 0, measuredLegs: 0, estimatedLegs: 0 });
  const trailingRaw = bucket();
  const yearRaw = new Map<number, Bucket>();
  for (let y = t.baseYear; y <= lastYear; y++) yearRaw.set(y, bucket());
  for (const s of ships) {
    if (!s.actualDelivery) continue;
    if (scope !== TEAM_SCOPE && s.plan.clientId !== scope) continue;
    const inTrailing = s.actualDelivery >= now - 365 * D && s.actualDelivery < now;
    const y = new Date(s.actualDelivery).getUTCFullYear();
    const inYear = y >= t.baseYear && y <= lastYear && s.actualDelivery < now + 1 ? yearRaw.get(y)! : null;
    if (!inTrailing && !inYear) continue;
    if (inTrailing) trailingRaw.shipments++;
    if (inYear) inYear.shipments++;
    for (const l of s.legs) {
      const c = legCo2(s, l);
      const p = legParts(c);
      for (const b of inTrailing && inYear ? [trailingRaw, inYear] : inTrailing ? [trailingRaw] : [inYear!]) {
        b.measuredKg += p.measuredKg;
        b.estimatedKg += p.estimatedKg;
        if (isSourced(c)) b.measuredLegs++;
        else if (l.mode !== 'warehouse') b.estimatedLegs++;
      }
    }
  }
  const rounded = (b: Bucket): SplitEmissions => ({ measuredKg: Math.round(b.measuredKg), estimatedKg: Math.round(b.estimatedKg), shipments: b.shipments, measuredLegs: b.measuredLegs, estimatedLegs: b.estimatedLegs });
  const trailing = rounded(trailingRaw);
  const series = (name: 'measured' | 'estimated', kg: number, base: number): SeriesProgress => {
    const tonnesPerYear = r1(kg / 1000);
    const allowedTonnes = allowedAt(t, name, now);
    return {
      series: name,
      tonnesPerYear,
      allowedTonnes,
      gapTonnes: r1(tonnesPerYear - allowedTonnes),
      onPath: base > 0 ? tonnesPerYear <= allowedTonnes : null,
      vsBasePct: base > 0 ? r1(((tonnesPerYear - base) / base) * 100) : null,
    };
  };
  const years: YearActual[] = [];
  for (let y = t.baseYear; y <= lastYear; y++) {
    const s = rounded(yearRaw.get(y)!);
    years.push({ year: y, measuredTonnes: r1(s.measuredKg / 1000), estimatedTonnes: r1(s.estimatedKg / 1000), shipments: s.shipments, partial: y === thisYear });
  }
  return {
    measured: series('measured', trailing.measuredKg, t.baseMeasuredTonnes),
    estimated: series('estimated', trailing.estimatedKg, t.baseEstimatedTonnes),
    years,
    shipmentsTrailingYear: trailing.shipments,
  };
}

/**
 * A clearly-labelled example target for the sandbox, drawn from the trailing year's delivered shipments:
 * base year last year, a 42% cut over ten years (the 4.2% a year pace). Null with too few shipments.
 * It is never recorded; the screen says it is simulated and an admin replaces it with a real target.
 */
export function exampleTarget(ships: ShipmentState[], scope: DecarbonScope, now: number): ScienceTarget | null {
  const s = splitEmissions(ships, scope, now - 365 * D, now);
  if (s.shipments < DECARBON_ASSUMPTIONS.exampleMinShipments) return null;
  const baseYear = new Date(now).getUTCFullYear() - 1;
  const t: ScienceTarget = {
    baseYear,
    targetYear: baseYear + 10,
    cutPct: 42,
    baseMeasuredTonnes: r1(s.measuredKg / 1000),
    baseEstimatedTonnes: r1(s.estimatedKg / 1000),
    note: 'Simulated example from the last twelve months of sandbox deliveries.',
  };
  return checkScienceTarget(t).length === 0 ? t : null;
}

// ---------- the cost curve ----------
export interface MaccLever {
  id: MaccLeverId;
  label: string;
  /** estimated tonnes saved a year at full effect, with its range */
  tonnesPerYear: Est;
  /** INTERNAL: change in cost a year, INR (negative is a saving); null when a lane has no rate */
  costInrPerYear: number | null;
  /** INTERNAL: INR per tonne saved; null when unpriced or nothing is saved */
  inrPerTonne: number | null;
  /** cumulative tonnes a year up to and including this lever, cheapest first */
  cumulativeTonnes: number;
  chosen: boolean;
  scope: string;
  assumption: string;
  rampMonths: number;
}
const estT = (kgMonth: Est): Est => ({ kg: r1((kgMonth.kg * 12) / 1000), lo: r1((kgMonth.lo * 12) / 1000), hi: r1((kgMonth.hi * 12) / 1000) });

/**
 * The marginal abatement cost curve from one or more client pathways (the team curve aggregates every
 * client's, estimates with estimates): carbonpath's four levers, then alternative fuels and network
 * changes on what they leave. Sorted by cost per tonne, cheapest first; unpriced levers last.
 */
export function costCurve(pathways: Pathway[], chosen: Set<MaccLeverId> = new Set()): MaccLever[] {
  const A = DECARBON_ASSUMPTIONS;
  const rows: Omit<MaccLever, 'cumulativeTonnes' | 'inrPerTonne'>[] = [];
  for (const id of ['modeShift', 'fullerLoads', 'electricTrucks', 'carriers'] as LeverId[]) {
    const parts = pathways.map((p) => p.levers.find((l) => l.id === id)!).filter(Boolean);
    const saved: Est = { kg: 0, lo: 0, hi: 0 };
    let cost = 0,
      priced = parts.length > 0;
    for (const l of parts) {
      saved.kg += l.savedKgMonth.kg;
      saved.lo += l.savedKgMonth.lo;
      saved.hi += l.savedKgMonth.hi;
      if (l.costInrMonth == null) {
        if (l.savedKgMonth.kg > 0) priced = false;
      } else cost += l.costInrMonth;
    }
    rows.push({
      id,
      label: MACC_LEVER_LABEL[id],
      tonnesPerYear: estT(saved),
      costInrPerYear: priced ? Math.round(cost * 12) : null,
      chosen: chosen.has(id),
      scope: [...new Set(parts.map((l) => l.scope))].slice(0, 2).join('; ') || 'No lanes in the period',
      assumption: parts[0]?.assumption ?? 'No pathway yet.',
      rampMonths: parts[0]?.rampMonths ?? 0,
    });
  }
  // what the four levers leave, a month — alternative fuels and network changes work on that, in that order
  let remainingKgMonth = pathways.reduce((a, p) => a + p.kgMonth, 0) - rows.reduce((a, r) => a + (r.tonnesPerYear.kg * 1000) / 12, 0);
  remainingKgMonth = Math.max(0, remainingKgMonth);
  const extra = (id: 'altFuels' | 'network', savedKgMonth: Est, inrPerTonne: number, scope: string, assumption: string) => {
    const tonnes = estT(savedKgMonth);
    rows.push({
      id,
      label: MACC_LEVER_LABEL[id],
      tonnesPerYear: tonnes,
      costInrPerYear: Math.round(tonnes.kg * inrPerTonne),
      chosen: chosen.has(id),
      scope,
      assumption,
      rampMonths: A.rampMonths[id],
    });
    remainingKgMonth = Math.max(0, remainingKgMonth - savedKgMonth.kg);
  };
  extra(
    'altFuels',
    {
      kg: remainingKgMonth * A.altFuelShare * A.altFuelCut.kg,
      lo: remainingKgMonth * A.altFuelShare * A.altFuelCut.lo,
      hi: remainingKgMonth * A.altFuelShare * A.altFuelCut.hi,
    },
    A.altFuelInrPerTonne,
    `About ${Math.round(A.altFuelShare * 100)}% of what the levers above leave`,
    `Alternative fuels (HVO on road, SAF on air, green methanol at sea) cover ${Math.round(A.altFuelShare * 100)}% of the remaining emissions and cut those by ${Math.round(A.altFuelCut.kg * 100)}% well-to-wheel (${Math.round(A.altFuelCut.lo * 100)}% to ${Math.round(A.altFuelCut.hi * 100)}%), at an assumed ₹${A.altFuelInrPerTonne.toLocaleString('en-IN')} extra per tonne saved. A planning assumption: replace it with a supplier quote before committing.`,
  );
  extra(
    'network',
    { kg: remainingKgMonth * A.networkCut.kg, lo: remainingKgMonth * A.networkCut.lo, hi: remainingKgMonth * A.networkCut.hi },
    A.networkInrPerTonne,
    'The whole network, after the levers above',
    `Fewer, fuller hubs and shorter legs cut ${Math.round(A.networkCut.kg * 100)}% (${Math.round(A.networkCut.lo * 100)}% to ${Math.round(A.networkCut.hi * 100)}%) of what is left, at an assumed ₹${A.networkInrPerTonne.toLocaleString('en-IN')} per tonne saved. A planning assumption: the Twin's network design prices a real layout.`,
  );
  const withRate = rows.map((r) => ({ ...r, inrPerTonne: r.costInrPerYear != null && r.tonnesPerYear.kg > 0 ? Math.round(r.costInrPerYear / r.tonnesPerYear.kg) : null }));
  withRate.sort((a, b) => (a.inrPerTonne ?? Infinity) - (b.inrPerTonne ?? Infinity) || b.tonnesPerYear.kg - a.tonnesPerYear.kg);
  let cumulative = 0;
  return withRate.map((r) => ({ ...r, cumulativeTonnes: r1((cumulative += Math.max(0, r.tonnesPerYear.kg))) }));
}

export type LeverQueue = 'chosen' | 'saving' | 'costing' | 'unpriced' | 'all';
/** The levers in one queue (#1958): chosen, saving money (internal cost a tonne under zero),
 *  costing money (over zero), not priced (no rate), or all, using the same chosen flag and
 *  cost a tonne each lever row states. A lever priced at exactly zero is in neither money
 *  queue. Order is kept. */
export function filterLevers<T extends Pick<MaccLever, 'chosen' | 'inrPerTonne'>>(levers: T[], queue: LeverQueue): T[] {
  if (queue === 'all') return levers;
  return levers.filter((l) => (queue === 'chosen' ? l.chosen : queue === 'unpriced' ? l.inrPerTonne == null : queue === 'saving' ? l.inrPerTonne != null && l.inrPerTonne < 0 : l.inrPerTonne != null && l.inrPerTonne > 0));
}

// ---------- the levers against the pathway ----------
/**
 * The share of the last 90 days' pace that a set of levers cuts at full effect, 0 to 1, with its range (every
 * lever at its low end, every lever at its high end). Lever tonnes are worked out at that pace, so a share is what
 * can be set against another period: a book with two months of deliveries is not judged on a year of savings.
 */
export function cutShare(curve: MaccLever[], picked: ReadonlySet<MaccLeverId>, paceTonnesPerYear: number, atMonths = Infinity): { mid: number; lo: number; hi: number } {
  const out = { mid: 0, lo: 0, hi: 0 };
  if (!(paceTonnesPerYear > 0)) return out;
  for (const l of curve) {
    if (!picked.has(l.id)) continue;
    const ramp = l.rampMonths > 0 ? Math.min(1, Math.max(0, atMonths / l.rampMonths)) : 1;
    out.mid += Math.max(0, l.tonnesPerYear.kg) * ramp;
    out.lo += Math.max(0, l.tonnesPerYear.lo) * ramp;
    out.hi += Math.max(0, l.tonnesPerYear.hi) * ramp;
  }
  const share = (x: number) => Math.min(1, x / paceTonnesPerYear);
  return { mid: share(out.mid), lo: share(out.lo), hi: share(out.hi) };
}

export interface OutlookPoint {
  at: number;
  /** where the estimated series' pathway stands */
  allowed: number;
  /** estimated series with the picked levers, tonnes a year; lo is the most saved, hi the least */
  mid: number;
  lo: number;
  hi: number;
}
export interface PlanOutlook {
  /** the picked levers' tonnes a year at the last 90 days' pace: the sum of their blocks on the curve */
  pickedTonnes: Est;
  /** INTERNAL: their cost a year at the same pace, INR; null when a picked lever has no rate */
  costInrPerYear: number | null;
  share: { mid: number; lo: number; hi: number };
  points: OutlookPoint[];
  /** the target year's allowance and what the picks leave against it; positive is still to find */
  end: OutlookPoint;
  gapTonnes: { mid: number; lo: number; hi: number };
}
/**
 * What a set of levers does to the estimated series, against its own pathway to the target year. Volume and lane mix
 * are held at the trailing year's; every picked lever starts now and builds up in a straight line over its months.
 * The measured series is never touched: lever savings are estimates.
 */
export function planOutlook(p: { target: ScienceTarget | null; progress: Progress | null; curve: MaccLever[]; paceTonnesPerYear: number }, picked: ReadonlySet<MaccLeverId>, now: number): PlanOutlook | null {
  if (!p.target || !p.progress) return null;
  const t = p.target;
  const start = p.progress.estimated.tonnesPerYear;
  const endAt = Date.UTC(t.targetYear, 0, 1);
  const point = (at: number, months: number): OutlookPoint => {
    const c = cutShare(p.curve, picked, p.paceTonnesPerYear, months);
    return { at, allowed: allowedAt(t, 'estimated', at), mid: r1(start * (1 - c.mid)), lo: r1(start * (1 - c.hi)), hi: r1(start * (1 - c.lo)) };
  };
  const month = (365.25 / 12) * D;
  const points: OutlookPoint[] = [];
  for (let i = 0; now + i * month < endAt; i += i < 24 ? 1 : 6) points.push(point(now + i * month, i));
  const end = point(Math.max(endAt, now), Infinity);
  points.push(end);
  const on = p.curve.filter((l) => picked.has(l.id));
  const sum = (pick: (l: MaccLever) => number) => r1(on.reduce((a, l) => a + Math.max(0, pick(l)), 0));
  return {
    pickedTonnes: { kg: sum((l) => l.tonnesPerYear.kg), lo: sum((l) => l.tonnesPerYear.lo), hi: sum((l) => l.tonnesPerYear.hi) },
    costInrPerYear: on.some((l) => l.costInrPerYear == null && l.tonnesPerYear.kg > 0) ? null : on.reduce((a, l) => a + (l.costInrPerYear ?? 0), 0),
    share: cutShare(p.curve, picked, p.paceTonnesPerYear),
    points,
    end,
    gapTonnes: { mid: r1(end.mid - end.allowed), lo: r1(end.lo - end.allowed), hi: r1(end.hi - end.allowed) },
  };
}

// ---------- the programme ----------
export interface Programme {
  scope: DecarbonScope;
  target: ScienceTarget | null;
  /** the target is the sandbox example, not a recorded commitment */
  example: boolean;
  pathway: PathwayYear[];
  annualRatePct: number | null;
  paceNote: string | null;
  curve: MaccLever[];
  /** the last 90 days' emissions as a yearly pace, tonnes: what the levers' tonnes are worked out on */
  paceTonnesPerYear: number;
  progress: Progress | null;
  /** estimated tonnes a year the chosen levers save at full effect, at that pace */
  chosenTonnesPerYear: number;
  /**
   * Estimated tonnes a year still to find: the estimated series' trailing year, less the share of it the chosen
   * levers cut, less its target-year allowance (planOutlook). Lever savings are estimates, so they are never set against the
   * measured series. Null with no target.
   */
  estimatedGapTonnes: number | null;
}
/**
 * The whole programme for a scope. `clientIds` is every client for the team scope (each gets its own
 * pathway; the curve aggregates them), or the one client. `electricFor` supplies the electric planner's
 * model per client where the screen has one; without it the pathway's stated EV assumption applies.
 */
export function decarbonProgramme(args: {
  ships: ShipmentState[];
  scope: DecarbonScope;
  clientIds: string[];
  now: number;
  cards: Map<string, CardState>;
  loads: Map<string, LoadState>;
  target: ScienceTarget | null;
  example?: boolean;
  chosen?: Set<MaccLeverId>;
  electricFor?: (clientId: string) => ElectricModel | undefined;
}): Programme {
  const { ships, scope, now } = args;
  const ids = scope === TEAM_SCOPE ? args.clientIds : [scope];
  // one lane-figure cache and one lane index for every client's pathway:
  // same shipments, cards and loads (#1472)
  const cache: OptionStatsCache = new Map();
  const index = laneIndex(ships);
  const pathways = ids
    .map((id) => pathway(ships, id, now, null, DEFAULT_PATH_SETTINGS, args.cards, args.loads, args.electricFor?.(id), cache, index))
    .filter((p) => p.shipments > 0);
  const curve = costCurve(pathways, args.chosen);
  const chosenTonnesPerYear = r1(curve.filter((l) => l.chosen).reduce((a, l) => a + Math.max(0, l.tonnesPerYear.kg), 0));
  const t = args.target;
  const prog = t ? progress(ships, scope, t, now) : null;
  const paceTonnesPerYear = r1(pathways.reduce((a, p) => a + p.kgMonth, 0) * 12 / 1000);
  const estimatedGapTonnes = planOutlook({ target: t, progress: prog, curve, paceTonnesPerYear }, args.chosen ?? new Set(), now)?.gapTonnes.mid ?? null;
  return {
    scope,
    target: t,
    example: !!args.example,
    pathway: t ? pathwayYears(t) : [],
    annualRatePct: t ? annualRatePct(t) : null,
    paceNote: t ? paceNote(t) : null,
    curve,
    paceTonnesPerYear,
    progress: prog,
    chosenTonnesPerYear,
    estimatedGapTonnes,
  };
}

/** Processes hub card (#728), contributed by this module in its own PR; rendered on the process map
 *  until the hub screen lands. Health is filled in by the caller from `decarbonProgramme`. */
export function decarbonCard(health: string, attention: boolean): ProcessCard {
  return {
    id: 'decarbonisation-programme',
    issue: 726,
    title: 'Decarbonisation programme',
    framework:
      'Science-based targets in the SBTi style: an absolute cut from a base year along a linear pathway, checked against the 4.2% a year cross-sector pace for 1.5 °C. Levers are ranked on a marginal abatement cost curve, cheapest tonne first. Measured and estimated emissions are never added together.',
    what: 'A target per client or for the whole team, the levers that could meet it (mode shift, load factor, electric trucks and alternative fuels, lower-carbon carriers, network changes) each with tonnes saved and cost per tonne, and progress against the pathway with measured and estimated kept apart.',
    stages: ['Set the base year and target', 'Read the pathway', 'Rank levers on the cost curve', 'Choose levers', 'Track progress, measured apart from estimated'],
    route: 'analytics',
    click: ['Emissions', 'Decarbonisation programme'],
    academyTrack: 'analytics-planning',
    health,
    attention,
  };
}
