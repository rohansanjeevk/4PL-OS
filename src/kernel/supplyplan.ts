// Supply planning with supplier collaboration (#713, IBP part 2).
//
//   demand        the consensus demand plan (demand.ts `planFor`): each line's final figure and its range, added up
//                 by SKU and site per period (customers together). The plan's own units
//   sources       who supplies a SKU to a site: supplier, country, lead time and its spread in days, the minimum
//                 order and what it can supply a week. Master data as SUPPLY_SOURCE_SET events; a later record for
//                 the same SKU, site and supplier replaces it
//   unconstrained what must arrive at each site, period by period, to meet the plan: the demand less what is in stock
//                 (inventory positions, where counted), plus a target stock if one is given (part 3, inventory
//                 policy), rounded up to the minimum order
//   inside lead   a period that starts before today plus the shortest lead time and its spread cannot be ordered
//   time          any more: the plan assumes what is already on order covers it, says so, and limits nothing there
//   constrained   the same, period by period, within
//                   suppliers        their capacity a week (a SKU with two sources fills the quicker one first),
//                                    less the days a disruption on the supplier map touches them (the supplier by
//                                    name, or its whole country) until 14 days after it ends, and no more than a
//                                    supplier proposed for that period
//                   inbound docks    the site's dock setup: docks × slots a day × 6 days × half the slots for
//                                    receiving × units a truck (assumptions below); no setup, no limit
//                   outbound         carrier space held on lanes from the site (allocations, shipments a week) ×
//                   transport        units a truck; no allocation, no limit
//                 stock left over carries to the next period; demand that cannot be met in its period is not carried
//                 as a backlog (said on the screen)
//   gaps          each shortfall: where, when, how much (with the range from running the plan at the low and high
//                 end of the demand range), which constraint and why
//   options       to close a gap: spot capacity or expediting, another site with spare capacity, building ahead in an
//                 earlier period with spare capacity, or a later date. Each with what it covers and an estimated cost
//                 from the stated assumptions (stock cost assumptions, transfercost.ts, and ASSUME). Estimates, never
//                 added to measured figures. A person chooses one (SUPPLY_OPTION_CHOSEN); the choice is recorded for
//                 the team to carry out and spends nothing by itself
//   collaboration each supplier's commitment asked for, per SKU, site and period (the constrained plan's receipts
//                 from that supplier). The supplier confirms or proposes another quantity; the team records the
//                 reply on the supplier's behalf (SUPPLY_COMMITMENT_SET, with how it came). A proposal limits that
//                 supplier in that period, so the plan and its gaps move with it. In the standalone build a supplier
//                 can also reply itself from a link (#760, supplier-plan.html and …_supplier_commitment_portal.sql):
//                 those replies come with via 'portal' and actor 'supplier:<name>', and count only for that supplier
//
// The contract parts 3 to 5 read (#714 to #716): `projectSupplyPlan(events)` is the state;
// `supplyPlan(plan, state, capacity, opts)` gives `SupplyPlan {lines, gaps, commitments, unmet}`; part 3 passes
// `opts.targetStock(site, sku, period)`; part 5 reads each gap's options (estimates) and the chosen one.
import type { KernelEvent } from './types';
import type { FamilyId } from './eventfamily';
import { addPeriods, periodDays, periodStart, type Grain, type Plan } from './demand';
import type { DockSetup } from './docks';
import type { Allocation } from './allocation';
import type { SupplyDisruption } from './suppliers';
import { DEFAULT_COSTS, type StockCostAssumptions } from './transfercost';

const D = 864e5;
const RECOVERY_D = 14; // the same catch-up time as suppliers.ts

export interface SupplySource {
  sku: string;
  site: string;
  supplier: string;
  /** ISO two letters: a disruption across the country reaches it */
  country?: string;
  leadTimeD: number;
  leadSpreadD: number;
  moq: number;
  perWeek: number;
}
export type CommitReply = 'confirmed' | 'proposed';
export const COMMIT_VIA = ['email', 'phone', 'meeting', 'supplier file', 'portal'] as const;
/** how the team says a reply came when it records one itself; 'portal' is written only by the supplier's link */
export const TEAM_VIA = COMMIT_VIA.filter((v) => v !== 'portal');
/** the actor of a reply the supplier gave itself through the portal (#760) */
export const portalActor = (supplier: string) => `supplier:${supplier}`;
export const OPTION_KINDS = ['spot', 'site', 'prebuild', 'later'] as const;
export type OptionKind = (typeof OPTION_KINDS)[number];
export type SupplyPlanEvent =
  | { type: 'SUPPLY_SOURCE_SET'; supplySource: SupplySource; removed?: boolean; simulated?: boolean }
  | { type: 'SUPPLY_COMMITMENT_SET'; cycle: string; grain: Grain; sku: string; site: string; supplier: string; period: string; asked: number; reply: CommitReply; qty: number; via: string; note: string; simulated?: boolean }
  | { type: 'SUPPLY_OPTION_CHOSEN'; cycle: string; grain: Grain; gapId: string; kind: OptionKind | null; covers: number; costInr: number; note: string; simulated?: boolean };

export const SUPPLY_PLAN_EVENT_FAMILY: Record<SupplyPlanEvent['type'], FamilyId> = {
  SUPPLY_SOURCE_SET: 'reference',
  SUPPLY_COMMITMENT_SET: 'orders',
  SUPPLY_OPTION_CHOSEN: 'automation',
};

