// The one plan's early answers and a change planned around what it touches (#1475): every answer on the way is a whole plan that
// keeps the rules; on 200 random books a change breaks no hard rule, leaves nothing out and touches nothing it need not; an
// approved load's space is counted; a carrier that has just said no is not asked again; and without the solver there is an answer.
import { ok, done } from './_ok';
import { buildBook, figuresOf, planInput, refusedLately, ruleBreaks, solveBook, type Book, type HeldLoad, type OnePlan, type PlanInput, type PlanLoad } from '../../src/kernel/oneplan';
import { changeJob, changesSince, heldOf, movesOf, placeRest, planChange, STAY_INR } from '../../src/kernel/planchange';
import { practiceBook, practiceLanes, practiceStores } from '../../src/kernel/oneplanpractice';
import { runTask, watchTask } from '../../src/kernel/workers';
import { askPlan } from '../../src/kernel/planwhy';
import { scorecards, type LoadState } from '../../src/kernel/orders';
import { applyLanes, lanesFor } from '../../src/kernel/lanes';
import { applyReference } from '../../src/kernel/ref';
import { laneKeyOf } from '../../src/kernel/allocation';
import { D, H, rng } from '../../src/kernel/ids';

const NOW = Date.UTC(2026, 11, 21, 4);
const stores = practiceStores(NOW);
applyReference({ clients: [], parties: [], locations: stores.locations, lanes: [] }, true);
applyLanes([...practiceLanes(), ...stores.lanes], true);
const cards = scorecards([], []);
const made = (s: number, n: number): PlanInput => {
  const p = practiceBook(n, NOW, s, { stockoutInr: 4000 });
  return { orders: p.orders, now: NOW, cards, lateness: p.lateness, model: null, allocations: p.allocations, runsOutAt: p.runsOutAt };
};
const at = (b: Book, l: PlanLoad) => `${b.routes[b.choices[l.choice].route].id}@${b.choices[l.choice].start}:${b.choices[l.choice].parties.join('+')}|${[...l.orderIds].sort().join()}`;

// ---------- answers on the way ----------
{
  const built = buildBook(made(3, 40));
  const steps: OnePlan[] = [];
  const last = await solveBook(built, { seconds: 6, onStep: (p) => void steps.push(p) });
  const all = [...steps, last];
  ok('better plans are told of on the way', steps.length > 1, `${steps.length}`);
  ok('each is whole and keeps every rule', all.every((p) => !p.figures.unplaced.length && !ruleBreaks(built.book, p.loads).length));
  ok('none costs more than step by step or than the one before', all.every((p, i) => p.figures.scoreInr <= (i ? all[i - 1] : { figures: p.today.figures }).figures.scoreInr + 1));
  ok('none expects more late orders than step by step', all.every((p) => p.figures.lateOrders <= p.today.figures.lateOrders + 0.01));
  let seen = 0;
  const w = watchTask('onePlan', [built, { seconds: 6 }], () => void (++seen === 1 && w.stop()));
  ok('it can be stopped with the plan so far', await w.done.then(() => false, (e: Error) => e.message === 'stopped') && seen === 1, `${seen}`);
}

// ---------- changes on random books ----------
const broke: string[] = [];
let left = 0,
  wrong = 0,
  worse = 0,
  quickLate = 0,
  late = 0,
  silent = 0,
  asked = 0,
  far = 0,
  uncounted = 0,
  changes = 0,
  kept = 0,
  offered = 0;
