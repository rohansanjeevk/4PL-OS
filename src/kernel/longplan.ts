// IBP part 6 (#718): the long horizon, 24 to 36 months ahead, by month and quarter.
//
//   baseline       measured shipments a month per client and lane family (the last complete months), carried forward
//                  with a yearly trend: from the demand plan where it has a year of history to compare with, else
//                  from the shipment history, else none with an admin-set spread. Every month is a range.
//   new business   clients in the lifecycle pipeline (#720) before run, each with the volume the team recorded for it,
//                  weighted by the admin-set chance of its stage. A pipeline client with no recorded volume adds nothing.
//   lost business  contracted clients whose renewal falls inside the horizon and whose lifecycle health is below the
//                  admin-set threshold (or that are already in renewal), times the admin-set chance of losing them.
//   capacity       what the plan needs of sites, fleet and docks against what is held (dock setups; recorded site and
//                  fleet capacity), plus planned investments from the month they come into service; the gaps by period.
//   versions       a plan version is saved as an event with its quarters; only its named approver signs it off.
//
// Every plan figure is an estimate with its range and its assumptions stated; measured history is shown beside it and
// never added to it. Investment costs are internal: nothing here reaches a client. Pure: no React, no storage.
import type { FamilyId } from './eventfamily';
import type { Mode } from './types';
import { LOC, MODE_LABEL } from './ref';
import type { Layout, Problem } from './netdesign';

export const LONG_STAGES = ['design', 'proposal', 'contract', 'implementation'] as const;
export type PipelineStage = (typeof LONG_STAGES)[number];
export const RESOURCES = ['site', 'fleet', 'docks'] as const;
export type Resource = (typeof RESOURCES)[number];
export const RESOURCE_LABEL: Record<Resource, string> = { site: 'Sites (handling)', fleet: 'Fleet', docks: 'Docks' };
export const INVEST_KINDS = ['site', 'fleet', 'automation'] as const;
export type InvestKind = (typeof INVEST_KINDS)[number];
export const SCENARIOS = ['base', 'no new business', 'no investments', 'network design'] as const;
export type Scenario = (typeof SCENARIOS)[number];
export const SCENARIO_LABEL: Record<Scenario, string> = {
  base: 'Base: pipeline weighted, investments as planned',
  'no new business': 'No new business: today’s clients only',
  'no investments': 'No investments: capacity held today',
  'network design': 'Network design: base plus the site the network design opens',
};

export interface Band { lo: number; mid: number; hi: number }
export interface LongAssumptions {
  /** chance a pipeline client in each stage starts, in percent */
  stageProb: Record<PipelineStage, number>;
  /** chance a client at risk is lost at its renewal, in percent */
  lossPct: number;
  /** lifecycle health below which a renewal inside the horizon counts as at risk */
  riskHealth: number;
  /** ± yearly growth, in percentage points, where no trend can be measured */
  trendSpreadPct: number;
  /** working days a month for dock capacity */
  workingDays: number;
  /** share of shipments that use each resource, in percent; null means measured (fleet: shipments with a road leg) */
  through: Record<Resource, number | null>;
}
export const DEFAULT_ASSUMPTIONS: LongAssumptions = {
  stageProb: { design: 10, proposal: 25, contract: 60, implementation: 90 },
  lossPct: 30,
  riskHealth: 60,
  trendSpreadPct: 10,
  workingDays: 26,
  through: { site: 100, fleet: null, docks: 100 },
};
export function assumptionText(a: LongAssumptions): string[] {
  return [
    `Chance a pipeline client starts: design ${a.stageProb.design}%, proposal ${a.stageProb.proposal}%, contract ${a.stageProb.contract}%, implementation ${a.stageProb.implementation}%.`,
    `A renewal inside the horizon is at risk when the client’s health is below ${a.riskHealth} or it is already in renewal; ${a.lossPct}% of its volume is taken off from the renewal month.`,
    `Where no trend can be measured, growth is 0% a year ± ${a.trendSpreadPct} points.`,
    `Docks: ${a.workingDays} working days a month, one shipment per slot.`,
    `Shipments through each resource: sites ${a.through.site ?? 'measured'}${a.through.site == null ? '' : '%'}, fleet ${a.through.fleet == null ? 'measured (shipments with a road leg)' : `${a.through.fleet}%`}, docks ${a.through.docks ?? 'measured'}${a.through.docks == null ? '' : '%'}.`,
  ];
}

export interface Deal {
  clientId: string;
  laneFamily: string;
  /** first month of volume, YYYY-MM */
  startMonth: string;
  /** months to reach full volume, 0 for at once */
  rampMonths: number;
  /** shipments a month at full volume */
  perMonth: Band;
  source: string;
}
export interface HeldCapacity { resource: Resource; key: string; perMonth: number; source: string }
export interface Investment {
  id: string;
  kind: InvestKind;
  label: string;
  /** month it comes into service, YYYY-MM */
  inService: string;
  /** cost to put it in service, INR; an estimate, internal */
  costInr: Band;
  adds: { resource: Resource; perMonth: Band };
  assumption: string;
  from?: 'network design';
}
export interface VersionQuarter {
  quarter: string;
  /** estimated shipments a month, averaged over the quarter */
  net: Band;
  baseline: Band;
  added: Band;
  lost: Band;
  gaps: Partial<Record<Resource, Band | null>>;
  investInr: Band;
}
export interface PlanVersion {
  versionId: string;
  label: string;
  startMonth: string;
  months: 24 | 36;
  scenario: Scenario;
  approver: string;
  quarters: VersionQuarter[];
  assumptions: string[];
  simulated: boolean;
}