/** Assumptions behind capacity and option costs. Not measured; each is stated where it is used. */
export const ASSUME = {
  unitsPerTruck: 600,
  dockDaysPerWeek: 6,
  inboundShare: 0.5,
  spotTruckInr: 28_000,
  transferPerUnitInr: 60,
  unitValueInr: 2_500,
  holdingPctYear: 24,
  lateLossShare: 0.25,
};
export type Assumptions = typeof ASSUME;
export const ASSUME_TEXT: Record<keyof Assumptions, string> = {
  unitsPerTruck: 'units on a truck',
  dockDaysPerWeek: 'receiving days a week',
  inboundShare: 'share of dock slots for receiving',
  spotTruckInr: 'a spot truck or an extra truckload handled, ₹',
  transferPerUnitInr: 'moving a unit between sites, ₹',
  unitValueInr: 'value of a unit, ₹',
  holdingPctYear: 'cost of holding stock, % of value a year',
  lateLossShare: 'share of units lost when a delivery moves one period later',
};

// ---------- checks ----------
const text = (s: unknown, max: number) => typeof s === 'string' && s.trim().length > 0 && s.trim().length <= max;
const num = (v: unknown, max = 1e9) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max;
export function sourceErrors(s: Partial<SupplySource>): string[] {
  const e: string[] = [];
  if (!text(s.sku, 60)) e.push('The SKU is missing.');
  if (!text(s.site, 60)) e.push('The site is missing.');
  if (!text(s.supplier, 120) || (s.supplier ?? '').includes('|')) e.push('The supplier is missing.');
  if (s.country != null && s.country !== '' && !/^[A-Z]{2}$/.test(s.country)) e.push('The country is two capital letters.');
  if (!num(s.leadTimeD, 365)) e.push('The lead time is 0 to 365 days.');
  if (!num(s.leadSpreadD, 180)) e.push('The spread is 0 to 180 days.');
  if (!num(s.moq)) e.push('The minimum order is zero or more.');
  if (!num(s.perWeek) || !s.perWeek) e.push('Capacity a week must be more than zero.');
  return e;
}
export function commitmentErrors(c: { reply: string; qty: number; via: string; note: string }): string[] {
  const e: string[] = [];
  if (c.reply !== 'confirmed' && c.reply !== 'proposed') e.push('Say whether the supplier confirmed or proposed a change.');
  if (!num(c.qty)) e.push('The quantity must be zero or more.');
  if (!(COMMIT_VIA as readonly string[]).includes(c.via)) e.push('Say how the reply came.');
  if (c.reply === 'proposed' && !text(c.note, 400)) e.push('Say what the supplier proposed and why.');
  if (c.note && c.note.length > 400) e.push('The note is at most 400 characters.');
  return e;
}

// ---------- projection ----------
export const sourceKey = (s: Pick<SupplySource, 'sku' | 'site' | 'supplier'>) => `${s.sku}|${s.site}|${s.supplier}`;
export const commitKey = (cycle: string, grain: Grain, sku: string, site: string, supplier: string, period: string) => `${cycle}|${grain}|${sku}|${site}|${supplier}|${period}`;
export interface Recorded {
  by: string;
  at: number;
  simulated: boolean;
}
export interface Commitment extends Recorded {
  asked: number;
  reply: CommitReply;
  qty: number;
  via: string;
  note: string;
}
export interface Choice extends Recorded {
  kind: OptionKind;
  covers: number;
  costInr: number;
  note: string;
}
export interface SupplyPlanState {
  sources: Map<string, SupplySource & Recorded>;
  commitments: Map<string, Commitment>;
  /** `${cycle}|${grain}|${gapId}` */
  choices: Map<string, Choice>;
  simulated: boolean;
}
type Ev<T extends SupplyPlanEvent['type']> = Extract<KernelEvent, { type: T }>;
const okGrain = (g: unknown): g is Grain => g === 'week' || g === 'month';
export function projectSupplyPlan(events: readonly KernelEvent[]): SupplyPlanState {
  const st: SupplyPlanState = { sources: new Map(), commitments: new Map(), choices: new Map(), simulated: false };
  for (const e of events) {
    if (e.type === 'SUPPLY_SOURCE_SET') {
      const x = e as Ev<'SUPPLY_SOURCE_SET'>;
      if (!x.supplySource || sourceErrors(x.supplySource).length) continue;
      const s = x.supplySource;
      const k = sourceKey(s);
      if (x.removed) st.sources.delete(k);
      else {
        st.sources.set(k, { sku: s.sku.trim(), site: s.site.trim(), supplier: s.supplier.trim(), ...(s.country ? { country: s.country } : {}), leadTimeD: s.leadTimeD, leadSpreadD: s.leadSpreadD, moq: s.moq, perWeek: s.perWeek, by: e.actor, at: e.occurredAt, simulated: !!x.simulated });
        if (x.simulated) st.simulated = true;
      }
    } else if (e.type === 'SUPPLY_COMMITMENT_SET') {
      const x = e as Ev<'SUPPLY_COMMITMENT_SET'>;
      if (!okGrain(x.grain) || !x.cycle || !x.sku || !x.site || !x.supplier || !x.period || !num(x.asked) || commitmentErrors(x).length) continue;
      // a portal reply counts only when that supplier gave it (#760): nobody else's reply can stand as the supplier's
      if (x.via === 'portal' && e.actor !== portalActor(x.supplier)) continue;
      st.commitments.set(commitKey(x.cycle, x.grain, x.sku, x.site, x.supplier, x.period), { asked: x.asked, reply: x.reply, qty: x.qty, via: x.via, note: (x.note ?? '').trim(), by: e.actor, at: e.occurredAt, simulated: !!x.simulated });
    } else if (e.type === 'SUPPLY_OPTION_CHOSEN') {
      const x = e as Ev<'SUPPLY_OPTION_CHOSEN'>;
      if (!okGrain(x.grain) || !x.cycle || !x.gapId) continue;
      const k = `${x.cycle}|${x.grain}|${x.gapId}`;
      if (x.kind == null) st.choices.delete(k);
      else if ((OPTION_KINDS as readonly string[]).includes(x.kind) && num(x.covers) && num(x.costInr, 1e12)) st.choices.set(k, { kind: x.kind, covers: x.covers, costInr: x.costInr, note: (x.note ?? '').slice(0, 400), by: e.actor, at: e.occurredAt, simulated: !!x.simulated });
    }
  }
  return st;
}

