// Monthly integrated business planning (#715). Decisions and sign-offs are projected from the event log.
import type { FamilyId } from './eventfamily';
import type { ProcessCard } from './processhub';
import type { Plan, PlanLine } from './demand';
import type { Gap, GapOption } from './supplyplan';

export const IBP_STAGES = ['data close', 'demand review', 'supply review', 'pre-S&OP', 'executive S&OP'] as const;
export type IbpStage = typeof IBP_STAGES[number];
export const IBP_METRICS = ['service', 'stock', 'cost', 'capacity', 'carbon'] as const;
export type IbpMetric = typeof IBP_METRICS[number];
export interface Band { mid: number; lo: number; hi: number; unit: string; basis: string }
export type ScenarioFigures = Partial<Record<IbpMetric, Band>>;
export interface StageAssignment { stage: IbpStage; owner: string; dueAt: number }
export interface IbpScenario { id: string; title: string; kind: 'consensus' | 'supply option' | 'twin'; sourceRef: string; assumptions: string; figures: ScenarioFigures; volume?: { clientId: string; percent: number; assumption: string } }
export interface IbpAssumption { id: string; text: string; owner: string; sourceRef: string; affects: string }
export interface IbpDecision { scenarioId: string; owner: string; action: string; dueAt: number; note: string; by: string; at: number; signedBy?: string; signedAt?: number }
export interface IbpOutcome { metric: IbpMetric; value: number; unit: string; sourceRef: string; note: string; by: string; at: number }
export interface IbpCycle { id: string; month: string; scope: string; approver: string; stages: StageAssignment[]; done: Partial<Record<IbpStage, { by: string; at: number }>>; assumptions: IbpAssumption[]; scenarios: IbpScenario[]; decision?: IbpDecision; outcomes: IbpOutcome[]; simulated: boolean }
export type IbpCycleEvent =
  | { type: 'IBP_CYCLE_OPENED'; cycleId: string; month: string; scope: string; approver: string; stages: StageAssignment[]; simulated: boolean }
  | { type: 'IBP_ASSUMPTION_ADDED'; cycleId: string; assumption: IbpAssumption }
  | { type: 'IBP_SCENARIO_SAVED'; cycleId: string; scenario: IbpScenario }
  | { type: 'IBP_STAGE_COMPLETED'; cycleId: string; stage: IbpStage }
  | { type: 'IBP_DECISION_RECORDED'; cycleId: string; scenarioId: string; owner: string; action: string; dueAt: number; note: string }
  | { type: 'IBP_SIGNED_OFF'; cycleId: string }
  | { type: 'IBP_OUTCOME_RECORDED'; cycleId: string; metric: IbpMetric; value: number; unit: string; sourceRef: string; note: string };