export type LongPlanEvent =
  | { type: 'LONG_ASSUMPTIONS_SET'; assumptions: LongAssumptions }
  | { type: 'LONG_DEAL_SET'; dealId: string; deal: Deal | null; simulated?: boolean }
  | { type: 'LONG_CAPACITY_SET'; resource: Resource; key: string; perMonth: number | null; sourceRef: string; simulated?: boolean }
  | { type: 'LONG_INVESTMENT_SET'; investmentId: string; investment: Investment | null; simulated?: boolean }
  | { type: 'LONG_PLAN_VERSION_SAVED'; version: PlanVersion }
  | { type: 'LONG_PLAN_SIGNED_OFF'; versionId: string };
export const LONG_PLAN_EVENT_FAMILY: Record<LongPlanEvent['type'], FamilyId> = {
  LONG_ASSUMPTIONS_SET: 'terms',
  LONG_DEAL_SET: 'automation',
  LONG_CAPACITY_SET: 'reference',
  LONG_INVESTMENT_SET: 'automation',
  LONG_PLAN_VERSION_SAVED: 'automation',
  LONG_PLAN_SIGNED_OFF: 'automation',
};

// ---------- months ----------
export const monthOk = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
export const monthOf = (t: number) => new Date(t).toISOString().slice(0, 7);
export function addMonths(m: string, n: number): string {
  const [y, mo] = m.split('-').map(Number);
  const i = y * 12 + (mo - 1) + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
}
export const monthsBetween = (a: string, b: string) => {
  const [ya, ma] = a.split('-').map(Number), [yb, mb] = b.split('-').map(Number);
  return yb * 12 + mb - (ya * 12 + ma);
};
export const quarterOfMonth = (m: string) => `${m.slice(0, 4)} Q${Math.floor((Number(m.slice(5, 7)) - 1) / 3) + 1}`;
const daysIn = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate();

// ---------- checks ----------
const txt = (v: unknown, n = 200) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
export const bandOk = (b: Band | undefined, min = 0) => !!b && fin(b.lo) && fin(b.mid) && fin(b.hi) && b.lo >= min && b.lo <= b.mid && b.mid <= b.hi;
export function assumptionsProblem(a: LongAssumptions): string | null {
  if (!a || !a.stageProb || LONG_STAGES.some((s) => !fin(a.stageProb[s]) || a.stageProb[s] < 0 || a.stageProb[s] > 100)) return 'Give each stage a chance between 0 and 100%.';
  if (!fin(a.lossPct) || a.lossPct < 0 || a.lossPct > 100) return 'The chance of losing a client at risk is between 0 and 100%.';
  if (!fin(a.riskHealth) || a.riskHealth < 0 || a.riskHealth > 100) return 'The health threshold is between 0 and 100.';
  if (!fin(a.trendSpreadPct) || a.trendSpreadPct < 0 || a.trendSpreadPct > 100) return 'The trend spread is between 0 and 100 points.';
  if (!fin(a.workingDays) || a.workingDays < 1 || a.workingDays > 31) return 'Working days a month are between 1 and 31.';
  if (!a.through || RESOURCES.some((r) => a.through[r] != null && (!fin(a.through[r]) || a.through[r]! < 0 || a.through[r]! > 100))) return 'Shares through each resource are between 0 and 100%, or measured.';
  return null;
}
export function dealProblem(d: Deal): string | null {
  if (!d || !txt(d.clientId, 80) || !txt(d.laneFamily, 80) || !monthOk(d.startMonth) || !txt(d.source)) return 'Give the client, lane family, first month and the source of the volume.';
  if (!fin(d.rampMonths) || d.rampMonths < 0 || d.rampMonths > 24) return 'The ramp-up is 0 to 24 months.';
  if (!bandOk(d.perMonth) || d.perMonth.hi <= 0) return 'Give shipments a month as low, middle and high, low ≤ middle ≤ high.';
  return null;
}
export function investmentProblem(x: Investment): string | null {
  if (!x || !txt(x.id, 100) || !INVEST_KINDS.includes(x.kind) || !txt(x.label) || !monthOk(x.inService) || !txt(x.assumption, 400)) return 'Give the investment a kind, name, month in service and its assumption.';
  if (!bandOk(x.costInr)) return 'Give the cost as low, middle and high, low ≤ middle ≤ high.';
  if (!x.adds || !RESOURCES.includes(x.adds.resource) || !bandOk(x.adds.perMonth) || x.adds.perMonth.hi <= 0) return 'Give the capacity added in shipments a month, as low, middle and high.';
  return null;
}
export function versionProblem(v: PlanVersion): string | null {
  if (!v || !txt(v.versionId, 100) || !txt(v.label, 120) || !monthOk(v.startMonth) || (v.months !== 24 && v.months !== 36) || !SCENARIOS.includes(v.scenario) || !txt(v.approver, 120)) return 'Give the version a name, start month, 24 or 36 months, a scenario and a named approver.';
  if (!Array.isArray(v.quarters) || !v.quarters.length || v.quarters.some((q) => !txt(q.quarter, 20) || !bandOk(q.net, -Infinity) || !bandOk(q.investInr))) return 'A version keeps every quarter with its ranges.';
  return null;
}