// ---------- capacity inputs ----------
export interface CapacityInputs {
  docks: DockSetup[];
  allocations: Allocation[];
  /** units a site can hold (SITE_CAPACITY_SET) */
  siteUnits: Map<string, number>;
  /** on hand by `site|sku` (inventory positions) */
  stock: Map<string, number>;
  disruptions: SupplyDisruption[];
}
export const NO_CAPACITY: CapacityInputs = { docks: [], allocations: [], siteUnits: new Map(), stock: new Map(), disruptions: [] };
export interface SupplyOpts {
  now: number;
  /** stock assumptions for an item (lost margin, expedite cost): the stock cost defaults unless given */
  costs?: (sku: string) => StockCostAssumptions;
  /** target stock at the end of a period (part 3, inventory policy); none means zero */
  targetStock?: (site: string, sku: string, period: string) => number;
  assume?: Partial<Assumptions>;
}

/** Inbound dock capacity a week from a dock setup, in units. */
export function dockPerWeek(s: DockSetup, a: Assumptions = ASSUME): number {
  const slots = s.docks * Math.floor(((s.openTo - s.openFrom) * 60) / s.slotMin);
  return slots * a.dockDaysPerWeek * a.inboundShare * a.unitsPerTruck;
}
const overlapD = (from: number, to: number, a: number, b: number) => Math.max(0, Math.min(to, b) - Math.max(from, a)) / D;
/** Outbound capacity in a period: space held on lanes from the site, in units; null with no allocation from it. */
export function outboundIn(allocs: Allocation[], site: string, from: number, to: number, a: Assumptions = ASSUME): number | null {
  const mine = allocs.filter((x) => x.laneKey.split('|')[1] === site);
  if (!mine.length) return null;
  let u = 0;
  for (const x of mine) u += ((x.perWeek * overlapD(from, to, x.from, x.to + D)) / 7) * a.unitsPerTruck;
  return u;
}
/** The share of a period a disruption takes from a supplier: its days (to 14 days after it ends) over the period's. */
export function disruptedShare(src: Pick<SupplySource, 'supplier' | 'country'>, ds: SupplyDisruption[], from: number, to: number): { share: number; ids: string[] } {
  let days = 0;
  const ids: string[] = [];
  for (const d of ds) {
    const hit = d.supplier ? d.supplier === src.supplier : !!d.country && d.country === src.country && !d.region;
    if (!hit) continue;
    const o = overlapD(from, to, d.from, d.until == null ? Infinity : d.until + D + RECOVERY_D * D);
    if (o > 0) {
      days += o;
      ids.push(d.id);
    }
  }
  return { share: Math.min(1, days / ((to - from) / D)), ids };
}

// ---------- the plan ----------
export type FlowFamily = 'inbound' | 'outbound';
export interface FlowLine {
  site: string;
  family: FlowFamily;
  period: string;
  required: number;
  requiredLo: number;
  requiredHi: number;
  /** null: nothing on record limits it */
  capacity: number | null;
  constrained: number;
  /** inside the shortest lead time: assumed on order */
  insideLead: boolean;
}
export type Constraint = 'supplier' | 'inbound docks' | 'outbound transport';
export interface GapOption {
  kind: OptionKind;
  label: string;
  covers: number;
  costInr: number;
  costLo: number;
  costHi: number;
  assumption: string;
  feasible: boolean;
}
export interface Gap {
  id: string;
  site: string;
  period: string;
  constraint: Constraint;
  sku?: string;
  suppliers?: string[];
  size: number;
  lo: number;
  hi: number;
  cause: string;
  options: GapOption[];
  chosen?: Choice;
}
export interface Commit {
  key: string;
  sku: string;
  site: string;
  supplier: string;
  period: string;
  asked: number;
  reply?: Commitment;
  /** confirmed for another quantity than is asked now */
  askAgain: boolean;
}
export interface Unmet {
  site: string;
  period: string;
  units: number;
  lo: number;
  hi: number;
}
export interface SupplyPlan {
  cycle: string;
  grain: Grain;
  demandStatus: Plan['status'];
  simulated: boolean;
  periods: string[];
  sites: string[];
  lines: FlowLine[];
  gaps: Gap[];
  commitments: Commit[];
  unmet: Unmet[];
  /** SKUs at a site with no supply source on record: not limited by a supplier */
  noSource: { sku: string; site: string }[];
  /** what limits each site, in words */
  limits: { site: string; docks: string; transport: string; storage: string }[];
  assume: Assumptions;
}

