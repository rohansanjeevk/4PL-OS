// The plan in money (#716, IBP part 5): the consensus demand plan (#712), the supply plan and the gap options chosen
// (#713) and the adopted target stock (#714) turned into money by period, client and lane family, set against the
// freight budget (#496). Internal only: revenue, cost and margin never appear in anything a client sees (rule 11).
//
//   rates        per client, from its delivered shipments in the window the screen passes (cost-to-serve rows,
//                kernel/costserve.ts): revenue per shipment (the client rates in force, kernel/billing.ts), freight per
//                shipment (the contract cost of its legs, from rate cards and tenders) and the estimated activity cost
//                per shipment (TDABC times and rates, `tdabcRows`), with units per shipment from the shipments' pieces.
//                Measured history used as a rate for the future is an estimate, and says so. A client with no priced
//                delivered shipment is not priced: its units are shown, its money is not, and nothing is made up
//   lane family  outbound from a site (the demand plan's units) and inbound to a site (the supply plan's required
//                inbound at the site, shared between clients by their share of the site's outbound in the period).
//                Both are priced at the client's average per shipment
//   volume       outbound units are the consensus figure less the demand the supply plan cannot meet after the chosen
//                options (shared between clients the same way); the range is the plan's range moved the same way
//   options      the estimated cost of each gap option chosen in the supply plan, with the option's own range, on the
//                client whose SKU it is (or unassigned for a site-wide gap)
//   target stock the adopted target stock of each SKU at each site (#714) × the unit value × the holding rate a year,
//                for the period's share of the year, from the lane cost assumptions (#182); not valued where no unit
//                value is entered. The stock's value (working capital) is shown beside, never added to a cost
//   margin       revenue − freight − activity − chosen options − target stock holding: every one an estimate, so they
//                may be added; the measured freight actual (#496) is shown beside the plan, never added to it
//   budget       the freight in the plan by month against the freight budget (#496: the book's line for the month or
//                failing that its client lines), with the plan's range; the variance splits into volume, mix (across
//                clients) and rate with the same arithmetic as the freight budget (`variance` in budget.ts), so
//                volume + mix + rate is exactly plan − budget. Budget shipments are needed for the split. Revenue and
//                margin have no budget in the OS; that is said, not filled in
//   scenario     an optional volume change (a what-if, or later a scenario saved by the monthly cycle, #715) scales
//                every unit before pricing; it is labelled with its source
// Definitions are in metrics.ts (`planRevenue`, `planCost`, `planMargin`, `planBudgetVariance`). Pure: no React,
// no storage.
import type { Plan } from './demand';
import { periodOf, type Grain } from './demand';
import type { SupplyPlan } from './supplyplan';
import type { ServeRow, TdabcRow } from './costserve';
import { variance, type BudgetLine, type Variance } from './budget';
import { SAMPLE_SKUS, CLIENT } from './ref';

export type LaneFamily = 'outbound' | 'inbound';
export interface Range3 {
  mid: number;
  lo: number;
  hi: number;
}
const R0: Range3 = { mid: 0, lo: 0, hi: 0 };
const add = (a: Range3, b: Range3): Range3 => ({ mid: a.mid + b.mid, lo: a.lo + b.lo, hi: a.hi + b.hi });
const scale = (a: Range3, f: number): Range3 => {
  const x = a.lo * f;
  const y = a.hi * f;
  return { mid: a.mid * f, lo: Math.min(x, y), hi: Math.max(x, y) };
};
const sub = (a: Range3, b: Range3): Range3 => ({ mid: a.mid - b.mid, lo: a.lo - b.hi, hi: a.hi - b.lo });

// ---------- rates ----------
export interface ClientRates {
  clientId: string;
  /** priced delivered shipments the rates come from */
  shipments: number;
  revenuePerShipment: number;
  freightPerShipment: number;
  activityPerShipment: number;
  unitsPerShipment: number;
  /** the units per shipment are the stated assumption, not counted (no shipment carried pieces) */
  unitsAssumed: boolean;
  source: string;
}
/** Units a shipment carries when no delivered shipment of the client counts its pieces: a stated assumption. */
export const ASSUMED_UNITS_PER_SHIPMENT = 50;
export const PLAN_MONEY_WINDOW_D = 180;

