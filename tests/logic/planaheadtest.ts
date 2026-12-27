// Planning with expected orders (#1479): the forecast reads only orders already received, a drawn order is a copy of one of
// the same client's own, a load is held when its orders are cheaper planned tomorrow with company that may come and goes when
// they are not, and no expected order ever reaches a load. Simulated.
import { ok, done } from './_ok';
import { drawOrders, EXPECT_D, orderRates, worthHolding } from '../../src/kernel/planahead';
import { buildBook, figuresOf, loadOn, type PlanInput } from '../../src/kernel/oneplan';
import { practiceLanes, practiceStores } from '../../src/kernel/oneplanpractice';
import { plannedWorld, yearBook, YEAR, type Holder, type YearSettings } from '../../src/kernel/planyear';
import { runCompany } from '../../src/kernel/company/run';
import { solveMip } from '../../src/kernel/optimise';
import { applyLanes } from '../../src/kernel/lanes';
import { applyReference } from '../../src/kernel/ref';
import { scorecards, type OrderState } from '../../src/kernel/orders';
import { D, H } from '../../src/kernel/ids';

const START = Date.UTC(2027, 0, 4);
const stores = practiceStores(START);
applyReference({ clients: [], parties: [], locations: stores.locations, lanes: [] }, true);
applyLanes([...practiceLanes(), ...stores.lanes], true);
const y: YearSettings = { ...YEAR, perWeek: 20, orderDays: 14 };
const book = yearBook(3, START, y);
const all = [...book.past, ...book.orders].map((o): OrderState => ({ ...o.order, createdAt: o.at, createdBy: 'practice', source: 'sim', status: 'Open' }));
const now = START + 8.25 * D;

// ---------- only what was known ----------
const known = all.filter((o) => o.createdAt < now);
const later = all.map((o) => (o.createdAt < now ? o : { ...o, clientId: 'VEL', origin: 'PNQ', destination: 'BHW', weightKg: 1 }));
const rates = orderRates(known, now);
ok('the forecast is the same whatever comes later', JSON.stringify(orderRates(all, now)) === JSON.stringify(rates) && JSON.stringify(orderRates(later, now)) === JSON.stringify(rates) && later.some((o, i) => o !== all[i]));
const week = rates.reduce((a, r) => a + r.week, 0);
ok('it expects about as many orders as a week brings', week > 0.6 * y.perWeek && week < 1.5 * y.perWeek, `${week.toFixed(1)} against ${y.perWeek}`);
const futures = drawOrders(rates, now, 20, 3);
const drawn = futures.reduce((a, f) => a + f.length, 0) / futures.length;
ok('the futures hold as many on average', Math.abs(drawn - week) < 0.2 * week, `${drawn.toFixed(1)} against ${week.toFixed(1)}`);
const past = new Set(known.map((o) => JSON.stringify([o.clientId, o.origin, o.destination, o.lines, Math.round((o.requiredAt - o.readyAt) / H)])));
ok('every one is a copy of a known order, moved to the days ahead', futures.flat().every((o) => o.id.startsWith('exp:') && past.has(JSON.stringify([o.clientId, o.origin, o.destination, o.lines, Math.round((o.requiredAt - o.readyAt) / H)])) && o.createdAt >= now && o.createdAt <= now + EXPECT_D * D));
ok('the same day draws the same futures', JSON.stringify(drawOrders(rates, now, 20, 3)) === JSON.stringify(futures));

// ---------- hold or go ----------
const small = (id: string, readyAt: number, requiredAt: number): OrderState => ({ id, ref: id, clientId: 'KES', origin: 'PNQ', destination: stores.locations[0].id, readyAt, requiredAt, incoterm: 'DAP', lines: [{ sku: 'KES-1', description: 'Parts', qty: 10, weightKg: 1200, volumeCbm: 5 }], weightKg: 1200, volumeCbm: 5, createdAt: now - D, createdBy: 'practice', source: 'sim', status: 'Open' });
const at = (t: number, orders: OrderState[]): PlanInput => ({ orders, now: t, cards: scorecards([], []), lateness: { clients: new Map(), sites: new Map() }, model: null });
const judge = async (requiredAt: number, company: boolean) => {
  const a = small('A', now + 6 * H, requiredAt);
  const b = buildBook(at(now, [a])).book;
  let nowInr = Infinity;
  b.choices.forEach((_, i) => {
    const l = b.late[`A|${b.choices[i].id}`] && loadOn(b, i, ['A']);
    if (l) nowInr = Math.min(nowInr, figuresOf(b, [l]).totalInr);
  });
  const more = company ? [small('exp:0:x:0', now + 1.2 * D, now + 9 * D)] : [];
  const [{ inr: laterInr, late }] = await worthHolding([buildBook(at(now + D, [a, ...more]))], [{ orderIds: ['A'], commits: [], nowInr, nowLate: 0 }], { seconds: 5, solve: solveMip });
  return { laterInr, late, hold: laterInr < nowInr };
};
const lanes = buildBook(at(now, [small('A', now, now + 9 * D)])).book.choices.length;
ok('the pair of places has a lane', lanes > 0, `${lanes}`);
const wait = await judge(now + 9 * D, true);
ok('with time to spare and company likely, the load is held', wait.hold, `${Math.round(wait.laterInr)}`);
const alone = await judge(now + 9 * D, false);
ok('with nobody else coming, waiting is no cheaper', !alone.hold || alone.laterInr >= wait.laterInr, `${Math.round(alone.laterInr)}`);
const due = await judge(now + 1.1 * D, true);
ok('an order that would be late for it goes now', !due.hold && due.late > wait.late, `${Math.round(due.laterInr)}`);

// ---------- in a run ----------
const s = { seed: 3, start: START, days: 21, stepH: 6, size: { clients: 3, lanes: 5, shipmentsPerWeek: 4 }, decider: { kind: 'rules' as const }, world: 'calm' as const, approver: { hours: [9, 18] as [number, number], delayH: 4, minutesEach: 5, assumes: 'not measured', errorRate: 0, perDay: 40 } };
const seen: string[][] = [];
const holder: Holder = (books, loads) => {
  seen.push(books.flatMap((b) => b.book.orders.map((o) => o.id)));
  return loads.map((_, i) => ({ inr: i === 0 && seen.length < 4 ? 0 : Infinity, late: 0 }));
};
const w = plannedWorld(book, { ...y, futures: 2 }, ({ today }) => ({ loads: today, todayInr: 0, planInr: 0, gap: null, method: 'step by step' }), holder);
const run = runCompany(s, undefined, { makeWorld: w.makeWorld });
ok('expected orders are in the futures', seen.length > 4 && seen.some((ids) => ids.some((id) => id.startsWith('exp:'))));
ok('and never on a load, in a tender or in the log', w.approved.every((l) => l.orderIds.every((id) => !id.startsWith('exp:'))) && !JSON.stringify(run.log).includes('exp:'));
ok('a load held is planned again and goes later', w.rounds.reduce((a, r) => a + r.held, 0) === 3 && book.orders.every((o) => w.approved.filter((l) => l.orderIds.includes(o.order.id)).length === 1), `${w.rounds.reduce((a, r) => a + r.held, 0)} held`);
done();