interface RunOut {
  flow: Map<string, { reqIn: number; gotIn: number; reqOut: number; shipped: number; dockCap: number | null; outCap: number | null; insideLead: boolean }>;
  gaps: Map<string, { site: string; period: string; constraint: Constraint; sku?: string; suppliers?: string[]; size: number; cause: string }>;
  /** receipts per source per period: `${sourceKey}|${period}` */
  used: Map<string, number>;
  srcCap: Map<string, number>;
  unmet: Map<string, number>;
}
const fk = (site: string, period: string) => `${site}|${period}`;

function runPlan(
  demand: Map<string, Map<string, Map<string, number>>>, // site → sku → period → units
  periods: string[],
  grain: Grain,
  st: SupplyPlanState,
  cycle: string,
  cap: CapacityInputs,
  opts: SupplyOpts,
  a: Assumptions,
): RunOut {
  const out: RunOut = { flow: new Map(), gaps: new Map(), used: new Map(), srcCap: new Map(), unmet: new Map() };
  const docks = new Map(cap.docks.map((d) => [d.site, d]));
  for (const [site, skus] of demand) {
    const carry = new Map<string, number>();
    const carryU = new Map<string, number>();
    for (const sku of skus.keys()) {
      carry.set(sku, cap.stock.get(`${site}|${sku}`) ?? 0);
      carryU.set(sku, cap.stock.get(`${site}|${sku}`) ?? 0);
    }
    for (const p of periods) {
      const from = periodStart(p, grain);
      const to = periodStart(addPeriods(p, grain, 1), grain);
      const days = periodDays(p, grain);
      let reqIn = 0,
        reqOut = 0,
        gotTotal = 0,
        anyOpen = false;
      const got = new Map<string, number>();
      for (const [sku, byP] of skus) {
        const d = byP.get(p) ?? 0;
        const tgt = opts.targetStock?.(site, sku, p) ?? 0;
        const srcs = [...st.sources.values()].filter((s) => s.sku === sku && s.site === site).sort((x, y) => x.leadTimeD - y.leadTimeD || x.supplier.localeCompare(y.supplier));
        const minLead = srcs.length ? Math.min(...srcs.map((s) => s.leadTimeD + s.leadSpreadD)) : 0;
        const inside = srcs.length > 0 && from < opts.now + minLead * D;
        const moq = srcs.length && !inside ? Math.min(...srcs.map((s) => s.moq)) : 0;
        // unconstrained
        let wantU = Math.max(0, d + tgt - carryU.get(sku)!);
        if (wantU > 0 && wantU < moq) wantU = moq;
        carryU.set(sku, carryU.get(sku)! + wantU - d);
        reqIn += wantU;
        reqOut += d;
        // constrained by suppliers
        let want = Math.max(0, d + tgt - carry.get(sku)!);
        if (want > 0 && want < moq) want = moq;
        let g = want;
        if (srcs.length && !inside) {
          anyOpen = true;
          g = 0;
          let capSum = 0;
          const why: string[] = [];
          for (const s of srcs) {
            const sk = sourceKey(s);
            let c = (s.perWeek * days) / 7;
            const dis = disruptedShare(s, cap.disruptions, from, to);
            if (dis.share > 0) {
              c *= 1 - dis.share;
              why.push(`${s.supplier} is disrupted for ${Math.round(dis.share * 100)}% of the period`);
            }
            const reply = st.commitments.get(commitKey(cycle, grain, sku, site, s.supplier, p));
            if (reply?.reply === 'proposed' && reply.qty < c) {
              c = reply.qty;
              why.push(`${s.supplier} proposed ${Math.round(reply.qty).toLocaleString('en-IN')}`);
            }
            out.srcCap.set(`${sk}|${p}`, c);
            capSum += c;
            const take = Math.min(c, want - g);
            out.used.set(`${sk}|${p}`, take);
            g += take;
          }
          if (want - g > 0.5) {
            out.gaps.set(`${site}|${p}|supplier|${sku}`, {
              site, period: p, constraint: 'supplier', sku, suppliers: srcs.map((s) => s.supplier), size: want - g,
              cause: `Suppliers can supply ${Math.round(capSum).toLocaleString('en-IN')} against ${Math.round(want).toLocaleString('en-IN')} needed${why.length ? `: ${why.join('; ')}` : ''}.`,
            });
          }
        }
        got.set(sku, g);
        gotTotal += g;
      }
      // inbound docks
      const dk = docks.get(site);
      const dockCap = dk ? (dockPerWeek(dk, a) * days) / 7 : null;
      if (dockCap != null && gotTotal > dockCap) {
        const r = dockCap / gotTotal;
        for (const [sku, g] of got) got.set(sku, g * r);
        out.gaps.set(`${site}|${p}|inbound docks|`, { site, period: p, constraint: 'inbound docks', size: gotTotal - dockCap, cause: `The docks can receive about ${Math.round(dockCap).toLocaleString('en-IN')} units against ${Math.round(gotTotal).toLocaleString('en-IN')} arriving (estimated from the dock setup).` });
        gotTotal = dockCap;
      }
      // outbound transport
      const outCap = outboundIn(cap.allocations, site, from, to, a);
      const ship = new Map<string, number>();
      let shipTotal = 0;
      for (const [sku, byP] of skus) {
        const w = Math.min(byP.get(p) ?? 0, carry.get(sku)! + got.get(sku)!);
        ship.set(sku, w);
        shipTotal += w;
      }
      if (outCap != null && shipTotal > outCap) {
        const r = outCap / shipTotal;
        for (const [sku, w] of ship) ship.set(sku, w * r);
        out.gaps.set(`${site}|${p}|outbound transport|`, { site, period: p, constraint: 'outbound transport', size: shipTotal - outCap, cause: `Carrier space held from the site carries about ${Math.round(outCap).toLocaleString('en-IN')} units against ${Math.round(shipTotal).toLocaleString('en-IN')} to ship.` });
        shipTotal = outCap;
      }
      let unmet = 0;
      for (const [sku, byP] of skus) {
        carry.set(sku, carry.get(sku)! + got.get(sku)! - ship.get(sku)!);
        unmet += (byP.get(p) ?? 0) - ship.get(sku)!;
      }
      if (unmet > 0.5) out.unmet.set(fk(site, p), unmet);
      out.flow.set(fk(site, p), { reqIn, gotIn: gotTotal, reqOut, shipped: shipTotal, dockCap, outCap, insideLead: !anyOpen && [...skus.keys()].some((sku) => [...st.sources.values()].some((s) => s.sku === sku && s.site === site)) });
    }
  }
  return out;
}

