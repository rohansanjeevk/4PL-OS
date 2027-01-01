// Inventory optimisation across sites (#714, IBP part 3, umbrella #711): multi-echelon target
// stock by SKU and site.
//
//   inputs     per SKU and site: mean daily demand and its standard deviation (from the demand
//              plan's range and the sales history's variability, part 1), lead time mean and
//              spread (supply sources, part 2, plus transit spread measured on delivered legs),
//              stock on hand and on order (inventory positions). Every input is shown with its
//              source; where a figure is assumed, it says so. Inputs can also be recorded
//              (STOCK_POLICY_INPUT_SET) where the plan does not cover a SKU yet
//   classes    ABC by share of annual demand (A: first 80%, B: next 15%, C: the rest) and XYZ by
//              demand variability (coefficient of variation under 0.5 X, under 1 Y, else Z). The
//              service level is chosen per class (admin-set, STOCK_SERVICE_LEVELS_SET)
//   safety     for a cycle service level with demand and lead time both variable:
//              SS = z · √(L·σd² + d²·σL²), z the normal quantile of the service level.
//              Reorder point = d·L + SS. Order-up-to (the target stock) covers lead time plus
//              the review period: d·(L+R) + z·√((L+R)·σd² + d²·σL²)
//   multi-tier central against regional at the same service level: regional sites each carry
//              safety stock for the full supplier lead time, or a central site pools the demand
//              (variances add, so pooled σ is the square root of the sum — risk pooling) and
//              regional sites carry only the transfer lead time's safety stock. Total stock of
//              each choice is compared; neither is applied by itself
//   policies   a target is a proposal (STOCK_POLICY_PROPOSED). A person adopts or rejects it
//              (STOCK_POLICY_DECIDED, admin). The adopted target per SKU and site feeds the
//              supply plan (part 2) through its `targetStock(site, sku, period)` contract, so
//              adopting a policy changes what the supply plan must bring in
import type { KernelEvent } from './types';
import type { FamilyId } from './eventfamily';
import type { ProcessCard } from './processhub';
import { periodDays, type Grain, type PlanLine, type SeriesHistory } from './demand';
import type { SupplySource } from './supplyplan';
import type { Position } from './inventory';

export const REVIEW_D = 7; // weekly review, the S&OE cadence (#719)
export const CLASSES = ['AX', 'AY', 'AZ', 'BX', 'BY', 'BZ', 'CX', 'CY', 'CZ'] as const;
export type StockClass = (typeof CLASSES)[number];
export type ServiceLevels = Record<StockClass, number>;
export const DEFAULT_SERVICE_LEVELS: ServiceLevels = {
  AX: 98, AY: 97, AZ: 95, BX: 96, BY: 95, BZ: 92, CX: 92, CY: 90, CZ: 85,
};

export interface PolicyInput {
  sku: string;
  site: string;
  /** mean demand, units a day */
  dailyMean: number;
  /** standard deviation of daily demand, units */
  dailySd: number;
  /** supplier lead time, days: mean and standard deviation */
  leadMeanD: number;
  leadSdD: number;
  /** transit spread on delivered legs into the site, days (standard deviation); 0 where unmeasured */
  transitSdD: number;
  onHand: number;
  onOrder: number;
  /** where the demand figures came from, in words */
  demandSource: string;
  /** where the lead time came from, in words */
  leadSource: string;
  simulated?: boolean;
}
export interface Policy {
  id: string;
  sku: string;
  site: string;
  stockClass: StockClass;
  servicePct: number;
  safetyStock: number;
  reorderPoint: number;
  orderUpTo: number;
  /** the target stock the supply plan reads: the order-up-to level */
  targetStock: number;
  input: PolicyInput;
  note?: string;
  simulated?: boolean;
}

export type StockPolicyEvent =
  | { type: 'STOCK_POLICY_INPUT_SET'; inputs: PolicyInput[]; simulated?: boolean }
  | { type: 'STOCK_SERVICE_LEVELS_SET'; levels: ServiceLevels }
  | { type: 'STOCK_POLICY_PROPOSED'; policy: Policy }
  | { type: 'STOCK_POLICY_DECIDED'; policyId: string; decision: 'adopted' | 'rejected'; note: string };

