// Branches 2 (#1381): what was decided in a branch, as a person would read it, and bringing a decision back. A decision
// comes back as a fresh proposal in the original workspace, through the command a person would use, after it has been
// checked again against today's facts: one that no longer fits is refused with the reason. Nothing is copied as a
// finished fact, a branch's approval is not carried over, and a simulated event can never be picked.
import type { KernelEvent, StoredDoc } from './types';
import { change, MEASURES, VERDICT_TEXT, type Cell, type Row } from './metrics';
import type { LoadPlan, LoadState, OrderState } from './orders';
import type { Plan } from './ops';
import type { BranchInfo } from './providers/branch';
import type { Workspace } from './work';

export type DecisionKind = 'load' | 'plan';

export interface Decision {
  id: string;
  /** what can be brought back; `null` for a decision that is listed but cannot come back yet */
  kind: DecisionKind | null;
  /** as a person would read it */
  text: string;
  at: number;
  by: string;
  /** a simulated decision is listed so nobody wonders where it went, and can never be picked */
  simulated: boolean;
  /** why it cannot be brought back, when it cannot */
  never?: string;
  load?: LoadPlan;
  plan?: Plan;
}

/** The events written in the branch itself (its own layer), oldest first. */
export function branchOwnEvents(layer: Map<string, Record<string, unknown> | null>): KernelEvent[] {
  const out: KernelEvent[] = [];
  for (const [path, data] of layer) {
    if (!path.startsWith('events/') || !data) continue;
    const d = data as unknown as StoredDoc;
    if (d.kind === 'event' && d.event) out.push(d.event);
    else if (d.kind === 'batch' && Array.isArray(d.events)) out.push(...d.events);
  }
  return out.sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1));
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const isSim = (e: KernelEvent) => e.source === 'sim' || e.actor === 'sim';

/** The decisions made in a branch, as a person would read them. `name` turns a person's id into a name. */
export function branchDecisions(own: readonly KernelEvent[], name: (id: string) => string = (x) => x): Decision[] {
  const out: Decision[] = [];
  const cancelled = new Set<string>();
  for (const e of own) if (e.type === 'LOAD_CANCELLED') cancelled.add((e as Extract<KernelEvent, { type: 'LOAD_CANCELLED' }>).loadId);
  for (const e of own) {
    const by = name(e.actor);
    if (e.type === 'LOAD_PLANNED') {
      const load = (e as Extract<KernelEvent, { type: 'LOAD_PLANNED' }>).load;
      if (cancelled.has(load.id)) continue;
      // the person's choice of orders for one load is a decision; the carriers that answered it in the branch were simulated
      const simulated = isSim(e);
      out.push({
        id: e.id,
        kind: simulated ? null : 'load',
        text: `Put ${plural(load.orderIds.length, 'order')} on one load (${load.ref}), ${load.equipment.label}`,
        at: e.recordedAt,
        by,
        simulated,
        ...(simulated ? { never: 'Made by the simulator: it stays in the branch.' } : {}),
        load,
      });
    } else if (e.type === 'OPS_PLAN') {
      const plan = (e as Extract<KernelEvent, { type: 'OPS_PLAN' }>).plan;
      const simulated = isSim(e);
      out.push({
        id: e.id,
        kind: simulated ? null : 'plan',
        text: `A recovery plan for ${plan.incidentTitle}: ${plural(plan.actions.length, 'move')} on ${plural(new Set(plan.actions.map((a) => a.sid)).size, 'shipment')}`,
        at: e.recordedAt,
        by,
        simulated,
        ...(simulated ? { never: 'Made by the simulator: it stays in the branch.' } : {}),
        plan,
      });
    } else if (isSim(e)) {
      continue; // the simulator's own steps are what happened in the branch, not decisions
    }
  }
  return out;
}

/** What today's workspace holds, for checking a decision again. */
export interface Today {
  workspace: Workspace;
  inBranch: boolean;
  orders: Map<string, OrderState>;
  loads: Map<string, LoadState>;
  /** open exceptions, by id */
  openExceptions: Set<string>;
  /** shipments not yet delivered, by id */
  openShipments: Set<string>;
  /** lanes known today */
  lanes: Set<string>;
}

/** Why a decision cannot be brought back today, or null when it still fits. */
/** `movedOn`: how far the branch's clock was moved on, in milliseconds (0 when it never was). */
export function stillFits(d: Decision, b: Pick<BranchInfo, 'from'> & { movedOn?: number }, t: Today): string | null {
  if (d.simulated || !d.kind) return d.never ?? 'This decision cannot be brought back.';
  if (t.inBranch) return 'Go back to the workspace first: a decision is brought back from there, not from another branch.';
  if (t.workspace !== b.from) return `This branch was made from the ${b.from} workspace, so its decisions go back there only.`;
  if (d.kind === 'load' && d.load) {
    const l = d.load;
    if (t.loads.has(l.id)) return `Load ${l.ref} is already in the workspace.`;
    if (!t.lanes.has(l.laneId)) return 'Its lane is not in the workspace any more.';
    for (const id of l.orderIds) {
      const o = t.orders.get(id);
      if (!o) return `Order ${id} is not in the workspace: it was made in the branch, or has gone since.`;
      if (o.status === 'Cancelled') return `Order ${o.ref} has been cancelled since the branch was made.`;
      if (o.loadId) return `Order ${o.ref} has been put on load ${t.loads.get(o.loadId)?.ref ?? o.loadId} since the branch was made.`;
    }
    return null;
  }
  if (d.kind === 'plan' && d.plan) {
    const p = d.plan;
    // its forecasts were priced in the branch; once the branch has been moved on they may rest on a future played forward
    if (b.movedOn) return 'This branch has been moved on, so the plan’s forecasts may rest on a future that was played forward, not on today. Make the plan again in the workspace.';
    const gone = p.exceptions.filter((x) => !t.openExceptions.has(x.id));
    if (p.exceptions.length && gone.length === p.exceptions.length) return 'Every exception it answered has been closed since.';
    const delivered = [...new Set(p.actions.map((a) => a.sid))].filter((sid) => !t.openShipments.has(sid));
    if (delivered.length) return `${plural(delivered.length, 'shipment')} it moves ${delivered.length === 1 ? 'is' : 'are'} no longer open: ${delivered.slice(0, 3).join(', ')}.`;
    return null;
  }
  return 'This decision cannot be brought back.';
}