const r0 = (v: number) => Math.round(v);
/**
 * The supply plan for a consensus demand plan: unconstrained and constrained by site, lane family and period, the
 * gaps with their ranges and costed options, and the commitments asked of each supplier.
 */
export function supplyPlan(plan: Plan, st: SupplyPlanState, cap: CapacityInputs, opts: SupplyOpts): SupplyPlan {
  const a: Assumptions = { ...ASSUME, ...(opts.assume ?? {}) };
  const costs = opts.costs ?? (() => DEFAULT_COSTS);
  const periods = [...new Set(plan.lines.map((l) => l.period))].sort();
  const variant = (f: 'final' | 'finalLo' | 'finalHi') => {
    const m = new Map<string, Map<string, Map<string, number>>>();
    for (const l of plan.lines) {
      const s = m.get(l.site) ?? m.set(l.site, new Map()).get(l.site)!;
      const k = s.get(l.sku) ?? s.set(l.sku, new Map()).get(l.sku)!;
      k.set(l.period, (k.get(l.period) ?? 0) + l[f]);
    }
    return m;
  };
  const demand = variant('final');
  const mid = runPlan(demand, periods, plan.grain, st, plan.cycle, cap, opts, a);
  const lo = runPlan(variant('finalLo'), periods, plan.grain, st, plan.cycle, cap, opts, a);
  const hi = runPlan(variant('finalHi'), periods, plan.grain, st, plan.cycle, cap, opts, a);
  const sites = [...demand.keys()].sort();

  const lines: FlowLine[] = [];
  for (const site of sites)
    for (const p of periods) {
      const f = mid.flow.get(fk(site, p))!;
      const fl = lo.flow.get(fk(site, p))!;
      const fh = hi.flow.get(fk(site, p))!;
      lines.push({ site, family: 'inbound', period: p, required: r0(f.reqIn), requiredLo: r0(Math.min(fl.reqIn, f.reqIn)), requiredHi: r0(Math.max(fh.reqIn, f.reqIn)), capacity: f.dockCap == null ? null : r0(f.dockCap), constrained: r0(f.gotIn), insideLead: f.insideLead });
      lines.push({ site, family: 'outbound', period: p, required: r0(f.reqOut), requiredLo: r0(Math.min(fl.reqOut, f.reqOut)), requiredHi: r0(Math.max(fh.reqOut, f.reqOut)), capacity: f.outCap == null ? null : r0(f.outCap), constrained: r0(f.shipped), insideLead: f.insideLead });
    }

  // spare capacity in the middle run, for the options
  const srcSpare = (sk: string, p: string) => {
    const c = mid.srcCap.get(`${sk}|${p}`);
    return c == null ? 0 : Math.max(0, c - (mid.used.get(`${sk}|${p}`) ?? 0));
  };
  const siteSpare = (site: string, p: string, c: Constraint) => {
    const f = mid.flow.get(fk(site, p));
    if (!f) return 0;
    if (c === 'inbound docks') return f.dockCap == null ? Infinity : Math.max(0, f.dockCap - f.gotIn);
    return f.outCap == null ? Infinity : Math.max(0, f.outCap - f.shipped);
  };
  const pIdx = new Map(periods.map((p, i) => [p, i]));
  const weeksBetween = (p: string, q: string) => Math.max(1, Math.round((periodStart(q, plan.grain) - periodStart(p, plan.grain)) / (7 * D)));
  const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
  const optionsFor = (g: RunOut['gaps'] extends Map<string, infer V> ? V : never, glo: number, ghi: number): GapOption[] => {
    const size = g.size;
    const c = g.sku ? costs(g.sku) : DEFAULT_COSTS;
    // an option that covers the whole gap moves with the gap's range; one held to spare capacity covers no more than it
    const scale = (unit: number, covers: number) => ({ costInr: r0(unit * covers), costLo: r0(unit * Math.min(covers, glo)), costHi: r0(unit * (covers >= size - 0.5 ? Math.max(covers, ghi) : covers)) });
    const outs: GapOption[] = [];
    const i = pIdx.get(g.period)!;
    const holdUnit = (weeks: number) => (a.unitValueInr * a.holdingPctYear * weeks) / 100 / 52;
    if (g.constraint === 'supplier') {
      outs.push({ kind: 'spot', label: 'Expedite: faster freight or supplier overtime', covers: r0(size), ...scale(c.expediteCostPerUnitInr, size), assumption: `₹${c.expediteCostPerUnitInr} a unit over ordering as usual (stock cost assumptions)`, feasible: true });
      // another site's source of the same SKU with spare capacity in the period
      let best: { site: string; spare: number } | null = null;
      for (const s of st.sources.values()) {
        if (s.sku !== g.sku || s.site === g.site) continue;
        const sp = srcSpare(sourceKey(s), g.period);
        if (sp > (best?.spare ?? 0)) best = { site: s.site, spare: sp };
      }
      const cov = best ? Math.min(size, best.spare) : 0;
      outs.push({ kind: 'site', label: best ? `Supply from ${best.site} and move it across` : 'Another site: none has spare supply of this SKU', covers: r0(cov), ...scale(a.transferPerUnitInr, cov), assumption: `₹${a.transferPerUnitInr} to move a unit between sites`, feasible: cov > 0.5 });
      // build ahead: earlier periods outside the lead time with spare at this site's sources
      const srcs = [...st.sources.values()].filter((s) => s.sku === g.sku && s.site === g.site);
      let left = size,
        cost = 0,
        from = '';
      for (let j = i - 1; j >= 0 && left > 0.5; j--) {
        const q = periods[j];
        const sp = srcs.reduce((t, s) => t + srcSpare(sourceKey(s), q), 0);
        if (sp <= 0) continue;
        const take = Math.min(left, sp);
        cost += take * holdUnit(weeksBetween(q, g.period));
        left -= take;
        from = q;
      }
      const pb = size - left;
      outs.push({ kind: 'prebuild', label: pb > 0.5 ? `Build ahead from ${from} and hold it` : 'Build ahead: no earlier period has spare supply', covers: r0(pb), ...scale(pb ? cost / pb : 0, pb), assumption: `holding at ${a.holdingPctYear}% a year of ₹${a.unitValueInr.toLocaleString('en-IN')} a unit${cap.siteUnits.has(g.site) ? '' : '; storage at the site not on record, so not checked'}`, feasible: pb > 0.5 });
      // later: the next periods with spare
      let left2 = size,
        lost = 0,
        to = '';
      for (let j = i + 1; j < periods.length && j <= i + 2 && left2 > 0.5; j++) {
        const q = periods[j];
        const sp = srcs.reduce((t, s) => t + srcSpare(sourceKey(s), q), 0);
        if (sp <= 0) continue;
        const take = Math.min(left2, sp);
        lost += take * c.lostMarginPerUnitInr * a.lateLossShare * (j - i);
        left2 -= take;
        to = q;
      }
      const lt = size - left2;
      outs.push({ kind: 'later', label: lt > 0.5 ? `Deliver later, by ${to}` : 'A later date: no spare supply in the next two periods', covers: r0(lt), ...scale(lt ? lost / lt : 0, lt), assumption: `${Math.round(a.lateLossShare * 100)}% of the units lost a period late, at ₹${c.lostMarginPerUnitInr} margin a unit (stock cost assumptions)`, feasible: lt > 0.5 });
    } else {
      const trucks = (u: number) => Math.ceil(u / a.unitsPerTruck);
      const sCov = size;
      outs.push({ kind: 'spot', label: g.constraint === 'inbound docks' ? 'Extra receiving: overtime slots or a cross-dock' : 'Spot trucks', covers: r0(sCov), costInr: trucks(sCov) * a.spotTruckInr, costLo: trucks(Math.min(sCov, glo)) * a.spotTruckInr, costHi: trucks(Math.max(sCov, ghi)) * a.spotTruckInr, assumption: `${inr(a.spotTruckInr)} a truckload of ${a.unitsPerTruck} units`, feasible: true });
      let best: { site: string; spare: number } | null = null;
      for (const s of sites) {
        if (s === g.site) continue;
        const sp = siteSpare(s, g.period, g.constraint);
        // a site with nothing on record is not limited, but nothing says it has room either: not offered
        if (Number.isFinite(sp) && sp > (best?.spare ?? 0)) best = { site: s, spare: sp };
      }
      const cov = best ? Math.min(size, best.spare) : 0;
      outs.push({ kind: 'site', label: best ? `Route through ${best.site}` : 'Another site: none with capacity on record has room', covers: r0(cov), ...scale(a.transferPerUnitInr, cov), assumption: `₹${a.transferPerUnitInr} to move a unit between sites`, feasible: cov > 0.5 });
      let left = size,
        cost = 0,
        from = '';
      for (let j = i - 1; j >= 0 && left > 0.5; j--) {
        const q = periods[j];
        const sp = Math.min(siteSpare(g.site, q, g.constraint), 1e12);
        if (sp <= 0) continue;
        const take = Math.min(left, sp);
        cost += take * holdUnit(weeksBetween(q, g.period));
        left -= take;
        from = q;
      }
      const pb = size - left;
      outs.push({ kind: 'prebuild', label: pb > 0.5 ? `${g.constraint === 'inbound docks' ? 'Receive' : 'Ship'} ahead from ${from}` : 'Ahead: no earlier period has spare capacity', covers: r0(pb), ...scale(pb ? cost / pb : 0, pb), assumption: `holding at ${a.holdingPctYear}% a year of ₹${a.unitValueInr.toLocaleString('en-IN')} a unit`, feasible: pb > 0.5 });
      let left2 = size,
        lost = 0,
        to = '';
      for (let j = i + 1; j < periods.length && j <= i + 2 && left2 > 0.5; j++) {
        const q = periods[j];
        const sp = Math.min(siteSpare(g.site, q, g.constraint), 1e12);
        if (sp <= 0) continue;
        const take = Math.min(left2, sp);
        lost += take * DEFAULT_COSTS.lostMarginPerUnitInr * a.lateLossShare * (j - i);
        left2 -= take;
        to = q;
      }
      const lt = size - left2;
      outs.push({ kind: 'later', label: lt > 0.5 ? `Deliver later, by ${to}` : 'A later date: no spare capacity in the next two periods', covers: r0(lt), ...scale(lt ? lost / lt : 0, lt), assumption: `${Math.round(a.lateLossShare * 100)}% of the units lost a period late, at ₹${DEFAULT_COSTS.lostMarginPerUnitInr} margin a unit (stock cost defaults)`, feasible: lt > 0.5 });
    }
    return outs;
  };
  const gaps: Gap[] = [];
  for (const [id, g] of mid.gaps) {
    const gl = lo.gaps.get(id)?.size ?? 0;
    const gh = hi.gaps.get(id)?.size ?? g.size;
    const glo = Math.min(gl, g.size),
      ghi = Math.max(gh, g.size);
    const chosen = st.choices.get(`${plan.cycle}|${plan.grain}|${id}`);
    gaps.push({ id, site: g.site, period: g.period, constraint: g.constraint, ...(g.sku ? { sku: g.sku } : {}), ...(g.suppliers ? { suppliers: g.suppliers } : {}), size: r0(g.size), lo: r0(glo), hi: r0(ghi), cause: g.cause, options: optionsFor(g, glo, ghi), ...(chosen ? { chosen } : {}) });
  }
  // gaps the low end of demand does not have, but the high end does, are shown as possible ones
  for (const [id, g] of hi.gaps) {
    if (mid.gaps.has(id)) continue;
    const chosen = st.choices.get(`${plan.cycle}|${plan.grain}|${id}`);
    gaps.push({ id, site: g.site, period: g.period, constraint: g.constraint, ...(g.sku ? { sku: g.sku } : {}), ...(g.suppliers ? { suppliers: g.suppliers } : {}), size: 0, lo: 0, hi: r0(g.size), cause: `Only at the high end of the demand range. ${g.cause}`, options: optionsFor({ ...g }, 0, g.size), ...(chosen ? { chosen } : {}) });
  }
  gaps.sort((x, y) => x.period.localeCompare(y.period) || y.size - x.size || x.id.localeCompare(y.id));

  const commitments: Commit[] = [];
  for (const [k, u] of mid.used) {
    if (u < 0.5) continue;
    const p = k.slice(k.lastIndexOf('|') + 1);
    const sk = k.slice(0, k.lastIndexOf('|'));
    const s = st.sources.get(sk);
    if (!s) continue;
    const key = commitKey(plan.cycle, plan.grain, s.sku, s.site, s.supplier, p);
    const reply = st.commitments.get(key);
    const asked = r0(u);
    commitments.push({ key, sku: s.sku, site: s.site, supplier: s.supplier, period: p, asked, ...(reply ? { reply } : {}), askAgain: !!reply && reply.reply === 'confirmed' && Math.abs(reply.qty - asked) > Math.max(1, asked * 0.005) });
  }
  // a reply stays listed when the plan no longer asks anything of that supplier then (a proposal of zero, say)
  const listed = new Set(commitments.map((c) => c.key));
  const prefix = `${plan.cycle}|${plan.grain}|`;
  for (const [key, reply] of st.commitments) {
    if (!key.startsWith(prefix) || listed.has(key)) continue;
    const [, , sku, site, supplier, period] = key.split('|');
    if (!st.sources.has(sourceKey({ sku, site, supplier })) || !periods.includes(period)) continue;
    commitments.push({ key, sku, site, supplier, period, asked: 0, reply, askAgain: reply.reply === 'confirmed' && reply.qty > 0 });
  }
  commitments.sort((x, y) => x.supplier.localeCompare(y.supplier) || x.period.localeCompare(y.period) || x.sku.localeCompare(y.sku) || x.site.localeCompare(y.site));

  const unmet: Unmet[] = [];
  for (const site of sites)
    for (const p of periods) {
      const m = mid.unmet.get(fk(site, p)) ?? 0;
      const h = hi.unmet.get(fk(site, p)) ?? 0;
      const l = lo.unmet.get(fk(site, p)) ?? 0;
      if (m > 0.5 || h > 0.5) unmet.push({ site, period: p, units: r0(m), lo: r0(Math.min(l, m)), hi: r0(Math.max(h, m)) });
    }
  const noSource: { sku: string; site: string }[] = [];
  for (const [site, skus] of demand) for (const sku of skus.keys()) if (![...st.sources.values()].some((s) => s.sku === sku && s.site === site)) noSource.push({ sku, site });
  const dockBy = new Map(cap.docks.map((d) => [d.site, d]));
  const limits = sites.map((site) => {
    const dk = dockBy.get(site);
    const al = cap.allocations.filter((x) => x.laneKey.split('|')[1] === site);
    return {
      site,
      docks: dk ? `${dk.docks} docks, ${dk.slotMin}-minute slots ${dk.openFrom}:00 to ${dk.openTo}:00: about ${r0(dockPerWeek(dk, a)).toLocaleString('en-IN')} units a week (estimate)` : 'No dock setup: receiving not limited',
      transport: al.length ? `${al.length} carrier allocation${al.length === 1 ? '' : 's'} on lanes from the site` : 'No carrier allocation from the site: shipping not limited',
      storage: cap.siteUnits.has(site) ? `Holds ${cap.siteUnits.get(site)!.toLocaleString('en-IN')} units` : 'Storage capacity not on record',
    };
  });
  return { cycle: plan.cycle, grain: plan.grain, demandStatus: plan.status, simulated: plan.simulated || st.simulated, periods, sites, lines, gaps, commitments, unmet, noSource, limits, assume: a };
}