export const STOCK_POLICY_EVENT_FAMILY: Record<StockPolicyEvent['type'], FamilyId> = {
  STOCK_POLICY_INPUT_SET: 'warehouse',
  STOCK_SERVICE_LEVELS_SET: 'terms',
  STOCK_POLICY_PROPOSED: 'warehouse',
  STOCK_POLICY_DECIDED: 'warehouse',
};

// ---------- checks ----------
const text = (s: unknown, max: number) => typeof s === 'string' && s.trim().length > 0 && s.trim().length <= max;
const num = (v: unknown, max = 1e9) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max;
export function inputErrors(i: Partial<PolicyInput>): string[] {
  const e: string[] = [];
  if (!text(i.sku, 60)) e.push('Name the SKU.');
  if (!text(i.site, 60)) e.push('Name the site.');
  if (!num(i.dailyMean) || !num(i.dailySd)) e.push('Daily demand and its spread are zero or more.');
  if (!num(i.leadMeanD, 365) || !num(i.leadSdD, 180) || !num(i.transitSdD, 180)) e.push('Lead time and spreads are days, within reason.');
  if (!num(i.onHand) || !num(i.onOrder)) e.push('On hand and on order are zero or more.');
  return e;
}
export function serviceLevelErrors(levels: Partial<ServiceLevels>): string[] {
  const e: string[] = [];
  for (const c of CLASSES) {
    const v = levels[c];
    if (!(typeof v === 'number' && v > 50 && v < 100)) e.push(`The ${c} service level is above 50 and under 100%.`);
  }
  return e;
}
export function policyErrors(p: Partial<Policy>): string[] {
  const e: string[] = [];
  if (!text(p.id, 80)) e.push('The policy needs an id.');
  if (!text(p.sku, 60) || !text(p.site, 60)) e.push('Name the SKU and site.');
  if (!p.stockClass || !CLASSES.includes(p.stockClass)) e.push('Name the ABC/XYZ class.');
  if (!(typeof p.servicePct === 'number' && p.servicePct > 50 && p.servicePct < 100)) e.push('The service level is above 50 and under 100%.');
  if (!num(p.safetyStock) || !num(p.reorderPoint) || !num(p.orderUpTo) || !num(p.targetStock)) e.push('Stock levels are zero or more.');
  if (!p.input || inputErrors(p.input).length) e.push('The policy carries the inputs it was computed from.');
  return e;
}

// ---------- projection ----------
export interface StockPolicyState {
  /** recorded inputs by `sku|site`; they stand in where the plan does not cover the cell */
  recordedInputs: Map<string, PolicyInput>;
  levels: ServiceLevels;
  levelsSetByAdmin: boolean;
  proposals: Map<string, Policy & { by: string; at: number }>;
  decisions: Map<string, { decision: 'adopted' | 'rejected'; note: string; by: string; at: number }>;
  simulated: boolean;
}
type Ev<T extends StockPolicyEvent['type']> = Extract<KernelEvent, { type: T }>;
export const inputKey = (sku: string, site: string) => `${sku}|${site}`;
export function projectStockPolicy(events: readonly KernelEvent[]): StockPolicyState {
  const st: StockPolicyState = {
    recordedInputs: new Map(), levels: { ...DEFAULT_SERVICE_LEVELS }, levelsSetByAdmin: false,
    proposals: new Map(), decisions: new Map(), simulated: false,
  };
  for (const e of events) {
    if (e.type === 'STOCK_POLICY_INPUT_SET') {
      const x = e as Ev<'STOCK_POLICY_INPUT_SET'>;
      if (!Array.isArray(x.inputs) || x.inputs.length > 500) continue;
      for (const i of x.inputs) {
        if (inputErrors(i).length) continue;
        st.recordedInputs.set(inputKey(i.sku.trim(), i.site.trim()), { ...i, sku: i.sku.trim(), site: i.site.trim() });
        if (i.simulated || x.simulated) st.simulated = true;
      }
    } else if (e.type === 'STOCK_SERVICE_LEVELS_SET') {
      const x = e as Ev<'STOCK_SERVICE_LEVELS_SET'>;
      if (serviceLevelErrors(x.levels ?? {}).length) continue;
      st.levels = { ...x.levels };
      st.levelsSetByAdmin = true;
    } else if (e.type === 'STOCK_POLICY_PROPOSED') {
      const x = e as Ev<'STOCK_POLICY_PROPOSED'>;
      if (!x.policy || policyErrors(x.policy).length) continue;
      st.proposals.set(x.policy.id, { ...x.policy, by: e.actor, at: e.occurredAt });
      if (x.policy.simulated) st.simulated = true;
    } else if (e.type === 'STOCK_POLICY_DECIDED') {
      const x = e as Ev<'STOCK_POLICY_DECIDED'>;
      if (!x.policyId || !['adopted', 'rejected'].includes(x.decision) || !text(x.note, 400)) continue;
      st.decisions.set(x.policyId, { decision: x.decision, note: x.note, by: e.actor, at: e.occurredAt });
    }
  }
  return st;
}