// ---------- projection ----------
export interface LongPlanState {
  assumptions: LongAssumptions;
  assumptionsBy?: { by: string; at: number };
  deals: Map<string, Deal>;
  capacity: Map<string, HeldCapacity>;
  investments: Map<string, Investment>;
  versions: Map<string, PlanVersion & { by: string; at: number; signedBy?: string; signedAt?: number }>;
  simulated: boolean;
}
type Raw = { type: string; actor: string; recordedAt: number; id?: string } & Record<string, unknown>;
export function projectLongPlan(events: readonly { type: string; actor: string; recordedAt: number }[]): LongPlanState {
  const st: LongPlanState = { assumptions: DEFAULT_ASSUMPTIONS, deals: new Map(), capacity: new Map(), investments: new Map(), versions: new Map(), simulated: false };
  const list = (events as unknown as Raw[]).filter((e) => e.type.startsWith('LONG_')).sort((a, b) => a.recordedAt - b.recordedAt || String(a.id ?? '').localeCompare(String(b.id ?? '')));
  for (const e of list) {
    if (e.simulated === true) st.simulated = true;
    if (e.type === 'LONG_ASSUMPTIONS_SET') {
      const a = e.assumptions as LongAssumptions;
      if (!assumptionsProblem(a)) { st.assumptions = { stageProb: { ...a.stageProb }, lossPct: a.lossPct, riskHealth: a.riskHealth, trendSpreadPct: a.trendSpreadPct, workingDays: a.workingDays, through: { ...a.through } }; st.assumptionsBy = { by: e.actor, at: e.recordedAt }; }
    } else if (e.type === 'LONG_DEAL_SET') {
      const id = txt(e.dealId, 160); if (!id) continue;
      const d = e.deal as Deal | null;
      if (d == null) st.deals.delete(id); else if (!dealProblem(d)) st.deals.set(id, { ...d, perMonth: { ...d.perMonth } });
    } else if (e.type === 'LONG_CAPACITY_SET') {
      const resource = e.resource as Resource, key = txt(e.key, 80);
      if (!RESOURCES.includes(resource) || !key) continue;
      const k = `${resource}|${key}`;
      if (e.perMonth == null) st.capacity.delete(k);
      else if (fin(e.perMonth) && (e.perMonth as number) >= 0 && txt(e.sourceRef)) st.capacity.set(k, { resource, key, perMonth: e.perMonth as number, source: txt(e.sourceRef) });
    } else if (e.type === 'LONG_INVESTMENT_SET') {
      const id = txt(e.investmentId, 100); if (!id) continue;
      const x = e.investment as Investment | null;
      if (x == null) st.investments.delete(id); else if (x.id === id && !investmentProblem(x)) st.investments.set(id, { ...x, costInr: { ...x.costInr }, adds: { resource: x.adds.resource, perMonth: { ...x.adds.perMonth } } });
    } else if (e.type === 'LONG_PLAN_VERSION_SAVED') {
      const v = e.version as PlanVersion;
      if (!versionProblem(v) && !st.versions.has(v.versionId)) { st.versions.set(v.versionId, { ...v, by: e.actor, at: e.recordedAt }); if (v.simulated) st.simulated = true; }
    } else if (e.type === 'LONG_PLAN_SIGNED_OFF') {
      const v = st.versions.get(txt(e.versionId, 100));
      // only the named approver signs, once, after the version was saved
      if (v && !v.signedAt && e.actor === v.approver && e.recordedAt >= v.at) { v.signedBy = e.actor; v.signedAt = e.recordedAt; }
    }
  }
  return st;
}
/** The newest signed version, and whether a newer one waits for sign-off. */
export function currentVersion(st: LongPlanState) {
  const all = [...st.versions.values()].sort((a, b) => a.at - b.at);
  const signed = all.filter((v) => v.signedAt).at(-1);
  const waiting = all.filter((v) => !v.signedAt && (!signed || v.at > signed.at));
  return { signed, waiting };
}

// ---------- lane families ----------
/** A lane family: the main mode and the direction (domestic, import, export or cross-trade, against India). */
export function laneFamilyOf(s: { plan: { origin: string; destination: string }; modes: readonly Mode[] }): string {
  const mode = s.modes.find((m) => m !== 'warehouse') ?? s.modes[0] ?? 'road';
  const o = LOC[s.plan.origin]?.country, d = LOC[s.plan.destination]?.country;
  const flow = o === 'IN' && d === 'IN' ? 'domestic' : o === 'IN' ? 'export' : d === 'IN' ? 'import' : o && d ? 'cross-trade' : 'unknown';
  return `${MODE_LABEL[mode] ?? mode} ${flow}`;
}