export const IBP_CYCLE_EVENT_FAMILY: Record<IbpCycleEvent['type'], FamilyId> = {
  IBP_CYCLE_OPENED: 'automation', IBP_ASSUMPTION_ADDED: 'automation', IBP_SCENARIO_SAVED: 'automation',
  IBP_STAGE_COMPLETED: 'automation', IBP_DECISION_RECORDED: 'automation', IBP_SIGNED_OFF: 'automation', IBP_OUTCOME_RECORDED: 'automation',
};
const txt = (v: unknown, n = 200) => typeof v === 'string' ? v.trim().slice(0, n) : '';
const dateOk = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 8640000000000000;
const monthOk = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
export function bandOk(v: Band | undefined): boolean {
  return !!v && [v.mid, v.lo, v.hi].every(Number.isFinite) && v.lo <= v.mid && v.mid <= v.hi && !!txt(v.unit, 30) && !!txt(v.basis, 300);
}
export function scenarioProblem(s: IbpScenario): string | null {
  if (!s || !txt(s.id, 100) || !txt(s.title) || !txt(s.sourceRef) || !txt(s.assumptions, 400) || !['consensus', 'supply option', 'twin'].includes(s.kind)) return 'Give the scenario a name, source and assumptions.';
  if (s.volume && (!txt(s.volume.clientId, 100) || !Number.isFinite(s.volume.percent) || s.volume.percent < -50 || s.volume.percent > 100 || !txt(s.volume.assumption, 400))) return 'Volume change needs a client, an assumption and a percentage from -50 to 100.';
  if (!s.figures || Object.entries(s.figures).some(([key, v]) => !IBP_METRICS.includes(key as IbpMetric) || !bandOk(v))) return 'Each figure needs a low, middle and high value, a unit and its basis.';
  for (const [key, b] of Object.entries(s.figures)) {
    if ((key === 'service' || key === 'capacity') && (b.lo < 0 || b.hi > 100)) return 'Service and capacity percentages must be between 0 and 100.';
    if ((key === 'stock' || key === 'carbon') && b.lo < 0) return 'Stock and carbon cannot be negative.';
  }
  return null;
}
export function cycleProblem(e: Extract<IbpCycleEvent, { type: 'IBP_CYCLE_OPENED' }>): string | null {
  if (!txt(e.cycleId, 100) || !monthOk(e.month) || !txt(e.scope, 120) || !txt(e.approver, 120)) return 'Give the month, team or client, and named approver.';
  if (!Array.isArray(e.stages) || e.stages.length !== IBP_STAGES.length || e.stages.some((s, i) => s.stage !== IBP_STAGES[i] || !txt(s.owner, 120) || !dateOk(s.dueAt))) return 'Give each stage an owner and due date in order.';
  return null;
}
/** Returns why a stage cannot be completed. The executive stage follows sign-off. */
export function stageProblem(c: IbpCycle, stage: IbpStage, actor: string): string | null {
  const i = IBP_STAGES.indexOf(stage);
  if (i < 0) return 'Unknown stage.';
  if (c.done[stage]) return 'Already completed.';
  if (c.stages[i]?.owner !== actor) return 'Only the named owner can complete this stage.';
  if (IBP_STAGES.slice(0, i).some((s) => !c.done[s])) return 'Complete earlier stages first.';
  if (stage === 'executive S&OP' && !c.decision?.signedAt) return 'The named approver must sign the decision first.';
  return null;
}
export function decisionProblem(c: IbpCycle, scenarioId: string, owner: string, action: string, dueAt: number): string | null {
  if (c.decision?.signedAt) return 'The signed decision is locked.';
  if (IBP_STAGES.slice(0, 4).some((s) => !c.done[s])) return 'Complete the first four stages before recording a decision.';
  if (!c.scenarios.some((s) => s.id === scenarioId) || !txt(owner) || !txt(action, 400) || !dateOk(dueAt)) return 'Choose a recorded scenario and give the action, owner and due date.';
  return null;
}
type Raw = { type: string; actor: string; recordedAt: number } & Record<string, unknown>;
/** Revalidate the log: direct writes cannot bypass the sequence or named approver. */
export function projectIbpCycles(events: readonly { type: string; actor: string; recordedAt: number }[]): Map<string, IbpCycle> {
  const out = new Map<string, IbpCycle>();
  for (const raw of events) {
    const e = raw as unknown as Raw, id = txt(e.cycleId, 100); if (!id || !dateOk(e.recordedAt)) continue;
    if (e.type === 'IBP_CYCLE_OPENED') {
      const opened = e as unknown as Extract<IbpCycleEvent, { type: 'IBP_CYCLE_OPENED' }>;
      if (!out.has(id) && !cycleProblem(opened) && ![...out.values()].some((c) => c.month === opened.month && c.scope === opened.scope)) out.set(id, { id, month: opened.month, scope: txt(opened.scope, 120), approver: txt(opened.approver, 120), stages: opened.stages.map((s) => ({ ...s })), done: {}, assumptions: [], scenarios: [], outcomes: [], simulated: opened.simulated === true });
      continue;
    }
    const c = out.get(id); if (!c) continue;
    if (e.type === 'IBP_ASSUMPTION_ADDED' && !c.decision?.signedAt) {
      const a = e.assumption as IbpAssumption; if (a && txt(a.id) && txt(a.text) && txt(a.owner) && txt(a.sourceRef) && txt(a.affects) && !c.assumptions.some((x) => x.id === a.id)) c.assumptions.push({ id: txt(a.id), text: txt(a.text, 400), owner: txt(a.owner), sourceRef: txt(a.sourceRef), affects: txt(a.affects) });
    } else if (e.type === 'IBP_SCENARIO_SAVED' && !c.decision?.signedAt) {
      const s = e.scenario as IbpScenario; if (scenarioProblem(s)) continue;
      const i = c.scenarios.findIndex((x) => x.id === s.id);
      if (i >= 0 && c.scenarios[i].kind !== s.kind) continue;
      if (i < 0 && (c.scenarios.length >= 4 || (s.kind === 'consensus' && c.scenarios.some((x) => x.kind === 'consensus')) || (s.kind !== 'consensus' && c.scenarios.filter((x) => x.kind !== 'consensus').length >= 3))) continue;
      const safe = { ...s, ...(s.volume ? { volume: { clientId: txt(s.volume.clientId, 100), percent: s.volume.percent, assumption: txt(s.volume.assumption, 400) } } : {}), figures: Object.fromEntries(Object.entries(s.figures).map(([k, v]) => [k, { ...v }])) };
      if (i < 0) c.scenarios.push(safe); else c.scenarios[i] = safe;
    } else if (e.type === 'IBP_STAGE_COMPLETED') {
      const stage = e.stage as IbpStage; if (!stageProblem(c, stage, e.actor)) c.done[stage] = { by: e.actor, at: e.recordedAt };
    } else if (e.type === 'IBP_DECISION_RECORDED') {
      const scenarioId = txt(e.scenarioId), owner = txt(e.owner), action = txt(e.action, 400), dueAt = e.dueAt as number;
      if (!decisionProblem(c, scenarioId, owner, action, dueAt)) c.decision = { scenarioId, owner, action, dueAt, note: txt(e.note, 400), by: e.actor, at: e.recordedAt };
    } else if (e.type === 'IBP_SIGNED_OFF' && c.decision && !c.decision.signedAt && e.actor === c.approver && e.recordedAt >= c.decision.at) {
      c.decision.signedBy = e.actor; c.decision.signedAt = e.recordedAt;
    } else if (e.type === 'IBP_OUTCOME_RECORDED' && c.decision?.signedAt && e.recordedAt >= c.decision.signedAt) {
      const metric = e.metric as IbpMetric, value = e.value as number, unit = txt(e.unit, 30), sourceRef = txt(e.sourceRef);
      if (IBP_METRICS.includes(metric) && Number.isFinite(value) && unit && sourceRef) c.outcomes.push({ metric, value, unit, sourceRef, note: txt(e.note, 400), by: e.actor, at: e.recordedAt });
    }
  }
  return out;
}
/** Last signed earlier cycle for the same client or team. */
export function previousCycle(cycles: Iterable<IbpCycle>, c: IbpCycle): IbpCycle | undefined {
  return [...cycles].filter((p) => p.scope === c.scope && p.month < c.month && p.decision?.signedAt).sort((a, b) => b.month.localeCompare(a.month))[0];
}
/** The queues the IBP cycle picker filters by (#1976): the same decision and signed facts each cycle states.
 * Awaiting sign-off is a recorded decision nobody has signed; a cycle with no decision yet is in neither that
 * nor the signed queue, and needs attention (not signed yet) and signed partition the list. */