const t0 = performance.now();
for (let s = 1; s <= 200; s++) {
  const r = rng(s * 17);
  const x = made(s, 8 + Math.floor(r() * 9));
  const n = x.orders.length;
  const start = { ...x, orders: x.orders.slice(0, n - 1) };
  const { book, today } = buildBook(start);
  // the plan in hand: today's, so that the test needs no long solve; a change is planned around any plan
  const loads = today;
  const kind = s % 4;
  const l0 = loads[Math.floor(r() * loads.length)],
    c0 = book.choices[l0.choice],
    g0 = book.routes[c0.route].legs[0];
  const mover = start.orders[Math.floor(r() * start.orders.length)];
  const later = NOW + Math.floor(r() * 5) * H;
  const no = `${c0.parties[0]}|${laneKeyOf(g0.mode, g0.from, g0.to)}`;
  const q: PlanInput = {
    ...start,
    now: later,
    ...(kind === 0 ? { orders: x.orders } : {}),
    ...(kind === 1 ? { refused: Object.fromEntries(l0.orderIds.map((id) => [id, [no]])) } : {}),
    ...(kind === 2 ? { orders: start.orders.map((o) => (o.id === mover.id ? { ...o, readyAt: Math.max(NOW, o.readyAt) + (r() < 0.5 ? 2 : 1) * D } : o)) } : {}),
    ...(kind === 3 ? { orders: start.orders.filter((o) => o !== mover) } : {}),
  };
  const job = changeJob({ book, loads: kind === 1 ? loads.filter((l) => l !== l0) : loads }, q);
  const b = job.built.book;
  const first = placeRest(b, job.loads);
  const c = await planChange(job, { seconds: 0.4 });
  changes++;
  broke.push(...[...ruleBreaks(b, first), ...ruleBreaks(b, c.plan.loads)].map((e) => `${s}: ${e}`));
  if (c.plan.figures.unplaced.length) left++;
  const step = figuresOf(b, job.built.today).lateOrders;
  // a quick answer that would be later than step by step may cost more to put right
  if (figuresOf(b, first).lateOrders <= step + 0.05 && figuresOf(b, c.plan.loads).scoreInr > figuresOf(b, first).scoreInr + 1) worse++;
  if (figuresOf(b, first).lateOrders > step + 0.05) quickLate++;
  if (c.plan.figures.lateOrders > step + 0.05) (late++, /more late orders than step by step/.test(c.plan.note ?? '') || silent++);
  if (kind === 1) for (const l of c.plan.loads) if (l.orderIds.some((id) => l0.orderIds.includes(id))) {
    const p = b.choices[l.choice];
    offered++;
    p.parties.forEach((v, i) => v === c0.parties[0] && b.routes[p.route].legs[i].from === g0.from && b.routes[p.route].legs[i].to === g0.to && b.choices.some((z) => z.route === p.route && z.parties[i] !== v) && asked++);
  }
  // orders on lanes with none of the touched ones: exactly the loads they were on
  const lane = (o: { clientId: string; origin: string }) => o.origin;
  const near = new Set(b.orders.filter((o) => job.touched.includes(o.id)).map(lane));
  const was = new Set(loads.map((l) => at(book, l)));
  for (const l of c.plan.loads) if (l.orderIds.every((id) => !near.has(lane(b.orders.find((o) => o.id === id)!)) && job.was[id]) && !b.choices[l.choice].commits.length && b.choices[l.choice].start > later + 2 * H + 1) was.has(at(b, l)) ? kept++ : far++;
  // what it says moved is what moved
  const now = new Map(heldOf(b, c.plan.loads).flatMap((l: HeldLoad) => l.orderIds.map((id): [string, string] => [id, `${l.route.id}@${l.start}:${l.parties.join('+')}`])));
  if (c.moves.moved.some((id) => now.get(id) === job.was[id]) || b.orders.some((o) => job.was[o.id] && now.get(o.id) !== job.was[o.id] && !c.moves.moved.includes(o.id))) uncounted++;
  if (kind === 0 && c.moves.added.join() !== x.orders[n - 1].id) wrong++;
}
console.log(`${changes} changes in ${((performance.now() - t0) / 1000).toFixed(0)} s`);
ok('no change breaks a hard rule on 200 random books', broke.length === 0, broke.slice(0, 4).join('; '));
ok('no order is left out', left === 0, `${left}`);
ok('the solver never makes the quick answer worse', worse === 0, `${worse}`);
ok('a change expects no more late orders than step by step, or the plan says that it does', silent === 0 && late <= 2 && quickLate > late, `${quickLate} quick answers were later, ${late} plans, ${silent} not said`);
ok('a carrier that has just said no is not asked again for those orders', asked === 0 && offered > 40, `${asked} of ${offered}`);
ok('loads the change has nothing to do with stay exactly as they were', far === 0 && kept > 200, `${far}, ${kept} kept`);
ok('every order moved is counted, and only those', uncounted === 0 && wrong === 0, `${uncounted}, ${wrong}`);