// ---------- the plan ----------
export interface ShipLike { createdAt: number; plan: { clientId: string; origin: string; destination: string }; modes: readonly Mode[] }
export interface DemandLineLike { sku: string; customer: string; site: string; key: string; period: string; final: number; finalLo: number; finalHi: number }
export interface SalesRowLike { sku: string; customer: string; site: string; date: string; qty: number }
export interface ClientFacts { clientId: string; name?: string; stage: string; health: number; renewalAt?: number }
export interface DockLike { site: string; docks: number; slotMin: number; openFrom: number; openTo: number }
export interface LongInputs {
  now: number;
  months: 24 | 36;
  ships: Iterable<ShipLike>;
  state: LongPlanState;
  /** the demand plan's monthly lines and the sales history behind it (#712), when there is one */
  demand?: { lines: readonly DemandLineLike[]; rows: Iterable<SalesRowLike>; cycle: string; status: string; simulated: boolean };
  clients: readonly ClientFacts[];
  docks: readonly DockLike[];
  scenario: Scenario;
  /** investments the network design suggests (scenario 'network design' only) */
  designInvestments?: readonly Investment[];
}
export interface Trend { rate: Band; basis: string }
export interface BaselineRow { clientId: string; laneFamily: string; level: Band; levelBasis: string; trend: Trend; byMonth: Band[] }
export interface NewRow { dealId: string; deal: Deal; stage: string; prob: number; byMonth: Band[] }
export interface LostRow { clientId: string; laneFamily: string; renewalMonth: string; health: number; prob: number; reason: string; byMonth: Band[] }
export interface CapacityMonth { needed: Band; held: Band | null; gap: Band | null; status: 'short' | 'at risk' | 'enough' | 'not judged' }
export interface CapacityRow { resource: Resource; through: number; throughBasis: string; heldToday: number | null; heldBasis: string; byMonth: CapacityMonth[] }
export interface QuarterRow extends VersionQuarter { months: string[]; status: Partial<Record<Resource, CapacityMonth['status']>> }
export type PlanQuarterQueue = 'attention' | 'short' | 'atrisk' | 'notjudged' | 'enough' | 'all';

/**
 * The plan quarters in one queue (#2072), by the same per-resource status each row states; a resource
 * with no status on the row counts as not judged, as its cell shows. Needs attention is every quarter
 * that is not enough everywhere, so needs attention and enough everywhere partition the list; a quarter
 * can be short, at risk and not judged at once, on different resources.
 */
export function filterPlanQuarters<T extends Pick<QuarterRow, 'status'>>(quarters: readonly T[], queue: PlanQuarterQueue): T[] {
  if (queue === 'all') return [...quarters];
  return quarters.filter((x) => {
    const statuses = RESOURCES.map((r) => x.status[r] ?? 'not judged');
    if (queue === 'enough') return statuses.every((s) => s === 'enough');
    if (queue === 'attention') return statuses.some((s) => s !== 'enough');
    return statuses.includes(queue === 'atrisk' ? 'at risk' : queue === 'notjudged' ? 'not judged' : 'short');
  });
}
export interface LongPlan {
  startMonth: string;
  months: string[];
  scenario: Scenario;
  history: { month: string; shipments: number }[];
  baseline: BaselineRow[];
  newBusiness: NewRow[];
  pipelineWithoutVolume: string[];
  lost: LostRow[];
  totals: { baseline: Band; added: Band; lost: Band; net: Band }[];
  capacity: CapacityRow[];
  investments: Investment[];
  quarters: QuarterRow[];
  assumptions: string[];
  simulated: boolean;
}

const zero = (): Band => ({ lo: 0, mid: 0, hi: 0 });
const add = (a: Band, b: Band): Band => ({ lo: a.lo + b.lo, mid: a.mid + b.mid, hi: a.hi + b.hi });
const scale = (a: Band, f: number): Band => ({ lo: a.lo * f, mid: a.mid * f, hi: a.hi * f });
const round = (a: Band): Band => ({ lo: Math.round(a.lo), mid: Math.round(a.mid), hi: Math.round(a.hi) });
/** a − b, from the low end of a less the high end of b to the high end of a less the low end of b */
export const minus = (a: Band, b: Band): Band => ({ lo: a.lo - b.hi, mid: a.mid - b.mid, hi: a.hi - b.lo });
const median = (xs: number[]) => { const s = [...xs].sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN; };
const clampRate = (r: number) => Math.max(-0.6, Math.min(1.5, r));

/** Yearly growth per client from the demand plan: each plan month against the same month a year before in the sales
 *  history, per day so months of 4 and 5 weeks compare. A series belongs to the client its SKU starts with (KES-…) or
 *  whose name is its customer; series of no known client give the team-wide rate. */