/** Units a gap still leaves open after the option chosen for it. */
// ---------- the supplier portal (#760) ----------
/** What a supplier is shown on its link: the quantities asked of it, by SKU, site and period, and nothing else (no
 *  customer, no demand, no cost or margin). The server builds the stored view from these fields only. */
export interface PortalAsk {
  sku: string;
  site: string;
  period: string;
  asked: number;
}
export const PORTAL_MAX_ASKS = 300;
export function portalAsks(commits: readonly Commit[], supplier: string): PortalAsk[] {
  return commits
    .filter((c) => c.supplier === supplier && num(c.asked))
    .map((c) => ({ sku: c.sku, site: c.site, period: c.period, asked: c.asked }))
    .sort((a, b) => a.period.localeCompare(b.period) || a.sku.localeCompare(b.sku) || a.site.localeCompare(b.site))
    .slice(0, PORTAL_MAX_ASKS);
}
export interface SupplyCommitLinkRow {
  supplier: string;
  cycle: string;
  grain: Grain;
  createdAt: number;
  expiresAt: number;
  revokedAt?: number;
  answers: number;
  lastAnswerAt?: number;
}
export const commitLinkState = (r: SupplyCommitLinkRow, now: number) => (r.revokedAt ? 'revoked' : now > r.expiresAt ? 'expired' : r.answers ? 'answered' : 'open');
export { commitLinkUrl } from './supplylink';

