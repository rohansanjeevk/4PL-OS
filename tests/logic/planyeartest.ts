// One plan through a practice year (#1453): both ways get the same orders, every order goes on one load after it is ready
// and known, the same settings give the same run, the year's figures add up from its log, and a plan told how long finding
// a carrier takes counts that time only where there is not enough of it. The planners here need no solver. Simulated.
import { ok, done } from './_ok';
import { buildBook, figuresOf, loadOn, tenderWaits, type PlanInput } from '../../src/kernel/oneplan';
import { practiceBook, practiceLanes, practiceStores } from '../../src/kernel/oneplanpractice';
import { plannedWorld, yearBook, yearFigures, YEAR, type Planner, type YearSettings } from '../../src/kernel/planyear';
import { runCompany } from '../../src/kernel/company/run';
import type { RunSettings } from '../../src/kernel/company/contract';
import { applyLanes } from '../../src/kernel/lanes';
import { applyReference } from '../../src/kernel/ref';
import { projectOrders, scorecards, type LoadState } from '../../src/kernel/orders';
import { project } from '../../src/kernel/projector';
import { D, H } from '../../src/kernel/ids';

const y: YearSettings = { ...YEAR, perWeek: 12, orderDays: 14 };
const s: RunSettings = { seed: 5, start: Date.UTC(2027, 0, 4), days: 28, stepH: 6, size: { clients: 3, lanes: 5, shipmentsPerWeek: 5 }, decider: { kind: 'rules' }, world: 'rough', approver: { hours: [9, 18], delayH: 4, minutesEach: 5, assumes: 'about five minutes a decision; not measured', errorRate: 0.05, perDay: 40 } };
const stepByStep: Planner = ({ book, today }) => {
  const inr = figuresOf(book, today).totalInr;
  return { loads: today, todayInr: inr, planInr: inr, gap: null, method: 'step by step' };
};
/** another plan, without the solver: every order alone on its own cheapest choice */
const alone: Planner = ({ book: b, today }) => {
  const loads = b.orders.map((o) => {
    let best: { l: NonNullable<ReturnType<typeof loadOn>>; inr: number } | null = null;
    b.choices.forEach((c, i) => {
      if (!b.late[`${o.id}|${c.id}`] || c.commits.some((k) => b.commitments.find((q) => q.id === k)!.free < b.orders.length)) return;
      const l = loadOn(b, i, [o.id]);
      const inr = l && figuresOf({ ...b, orders: [o], commitments: [] }, [l]).totalInr;
      if (l && (!best || inr! < best.inr)) best = { l, inr: inr! };
    });
    return best!.l;
  });
  return { loads, todayInr: figuresOf(b, today).totalInr, planInr: figuresOf(b, loads).totalInr, gap: null, method: 'alone' };
};
const year = (plan: Planner) => {
  const book = yearBook(s.seed, s.start, y);
  const w = plannedWorld(book, y, plan);
  const run = runCompany(s, undefined, { makeWorld: w.makeWorld });
  return { book, w, run, f: yearFigures(run, book, w) };
};
const a = year(stepByStep);
const b = year(alone);
const ordersOf = (x: typeof a) => JSON.stringify(x.run.log.filter((e) => e.type === 'ORDER_CREATED' && x.book.orders.some((o) => o.order.id === e.aggregateId)));
ok('both ways get the same orders at the same times', ordersOf(a) === ordersOf(b) && a.book.orders.length === 24, `${a.book.orders.length}`);
ok('and the two plans are not the same', a.w.approved.length !== b.w.approved.length, `${a.w.approved.length} loads against ${b.w.approved.length}`);
ok('the same settings give the same year', JSON.stringify(year(stepByStep).run.log) === JSON.stringify(a.run.log));
for (const [name, x] of [['step by step', a], ['the other plan', b]] as const) {
  ok(`${name}: every order is on one load, and no rule is broken`, x.f.unplanned === 0 && x.f.broken.length === 0, `${x.f.unplanned}; ${x.f.broken.slice(0, 3).join('; ')}`);
  const at = new Map(x.book.orders.map((o) => [o.order.id, o]));
  ok(`${name}: no load is approved before its orders are known`, x.w.approved.every((l) => l.orderIds.every((id) => at.get(id)!.at <= l.at)));
  const { loads } = projectOrders(x.run.log, project(x.run.log, s.start + s.days * D), s.start + s.days * D);
  const mine = x.w.approved.map((l) => loads.get(l.loadId)!);
  const asked = x.w.approved.every((l) => loads.get(l.loadId)!.legs.every((g) => g.tenders.length));
  ok(`${name}: the plan's carriers are asked, and a load nobody takes is offered again`, asked && mine.filter((l) => l.status !== 'Booked').every((l) => l.legs.some((g) => g.live || (g.tenders.length && !g.accepted))) && mine.filter((l) => l.status === 'Booked').length >= 0.8 * mine.length, `${mine.filter((l) => l.status === 'Booked').length} of ${mine.length} booked`);
  const freight = x.w.approved.reduce((q, l) => q + loads.get(l.loadId)!.legs.reduce((p, g) => p + (g.accepted ?? g.tenders[g.tenders.length - 1]).rateInr * l.tripShare, 0), 0);
  ok(`${name}: freight is what the carriers agreed, and the total its parts`, Math.abs(freight - x.f.freightInr) < 1 && Math.abs(x.f.totalInr - x.f.freightInr - x.f.latenessInr - x.f.shortfallInr) < 1);
  ok(`${name}: the simulator is marked as such`, x.run.simulated === true && x.w.approved.every((l) => loads.get(l.loadId)!.simulated));
}