/** Rates per client from its priced delivered shipments (cost-to-serve rows) and their TDABC activity estimates. */
export function clientRates(rows: readonly ServeRow[], tdabc: readonly TdabcRow[], windowD = PLAN_MONEY_WINDOW_D): Map<string, ClientRates> {
  const act = new Map(tdabc.map((t) => [t.id, t.estimatedActivityInr]));
  const by = new Map<string, ServeRow[]>();
  for (const r of rows) by.set(r.clientId, [...(by.get(r.clientId) ?? []), r]);
  const out = new Map<string, ClientRates>();
  for (const [clientId, rs] of by) {
    const n = rs.length;
    if (!n) continue;
    const withPieces = rs.filter((r) => r.pieces > 0);
    const unitsAssumed = withPieces.length === 0;
    const unitsPerShipment = unitsAssumed ? ASSUMED_UNITS_PER_SHIPMENT : withPieces.reduce((a, r) => a + r.pieces, 0) / withPieces.length;
    const revenuePerShipment = rs.reduce((a, r) => a + r.revenueInr, 0) / n;
    const freightPerShipment = rs.reduce((a, r) => a + r.freightInr, 0) / n;
    const activityPerShipment = rs.reduce((a, r) => a + (act.get(r.id) ?? 0), 0) / n;
    out.set(clientId, {
      clientId, shipments: n, revenuePerShipment, freightPerShipment, activityPerShipment, unitsPerShipment, unitsAssumed,
      source: `${n} priced delivered shipment${n === 1 ? '' : 's'} in the last ${windowD} days: client rates for revenue, contract cost for freight, admin-set or assumed activity times for handling; ${unitsAssumed ? `${ASSUMED_UNITS_PER_SHIPMENT} units a shipment assumed (no shipment counted its pieces)` : `${Math.round(unitsPerShipment).toLocaleString('en-IN')} units a shipment from their pieces`}`,
    });
  }
  return out;
}

/** The client whose SKU it is: the product master, the sample items, or the SKU's prefix when it names a client. */
export function clientOfSku(sku: string, master?: ReadonlyMap<string, { clientId?: string }>): string | undefined {
  const m = master?.get(sku)?.clientId;
  if (m) return m;
  for (const [c, items] of Object.entries(SAMPLE_SKUS)) if (items.some(([s]) => s === sku)) return c;
  const pre = sku.split('-')[0];
  return CLIENT[pre] ? pre : undefined;
}

// ---------- the plan in money ----------
export interface MoneyScenario {
  id: string;
  label: string;
  /** volume change in percent, applied to every unit before pricing (−50 to +100) */
  volumePct: number;
  /** When present, scale this client only; omitted means the whole plan. */
  clientId?: string;
  /** where the scenario comes from: a what-if typed here, or a scenario saved by the monthly cycle (#715) */
  source: string;
}
export interface StockValue {
  unitValueInr: number | null;
  holdingRatePct: number;
}
export interface MoneyInput {
  plan: Plan;
  supply?: SupplyPlan | null;
  rates: ReadonlyMap<string, ClientRates>;
  clientOf: (sku: string) => string | undefined;
  targetStock?: (site: string, sku: string, period: string) => number;
  stockValue?: (clientId: string, sku: string) => StockValue;
  scenario?: MoneyScenario | null;
}
export const UNASSIGNED = '—';
export interface MoneyRow {
  period: string;
  clientId: string;
  site: string;
  family: LaneFamily;
  units: Range3;
  shipments: Range3;
  /** null: the client is not priced (no priced delivered shipment) */
  revenue: Range3 | null;
  freight: Range3 | null;
  activity: Range3 | null;
  margin: Range3 | null;
}
export interface OptionCostRow {
  period: string;
  clientId: string;
  site: string;
  gapId: string;
  label: string;
  cost: Range3;
}
export interface StockCostRow {
  period: string;
  clientId: string;
  site: string;
  sku: string;
  units: number;
  /** null: no unit value entered */
  holdingInr: number | null;
  valueInr: number | null;
}
export interface PeriodMoney {
  period: string;
  revenue: Range3;
  freight: Range3;
  activity: Range3;
  options: Range3;
  holding: number;
  cost: Range3;
  margin: Range3;
  /** demand not met after the chosen options, in units, and the revenue it would have brought */
  unmetUnits: number;
  revenueAtRisk: number;
}
export interface MoneyPlan {
  cycle: string;
  grain: Grain;
  status: Plan['status'];
  simulated: boolean;
  scenario: MoneyScenario | null;
  periods: string[];
  rows: MoneyRow[];
  options: OptionCostRow[];
  stock: StockCostRow[];
  byPeriod: PeriodMoney[];
  byClient: { clientId: string; revenue: Range3 | null; cost: Range3 | null; margin: Range3 | null; units: number; priced: boolean }[];
  total: PeriodMoney;
  /** clients with units in the plan and no rates */
  unpriced: string[];
  /** SKUs whose client is not known */
  unowned: string[];
  /** units of target stock not valued (no unit value entered) */
  stockUnvalued: number;
  workingCapitalInr: number;
}