/** The adopted policy per SKU and site: the latest adopted proposal; a later rejection of the
 *  same proposal withdraws it. */
export function adoptedPolicies(state: StockPolicyState): Map<string, Policy & { by: string; at: number }> {
  const out = new Map<string, Policy & { by: string; at: number }>();
  const sorted = [...state.proposals.values()].sort((a, b) => a.at - b.at);
  for (const p of sorted) {
    if (state.decisions.get(p.id)?.decision === 'adopted') out.set(inputKey(p.sku, p.site), p);
  }
  return out;
}
/** The supply plan's contract (#713): adopted target stock for a site and SKU, any period. */
export function adoptedTargetStock(state: StockPolicyState): (site: string, sku: string, period: string) => number {
  const adopted = adoptedPolicies(state);
  return (site, sku) => adopted.get(inputKey(sku, site))?.targetStock ?? 0;
}

// ---------- the formulas ----------
/** The standard normal quantile (inverse CDF), Acklam's approximation. z(0.95) ≈ 1.645. */
export function zForService(servicePct: number): number {
  const p = servicePct / 100;
  if (!(p > 0 && p < 1)) return 0;
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.383577518672690e2, -3.066479806614716e1, 2.506628277459239e0];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838e0, -2.549732539343734e0, 4.374664141464968e0, 2.938163982698783e0];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996e0, 3.754408661907416e0];
  const plow = 0.02425;
  const phigh = 1 - plow;
  let q: number, r: number;
  if (p < plow) {
    q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > phigh) {
    q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  q = p - 0.5;
  r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}
/** Lead-time spread with transit: variances add. */
export const leadSdTotal = (i: Pick<PolicyInput, 'leadSdD' | 'transitSdD'>) => Math.hypot(i.leadSdD, i.transitSdD);
/** Safety stock for demand and lead time both variable, over `coverD` days of exposure. */
export function safetyStock(dailyMean: number, dailySd: number, leadMeanD: number, leadSdD: number, servicePct: number, coverD = leadMeanD): number {
  const z = zForService(servicePct);
  return z * Math.sqrt(Math.max(0, coverD * dailySd * dailySd + dailyMean * dailyMean * leadSdD * leadSdD));
}
export const reorderPoint = (i: PolicyInput, servicePct: number) =>
  i.dailyMean * i.leadMeanD + safetyStock(i.dailyMean, i.dailySd, i.leadMeanD, leadSdTotal(i), servicePct);
export const orderUpTo = (i: PolicyInput, servicePct: number, reviewD = REVIEW_D) =>
  i.dailyMean * (i.leadMeanD + reviewD) +
  safetyStock(i.dailyMean, i.dailySd, i.leadMeanD, leadSdTotal(i), servicePct, i.leadMeanD + reviewD);

// ---------- ABC/XYZ ----------
export const xyzOf = (dailyMean: number, dailySd: number): 'X' | 'Y' | 'Z' => {
  if (dailyMean <= 0) return 'Z';
  const cv = dailySd / dailyMean;
  return cv < 0.5 ? 'X' : cv < 1 ? 'Y' : 'Z';
};
/** ABC per SKU across sites: A is the SKUs making the first 80% of annual demand, B the next
 *  15%, C the rest. A SKU crossing a boundary belongs to the higher class. */
export function abcOf(inputs: PolicyInput[]): Map<string, 'A' | 'B' | 'C'> {
  const annual = new Map<string, number>();
  for (const i of inputs) annual.set(i.sku, (annual.get(i.sku) ?? 0) + i.dailyMean * 365);
  const total = [...annual.values()].reduce((n, v) => n + v, 0);
  const out = new Map<string, 'A' | 'B' | 'C'>();
  let cum = 0;
  for (const [sku, v] of [...annual.entries()].sort((a, b) => b[1] - a[1])) {
    const before = total > 0 ? cum / total : 1;
    out.set(sku, before < 0.8 ? 'A' : before < 0.95 ? 'B' : 'C');
    cum += v;
  }
  return out;
}

