// Branches 2 (#1381): decisions made in a branch read as a person would read them; one whose facts have changed since is
// refused with the reason, one that still fits comes back as a proposal that waits for a person, and no simulated event
// crosses. The comparison uses the measures in metrics.ts and calls a difference real only through change().
import { ok, done } from './_ok';
import { branchDecisions, branchOwnEvents, bringBack, compareBranch, stillFits, type Commands, type Today } from '../../src/kernel/branchmerge';
import type { KernelEvent } from '../../src/kernel/types';
import type { LoadPlan, OrderState } from '../../src/kernel/orders';
import type { Plan } from '../../src/kernel/ops';
import type { Row } from '../../src/kernel/metrics';

const T = Date.UTC(2026, 11, 20, 8);
const H = 36e5;
const base = (id: string, at: number, source: KernelEvent['source'] = 'manual', actor = 'u1') => ({ id, aggregateId: id, shipmentId: id, occurredAt: at, recordedAt: at, source, actor });
const load = (id: string, orderIds: string[], over: Partial<LoadPlan> = {}): LoadPlan => ({ id, ref: `${id}-LD`, clientId: 'C1', orderIds, laneId: 'L1', equipment: { mode: 'road', type: 'FTL', count: 1, label: '1 × 32 ft truck' } as LoadPlan['equipment'], startAt: T, simulated: true, autopilot: false, ...over });
const plan = (id: string, sids: string[], excs: string[]): Plan => ({ id, ref: id, incidentId: 'inc1', incidentTitle: 'Port strike at Nhava Sheva', createdAt: T, by: 'u1', mode: 'rules', transcript: [], options: 3, actions: sids.map((sid) => ({ sid })), notices: [], carrierAsk: '', summary: 'Two moves.', watch: [], forecast: {}, perShip: [], exceptions: excs.map((id) => ({ id, sid: sids[0] })), budgetInr: 1000 }) as unknown as Plan;

// what was written in the branch: a person's load and plan, a cancelled load, and the simulator's own steps
const layer = new Map<string, Record<string, unknown> | null>([
  ['events/l1', { kind: 'event', event: { ...base('l1', T + H), type: 'LOAD_PLANNED', load: load('A', ['o1', 'o2']) } }],
  ['events/l2', { kind: 'event', event: { ...base('l2', T + 2 * H), type: 'LOAD_PLANNED', load: load('B', ['o3']) } }],
  ['events/l3', { kind: 'event', event: { ...base('l3', T + 3 * H), type: 'LOAD_PLANNED', load: load('C', ['o4']) } }],
  ['events/l3x', { kind: 'event', event: { ...base('l3x', T + 4 * H), type: 'LOAD_CANCELLED', loadId: 'C' } }],
  ['events/p1', { kind: 'event', event: { ...base('p1', T + 5 * H), type: 'OPS_PLAN', plan: plan('P1', ['s1', 's2'], ['x1']) } }],
  ['events/p2', { kind: 'event', event: { ...base('p2', T + 6 * H), type: 'OPS_PLAN', plan: plan('P2', ['s9'], ['x9']) } }],
  ['events/bat_sim', { kind: 'batch', source: 'sim', label: 'Simulator update', events: [{ ...base('m1', T + 7 * H, 'sim', 'sim'), type: 'MILESTONE' }, { ...base('l9', T + 7 * H, 'sim', 'sim'), type: 'LOAD_PLANNED', load: load('S', ['o1']) }] }],
  ['events/gone', null],
  ['telemetry/s1', { at: T }],
]);
const own = branchOwnEvents(layer);
ok('the branch’s own events, in order, from single and batch documents', own.length === 8 && own.every((e, i) => i === 0 || e.recordedAt >= own[i - 1].recordedAt));
const ds = branchDecisions(own, (id) => (id === 'u1' ? 'Asha' : id));
ok('decisions read as a person would read them, not as events', ds.some((d) => d.text === 'Put 2 orders on one load (A-LD), 1 × 32 ft truck') && ds.some((d) => /^A recovery plan for Port strike at Nhava Sheva: 2 moves on 2 shipments$/.test(d.text)) && ds.every((d) => d.by === 'Asha' || d.simulated));
ok('a load cancelled in the branch is not a decision to bring back', !ds.some((d) => d.load?.id === 'C'));
ok('the simulator’s milestones are not decisions', !ds.some((d) => d.id === 'm1'));
const sim = ds.find((d) => d.load?.id === 'S')!;
ok('a load the simulator made is listed as simulated, and can never be picked', !!sim && sim.simulated && sim.kind === null);

// today's workspace: o3 has been cancelled since, x9 closed and s9 delivered
const order = (id: string, over: Partial<OrderState> = {}) => [id, { id, ref: `PO-${id}`, status: 'Open', ...over } as OrderState] as const;
const today: Today = {
  workspace: 'live',
  inBranch: false,
  orders: new Map([order('o1'), order('o2'), order('o3', { status: 'Cancelled' }), order('o4')]),
  loads: new Map(),
  openExceptions: new Set(['x1']),
  openShipments: new Set(['s1', 's2']),
  lanes: new Set(['L1']),
};
const br = { from: 'live' as const, name: 'Friday truck' };
const calls: { kind: string; arg: unknown }[] = [];
const run: Commands = {
  planLoad: async (orderIds, laneId, opts) => {
    calls.push({ kind: 'planLoad', arg: { orderIds, laneId, opts } });
    return 'NEW';
  },
  savePlan: async (p) => void calls.push({ kind: 'savePlan', arg: p }),
};
const tryBack = async (id: string) => {
  try {
    return { ok: true, made: await bringBack(ds.find((d) => d.load?.id === id || d.plan?.id === id)!, br, today, run, 'u2', T + 10 * H) };
  } catch (e) {
    return { ok: false, why: (e as Error).message };
  }
};