export type DecisionQueue = 'fits' | 'blocked' | 'simulated' | 'all';

/** The decided-in-the-branch list queue filter (#2012, part of #564): can come back is a decision of the
 *  person’s own that still fits today, cannot is their own decision that no longer fits, simulated stays in
 *  the branch and can never be picked. `fits` is the same stillFits verdict each row states, so filter and
 *  rows never disagree. */
export function filterDecisions<T extends Pick<Decision, 'simulated'>>(list: readonly T[], queue: DecisionQueue, fits: (d: T) => boolean): T[] {
  if (queue === 'all') return [...list];
  if (queue === 'simulated') return list.filter((d) => d.simulated);
  if (queue === 'fits') return list.filter((d) => !d.simulated && fits(d));
  return list.filter((d) => !d.simulated && !fits(d));
}

/** The commands a person would use, in the original workspace. */
export interface Commands {
  planLoad: (orderIds: string[], laneId: string, opts: { simulated: boolean; autopilot: boolean }) => Promise<string>;
  savePlan: (plan: Plan) => Promise<void>;
}

/** Bring one decision back: checked again, then proposed through a person's command. Throws with the reason when it no
 *  longer fits. A plan comes back unapproved, under a new id; a load comes back planned, with no carrier, so a person
 *  still tenders and books it. Returns what was made. */
export async function bringBack(d: Decision, b: Pick<BranchInfo, 'from' | 'name'> & Partial<Pick<BranchInfo, 'id' | 'colour'>> & { movedOn?: number }, t: Today, run: Commands, me: string, now: number): Promise<string> {
  const no = stillFits(d, b, t);
  if (no) throw new Error(no);
  // into live a load comes back with real carriers only; the autopilot is never switched on from a branch
  if (d.kind === 'load' && d.load) return run.planLoad([...d.load.orderIds], d.load.laneId, { simulated: b.from === 'live' ? false : d.load.simulated, autopilot: false });
  if (d.kind === 'plan' && d.plan) {
    const id = `${d.plan.id}-from-${b.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 20)}`;
    const p: Plan = { ...JSON.parse(JSON.stringify(d.plan)), id, createdAt: now, by: me, summary: `Brought back from the branch "${b.name}". ${d.plan.summary}`, ...(b.id ? { branch: { id: b.id, name: b.name, colour: b.colour ?? '' } } : {}) };
    await run.savePlan(p);
    return id;
  }
  throw new Error('This decision cannot be brought back.');
}

// ---------- compare: the branch beside things as they stand ----------

/** The measures a branch is compared on, from `metrics.ts` (rule 9). Cost and margin are internal (rule 11), and CO2e
 *  is an estimate with its assumption stated in its definition (rule 10). */
export const COMPARE_ON = ['onTime', 'delay', 'cost', 'margin', 'co2', 'exceptions'] as const;

export interface CompareLine {
  id: string;
  name: string;
  today: Cell;
  branch: Cell;
  format: (v: number) => string;
  /** in words: a real improvement, no clear change, too few shipments to say… */
  verdict: string;
  internal: boolean;
  estimate: boolean;
}

/** The branch beside today, on the shipments each delivered since the branch left. Rows come from `buildRows`, each
 *  figure from its measure, and a difference is called real only by `change()`. */
export function compareBranch(todayRows: Row[], branchRows: Row[]): { first: string; lines: CompareLine[] } {
  const lines: CompareLine[] = [];
  for (const id of COMPARE_ON) {
    const m = MEASURES.find((x) => x.id === id);
    if (!m) continue;
    const c = change(m, branchRows, todayRows);
    lines.push({ id, name: m.name, today: m.calc(todayRows), branch: m.calc(branchRows), format: m.format, verdict: VERDICT_TEXT[c.verdict], internal: !!m.internal, estimate: !!m.estimate });
  }
  const ot = lines.find((l) => l.id === 'onTime');
  const onTime = MEASURES.find((x) => x.id === 'onTime')!;
  const v = change(onTime, branchRows, todayRows).verdict;
  const first =
    !ot || v === 'few'
      ? `Too few shipments have been delivered since the branch left to say which is better (${branchRows.length} in the branch, ${todayRows.length} today). Move the branch on, or wait.`
      : v === 'better'
        ? 'The branch delivers on time more often than things as they stand, and the difference is more than chance.'
        : v === 'worse'
          ? 'The branch delivers on time less often than things as they stand, and the difference is more than chance.'
          : 'On time, the branch and things as they stand cannot be told apart yet: the difference could be chance.';
  return { first, lines };
}