// ---------- many new orders at once ----------
{
  const x = made(1, 90);
  const built = buildBook({ ...x, orders: x.orders.slice(0, 60) });
  const plan = await solveBook(built, { seconds: 4 });
  const j = changeJob({ book: built.book, loads: plan.loads }, x);
  const step = figuresOf(j.built.book, j.built.today).lateOrders;
  const quick = figuresOf(j.built.book, placeRest(j.built.book, j.loads)).lateOrders;
  const said: number[] = [];
  const c = await planChange(j, { seconds: 4, onStep: (q) => void said.push(q.plan.figures.lateOrders) });
  ok('thirty orders added at once make no more late than step by step, on the way either', quick > step + 0.5 && [...said, c.plan.figures.lateOrders].every((n) => n <= step + 0.05), `quick ${quick}, plan ${c.plan.figures.lateOrders}, step by step ${step}`);
}

// ---------- few moves, no change, no solver ----------
{
  const x = made(21, 30);
  const a = buildBook({ ...x, orders: x.orders.slice(0, -1) });
  const plan = await solveBook(a, { seconds: 5 });
  const prev = { book: a.book, loads: plan.loads };
  const same = changeJob(prev, { ...x, orders: x.orders.slice(0, -1) });
  const none = await planChange(same);
  ok('nothing changed: the plan stays as it is', !same.touched.length && !none.moves.moved.length && none.plan.loads.map((l) => at(same.built.book, l)).sort().join() === plan.loads.map((l) => at(a.book, l)).sort().join());
  const count = async (stay: number) => {
    const j = changeJob(prev, x, stay);
    const c = await planChange(j, { seconds: 4 });
    return { moved: c.moves.moved.length, inr: c.plan.figures.totalInr, first: figuresOf(j.built.book, placeRest(j.built.book, j.loads)).totalInr, j, c };
  };
  const free = await count(0),
    usual = await count(STAY_INR),
    stuck = await count(1e9);
  ok('where moving is worth nothing no order moves', stuck.moved === 0);
  ok('an order moves only where that saves enough', usual.first - usual.inr >= STAY_INR * usual.moved - 1, `${usual.moved} moved, ${Math.round(usual.first - usual.inr)}`);
  ok('and no more move than when moving is free', usual.moved <= free.moved && free.inr <= usual.inr + 1, `${usual.moved}, ${free.moved}`);
  const off = await planChange(usual.j, { solve: async () => ({ status: 'failed', x: null, cost: null, bound: -Infinity, seconds: 0, note: 'no engine' }) });
  ok('without the solver the new order goes on the cheapest load, and the plan says so', off.plan.method === 'step by step' && !off.plan.figures.unplaced.length && /could not run/.test(off.plan.note ?? '') && !off.moves.moved.length);
  ok('it runs through runTask', (await runTask('planChange', usual.j, { seconds: 2 })).plan.figures.unplaced.length === 0);
  // a question can still be asked of a plan with loads whose start was moved on
  const j = changeJob(prev, { ...x, now: NOW + 3 * H });
  const c = await planChange(j, { seconds: 2 });
  const l = c.plan.loads[0];
  const ans = await askPlan({ book: j.built.book, loads: c.plan.loads, input: { ...x, now: NOW + 3 * H, held: heldOf(j.built.book, c.plan.loads) } }, { id: 'w', kind: 'carrier', orderIds: [l.orderIds[0]], value: j.built.book.choices[l.choice].parties[0], want: false }, { seconds: 3 });
  ok('“why not?” still works on a plan with a change in it', ['priced', 'impossible', 'unsure'].includes(ans.kind), ans.kind);
  ok('a load whose time has passed leaves as soon as it can, and counts as moved', c.plan.loads.every((q) => j.built.book.choices[q.choice].start >= NOW + 5 * H) && movesOf(j, c.plan.loads).moved.length >= plan.loads.filter((q) => a.book.choices[q.choice].start < NOW + 5 * H).length);
}