export type IbpCycleQueue = 'attention' | 'awaiting' | 'undecided' | 'signed' | 'all';
export function filterCycles(cycles: IbpCycle[], queue: IbpCycleQueue): IbpCycle[] {
  if (queue === 'all') return cycles;
  if (queue === 'signed') return cycles.filter((c) => !!c.decision?.signedAt);
  if (queue === 'awaiting') return cycles.filter((c) => !!c.decision && !c.decision.signedAt);
  if (queue === 'undecided') return cycles.filter((c) => !c.decision);
  return cycles.filter((c) => !c.decision?.signedAt);
}
/** A scenario is scoped to one plan line: no adding unlike SKU units. */
export function consensusScenario(plan: Plan, line: PlanLine): IbpScenario {
  return { id: 'consensus', title: 'Consensus plan', kind: 'consensus', sourceRef: `Demand run ${plan.runId}, ${line.key}, ${line.period}`, assumptions: `Demand ${line.final} units, range ${line.finalLo} to ${line.finalHi}; ${plan.status} plan. Other figures not provided by the demand plan.`, figures: {} };
}
export function optionScenario(g: Gap, o: GapOption): IbpScenario {
  return { id: `option:${g.id}:${o.kind}`, title: `${o.label}: ${g.site}, ${g.period}`, kind: 'supply option', sourceRef: `Supply gap ${g.id}`, assumptions: `${o.assumption}; ${o.covers} units covered. Incremental option cost only, not total plan cost.`, figures: { cost: { mid: o.costInr, lo: o.costLo, hi: o.costHi, unit: 'INR incremental', basis: o.assumption } } };
}
export function ibpCycleCard(health: string, attention: boolean): ProcessCard {
  return { id: 'ibp-monthly-cycle', issue: 715, title: 'IBP monthly cycle', framework: 'Integrated business planning: agree demand and supply, compare scenarios, and record a decision and sign-off.', what: 'A monthly team or client cycle, with stage owners, assumptions, scenarios and the next cycle’s outcomes.', stages: [...IBP_STAGES], route: 'analytics', click: ['IBP monthly cycle'], academyTrack: 'ibp-cycle', health, attention };
}

/** A saved cycle scenario is an estimate for one named client, not a change to actuals. */
export function cycleMoneyScenario(c: IbpCycle, s: IbpScenario): import('./planmoney').MoneyScenario | null {
  if (scenarioProblem(s) || !s.volume) return null;
  return { id: `${c.id}:${s.id}`, label: s.title, volumePct: s.volume.percent, clientId: s.volume.clientId, source: `IBP cycle ${c.month}, ${c.scope}; ${s.sourceRef}; assumption: ${s.volume.assumption}` };
}