const periodsPerYear = (g: Grain) => (g === 'week' ? 52 : 12);

/** The plan in money. Every figure is an estimate from the stated rates and assumptions. */
export function planMoney(inp: MoneyInput): MoneyPlan {
  const { plan } = inp;
  const f = 1 + (inp.scenario?.volumePct ?? 0) / 100;
  const factor = (client: string) => !inp.scenario?.clientId || inp.scenario.clientId === client ? f : 1;
  const periods = [...new Set(plan.lines.map((l) => l.period))].sort();
  const unowned = new Set<string>();
  const own = (sku: string) => {
    const c = inp.clientOf(sku);
    if (!c) unowned.add(sku);
    return c ?? UNASSIGNED;
  };
  // outbound demand per site, period, client
  const out = new Map<string, Range3>(); // site|period|client
  const siteOut = new Map<string, number>(); // site|period
  const baseSiteOut = new Map<string, number>();
  for (const l of plan.lines) {
    const client = own(l.sku), multiplier = factor(client);
    const k = `${l.site}|${l.period}|${client}`, sitePeriod = `${l.site}|${l.period}`;
    out.set(k, add(out.get(k) ?? R0, { mid: l.final * multiplier, lo: l.finalLo * multiplier, hi: l.finalHi * multiplier }));
    siteOut.set(sitePeriod, (siteOut.get(sitePeriod) ?? 0) + l.final * multiplier);
    baseSiteOut.set(sitePeriod, (baseSiteOut.get(sitePeriod) ?? 0) + l.final);
  }
  // Shared inbound and unmet volumes follow the site/period's demand mix; zero baseline stays unchanged.
  const siteFactor = (site: string, period: string) => { const k = `${site}|${period}`, baseline = baseSiteOut.get(k) ?? 0; return baseline > 0 ? (siteOut.get(k) ?? 0) / baseline : inp.scenario?.clientId ? 1 : f; };
  const share = (site: string, period: string, client: string) => {
    const tot = siteOut.get(`${site}|${period}`) ?? 0;
    return tot > 0 ? (out.get(`${site}|${period}|${client}`)?.mid ?? 0) / tot : 0;
  };
  // demand not met after the chosen options, per site and period
  const unmet = new Map<string, number>();
  const sp = inp.supply ?? null;
  if (sp) {
    const covered = new Map<string, number>();
    for (const g of sp.gaps) if (g.chosen) covered.set(`${g.site}|${g.period}`, (covered.get(`${g.site}|${g.period}`) ?? 0) + g.chosen.covers);
    for (const u of sp.unmet) unmet.set(`${u.site}|${u.period}`, Math.max(0, u.units - (covered.get(`${u.site}|${u.period}`) ?? 0)) * siteFactor(u.site, u.period));
  }
  const inbound = new Map<string, Range3>(); // site|period
  if (sp) for (const fl of sp.lines) if (fl.family === 'inbound') inbound.set(`${fl.site}|${fl.period}`, { mid: fl.required * siteFactor(fl.site, fl.period), lo: fl.requiredLo * siteFactor(fl.site, fl.period), hi: fl.requiredHi * siteFactor(fl.site, fl.period) });

  const rows: MoneyRow[] = [];
  const unpriced = new Set<string>();
  const atRisk = new Map<string, { units: number; inr: number }>();
  const price = (clientId: string, units: Range3) => {
    const r = inp.rates.get(clientId);
    if (!r) return null;
    const sh = scale(units, 1 / r.unitsPerShipment);
    const revenue = scale(sh, r.revenuePerShipment);
    const freight = scale(sh, r.freightPerShipment);
    const activity = scale(sh, r.activityPerShipment);
    // units move together, so the margin's range is the units' range at the margin per shipment
    const margin = scale(sh, r.revenuePerShipment - r.freightPerShipment - r.activityPerShipment);
    return { sh, revenue, freight, activity, margin };
  };
  for (const [k, u0] of [...out.entries()].sort()) {
    const [site, period, clientId] = k.split('|');
    const lost = (unmet.get(`${site}|${period}`) ?? 0) * share(site, period, clientId);
    const units = { mid: Math.max(0, u0.mid - lost), lo: Math.max(0, u0.lo - lost), hi: Math.max(0, u0.hi - lost) };
    const p = price(clientId, units);
    if (!p && units.mid > 0) unpriced.add(clientId);
    if (lost > 0) {
      const r = inp.rates.get(clientId);
      const x = atRisk.get(period) ?? { units: 0, inr: 0 };
      x.units += lost;
      x.inr += r ? (lost / r.unitsPerShipment) * r.revenuePerShipment : 0;
      atRisk.set(period, x);
    }
    rows.push({ period, clientId, site, family: 'outbound', units, shipments: p?.sh ?? scale(units, 0), revenue: p?.revenue ?? null, freight: p?.freight ?? null, activity: p?.activity ?? null, margin: p?.margin ?? null });
    const inb = inbound.get(`${site}|${period}`);
    if (inb) {
      const s = share(site, period, clientId);
      const iu = scale(inb, s);
      const q = price(clientId, iu);
      if (iu.mid > 0 || iu.hi > 0) rows.push({ period, clientId, site, family: 'inbound', units: iu, shipments: q?.sh ?? scale(iu, 0), revenue: q?.revenue ?? null, freight: q?.freight ?? null, activity: q?.activity ?? null, margin: q?.margin ?? null });
    }
  }

  // chosen gap options
  const options: OptionCostRow[] = [];
  if (sp)
    for (const g of sp.gaps) {
      if (!g.chosen) continue;
      const o = g.options.find((x) => x.kind === g.chosen!.kind);
      const cost = o && Math.round(o.costInr) === Math.round(g.chosen.costInr) ? { mid: o.costInr, lo: o.costLo, hi: o.costHi } : { mid: g.chosen.costInr, lo: g.chosen.costInr, hi: g.chosen.costInr };
      options.push({ period: g.period, clientId: g.sku ? own(g.sku) : UNASSIGNED, site: g.site, gapId: g.id, label: o?.label ?? g.chosen.kind, cost: scale(cost, g.sku ? factor(own(g.sku)) : siteFactor(g.site, g.period)) });
    }

  // target stock: holding cost for the period and the stock's value
  const stock: StockCostRow[] = [];
  let stockUnvalued = 0;
  if (inp.targetStock) {
    const pairs = new Set(plan.lines.map((l) => `${l.site}|${l.sku}`));
    for (const pair of [...pairs].sort()) {
      const [site, sku] = pair.split('|');
      const clientId = own(sku);
      for (const period of periods) {
        const units = inp.targetStock(site, sku, period);
        if (!(units > 0)) continue;
        const v = inp.stockValue?.(clientId, sku) ?? { unitValueInr: null, holdingRatePct: 0 };
        if (v.unitValueInr == null) stockUnvalued += units;
        const valueInr = v.unitValueInr == null ? null : units * v.unitValueInr;
        stock.push({ period, clientId, site, sku, units, valueInr, holdingInr: valueInr == null ? null : (valueInr * v.holdingRatePct) / 100 / periodsPerYear(plan.grain) });
      }
    }
  }

  // roll-ups
  const roll = (rs: MoneyRow[], os: OptionCostRow[], ss: StockCostRow[], period: string): PeriodMoney => {
    let revenue = R0, freight = R0, activity = R0, options = R0;
    for (const r of rs) {
      if (r.revenue) revenue = add(revenue, r.revenue);
      if (r.freight) freight = add(freight, r.freight);
      if (r.activity) activity = add(activity, r.activity);
    }
    for (const o of os) options = add(options, o.cost);
    const holding = ss.reduce((a, s) => a + (s.holdingInr ?? 0), 0);
    const cost = add(add(add(freight, activity), options), { mid: holding, lo: holding, hi: holding });
    // revenue and freight move with the same units, so the margin's range comes from the rows, less the options' range
    let rowMargin = R0;
    for (const r of rs) if (r.margin) rowMargin = add(rowMargin, r.margin);
    const margin = sub(sub(rowMargin, options), { mid: holding, lo: holding, hi: holding });
    const risk = period === '*' ? [...atRisk.values()].reduce((a, x) => ({ units: a.units + x.units, inr: a.inr + x.inr }), { units: 0, inr: 0 }) : (atRisk.get(period) ?? { units: 0, inr: 0 });
    return { period, revenue, freight, activity, options, holding, cost, margin, unmetUnits: risk.units, revenueAtRisk: risk.inr };
  };
  const byPeriod = periods.map((p) => roll(rows.filter((r) => r.period === p), options.filter((o) => o.period === p), stock.filter((s) => s.period === p), p));
  const clients = [...new Set([...rows.map((r) => r.clientId), ...options.map((o) => o.clientId)])].sort();
  const byClient = clients.map((c) => {
    const rs = rows.filter((r) => r.clientId === c);
    const priced = inp.rates.has(c);
    const pm = roll(rs, options.filter((o) => o.clientId === c), stock.filter((s) => s.clientId === c), '-');
    return { clientId: c, priced, units: rs.filter((r) => r.family === 'outbound').reduce((a, r) => a + r.units.mid, 0), revenue: priced ? pm.revenue : null, cost: priced ? pm.cost : null, margin: priced ? pm.margin : null };
  });
  const total = roll(rows, options, stock, '*');
  return {
    cycle: plan.cycle, grain: plan.grain, status: plan.status, simulated: plan.simulated || !!sp?.simulated, scenario: inp.scenario ?? null, periods, rows, options, stock, byPeriod, byClient, total,
    unpriced: [...unpriced].sort(), unowned: [...unowned].sort(), stockUnvalued, workingCapitalInr: periods.length ? stock.filter((s) => s.period === periods[periods.length - 1]).reduce((a, s) => a + (s.valueInr ?? 0), 0) : 0,
  };
}