// ---------- the time a refusal costs ----------
const T = (partyId: string, sentAt: number, status: string, respondedAt?: number) => ({ partyId, sentAt, status, respondedAt });
const leg = (mode: string, ts: ReturnType<typeof T>[]) => ({ mode, tenders: ts, accepted: ts.find((t) => t.status === 'accepted') });
const waits = tenderWaits([{ status: 'Booked', legs: [leg('road', [T('A', 0, 'accepted', 2 * H)]), leg('road', [T('A', 0, 'rejected', H), T('B', 20 * H, 'accepted', 24 * H)]), leg('road', [T('A', 0, 'expired')])] } as unknown as LoadState], 30 * H);
ok('waits are read from the first ask to the yes, and a leg still open counts so far', JSON.stringify(waits) === JSON.stringify({ by: { road: { yes: [2], no: [24, 30] } }, book: [] }), JSON.stringify(waits));

const NOW = Date.UTC(2026, 11, 21, 4);
const stores = practiceStores(NOW);
applyReference({ clients: [], parties: [], locations: stores.locations, lanes: [] }, true);
applyLanes([...practiceLanes(), ...stores.lanes], true);
const p = practiceBook(20, NOW, 3, { stockoutInr: 4000 });
const x: PlanInput = { orders: p.orders, now: NOW, cards: scorecards([], []), lateness: p.lateness, model: null, allocations: p.allocations, runsOutAt: p.runsOutAt };
const plain = buildBook(x);
const first = (Math.min(...plain.book.choices.map((c) => c.start)) - NOW) / H;
const no = Array(10).fill(first + 24);
const slow = buildBook({ ...x, waits: { by: { road: { yes: [1], no }, ocean: { yes: [1], no }, air: { yes: [1], no } }, book: [] } });
const mean = (v: number[]) => v.reduce((q, z) => q + z, 0) / v.length;
const soon = slow.book.choices.filter((c) => c.start - NOW < (first + 12) * H),
  far = slow.book.choices.filter((c) => c.start - NOW > (first + 27) * H);
ok('a load leaving soon may leave later when a carrier says no', soon.length > 0 && soon.every((c) => mean(c.delay) > 0 || c.commits.length > 0) && soon.some((c) => mean(c.delay) > 0), `${soon.length} choices, ${soon.slice(0, 3).map((c) => mean(c.delay).toFixed(1)).join(', ')} h`);
ok('one with time enough to ask again does not', far.length > 0 && far.every((c) => mean(c.delay) === 0), `${far.length} choices`);
ok('told nothing of waits it adds none, and with too short a record it says what it assumes', plain.book.choices.every((c) => mean(c.delay) === 0) && buildBook({ ...x, waits: { by: {}, book: [] } }).book.notes.some((n) => n.includes('an assumption') && n.includes('refusals')));
ok('and today’s plan stays as it was, only dearer to be late with', JSON.stringify(slow.today.map((l) => [l.orderIds, slow.book.choices[l.choice].id])) === JSON.stringify(plain.today.map((l) => [l.orderIds, plain.book.choices[l.choice].id])) && figuresOf(slow.book, slow.today).latenessInr >= figuresOf(plain.book, plain.today).latenessInr);
done();