const changed = await tryBack('B');
ok('a load whose order was cancelled since is refused, with the reason', !changed.ok && /PO-o3 has been cancelled since the branch was made/.test(changed.why ?? ''), changed.why);
const planGone = await tryBack('P2');
ok('a plan whose exceptions have closed since is refused, with the reason', !planGone.ok && /closed since/.test(planGone.why ?? ''), planGone.why);
ok('a refused decision runs no command', calls.length === 0);

const fits = await tryBack('A');
const c0 = calls[0]?.arg as { orderIds: string[]; laneId: string; opts: { simulated: boolean; autopilot: boolean } } | undefined;
ok('a load that still fits comes back through the command a person uses: planned, with no carrier yet', fits.ok && calls[0]?.kind === 'planLoad' && c0!.orderIds.join() === 'o1,o2' && c0!.laneId === 'L1');
ok('into live, it comes back with real carriers only, and never on autopilot', c0!.opts.simulated === false && c0!.opts.autopilot === false);
const fitsPlan = await tryBack('P1');
const saved = calls[1]?.arg as Plan | undefined;
ok('a plan that still fits comes back as a new proposal, under a new id, by the person bringing it back', fitsPlan.ok && calls[1]?.kind === 'savePlan' && saved!.id !== 'P1' && saved!.by === 'u2' && /^Brought back from the branch "Friday truck"/.test(saved!.summary));
ok('with no branch id, nothing is attached', saved!.branch === undefined);
{
  // a branch named on the way back is attached to the proposal (#1493), for the person approving to open
  const kept: Plan[] = [];
  await bringBack(ds.find((d) => d.plan?.id === 'P1')!, { ...br, id: 'br_x', colour: '#c0392b' }, today, { ...run, savePlan: async (p) => void kept.push(p) }, 'u2', T + 11 * H);
  ok('the branch it was tried in comes with the proposal: id, name and colour', kept[0]?.branch?.id === 'br_x' && kept[0].branch.name === 'Friday truck' && kept[0].branch.colour === '#c0392b' && kept[0].id !== 'P1');
}
ok('it is only saved, so it waits for a person to approve it: no decision is copied over', calls.length === 2 && !calls.some((c) => c.kind === 'decidePlan'));

ok('a plan from a branch that was moved on is refused: its forecasts may rest on a future played forward', /has been moved on/.test(stillFits(ds.find((d) => d.plan?.id === 'P1')!, { ...br, movedOn: 864e5 }, today) ?? ''));
ok('a load from a moved-on branch still fits: the orders are checked on today’s facts', stillFits(ds.find((d) => d.load?.id === 'A')!, { ...br, movedOn: 864e5 }, today) === null);

// no simulated event crosses
const simBack = await tryBack('S');
ok('a simulated decision is refused, and nothing is called for it', !simBack.ok && calls.length === 2);
const everything = calls.map((c) => JSON.stringify(c.arg)).join('');
ok('nothing that crossed carries a simulated event or the simulator as its author', !/"source":"sim"/.test(everything) && !/"actor":"sim"/.test(everything));

// where a decision may go back to
ok('a decision goes back only to the workspace the branch was made from', /made from the live workspace/.test(stillFits(ds[0], br, { ...today, workspace: 'sandbox' }) ?? ''));
ok('and not from inside another branch', /Go back to the workspace first/.test(stillFits(ds[0], br, { ...today, inBranch: true }) ?? ''));
ok('a load already in the workspace is not brought back twice', /already in the workspace/.test(stillFits(ds[0], br, { ...today, loads: new Map([['A', {} as never]]) }) ?? ''));

// the comparison: measures from metrics.ts, a difference called real only through change()
const rows = (n: number, onTime: number): Row[] => Array.from({ length: n }, (_, i) => ({ id: `r${i}`, onTime: i < onTime, delayH: i < onTime ? 0 : 30, costInr: 1000, revenueInr: 1500, kg: 100, co2Kg: 10, exceptions: 0 }) as unknown as Row);
const few = compareBranch(rows(3, 2), rows(4, 4));
ok('with few deliveries the first line says it is too soon to tell', /Too few shipments/.test(few.first));
const clear = compareBranch(rows(200, 120), rows(200, 180));
ok('with many, a clearly better on-time rate is said to be better, and more than chance', /more often than things as they stand, and the difference is more than chance/.test(clear.first), clear.first);
const same = compareBranch(rows(200, 150), rows(200, 152));
ok('a small difference is not called real', /cannot be told apart yet/.test(same.first), same.first);
const ot = clear.lines.find((l) => l.id === 'onTime')!;
ok('the on-time rate is shown with its range on both sides', ot.today.lo != null && ot.today.hi != null && ot.branch.lo != null && ot.branch.hi != null);
ok('margin is marked internal, and CO2e an estimate', clear.lines.find((l) => l.id === 'margin')?.internal === true && clear.lines.find((l) => l.id === 'co2')?.estimate === true);
done();
