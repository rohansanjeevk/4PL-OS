// The Planning desk's work between monthly meetings (#1187), on the agents' contract. The judgement is planningdesk.ts;
// this turns its decisions into proposals. Approving one records that a person took the decision up: it orders nothing,
// moves nothing and changes no plan. Whoever carries it out does so on the screens that already do it.
import type { KernelEvent } from '../types';
import { factsKey, type AgentFacts, type Draft, type DutyModule } from './contract';
import { projectInventory } from '../inventory';
import { activeDisruptions, projectSupply } from '../suppliers';
import { LOC } from '../ref';
import { clientOfSku } from '../planmoney';
import { buildHistory, periodDays, periodOf, periodStart, planFor, projectDemand, splitKey, type Plan } from '../demand';
import { checkDirection, MIN_CHANGE, planningDesk, type DeskInputs, type DeskView, type PlanningDecision } from '../planningdesk';

const D = 864e5;
const place = (site: string) => LOC[site]?.name ?? site;
/** Weeks of sales after a decision before it is judged. */
export const OUTCOME_WEEKS = 4;
const events = (f: AgentFacts) => f.events as KernelEvent[];

export function deskInputs(evs: KernelEvent[], ships: Parameters<typeof projectInventory>[1], now: number): DeskInputs {
  return { positions: projectInventory(evs, ships, now).positions, disruptions: activeDisruptions(projectSupply(evs), now), clientOf: (sku) => clientOfSku(sku) };
}
/** The desk's view of these facts, worked out once for them. */
export const deskView = (f: AgentFacts, now: number): DeskView => f.once(`planning:desk:${now}`, () => planningDesk(events(f), now, deskInputs(events(f), f.shipments.values(), now)));