// ---------- against the freight budget ----------
/** The month a plan period falls in: a week by its Monday. */
export const monthOfPeriod = (p: string, grain: Grain) => (grain === 'month' ? p : periodOf(p, 'month'));

export interface BudgetMonth {
  month: string;
  /** freight in the plan for the month (an estimate) with its range */
  plan: Range3;
  planShipments: number;
  /** the freight budget for the month: the book's line, or failing that the sum of its client lines; null: none */
  budgetInr: number | null;
  budgetShipments: number | null;
  /** plan − budget with its range; the split needs budget shipments */
  variance: Variance | null;
  varianceLo: number | null;
  varianceHi: number | null;
  /** measured: approved invoices on legs delivered in the same month a year before (#496), shown beside, never added */
  lastYearActualInr: number | null;
  /** the period covers only part of the month (weeks at the plan's edges) */
  partial: boolean;
}
/** The plan's freight by month against the freight budget (#496), with volume, mix (across clients) and rate. */
export function planAgainstBudget(mp: MoneyPlan, lines: Iterable<BudgetLine>, lastYear?: (month: string) => number | null): BudgetMonth[] {
  const all = [...lines];
  const months = [...new Set(mp.periods.map((p) => monthOfPeriod(p, mp.grain)))].sort();
  return months.map((month) => {
    const rs = mp.rows.filter((r) => monthOfPeriod(r.period, mp.grain) === month && r.freight);
    let plan = R0;
    let sh = 0;
    const lanes = new Map<string, { shipments: number; inr: number }>();
    for (const r of rs) {
      plan = add(plan, r.freight!);
      sh += r.shipments.mid;
      const x = lanes.get(r.clientId) ?? { shipments: 0, inr: 0 };
      x.shipments += r.shipments.mid;
      x.inr += r.freight!.mid;
      lanes.set(r.clientId, x);
    }
    const ms = all.filter((l) => l.month === month);
    const book = ms.find((l) => l.scope === 'book');
    const cl = ms.filter((l) => l.scope === 'client');
    const blanes = new Map(cl.map((l) => [l.key, { inr: l.inr, ...(l.shipments != null ? { shipments: l.shipments } : {}) }]));
    const clientSh = cl.length && cl.every((l) => l.shipments != null) ? cl.reduce((a, l) => a + (l.shipments ?? 0), 0) : undefined;
    const budget = book ? { inr: book.inr, ...(book.shipments != null ? { shipments: book.shipments } : {}), lanes: blanes } : cl.length ? { inr: cl.reduce((a, l) => a + l.inr, 0), ...(clientSh != null ? { shipments: clientSh } : {}), lanes: blanes } : null;
    const v = budget ? variance(budget, { inr: plan.mid, shipments: sh, lanes }) : null;
    const weeks = mp.grain === 'week' ? mp.periods.filter((p) => monthOfPeriod(p, 'week') === month).length : 0;
    return {
      month, plan, planShipments: sh, budgetInr: budget?.inr ?? null, budgetShipments: budget?.shipments ?? null, variance: v,
      varianceLo: budget ? plan.lo - budget.inr : null, varianceHi: budget ? plan.hi - budget.inr : null,
      lastYearActualInr: lastYear ? lastYear(`${Number(month.slice(0, 4)) - 1}${month.slice(4)}`) : null,
      partial: mp.grain === 'week' && weeks < 4,
    };
  });
}