export const openAfterChoice = (g: { size: number; chosen?: { covers: number } }) => Math.max(0, g.size - (g.chosen?.covers ?? 0));

/** The queues the gaps table filters by (#2119): the same size and chosen-option facts each gap row states. */
export type SupplyGapQueue = 'attention' | 'unchosen' | 'chosen' | 'high' | 'all';
export function filterSupplyGaps<T extends { size: number; chosen?: { covers: number } }>(gaps: readonly T[], queue: SupplyGapQueue): T[] {
  if (queue === 'all') return [...gaps];
  if (queue === 'attention') return gaps.filter((g) => g.size > 0 && openAfterChoice(g) > 0);
  if (queue === 'unchosen') return gaps.filter((g) => g.size > 0 && !g.chosen);
  if (queue === 'chosen') return gaps.filter((g) => g.size > 0 && !!g.chosen);
  return gaps.filter((g) => g.size === 0);
}

// ---------- practice sources (sandbox only) ----------
const PRACTICE_SUPPLIERS: Record<string, { supplier: string; lead: number; spread: number }> = {
  KES: { supplier: 'Practice appliance maker', lead: 21, spread: 7 },
  NWA: { supplier: 'Practice garment mill', lead: 28, spread: 10 },
  AUR: { supplier: 'Practice pharma plant', lead: 14, spread: 4 },
  VEL: { supplier: 'Practice parts foundry', lead: 10, spread: 3 },
};
/** The practice SKU and site whose supplier cannot keep up with the seasonal peak. */
export const PRACTICE_TIGHT = { sku: 'KES-AC-15', site: 'BHW' };
/**
 * Practice supply sources for a demand plan: one supplier per SKU and site with room above the plan's busiest week,
 * except the tight one, held to 80% of its busiest week so the peak shows a gap, and a second site with room to
 * spare for it. Refused when the workspace cannot simulate.
 */