export function demandGrowth(demand: NonNullable<LongInputs['demand']>, clientIds: readonly string[]): Map<string, Trend> {
  const hist = new Map<string, { qty: number; mondays: number }>();
  for (const r of demand.rows) {
    if (!fin(r.qty) || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) continue;
    const k = `${r.sku}|${r.customer}|${r.site}|${r.date.slice(0, 7)}`;
    const h = hist.get(k) ?? { qty: 0, mondays: 0 };
    h.qty += r.qty; h.mondays += 1; hist.set(k, h);
  }
  const by = new Map<string, { mid: number[]; lo: number[]; hi: number[] }>();
  const push = (who: string, mid: number, lo: number, hi: number) => { const b = by.get(who) ?? { mid: [], lo: [], hi: [] }; b.mid.push(mid); b.lo.push(lo); b.hi.push(hi); by.set(who, b); };
  for (const l of demand.lines) {
    if (!monthOk(l.period)) continue;
    const h = hist.get(`${l.sku}|${l.customer}|${l.site}|${addMonths(l.period, -12)}`);
    if (!h || h.qty <= 0 || !h.mondays) continue;
    const before = h.qty / (h.mondays * 7), days = daysIn(l.period);
    const g = (v: number) => clampRate(v / days / before - 1);
    const prefix = l.sku.split('-')[0];
    const who = clientIds.includes(prefix) ? prefix : clientIds.includes(l.customer) ? l.customer : '';
    for (const w of who ? [who, '*'] : ['*']) push(w, g(l.final), g(Math.min(l.finalLo, l.final)), g(Math.max(l.finalHi, l.final)));
  }
  const out = new Map<string, Trend>();
  for (const [who, b] of by) {
    if (b.mid.length < 3) continue;
    const mid = median(b.mid);
    out.set(who, { rate: { lo: Math.min(mid, median(b.lo)), mid, hi: Math.max(mid, median(b.hi)) }, basis: `demand plan ${demand.cycle} (${demand.status}${demand.simulated ? ', simulated' : ''}) against the same months a year before, ${b.mid.length} series-months${who === '*' ? ', all series' : ''}` });
  }
  return out;
}

/** Yearly growth from monthly shipment counts: least squares on the log of the counts, with its standard error. */
export function historyTrend(counts: number[]): Trend | null {
  const pts = counts.map((c, i) => [i, c] as const).filter(([, c]) => c > 0);
  if (pts.length < 6) return null;
  const n = pts.length, xs = pts.map(([x]) => x), ys = pts.map(([, c]) => Math.log(c));
  const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  if (sxx <= 0) return null;
  const b = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / sxx;
  const res = ys.map((y, i) => y - (my + b * (xs[i] - mx)));
  const se = Math.sqrt(res.reduce((a, r) => a + r * r, 0) / Math.max(1, n - 2) / sxx);
  const yr = (s: number) => clampRate(Math.exp(12 * s) - 1);
  return { rate: { lo: yr(b - 1.28 * se), mid: yr(b), hi: yr(b + 1.28 * se) }, basis: `shipment history, ${n} months (log-linear trend, 80% range)` };
}