// ---------- what changed, and what the log says ----------
{
  const o = made(5, 6).orders;
  const c = changesSince(o.slice(0, 5), [o[1], { ...o[2], readyAt: o[2].readyAt + D }, o[3], o[5]], new Set([o[4].id]), new Set([o[3].id]));
  ok('new, moved and gone orders are told apart, and approved ones are not', c.fresh.join() === [o[3].id, o[5].id].join() && c.moved.join() === o[2].id && c.gone.join() === o[0].id, JSON.stringify(c));
  const p = made(9, 20);
  const a = p.allocations![0];
  const tender = (status: string, t: number) => ({ id: 't', loadId: 'L', legSeq: 1, partyId: a.partyId, status, sentAt: t, expiresAt: t + H, respondedAt: t }) as unknown as LoadState['legs'][number]['tenders'][number];
  const refused = refusedLately([{ orderIds: ['A', 'B'], legs: [{ seq: 1, mode: 'road', from: 'X', to: 'Y', tenders: [tender('rejected', NOW - D), tender('accepted', NOW)] }] as unknown as LoadState['legs'] }, { orderIds: ['C'], legs: [{ seq: 1, mode: 'road', from: 'X', to: 'Y', tenders: [tender('rejected', NOW - 9 * D)] }] as unknown as LoadState['legs'] }], NOW);
  ok('a no counts for three days, for each order of the load', Object.keys(refused).join() === 'A,B' && refused.A.join() === `${a.partyId}|${laneKeyOf('road', 'X', 'Y')}`, JSON.stringify(refused));
  // an approved load still waiting for its carrier has taken the space held with it
  const hit = p.orders.flatMap((q) => lanesFor(q.origin, q.destination, q.clientId).map((l) => ({ q, l }))).map(({ q, l }) => ({ q, l, a: p.allocations!.find((k) => k.laneKey === laneKeyOf(l.legs[0].mode, l.legs[0].from, l.legs[0].to)) })).find((h) => h.a)!;
  const load = (status: string, live: boolean) => ({ status, orderIds: [hit.q.id], laneId: hit.l.id, startAt: NOW + D, legs: hit.l.legs.map((g, i) => ({ seq: i + 1, mode: g.mode, from: g.from, to: g.to, tenders: [], ...(live && !i ? { live: { ...tender('sent', NOW), partyId: hit.a!.partyId } } : {}) })) }) as unknown as LoadState;
  const events = p.allocations!.map((k, i) => ({ type: 'ALLOCATION_SET', id: `e${i}`, aggregateId: k.id, shipmentId: k.id, occurredAt: NOW - D, recordedAt: NOW - D, source: 'manual', actor: 'x', allocation: k }));
  const used = (l: LoadState) => planInput({ events, orders: new Map(), shipments: new Map(), cards, lateness: { clients: new Map(), sites: new Map() }, blocked: { has: () => false }, contracts: new Map(), loads: new Map([['L', l]]) } as unknown as Parameters<typeof planInput>[0], NOW, null).allocationUsed!;
  const total = (l: LoadState) => Object.values(used(l)).reduce((q, v) => q + v, 0);
  ok('an approved load takes the space it was approved for until it is booked, and a cancelled one gives it back', total(load('Tendering', true)) === 1 && total(load('Cancelled', true)) === 0 && total(load('Booked', true)) === 0, JSON.stringify(used(load('Tendering', true))));
}
done();