// ---------- targets ----------
export interface Target {
  input: PolicyInput;
  stockClass: StockClass;
  servicePct: number;
  safetyStock: number;
  reorderPoint: number;
  orderUpTo: number;
  targetStock: number;
  /** on hand plus on order, in days of mean demand; null with no demand */
  coverD: number | null;
  /** target cover in days, for the comparison */
  targetCoverD: number | null;
  /** position against target: positive is excess, negative shortfall */
  excess: number;
  flag: 'excess' | 'shortfall' | 'in range';
}
export function targets(inputs: PolicyInput[], levels: ServiceLevels, reviewD = REVIEW_D): Target[] {
  const abc = abcOf(inputs);
  return inputs
    .map((input) => {
      const stockClass = `${abc.get(input.sku) ?? 'C'}${xyzOf(input.dailyMean, input.dailySd)}` as StockClass;
      const servicePct = levels[stockClass];
      const ss = safetyStock(input.dailyMean, input.dailySd, input.leadMeanD, leadSdTotal(input), servicePct);
      const rop = reorderPoint(input, servicePct);
      const out = orderUpTo(input, servicePct, reviewD);
      const position = input.onHand + input.onOrder;
      const excess = position - out;
      return {
        input, stockClass, servicePct,
        safetyStock: ss, reorderPoint: rop, orderUpTo: out, targetStock: out,
        coverD: input.dailyMean > 0 ? position / input.dailyMean : null,
        targetCoverD: input.dailyMean > 0 ? out / input.dailyMean : null,
        excess,
        flag: (excess > Math.max(1, out * 0.25) ? 'excess' : excess < -Math.max(1, out * 0.1) ? 'shortfall' : 'in range') as Target['flag'],
      };
    })
    .sort((a, b) => a.input.sku.localeCompare(b.input.sku) || a.input.site.localeCompare(b.input.site));
}
/** The queues the Inventory policy target list can be filtered to (#1916): needs attention is a
 *  shortfall or an excess, in the same flag meanings each row already states; the rest are one
 *  flag each. Filtering changes only what is shown. */
export type TargetQueue = 'attention' | 'shortfall' | 'excess' | 'in range' | 'all';
export function filterTargets<T extends Pick<Target, 'flag'>>(rows: readonly T[], queue: TargetQueue): T[] {
  if (queue === 'all') return [...rows];
  if (queue === 'attention') return rows.filter((x) => x.flag !== 'in range');
  return rows.filter((x) => x.flag === queue);
}
export const policyFromTarget = (t: Target, id: string, note?: string): Policy => ({
  id, sku: t.input.sku, site: t.input.site, stockClass: t.stockClass, servicePct: t.servicePct,
  safetyStock: Math.round(t.safetyStock), reorderPoint: Math.round(t.reorderPoint),
  orderUpTo: Math.round(t.orderUpTo), targetStock: Math.round(t.targetStock),
  input: t.input, ...(note ? { note } : {}), ...(t.input.simulated ? { simulated: true } : {}),
});

// ---------- multi-tier comparison ----------
export interface TierOption {
  /** total target stock across every site, units */
  totalTarget: number;
  totalSafety: number;
  /** per site target, for the table */
  bySite: { site: string; target: number; safety: number }[];
}
export interface TierCompare {
  sku: string;
  centralSite: string;
  servicePct: number;
  /** every site holds for the full supplier lead time */
  regional: TierOption;
  /** central pools demand; regional sites hold only for the transfer lead time */
  central: TierOption;
  /** central total against regional, % (negative is less stock centralised) */
  savingPct: number | null;
}
/** Two tiers at the same service level for one SKU. Pooling assumes site demands are
 *  independent: pooled σ = √(Σσ²). The central site replenishes from the supplier; regional
 *  sites replenish from the centre in `transferD` days (spread `transferSdD`). */