export function longPlan(x: LongInputs): LongPlan {
  const a = x.state.assumptions;
  const nowMonth = monthOf(x.now);
  const startMonth = addMonths(nowMonth, 1);
  const months = Array.from({ length: x.months }, (_, i) => addMonths(startMonth, i));
  const clientIds = x.clients.map((c) => c.clientId);

  // measured history: shipments a month by client and lane family, the last 12 complete months and this month to date
  const counts = new Map<string, Map<string, number>>();
  let road = 0, all = 0, simulatedShips = false;
  const histFrom = addMonths(nowMonth, -12);
  for (const s of x.ships) {
    const m = monthOf(s.createdAt);
    if (m < histFrom || m > nowMonth) continue;
    const key = `${s.plan.clientId}|${laneFamilyOf(s)}`;
    const c = counts.get(key) ?? counts.set(key, new Map()).get(key)!;
    c.set(m, (c.get(m) ?? 0) + 1);
    all++; if (s.modes.includes('road')) road++;
    if ((s as { plan: { sim?: unknown } }).plan.sim) simulatedShips = true;
  }
  const histMonths = Array.from({ length: 13 }, (_, i) => addMonths(histFrom, i));
  const history = histMonths.map((month) => ({ month, shipments: [...counts.values()].reduce((t, c) => t + (c.get(month) ?? 0), 0) }));

  const growth = x.demand ? demandGrowth(x.demand, clientIds) : new Map<string, Trend>();
  const spread = a.trendSpreadPct / 100;
  const dayOfMonth = new Date(x.now).getUTCDate(), monthDays = daysIn(nowMonth);
  const baseline: BaselineRow[] = [];
  for (const [key, c] of [...counts].sort(([p], [q]) => p.localeCompare(q))) {
    const [clientId, laneFamily] = key.split('|');
    const complete = histMonths.slice(0, 12).map((m) => c.get(m) ?? 0);
    const firstSeen = complete.findIndex((v) => v > 0);
    const recent = firstSeen < 0 ? [] : complete.slice(Math.max(firstSeen, 6));
    let level: Band, levelBasis: string;
    if (recent.length) {
      const mean = recent.reduce((t, v) => t + v, 0) / recent.length;
      const sd = recent.length > 1 ? Math.sqrt(recent.reduce((t, v) => t + (v - mean) ** 2, 0) / (recent.length - 1)) : Math.sqrt(mean);
      level = { lo: Math.max(0, mean - 1.28 * sd), mid: mean, hi: mean + 1.28 * sd };
      levelBasis = `measured: mean of the last ${recent.length} complete month${recent.length === 1 ? '' : 's'}, 80% range from their spread`;
    } else {
      const mtd = c.get(nowMonth) ?? 0;
      const mid = (mtd * monthDays) / Math.max(1, dayOfMonth);
      level = { lo: Math.max(0, mid - 1.28 * Math.sqrt(mid)), mid, hi: mid + 1.28 * Math.sqrt(mid) };
      levelBasis = `this month to date (${mtd} shipments in ${dayOfMonth} days) scaled to a month, range from count noise`;
    }
    const trend: Trend = growth.get(clientId) ?? growth.get('*') ?? historyTrend(complete.slice(Math.max(0, firstSeen))) ?? { rate: { lo: -spread, mid: 0, hi: spread }, basis: `no trend measurable: 0% a year ± ${a.trendSpreadPct} points (assumption)` };
    const byMonth = months.map((_, i) => {
      const t = (i + 1) / 12;
      return { lo: level.lo * Math.pow(1 + trend.rate.lo, t), mid: level.mid * Math.pow(1 + trend.rate.mid, t), hi: level.hi * Math.pow(1 + trend.rate.hi, t) };
    });
    baseline.push({ clientId, laneFamily, level: round(level), levelBasis, trend, byMonth });
  }

  // new business: the pipeline, weighted by stage
  const stageOf = new Map(x.clients.map((c) => [c.clientId, c.stage]));
  const newBusiness: NewRow[] = [];
  const withVolume = new Set<string>();
  if (x.scenario !== 'no new business') {
    for (const [dealId, deal] of x.state.deals) {
      const stage = stageOf.get(deal.clientId);
      if (!stage || !(LONG_STAGES as readonly string[]).includes(stage)) continue;
      withVolume.add(deal.clientId);
      const prob = a.stageProb[stage as PipelineStage] / 100;
      const byMonth = months.map((m) => {
        const k = monthsBetween(deal.startMonth, m);
        if (k < 0) return zero();
        const ramp = deal.rampMonths > 0 ? Math.min(1, (k + 1) / deal.rampMonths) : 1;
        return scale(deal.perMonth, prob * ramp);
      });
      newBusiness.push({ dealId, deal, stage, prob, byMonth });
    }
  } else for (const d of x.state.deals.values()) withVolume.add(d.clientId);
  const pipelineWithoutVolume = x.clients.filter((c) => (LONG_STAGES as readonly string[]).includes(c.stage) && !withVolume.has(c.clientId)).map((c) => c.clientId);

  // lost business: renewals at risk inside the horizon
  const lost: LostRow[] = [];
  const end = months.at(-1)!;
  for (const c of x.clients) {
    if (c.renewalAt == null) continue;
    const rm = monthOf(c.renewalAt);
    if (rm > end) continue;
    const atRisk = c.stage === 'renewal' || c.health < a.riskHealth;
    if (!atRisk) continue;
    const prob = a.lossPct / 100;
    const reason = c.stage === 'renewal' ? 'in renewal' : `health ${c.health} below ${a.riskHealth}`;
    for (const b of baseline.filter((r) => r.clientId === c.clientId))
      lost.push({ clientId: c.clientId, laneFamily: b.laneFamily, renewalMonth: rm, health: c.health, prob, reason, byMonth: months.map((m, i) => (m >= rm ? scale(b.byMonth[i], prob) : zero())) });
  }

  const totals = months.map((_, i) => {
    const base = baseline.reduce((t, r) => add(t, r.byMonth[i]), zero());
    const added = newBusiness.reduce((t, r) => add(t, r.byMonth[i]), zero());
    const gone = lost.reduce((t, r) => add(t, r.byMonth[i]), zero());
    const net = minus(add(base, added), gone);
    return { baseline: base, added, lost: gone, net: { lo: Math.max(0, net.lo), mid: Math.max(0, net.mid), hi: Math.max(0, net.hi) } };
  });

  // capacity: held today and added by investments, against what the plan needs
  const investments = x.scenario === 'no investments' ? [] : [...x.state.investments.values(), ...(x.scenario === 'network design' ? x.designInvestments ?? [] : [])];
  const roadShare = all ? road / all : null;
  const capacity: CapacityRow[] = RESOURCES.map((resource) => {
    const set = a.through[resource];
    const through = set != null ? set / 100 : resource === 'fleet' ? roadShare ?? 1 : 1;
    const throughBasis = set != null ? `${set}% (assumption)` : resource === 'fleet' ? (roadShare == null ? '100% (no shipments to measure the road share)' : `${Math.round(through * 100)}% measured: shipments with a road leg`) : '100%';
    const recorded = [...x.state.capacity.values()].filter((c) => c.resource === resource);
    let heldToday: number | null = null, heldBasis = 'not on record';
    if (resource === 'docks') {
      const overridden = new Set(recorded.map((c) => c.key));
      const fromSetup = x.docks.filter((d) => !overridden.has(d.site)).map((d) => d.docks * Math.max(0, Math.floor(((d.openTo - d.openFrom) * 60) / d.slotMin)) * a.workingDays);
      const sum = fromSetup.reduce((t, v) => t + v, 0) + recorded.reduce((t, c) => t + c.perMonth, 0);
      if (fromSetup.length || recorded.length) { heldToday = sum; heldBasis = `${fromSetup.length} dock setup${fromSetup.length === 1 ? '' : 's'} (doors × slots a day × ${a.workingDays} days)${recorded.length ? ` and ${recorded.length} recorded figure${recorded.length === 1 ? '' : 's'}` : ''}`; }
    } else if (recorded.length) {
      heldToday = recorded.reduce((t, c) => t + c.perMonth, 0);
      heldBasis = recorded.map((c) => `${c.key} ${c.perMonth}/month (${c.source})`).join('; ');
    }
    const adds = investments.filter((v) => v.adds.resource === resource);
    const byMonth = months.map((m, i): CapacityMonth => {
      const needed = scale(totals[i].net, through);
      const extra = adds.filter((v) => v.inService <= m).reduce((t, v) => add(t, v.adds.perMonth), zero());
      if (heldToday == null && !adds.some((v) => v.inService <= m)) return { needed, held: null, gap: null, status: 'not judged' };
      const held = add({ lo: heldToday ?? 0, mid: heldToday ?? 0, hi: heldToday ?? 0 }, extra);
      const gap = minus(needed, held);
      return { needed, held, gap, status: gap.mid > 0 ? 'short' : gap.hi > 0 ? 'at risk' : 'enough' };
    });
    return { resource, through, throughBasis, heldToday, heldBasis, byMonth };
  });

  // quarters: monthly averages; investment cost in the quarter it comes into service
  const qs = [...new Set(months.map(quarterOfMonth))];
  const worst = (xs: CapacityMonth['status'][]) => (['short', 'at risk', 'enough', 'not judged'] as const).find((s) => xs.includes(s)) ?? 'not judged';
  const quarters: QuarterRow[] = qs.map((quarter) => {
    const idx = months.map((m, i) => [m, i] as const).filter(([m]) => quarterOfMonth(m) === quarter).map(([, i]) => i);
    const avg = (f: (i: number) => Band) => round(scale(idx.reduce((t, i) => add(t, f(i)), zero()), 1 / idx.length));
    const gaps: Partial<Record<Resource, Band | null>> = {}, status: Partial<Record<Resource, CapacityMonth['status']>> = {};
    for (const c of capacity) {
      const ms = idx.map((i) => c.byMonth[i]);
      status[c.resource] = worst(ms.map((m) => m.status));
      gaps[c.resource] = ms.every((m) => m.gap) ? round({ lo: Math.max(...ms.map((m) => m.gap!.lo)), mid: Math.max(...ms.map((m) => m.gap!.mid)), hi: Math.max(...ms.map((m) => m.gap!.hi)) }) : null;
    }
    const investInr = round(investments.filter((v) => quarterOfMonth(v.inService) === quarter && months.includes(v.inService)).reduce((t, v) => add(t, v.costInr), zero()));
    return { quarter, months: idx.map((i) => months[i]), net: avg((i) => totals[i].net), baseline: avg((i) => totals[i].baseline), added: avg((i) => totals[i].added), lost: avg((i) => totals[i].lost), gaps, status, investInr };
  });

  return {
    startMonth, months, scenario: x.scenario, history, baseline, newBusiness, pipelineWithoutVolume, lost, totals, capacity, investments, quarters,
    assumptions: [
      ...assumptionText(a),
      'Quarters show the average month; the busiest month’s gap is shown for each resource.',
      'Ranges add low ends to low ends and high ends to high ends, so they are wide: they are not a statistical sum.',
      'An investment’s cost falls in the quarter it comes into service. Costs are estimates and internal.',
      `Scenario: ${SCENARIO_LABEL[x.scenario]}.`,
    ],
    simulated: x.state.simulated || simulatedShips || !!x.demand?.simulated,
  };
}

