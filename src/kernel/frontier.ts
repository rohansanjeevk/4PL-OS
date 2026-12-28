// The trade-off frontier for an ops plan (#244): what each extra rupee of moves buys.
//
//   points      for a range of budgets, from nothing up to twice the incident's budget, the exact selector
//               (select.ts) picks the best set of the moves the twin priced, by the same rule the room uses;
//               each distinct set is then run jointly through the twin for its expected late deliveries and
//               exposure. Every point is a real selection, never an interpolation
//   frontier    a point is on the frontier when no other point costs no more and leaves fewer late deliveries
//   choosing    a person may pick a point within the incident's budget; that records a revised plan, which is
//               approved like any other (rule 4). A point over the budget is shown, not offered
import type { Plan, PlanAction, Forecast, Msg } from './ops';
import { worthByRule } from './ops';
import { asPlanned, setItems } from './jointmoves';
import { exact, type Item } from './select';

export const STEPS = 9;
export interface Outcome {
  late: number; // expected late deliveries
  exposure: number; // INR
  co2Kg?: number; // the moves' extra emissions, an estimate
  perShip?: Plan['perShip']; // each shipment's chances with this set
  runs?: { late: number[]; cost: number[] }; // late deliveries and cost of lateness in each future, for ranges (planpaths.ts)
}
export interface FrontierPoint extends Outcome {
  budget: number;
  ids: string[];
  cost: number;
  net: number; // exposure avoided against doing nothing, less the cost
  within: boolean;
  chosen: boolean; // the plan's own set
  onFrontier: boolean;
}
const keyOf = (ids: string[]) => [...ids].sort().join(',');

/** The candidate moves as items, valued the way the room values them. */
const choice = (plan: Plan) => setItems(plan.candidates ?? [], plan.sets ?? [], worthByRule);
export const itemsOf = (plan: Plan): Item[] => choice(plan).items;
export function frontier(plan: Plan, run: (ids: string[]) => Outcome, steps = STEPS): FrontierPoint[] {
  const { items, movesOf } = choice(plan);
  const cap = new Map((plan.resources ?? []).map((r) => [r.id, r.cap]));
  const capacity = (r: string) => cap.get(r) ?? Infinity;
  const total = items.reduce((a, x) => a + x.cost, 0);
  const top = Math.min(total, plan.budgetInr * 2);
  const budgets = [...new Set([0, plan.budgetInr, ...Array.from({ length: steps }, (_, i) => Math.round((top * (i + 1)) / steps))])].sort((a, b) => a - b);
  const sets = new Map<string, { ids: string[]; budget: number }>();
  for (const b of budgets) {
    const sel = exact(items, { budget: b, capacity }, { maxMs: 150 });
    const ids = movesOf(sel.ids).map((m) => m.id);
    const k = keyOf(ids);
    if (!sets.has(k)) sets.set(k, { ids, budget: b });
  }
  const own = keyOf(plan.actions.map((a) => a.id));
  if (!sets.has(own)) sets.set(own, { ids: plan.actions.map((a) => a.id), budget: plan.budgetInr });
  const base = run([]);
  const byId = new Map((plan.candidates ?? []).map((c) => [c.id, c]));
  const pts: FrontierPoint[] = [...sets.entries()].map(([k, s]) => {
    const o = s.ids.length ? run(s.ids) : base;
    const cost = s.ids.reduce((a, id) => a + (byId.get(id)?.costInr ?? 0), 0);
    return { ...o, budget: s.budget, ids: s.ids, cost, net: base.exposure - o.exposure - cost, within: cost <= plan.budgetInr + 1e-6, chosen: k === own, onFrontier: false };
  });
  pts.sort((a, b) => a.cost - b.cost || a.late - b.late);
  let best = Infinity;
  for (const p of pts) if (p.late < best - 1e-9) ((p.onFrontier = true), (best = p.late));
  return pts;
}

/** A revised plan with the moves of a point a person picked. Over the budget it is refused. */
export function revisedPlan(plan: Plan, p: FrontierPoint, who: string, t: number): Plan {
  if (!p.within) throw new Error(`That set costs more than the plan's budget of ${Math.round(plan.budgetInr)} INR`);
  const byId = new Map((plan.candidates ?? []).map((c) => [c.id, c]));
  const actions: PlanAction[] = asPlanned(p.ids.map((id) => byId.get(id)!), plan.sets ?? []).map((a) => ({ ...a, by: 'lead' as const, reason: `Chosen from the trade-off by ${who}`, ...(a.avoidedInr < a.costInr ? { protects: true as const } : {}) }));
  const forecast: Forecast = { ...plan.forecast, latePlan: +p.late.toFixed(1), exposurePlan: Math.round(p.exposure), costInr: Math.round(p.cost) };
  const n = (plan.revises ? Number(plan.ref.split('-r')[1] ?? 1) : 0) + 1;
  const msg: Msg = { agent: 'lead', at: t, byRule: true, text: `Revised from the trade-off by ${who}: ${actions.length} moves for ₹${Math.round(p.cost).toLocaleString('en-IN')}, expected late deliveries ${plan.forecast.lateBase} → ${forecast.latePlan}.` };
  return { ...plan, id: `${plan.revises ?? plan.id}-r${t.toString(36)}`, ref: `${plan.ref.split('-r')[0]}-r${n}`, createdAt: t, by: who, revises: plan.revises ?? plan.id, actions, forecast, transcript: [...plan.transcript, msg], selection: undefined, perShip: p.perShip ?? plan.perShip };
}