const cut = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1)}…`);
export function toDraft(d: PlanningDecision): Draft {
  const side = checkDirection(d);
  return {
    action: 'raise',
    target: { kind: 'plan', id: `${d.cycle}|${d.grain}|${d.sku}|${d.site}`, ref: `${d.sku} at ${place(d.site)}` },
    // the decision's id: the plan's cycle, the item, the site and what left its range. Costs move a little every day as
    // the horizon rolls on, so they are in the text and not in the key
    key: factsKey(d.id),
    title: cut(`${d.sku} at ${place(d.site)}: ${d.timing === 'now' ? 'decide before the monthly meeting' : 'a decision for the monthly meeting'}`, 200),
    reason: cut(`${d.options.find((o) => o.kind === d.recommended)!.label}. ${d.reason}`, 600),
    evidence: [
      ...d.signals.map((s) => ({ text: cut(s.text, 400), source: cut(s.evidence, 200) })),
      ...d.options.filter((o) => o.feasible).map((o) => ({
        text: cut(`${o.label}: ${n0(o.shortUnits.mid)} units short (${n0(o.shortUnits.lo)} to ${n0(o.shortUnits.hi)}), ${o.servicePct.mid}% of demand met, ₹${n0(o.spendInr.mid)} extra spend, ₹${n0(o.totalInr.mid)} in all (₹${n0(o.totalInr.lo)} to ₹${n0(o.totalInr.hi)}). Estimates.`, 400),
        source: cut(o.assumption, 200),
      })),
    ].slice(0, 12),
    // taking a decision up spends nothing; an option's own spend is approved where it is ordered
    moneyInr: 0,
    contacts: 'none',
    params: { decisionId: d.id, sku: d.sku, site: d.site, cycle: d.cycle, grain: d.grain, side },
  };
}
const n0 = (v: number) => Math.round(v).toLocaleString('en-IN');

interface Params {
  decisionId: string;
  sku: string;
  site: string;
  cycle: string;
  grain: Plan['grain'];
  side: number;
}
const rateOf = (plan: Plan, sku: string, site: string, period: string) => plan.lines.filter((l) => l.sku === sku && l.site === site && l.period === period).reduce((a, l) => a + l.final, 0);

const planning: DutyModule = {
  id: 'planning.stock',
  propose: (f, now) => deskView(f, now).decisions.map(toDraft),
  effects: () => [],
  // the desk said "this item needs a decision now". Agreed when a person acted on that item and site, or agreed a newer
  // plan that moves the same way; not agreed when the next plan was agreed with no such change
  compare(p, f) {
    const x = p.params as unknown as Params;
    const from = f.once('planning:proposedAt', () => {
      const m = new Map<string, number>();
      for (const e of events(f)) if (e.type === 'AGENT_PROPOSED') for (const q of e.proposals) if (!m.has(q.id)) m.set(q.id, e.recordedAt);
      return m;
    }).get(p.id);
    if (from == null) return null;
    for (const e of events(f)) {
      if (e.recordedAt <= from) continue;
      if (e.type === 'STOCK_ACTION_APPROVED' && e.action.sku === x.sku && e.action.to === x.site) return { agreed: true, did: e.action.kind === 'transfer' ? 'Moved stock to the site.' : 'Ordered a replenishment.' };
      if (e.type === 'SUPPLY_OPTION_CHOSEN' && e.kind && e.gapId.startsWith(`${x.site}|`) && e.gapId.endsWith(`|${x.sku}`)) return { agreed: true, did: 'Chose an option for its supply gap.' };
      if (e.type === 'DEMAND_OVERRIDE_SET' && e.qty != null && e.cycle > x.cycle && splitKey(e.key).sku === x.sku && splitKey(e.key).site === x.site) return { agreed: true, did: 'Changed its figure in the demand plan.' };
    }
    const st = f.once('planning:demand', () => projectDemand(events(f)));
    const was = planFor(st, x.grain, x.cycle);
    const next = [...st.finals.values()].filter((q) => q.complete && q.grain === x.grain && q.cycle > x.cycle && q.at > from).sort((a, b) => a.at - b.at)[0];
    if (!was || !next) return null;
    const now = planFor(st, x.grain, next.cycle);
    const shared = now?.lines.map((l) => l.period).filter((q) => was.lines.some((l) => l.period === q)).sort()[0];
    if (!now || !shared) return null;
    const before = rateOf(was, x.sku, x.site, shared);
    const change = before > 0 ? rateOf(now, x.sku, x.site, shared) / before - 1 : 0;
    const moved = x.side !== 0 && change * x.side >= MIN_CHANGE;
    return { agreed: moved, did: moved ? `The next plan was changed by ${Math.round(change * 100)}% for this item.` : 'The next plan was agreed with no change for this item.' };
  },
  // whether demand stayed where the desk said it had gone, over the closed weeks after the decision
  outcome(p, f, doneAt) {
    const x = p.params as unknown as Params;
    if (!x.side) return null;
    const st = f.once('planning:demand', () => projectDemand(events(f)));
    const plan = planFor(st, x.grain, x.cycle);
    if (!plan) return null;
    const last = Math.max(...events(f).slice(-1).map((e) => e.recordedAt), doneAt);
    const h = f.once('planning:history', () => buildHistory(st, 'week', last));
    if (!h.asOf) return null;
    const after = new Set(h.series.flatMap((s) => s.periods).filter((w) => periodStart(w, 'week') >= doneAt));
    const weeks = [...after].sort().slice(0, OUTCOME_WEEKS);
    if (weeks.length < OUTCOME_WEEKS) return null;
    const sold = h.series.filter((s) => s.sku === x.sku && s.site === x.site).reduce((a, s) => a + weeks.reduce((b, w) => b + (h.actual.get(`${s.key}|${w}`) ?? 0), 0), 0);
    const asked = weeks.reduce((a, w) => a + weekPlan(plan, x, w), 0);
    if (asked <= 0) return null;
    const off = sold / asked - 1;
    const good = off * x.side >= MIN_CHANGE;
    return { good, why: `Over the ${OUTCOME_WEEKS} weeks after, demand was ${Math.round(Math.abs(off) * 100)}% ${off >= 0 ? 'above' : 'below'} the old plan: ${good ? 'the change lasted' : 'the change did not last'}.` };
  },
};
function weekPlan(plan: Plan, x: Params, week: string): number {
  const t = periodStart(week, 'week');
  let sum = 0;
  for (let i = 0; i < 7; i++) sum += dayRate(plan, x, t + i * D);
  return sum;
}
const dayRate = (plan: Plan, x: Params, t: number) => {
  const p = periodOf(t, plan.grain);
  return rateOf(plan, x.sku, x.site, p) / periodDays(p, plan.grain);
};
export default planning;
