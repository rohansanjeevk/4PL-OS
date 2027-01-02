// Live status for the Processes hub (#728): for each live stage of each process, how many items sit in it, how many
// are overdue and how many wait on a person's decision, all counted from the existing projections; then where the
// process stands and its health. Counts only: no money, rate or estimate is worked out here, so nothing measured
// and estimated is mixed, and no figure is defined a second way. Coming stages get no figures.
//
// A module that turns its process live adds a `figures` entry below, keyed by the process id in processes.ts.
import type { ExceptionState, KernelEvent, ShipmentState } from './types';
import type { OrderState, LoadState } from './orders';
import type { InvoiceState } from './audit';
import type { ClientInvoiceState } from './billing';
import type { PlanState } from './ops';
import type { ClaimState } from './claims';
import { projectRecoveries, isOpen, chaseDue } from './recovery';
import { projectPay } from './payables';
import { projectDemand } from './demand';
import { projectSupplyPlan } from './supplyplan';
import { horizonFigures, projectLongPlan } from './longplan';
import { projectReplan } from './replanseam';
import { projectTdabc } from './costserve';
import { adoptedPolicies, projectStockPolicy } from './stockpolicy';
import { projectBudget } from './budget';
import { projectIbpCycles } from './ibpcycle';
import { bridge as soeBridge, plannedWeeks, projectSoe } from './soe';
import { clientLifeViews, projectClientLife } from './clientlife';
import { contractRegister, projectContractLife } from './contractlife';
import { projectRisk, registerFlags } from './risk';
import { projectCapa } from './capa';
import { categoryRows, projectCategoryRisk, sourcingCalendar, tenderSavings } from './category';
import { spendLines } from './spend';
import { projectDecarbon, TEAM_SCOPE } from './decarbon';
import { MASTER_DOMAINS, projectMasterGovernance } from './masterdata';
import { CLIENTS } from './ref';
import type { CardState } from './audit';
import type { RfqState } from './rfq';
import type { ContractState } from './clientcontract';
import { PROCESSES, type ProcessDef } from './processes';

/** What the hub reads: the kernel's projections, passed in so a test can build them without the kernel. */
export interface ProcessFacts {
  now: number;
  events: readonly KernelEvent[];
  shipments: readonly ShipmentState[];
  exceptions: readonly ExceptionState[];
  orders: readonly OrderState[];
  loads: readonly LoadState[];
  invoices: readonly InvoiceState[];
  clientInvoices: readonly ClientInvoiceState[];
  plans: readonly PlanState[];
  claims: readonly ClaimState[];
  /** rate cards on file */
  rateCards: number;
  /** the rate cards themselves, lane tenders and client contracts, for the modules that read them (#796); absent
   *  means none on file */
  cards?: Map<string, CardState>;
  rfqs?: Map<string, RfqState>;
  clientContracts?: Map<string, ContractState>;
}

/** One stage's figures. `count` is what sits in the stage now, with its unit; a cycle stage says whether it is done. */
export interface StageFigures {
  count?: number;
  unit?: string;
  overdue?: number;
  waiting?: number;
  done?: boolean;
  note?: string;
}

export interface StageStatus extends StageFigures {
  id: string;
  label: string;
  coming?: number;
  overdue: number;
  waiting: number;
}

export type Health = 'attention' | 'in hand' | 'not started' | 'coming';
export interface ProcessStatus {
  id: string;
  stages: StageStatus[];
  /** where the process stands: for a cycle, the first live stage not done; otherwise the first stage needing a person, or the busiest */
  current?: string;
  /** true when every live stage of a cycle is done */
  cycleDone?: boolean;
  overdue: number;
  waiting: number;
  health: Health;
  /** one plain line for the card */
  line: string;
}

const DAY = 86_400_000;
const simTag = (sim: boolean) => (sim ? ' (simulated)' : '');
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

type Figures = (x: ProcessFacts) => Record<string, StageFigures>;