export function practiceSources(o: { canSimulate: boolean; plan: Plan | null }): { ok: true; sources: SupplySource[] } | { ok: false; reason: string } {
  if (!o.canSimulate) return { ok: false, reason: 'Practice supply sources are for the sandbox only.' };
  if (!o.plan?.lines.length) return { ok: false, reason: 'Make a demand plan first: Demand planning → Add practice sales history.' };
  // the plan's figure a week per SKU and site, customers added together
  const sum = new Map<string, Map<string, number>>();
  for (const l of o.plan.lines) {
    const k = `${l.sku}|${l.site}`;
    const m = sum.get(k) ?? sum.set(k, new Map()).get(k)!;
    m.set(l.period, (m.get(l.period) ?? 0) + (l.final * 7) / periodDays(l.period, o.plan.grain));
  }
  const sources: SupplySource[] = [];
  for (const [k, m] of [...sum.entries()].sort((x, y) => x[0].localeCompare(y[0]))) {
    const [sku, site] = k.split('|');
    const top = Math.max(1, ...m.values());
    const sup = PRACTICE_SUPPLIERS[sku.slice(0, 3)] ?? { supplier: 'Practice supplier', lead: 14, spread: 5 };
    const tight = sku === PRACTICE_TIGHT.sku && site === PRACTICE_TIGHT.site;
    const roomy = sku === PRACTICE_TIGHT.sku && !tight;
    const perWeek = Math.round(top * (tight ? 0.8 : roomy ? 2.2 : 1.3));
    sources.push({ sku, site, supplier: sup.supplier, country: 'IN', leadTimeD: sup.lead, leadSpreadD: sup.spread, moq: Math.round(top * 0.25), perWeek });
  }
  return { ok: true, sources };
}