export function versionFrom(p: LongPlan, o: { versionId: string; label: string; approver: string; months: 24 | 36 }): PlanVersion {
  return {
    versionId: o.versionId, label: o.label, startMonth: p.startMonth, months: o.months, scenario: p.scenario, approver: o.approver,
    quarters: p.quarters.map(({ quarter, net, baseline, added, lost, gaps, investInr }) => ({ quarter, net, baseline, added, lost, gaps, investInr })),
    assumptions: p.assumptions, simulated: p.simulated,
  };
}

/** Practice inputs for the sandbox: a pipeline deal for each pipeline client, site and fleet capacity, and two
 *  investments, all marked simulated. Refused when the workspace cannot simulate. */
export function practiceLongPlan(o: { canSimulate: boolean; now: number; pipeline: readonly string[]; level: number }): { ok: true; events: LongPlanEvent[] } | { ok: false; reason: string } {
  if (!o.canSimulate) return { ok: false, reason: 'Practice long-horizon figures are for the sandbox only.' };
  const m = monthOf(o.now), lv = Math.max(20, Math.round(o.level));
  const deals: LongPlanEvent[] = o.pipeline.slice(0, 3).map((clientId, i) => ({
    type: 'LONG_DEAL_SET', dealId: `${clientId}|Road domestic`, simulated: true,
    deal: { clientId, laneFamily: 'Road domestic', startMonth: addMonths(m, 4 + i * 3), rampMonths: 6, perMonth: { lo: Math.round(lv * 0.15), mid: Math.round(lv * 0.25), hi: Math.round(lv * 0.4) }, source: 'Practice: volume from the solution design (simulated)' },
  }));
  return {
    ok: true,
    events: [
      ...deals,
      { type: 'LONG_CAPACITY_SET', resource: 'site', key: 'Practice sites', perMonth: Math.round(lv * 1.15), sourceRef: 'practice figure (simulated)', simulated: true },
      { type: 'LONG_CAPACITY_SET', resource: 'fleet', key: 'Practice fleet', perMonth: Math.round(lv * 0.7), sourceRef: 'practice figure (simulated)', simulated: true },
      { type: 'LONG_INVESTMENT_SET', investmentId: 'practice-automation', simulated: true, investment: { id: 'practice-automation', kind: 'automation', label: 'Sortation at the main DC (practice)', inService: addMonths(m, 12), costInr: { lo: 18_000_000, mid: 24_000_000, hi: 32_000_000 }, adds: { resource: 'site', perMonth: { lo: Math.round(lv * 0.2), mid: Math.round(lv * 0.3), hi: Math.round(lv * 0.35) } }, assumption: 'Practice: vendor budget range, throughput from the vendor’s rated speed less 30% (simulated)' } },
      { type: 'LONG_INVESTMENT_SET', investmentId: 'practice-fleet', simulated: true, investment: { id: 'practice-fleet', kind: 'fleet', label: 'Ten dedicated trucks (practice)', inService: addMonths(m, 8), costInr: { lo: 22_000_000, mid: 26_000_000, hi: 30_000_000 }, adds: { resource: 'fleet', perMonth: { lo: Math.round(lv * 0.15), mid: Math.round(lv * 0.2), hi: Math.round(lv * 0.25) } }, assumption: 'Practice: ten trucks at two trips a working day, 60% to 90% loaded (simulated)' } },
    ],
  };
}