/** The figures of each live process, by stage id. */
export const FIGURES: Record<string, Figures> = {
  'control-tower': (x) => {
    const open = x.exceptions.filter((e) => e.state === 'open');
    const acked = x.exceptions.filter((e) => e.state === 'acknowledged');
    const plans = x.plans.filter((p) => !p.decided);
    const reviewed = x.events.filter((e) => e.type === 'OPS_REVIEWED').length;
    return {
      detect: { count: open.length, unit: 'not acknowledged', overdue: open.filter((e) => e.ackDueAt < x.now).length, waiting: open.length },
      act: { count: acked.length, unit: 'being worked', overdue: acked.filter((e) => e.resolveDueAt < x.now).length },
      plan: { count: plans.length, unit: 'plans to decide', waiting: plans.length },
      review: { count: reviewed, unit: 'reviews recorded' },
    };
  },
  'order-to-delivery': (x) => {
    const open = x.orders.filter((o) => o.status === 'Open');
    const by = (s: LoadState['status']) => x.loads.filter((l) => l.status === s);
    const moving = x.shipments.filter((s) => s.status !== 'Delivered' && s.status !== 'Planned');
    const delivered = x.shipments.filter((s) => s.status === 'Delivered');
    const noPod = delivered.filter((s) => !s.podUploaded);
    return {
      order: { count: open.length, unit: 'open orders', overdue: open.filter((o) => o.readyAt < x.now - DAY).length },
      plan: { count: by('Planning').length, unit: 'loads being planned' },
      tender: { count: by('Tendering').length, unit: 'loads out to tender' },
      book: { count: by('Covered').length, unit: 'covered, to book', waiting: by('Covered').length },
      move: { count: moving.length, unit: 'shipments moving' },
      prove: { count: noPod.length, unit: 'delivered without proof' },
    };
  },
  'freight-audit': (x) => {
    const rec = projectRecoveries(x.events, x.now);
    const open = rec.cases.filter(isOpen);
    const review = x.invoices.filter((i) => i.status === 'Review');
    return {
      receive: { count: review.length, unit: 'invoices to review', waiting: review.length },
      dispute: { count: x.invoices.filter((i) => i.status === 'Disputed').length, unit: 'disputed' },
      recover: { count: open.length, unit: 'cases open', overdue: open.filter((c) => chaseDue(c, x.now)).length },
      realise: { count: rec.cases.filter((c) => c.status === 'realised').length, unit: 'realised' },
    };
  },
  'procure-to-pay': (x) => {
    const pay = projectPay(x.events as KernelEvent[], x.invoices as InvoiceState[], x.clientInvoices as ClientInvoiceState[], x.now);
    const unpaid = pay.payables.filter((p) => !p.paid);
    const drafts = pay.runs.filter((r) => r.status === 'draft');
    return {
      source: { count: x.rateCards, unit: 'rate cards' },
      audit: { count: pay.inReview, unit: 'invoices in review', waiting: pay.inReview },
      run: { count: unpaid.length, unit: 'approved, not yet paid', overdue: unpaid.filter((p) => p.dueAt < x.now).length, waiting: drafts.length },
      post: { count: x.events.filter((e) => e.type === 'ACCT_EXPORTED').length, unit: 'exports made' },
    };
  },
  'order-to-cash': (x) => {
    const pay = projectPay(x.events as KernelEvent[], x.invoices as InvoiceState[], x.clientInvoices as ClientInvoiceState[], x.now);
    const owed = pay.receivables.filter((r) => r.outstandingInr > 0);
    const drafts = x.clientInvoices.filter((i) => i.status === 'draft');
    return {
      quote: { count: x.events.filter((e) => e.type === 'QUOTE_SENT').length, unit: 'quotes sent' },
      bill: { count: drafts.length, unit: 'drafts to approve', waiting: drafts.length },
      collect: { count: owed.length, unit: 'invoices outstanding', overdue: owed.filter((r) => r.dueAt < x.now).length },
      post: { count: x.events.filter((e) => e.type === 'ACCT_EXPORTED').length, unit: 'exports made' },
    };
  },
  ibp: (x) => {
    const d = projectDemand(x.events);
    const runs = [...d.runs.values()].filter((r) => r.complete).sort((a, b) => a.at - b.at);
    const last = runs.at(-1);
    const cycle = last?.cycle;
    const overrides = cycle ? [...d.overrides.keys()].filter((k) => k.startsWith(`${cycle}|${last!.grain}|`)).length : 0;
    const final = cycle ? d.finals.get(`${cycle}|${last!.grain}`) : undefined;
    const sim = d.simulated ? ' (simulated)' : '';
    return {
      history: { done: d.rows.size > 0, count: d.rows.size, unit: `sales rows${sim}` },
      forecast: { done: !!last, note: last ? `cycle ${last.cycle}, ${plural(last.series.size, 'series', 'series')}` : undefined },
      consensus: { done: !!final?.complete || (!!last && overrides > 0), count: overrides, unit: 'changes with reasons' },
      final: { done: !!final?.complete, note: final?.complete ? `final for ${final.cycle}` : last ? 'draft: not finalised' : undefined, waiting: last && !final?.complete ? 1 : 0 },
      supply: (() => {
        if (!cycle) return {};
        const sp = projectSupplyPlan(x.events);
        const pre = `${cycle}|${last!.grain}|`;
        const commits = [...sp.commitments.entries()].filter(([k]) => k.startsWith(pre)).map(([, c]) => c);
        const chosen = [...sp.choices.keys()].filter((k) => k.startsWith(pre)).length;
        const proposed = commits.filter((c) => c.reply === 'proposed').length;
        return { done: commits.length > 0 || chosen > 0, count: commits.length, unit: `supplier replies${sp.simulated ? ' (simulated)' : ''}`, waiting: proposed };
      })(),
      inventory: (() => {
        // stock targets (#714): adopted policies feed the supply plan; a proposal waits on an admin's decision
        const sp = projectStockPolicy(x.events);
        const adopted = adoptedPolicies(sp).size;
        const waiting = [...sp.proposals.values()].filter((p) => !sp.decisions.has(p.id)).length;
        return { done: adopted > 0, count: adopted, unit: `targets adopted${simTag(sp.simulated)}`, waiting };
      })(),
      signoff: (() => {
        // the monthly cycle (#715): cycles from this one on, signed off by their named approver; a decision not yet signed waits
        const cs = [...projectIbpCycles(x.events).values()].filter((c) => !cycle || c.month >= cycle);
        const signed = cs.filter((c) => !!c.decision?.signedAt).length;
        return { done: signed > 0, count: signed, unit: `cycles signed off${simTag(cs.some((c) => c.simulated))}`, waiting: cs.filter((c) => c.decision && !c.decision.signedAt).length };
      })(),
      money: (() => {
        if (!cycle) return {};
        // plan in money (#716): months from the cycle on that have a freight budget to set the plan against
        const months = new Set([...projectBudget(x.events).values()].filter((l) => l.month >= cycle && (l.scope === 'book' || l.scope === 'client')).map((l) => l.month));
        return { done: months.size > 0, count: months.size, unit: 'plan months with a freight budget' };
      })(),
      // the long horizon (#718): a signed plan version; versions newer than the signed one wait on their approver
      horizon: horizonFigures(projectLongPlan(x.events)),
    };
  },
  replan: (x) => {
    const st = projectReplan(x.events);
    const watched = x.loads.filter((l) => l.status === 'Planning' && !!l.trip && l.legs.every((g) => g.tenders.length === 0));
    const open = st.proposals.filter((p) => p.status === 'open');
    return {
      plan: { count: watched.length, unit: 'trips watched' },
      propose: { count: open.length, unit: 'proposals open', waiting: open.length },
      decide: { count: st.proposals.length - open.length, unit: 'decided' },
    };
  },
  'cost-to-serve': (x) => {
    const t = projectTdabc(x.events as KernelEvent[]);
    const delivered = x.shipments.filter((s) => s.status === 'Delivered').length;
    return {
      measure: { done: delivered > 0, count: delivered, unit: 'delivered shipments measured' },
      rates: { done: t.setByAdmin, note: t.setByAdmin ? 'set by an admin, with sources' : 'still stated assumptions', waiting: t.setByAdmin ? 0 : 1 },
    };
  },
  soe: (x) => {
    const st = projectSoe(x.events);
    const week = plannedWeeks(st)[0];
    const gaps = week ? (soeBridge(st, week)?.gaps ?? []) : [];
    const answered = new Set([...st.actions.values()].filter((a) => a.week === week && a.gapKey).map((a) => a.gapKey));
    const open = [...st.actions.values()].filter((a) => a.status === 'open');
    return {
      compare: { done: !!week, count: st.plans.size, unit: `weeks planned${simTag(st.simulated)}`, note: week ? `latest: week of ${week}` : undefined },
      gaps: week ? { count: gaps.length, unit: 'gaps past threshold, latest week', waiting: gaps.filter((g) => !answered.has(g.id)).length } : {},
      actions: { count: open.length, unit: 'actions open', overdue: open.filter((a) => a.dueAt < x.now).length },
      carry: { count: st.decisions.size, unit: 'decisions logged' },
    };
  },
  'client-lifecycle': (x) => {
    const views = clientLifeViews({ clientIds: CLIENTS.map((c) => c.id), state: projectClientLife(x.events as KernelEvent[]), contracts: x.clientContracts ?? new Map(), now: x.now });
    const at = (...stages: string[]) => views.filter((v) => stages.includes(v.stage) && v.stageSource !== 'not started');
    const sim = simTag(views.some((v) => v.simulated));
    const run = at('run', 'hypercare', 'renewal');
    const renew = at('renewal', 'exit');
    return {
      design: { count: at('design', 'proposal', 'contract').length, unit: `clients in design to contract${sim}` },
      implement: { count: at('implementation', 'hypercare').length, unit: `clients implementing or in hypercare${sim}` },
      run: {
        count: at('run').length,
        unit: `clients in run${sim}`,
        overdue: run.reduce((n, v) => n + v.due.filter((d) => d.overdueDays > 0).length, 0),
        waiting: views.reduce((n, v) => n + v.changes.filter((c) => c.status === 'proposed').length, 0),
      },
      renew: { count: renew.length, unit: 'clients renewing or exiting', overdue: views.filter((v) => v.renewal && (v.renewal.state === 'notice passed' || v.renewal.state === 'ended') && v.stage !== 'exit').length },
    };
  },
  contracts: (x) => {
    const register = contractRegister({ clientContracts: x.clientContracts ?? new Map(), rateCards: [...(x.cards?.values() ?? [])], state: projectContractLife(x.events as KernelEvent[]), now: x.now });
    const obligations = register.flatMap((r) => r.obligations).filter((o) => o.state !== 'done');
    const notice = register.filter((r) => r.renewal && r.renewal.state !== 'ok');
    return {
      register: { count: register.length, unit: 'contracts on the register' },
      obligations: { count: obligations.length, unit: 'obligations open', overdue: obligations.filter((o) => o.state === 'overdue').length },
      missed: { note: 'flags read from the audit detectors on the screen' },
      renew: { count: notice.length, unit: 'notice due, passed or ended', overdue: notice.filter((r) => r.renewal!.state === 'notice passed').length },
    };
  },
  risk: (x) => {
    const st = projectRisk(x.events as KernelEvent[]);
    const flags = registerFlags(st, x.now);
    const open = st.entries.filter((r) => r.status !== 'closed');
    const sim = simTag(open.some((r) => r.simulated));
    return {
      register: { count: open.length, unit: `risks open${sim}`, note: `${flags.byBand.extreme + flags.byBand.high} high or extreme` },
      playbook: { count: st.playbooks.length, unit: 'playbooks', waiting: flags.uncovered.length, note: flags.uncovered.length ? `${plural(flags.uncovered.length, 'high risk')} without one` : undefined },
      stress: { note: 'run on the screen, with its assumptions' },
      review: { count: open.filter((r) => r.reviewAt != null).length, unit: 'with a review date', overdue: flags.overdueReviews.length },
    };
  },
  quality: (x) => {
    const cases = [...projectCapa(x.events).values()];
    const sim = simTag(cases.some((c) => c.simulated));
    const actions = cases.flatMap((c) => c.actions);
    const open = actions.filter((a) => a.closedAt == null);
    const toCheck = cases.filter((c) => !c.review && c.actions.length > 0 && c.actions.every((a) => a.closedAt != null));
    return {
      raise: { count: cases.length, unit: `quality cases${sim}` },
      cause: { count: cases.filter((c) => c.whys.length > 0).length, unit: 'with a root cause', waiting: cases.filter((c) => !c.whys.length).length },
      act: { count: open.length, unit: 'actions open', overdue: open.filter((a) => a.dueAt < x.now).length },
      check: { count: cases.filter((c) => !!c.review).length, unit: 'effectiveness checks', waiting: toCheck.length },
    };
  },
  spend: (x) => {
    const ships = new Map(x.shipments.map((s) => [s.id, s]));
    const lines = spendLines(x.invoices as InvoiceState[], ships);
    const overrides = projectCategoryRisk(x.events as KernelEvent[]);
    const rows = categoryRows(lines, ships, overrides);
    const cards = x.cards ?? new Map<string, CardState>();
    const rfqs = [...(x.rfqs?.values() ?? [])];
    const cal = sourcingCalendar(cards.values(), rfqs, lines, x.now);
    const due = cal.filter((c) => c.status === 'overdue' || c.status === 'no-contract');
    return {
      spend: { count: rows.length, unit: 'categories with approved spend' },
      position: { count: overrides.size, unit: 'risks set by a person', note: rows.length ? 'the rest derived from concentration' : undefined },
      source: { count: due.length, unit: 'lanes to tender now', overdue: cal.filter((c) => c.status === 'overdue').length },
      savings: { count: tenderSavings(rfqs, cards, lines).length, unit: 'awarded lane shares tracked' },
    };
  },
  decarbonisation: (x) => {
    const st = projectDecarbon(x.events as KernelEvent[]);
    const team = st.targets.get(TEAM_SCOPE);
    const chosen = [...st.chosen.values()].reduce((n, s) => n + s.size, 0);
    return {
      target: { done: st.targets.size > 0, count: st.targets.size, unit: 'targets recorded', note: team ? `team: cut ${team.cutPct}% by ${team.targetYear}` : 'no team target recorded yet' },
      levers: { done: chosen > 0, count: chosen, unit: 'levers chosen' },
      progress: { note: team ? 'read on the screen, measured and estimated apart' : undefined },
    };
  },
  'master-data': (x) => {
    const g = projectMasterGovernance(x.events as KernelEvent[]);
    const waiting = g.proposals.filter((p) => p.status === 'proposed').length;
    return {
      own: { count: g.owners.size, unit: `of ${MASTER_DOMAINS.length} domains owned`, note: g.owners.size < MASTER_DOMAINS.length ? `${MASTER_DOMAINS.length - g.owners.size} without an owner` : undefined },
      validate: { count: g.directWrites.length, unit: 'direct writes to review' },
      approve: { count: waiting, unit: 'proposals waiting', waiting },
      merge: { count: g.merges.length, unit: 'duplicates merged' },
    };
  },
};