/**
 * A practice freight budget for the sandbox: client lines for each month of the plan, set a little off the plan
 * (fewer shipments for one client, a lower rate for another) so the variance shows volume, mix and rate. Refused
 * when the workspace cannot simulate or nothing in the plan is priced.
 */
export function practiceBudget(o: { canSimulate: boolean; mp: MoneyPlan | null }): { ok: true; lines: BudgetLine[] } | { ok: false; reason: string } {
  if (!o.canSimulate) return { ok: false, reason: 'A practice budget is for the sandbox only.' };
  if (!o.mp || !o.mp.rows.some((r) => r.freight)) return { ok: false, reason: 'Nothing in the plan is priced yet, so there is nothing to budget against.' };
  const lines: BudgetLine[] = [];
  const months = [...new Set(o.mp.periods.map((p) => monthOfPeriod(p, o.mp!.grain)))].sort();
  const clients = [...new Set(o.mp.rows.filter((r) => r.freight).map((r) => r.clientId))].sort();
  for (const month of months)
    clients.forEach((c, i) => {
      const rs = o.mp!.rows.filter((r) => r.clientId === c && r.freight && monthOfPeriod(r.period, o.mp!.grain) === month);
      const sh = rs.reduce((a, r) => a + r.shipments.mid, 0);
      const inr = rs.reduce((a, r) => a + r.freight!.mid, 0);
      if (!(sh > 0)) return;
      // the first client budgeted 15% more shipments, the second at a 10% lower rate, the rest as planned
      const bs = Math.max(1, Math.round(sh * (i === 0 ? 1.15 : 1)));
      const rate = (inr / sh) * (i === 1 ? 0.9 : 1);
      lines.push({ month, scope: 'client', key: c, inr: Math.round(bs * rate), shipments: bs });
    });
  return lines.length ? { ok: true, lines } : { ok: false, reason: 'Nothing in the plan is priced yet, so there is nothing to budget against.' };
}

/** Assumptions the screen states beside the figures. */
export const MONEY_ASSUMPTIONS = [
  'Rates are each client’s averages per shipment over its priced delivered shipments in the last 180 days: history used as a rate for the future, so an estimate.',
  'Inbound and outbound moves are priced alike; a site’s inbound is shared between clients by their share of its outbound.',
  'Units per shipment come from delivered shipments’ pieces; where none counted pieces, 50 units a shipment is assumed.',
  'Activity cost uses the cost-to-serve times and rates (admin-set, or the stated assumptions until set).',
  'Target stock is held at its adopted level all period; holding cost is unit value × holding rate a year, from the lane cost assumptions.',
  'Demand the supply plan cannot meet after the chosen options earns nothing and costs nothing.',
] as const;