/** One line for the Processes hub. */
export function horizonFigures(st: LongPlanState): { done: boolean; count: number; unit: string; waiting: number; note?: string } {
  const { signed, waiting } = currentVersion(st);
  return { done: !!signed, count: st.versions.size, unit: `plan versions${st.simulated ? ' (simulated)' : ''}`, waiting: waiting.length, note: signed ? `signed ${signed.label}` : undefined };
}

/** The sites the network design's best layout opens that today's layout does not, as candidate investments: capacity
 *  added is the flows it routes through the site (their yearly volume range over 12), cost the facility's sample yearly
 *  fixed cost (not a quote or a lease), in service a year after the start unless changed. */
export function designCandidates(p: Problem, best: Layout | undefined, current: Layout, startMonth: string): Investment[] {
  if (!best) return [];
  const now = new Set(current.open);
  return p.facilities.filter((f) => f.kind === 'dc' && best.open.includes(f.id) && !now.has(f.id)).map((f) => {
    const flows = p.flows.filter((fl) => fl.routes.find((r) => r.id === best.choice[fl.id])?.uses.includes(f.id));
    const perMonth = { lo: Math.round(flows.reduce((t, fl) => t + fl.perYearLo, 0) / 12), mid: Math.round(flows.reduce((t, fl) => t + fl.perYear, 0) / 12), hi: Math.round(flows.reduce((t, fl) => t + fl.perYearHi, 0) / 12) };
    return {
      id: `design-${f.id}`, kind: 'site' as const, label: `Open ${f.name} (network design)`, inService: addMonths(startMonth, 11),
      costInr: { lo: Math.round(f.fixedInr * 0.8), mid: f.fixedInr, hi: Math.round(f.fixedInr * 1.3) },
      adds: { resource: 'site' as const, perMonth: { lo: Math.min(perMonth.lo, perMonth.mid), mid: perMonth.mid, hi: Math.max(perMonth.hi, perMonth.mid, 1) } },
      assumption: `Network design best layout: ${flows.length} flow${flows.length === 1 ? '' : 's'} through it; cost is the sample yearly fixed cost of a DC, −20% to +30%, not a quote; in service 12 months out`,
      from: 'network design' as const,
    };
  });
}