export function twoTierCompare(
  inputs: PolicyInput[], sku: string, centralSite: string, levels: ServiceLevels,
  transferD = 3, transferSdD = 1, reviewD = REVIEW_D,
): TierCompare | null {
  const rows = inputs.filter((i) => i.sku === sku);
  if (rows.length < 2 || !rows.some((i) => i.site === centralSite)) return null;
  const abc = abcOf(inputs);
  const pooledMean = rows.reduce((n, i) => n + i.dailyMean, 0);
  const pooledSd = Math.hypot(...rows.map((i) => i.dailySd));
  const stockClass = `${abc.get(sku) ?? 'C'}${xyzOf(pooledMean, pooledSd)}` as StockClass;
  const servicePct = levels[stockClass];
  const regionalBy = rows.map((i) => ({
    site: i.site,
    target: orderUpTo(i, servicePct, reviewD),
    safety: safetyStock(i.dailyMean, i.dailySd, i.leadMeanD, leadSdTotal(i), servicePct),
  }));
  const centre = rows.find((i) => i.site === centralSite)!;
  const centralInput: PolicyInput = { ...centre, dailyMean: pooledMean, dailySd: pooledSd };
  // Echelon stock: the centre's order-up-to level covers every site, and the regional targets
  // are an allocation of it, not stock on top of it. The centre physically holds the rest.
  const echelonTarget = orderUpTo(centralInput, servicePct, reviewD);
  const echelonSafety = safetyStock(pooledMean, pooledSd, centre.leadMeanD, leadSdTotal(centre), servicePct);
  const regionalRows = rows.filter((i) => i.site !== centralSite).map((i) => {
    const regional: PolicyInput = { ...i, leadMeanD: transferD, leadSdD: transferSdD, transitSdD: 0 };
    return {
      site: i.site,
      target: orderUpTo(regional, servicePct, reviewD),
      safety: safetyStock(i.dailyMean, i.dailySd, transferD, transferSdD, servicePct),
    };
  });
  const centralBy = rows.map((i) => {
    if (i.site === centralSite) {
      return {
        site: i.site,
        target: Math.max(0, echelonTarget - regionalRows.reduce((n, x) => n + x.target, 0)),
        safety: Math.max(0, echelonSafety - regionalRows.reduce((n, x) => n + x.safety, 0)),
      };
    }
    return regionalRows.find((x) => x.site === i.site)!;
  });
  const sum = (xs: { site: string; target: number; safety: number }[]): TierOption => ({
    totalTarget: xs.reduce((n, x) => n + x.target, 0),
    totalSafety: xs.reduce((n, x) => n + x.safety, 0),
    bySite: xs,
  });
  const regional = sum(regionalBy);
  const central = sum(centralBy);
  return {
    sku, centralSite, servicePct, regional, central,
    savingPct: regional.totalTarget > 0 ? ((central.totalTarget - regional.totalTarget) / regional.totalTarget) * 100 : null,
  };
}

// ---------- inputs from the plan, sources and positions ----------
const mean = (xs: number[]) => (xs.length ? xs.reduce((n, x) => n + x, 0) / xs.length : 0);
const sd = (xs: number[]) => {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((n, x) => n + (x - m) * (x - m), 0) / (xs.length - 1));
};
/** Inputs for every SKU and site the demand plan covers. Demand mean from the plan's final
 *  figures; demand spread from the sales history where it exists (period σ to daily σ by
 *  √days), else from the plan's 80% range. Lead time from the quickest supply source for the
 *  cell; where none is recorded, a stated assumption (14 ± 4 days) that the screen names.
 *  `transitSdBySite` is measured on delivered legs by the caller. Recorded inputs stand in
 *  for cells the plan does not cover. */