/** One process's status. A coming process, or a stage of a planned module, gets none. */
export function processStatus(def: ProcessDef, x: ProcessFacts): ProcessStatus {
  const figs = def.status === 'live' ? (FIGURES[def.id]?.(x) ?? {}) : {};
  const stages: StageStatus[] = def.stages.map((s) => {
    const f = s.coming ? {} : (figs[s.id] ?? {});
    return { id: s.id, label: s.label, ...(s.coming ? { coming: s.coming } : {}), ...f, overdue: f.overdue ?? 0, waiting: f.waiting ?? 0 };
  });
  const overdue = stages.reduce((a, s) => a + s.overdue, 0);
  const waiting = stages.reduce((a, s) => a + s.waiting, 0);
  if (def.status === 'coming') return { id: def.id, stages, overdue: 0, waiting: 0, health: 'coming', line: `Planned (#${def.issue}): its stages, live status and track appear here once its module registers them.` };
  const live = stages.filter((s) => !s.coming);
  let current: string | undefined;
  let cycleDone: boolean | undefined;
  if (def.cycle) {
    const next = live.find((s) => !s.done);
    current = next?.id;
    cycleDone = !next;
  } else current = (live.find((s) => s.overdue > 0) ?? live.find((s) => s.waiting > 0) ?? [...live].sort((a, b) => (b.count ?? 0) - (a.count ?? 0)).find((s) => (s.count ?? 0) > 0))?.id;
  const started = live.some((s) => (s.count ?? 0) > 0 || s.done);
  const health: Health = overdue + waiting > 0 ? 'attention' : started ? 'in hand' : 'not started';
  const at = stages.find((s) => s.id === current)?.label;
  const line =
    health === 'not started'
      ? 'Nothing in it yet in this workspace.'
      : [
          def.cycle ? (cycleDone ? 'This cycle: every live stage done' : `This cycle: at “${at}”`) : at ? `Most pressing: “${at}”` : '',
          overdue ? `${overdue} overdue` : '',
          waiting ? `${plural(waiting, 'decision')} waiting` : '',
        ]
          .filter(Boolean)
          .join(' · ');
  return { id: def.id, stages, current, cycleDone, overdue, waiting, health, line };
}

export const allStatus = (x: ProcessFacts, defs: readonly ProcessDef[] = PROCESSES) => defs.map((d) => processStatus(d, x));