export function policyInputs(o: {
  lines: PlanLine[];
  grain: Grain;
  history?: SeriesHistory[];
  sources: SupplySource[];
  positions: Position[];
  transitSdBySite?: Map<string, number>;
  recorded?: Map<string, PolicyInput>;
}): PolicyInput[] {
  const cells = new Map<string, { sku: string; site: string; finals: number[]; widths: number[]; days: number[] }>();
  for (const l of o.lines) {
    const k = inputKey(l.sku, l.site);
    const c = cells.get(k) ?? { sku: l.sku, site: l.site, finals: [], widths: [], days: [] };
    c.finals.push(l.final);
    c.widths.push(Math.max(0, l.finalHi - l.finalLo));
    c.days.push(periodDays(l.period, o.grain));
    cells.set(k, c);
  }
  const histByCell = new Map<string, number[]>();
  for (const s of o.history ?? []) {
    const k = inputKey(s.sku, s.site);
    const ys = histByCell.get(k) ?? [];
    // customers together, period by period
    s.y.forEach((y, idx) => { ys[idx] = (ys[idx] ?? 0) + y; });
    histByCell.set(k, ys);
  }
  const posByCell = new Map(o.positions.map((p) => [inputKey(p.sku, p.site), p]));
  const out: PolicyInput[] = [];
  for (const c of cells.values()) {
    const days = mean(c.days) || 30;
    const dailyMean = mean(c.finals) / days;
    const hist = histByCell.get(inputKey(c.sku, c.site));
    let dailySd: number;
    let demandSource: string;
    if (hist && hist.length >= 3) {
      dailySd = sd(hist) / Math.sqrt(days);
      demandSource = `demand plan mean; spread from ${hist.length} periods of sales history`;
    } else {
      // the plan's 80% range: width = 2 · z(0.90) · σ(period)
      dailySd = mean(c.widths) / (2 * 1.2816) / Math.sqrt(days);
      demandSource = 'demand plan mean and its 80% range (no sales history for the spread)';
    }
    const src = o.sources
      .filter((s) => s.sku === c.sku && s.site === c.site)
      .sort((a, b) => a.leadTimeD - b.leadTimeD)[0];
    const pos = posByCell.get(inputKey(c.sku, c.site));
    out.push({
      sku: c.sku, site: c.site, dailyMean, dailySd,
      leadMeanD: src ? src.leadTimeD : 14,
      leadSdD: src ? src.leadSpreadD : 4,
      transitSdD: o.transitSdBySite?.get(c.site) ?? 0,
      onHand: pos ? Math.max(0, pos.onHand) : 0,
      onOrder: pos ? pos.onOrder + pos.inboundQty : 0,
      demandSource,
      leadSource: src ? `${src.supplier} lead time and spread (supply sources)` : 'assumed 14 ± 4 days: no supply source recorded for this SKU and site',
    });
  }
  const covered = new Set(out.map((i) => inputKey(i.sku, i.site)));
  for (const [k, i] of o.recorded ?? []) if (!covered.has(k)) out.push(i);
  return out.sort((a, b) => a.sku.localeCompare(b.sku) || a.site.localeCompare(b.site));
}

// ---------- the practice set (sandbox done-when) ----------
/** Simulated inputs: two SKUs across a central site and two regional sites, so targets, the
 *  ABC/XYZ classes and the two-tier comparison all show. Marked simulated. */
export function practiceInputs(): PolicyInput[] {
  const mk = (sku: string, site: string, dailyMean: number, dailySd: number, onHand: number, onOrder: number): PolicyInput => ({
    sku, site, dailyMean, dailySd, leadMeanD: 21, leadSdD: 5, transitSdD: 1.5,
    onHand, onOrder,
    demandSource: 'practice demand (simulated)', leadSource: 'practice supplier 21 ± 5 days (simulated)',
    simulated: true,
  });
  return [
    mk('KES-TV55', 'DEL', 40, 22, 900, 300),
    mk('KES-TV55', 'BOM', 30, 24, 250, 0),
    mk('KES-TV55', 'BLR', 25, 26, 1400, 200),
    mk('AUR-INS10', 'DEL', 8, 3, 220, 80),
    mk('AUR-INS10', 'BOM', 6, 4, 60, 0),
    mk('AUR-INS10', 'BLR', 5, 2, 180, 40),
  ];
}

/** Processes hub card (#728), contributed by this module. Health is filled in by the caller. */
export function stockPolicyCard(health: string, attention: boolean): ProcessCard {
  return {
    id: 'inventory-optimisation',
    issue: 714,
    title: 'Inventory optimisation (IBP 3)',
    framework: 'Multi-echelon inventory optimisation: safety stock from demand and lead-time variability at a service level chosen per ABC/XYZ class, and central-versus-regional pooling compared at the same service level, instead of one cover rule for everything.',
    what: 'Target stock, safety stock, reorder point and order-up-to level for every SKU and site with their inputs shown; excess and shortfall against target; a two-tier option comparing total stock centralised against regional; policies proposed by the maths and adopted by a person, feeding the supply plan.',
    stages: ['Read demand, lead time and positions', 'Classify ABC/XYZ', 'Set service levels', 'Compute targets', 'Compare central against regional', 'Adopt policies into the supply plan'],
    route: 'analytics',
    click: ['Inventory policy'],
    academyTrack: 'analytics-planning',
    health,
    attention,
  };
}
