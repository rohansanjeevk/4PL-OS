// Moves on one shipment are priced together (#1592). The figures are the demo's customs slowdown at Mundra: priority customs alone
// avoids ₹7,153, the express final leg ₹6,730, and both ₹7,613, because either one already brings the shipment in on time.
import { ok, done } from './_ok';
import { asPlanned, inOrder, paysAlone, priceSets, savingOf, setItems, type Move, type SetPrice } from '../../src/kernel/jointmoves';
import { withinLimits, worthByRule, type Limits, type Plan } from '../../src/kernel/ops';
import { exact } from '../../src/kernel/select';
import { frontier, revisedPlan } from '../../src/kernel/frontier';
import { valueDelivered } from '../../src/kernel/value';
import type { LeverKind } from '../../src/kernel/mitigate';

type M = Move & { clientId: string; ref: string; kind: LeverKind; legSeq: number; uses: { resource: string; qty: number }[]; by: 'twin'; reason: string; where: string; co2Kg: number };
const mv = (id: string, sid: string, kind: LeverKind, costInr: number, avoidedInr: number, pBase: number, pPlan: number, clientId = 'VEL'): M => ({ id, sid, ref: sid, clientId, kind, legSeq: 1, costInr, avoidedInr, pBase, pPlan, savedH: 20, uses: [{ resource: kind, qty: 1 }], by: 'twin', reason: '', where: '', co2Kg: 0 });
const customs = mv('c', 's', 'PRIORITY_CUSTOMS', 5000, 7153, 0.8, 0.17);
const express = mv('x', 's', 'EXPRESS_ROAD', 6500, 6730, 0.8, 0.18);
const both: SetPrice = { ids: ['c', 'x'], avoidedInr: 7613, pPlan: 0, savedH: 30 };
const other = mv('o', 't', 'PRIORITY_CUSTOMS', 5000, 9000, 0.6, 0.2);
const lim = { budget: 60_000, capacity: () => 9 };
const pick = (moves: M[], sets: SetPrice[], l = lim) => { const c = setItems(moves, sets, worthByRule); return c.movesOf(exact(c.items, l).ids); };
const ids = (ms: { id: string }[]) => ms.map((m) => m.id).sort().join();

const order = inOrder([express, customs], [both])!;
ok('the best move alone comes first, the other counts for what it adds', order[0].id === 'c' && order[0].avoidedInr === 7153 && order[1].avoidedInr === 460 && order[1].pBase === 0.17 && order[1].pPlan === 0, JSON.stringify(order.map((m) => [m.id, m.avoidedInr])));
ok('and says what it would avoid alone', order[1].onTop?.aloneInr === 6730 && order[1].onTop.after.join() === 'c');
ok('the losing pair of the report is no longer proposed: one move is', ids(pick([customs, express], [both])) === 'c');
ok('other shipments are chosen as before', ids(pick([customs, express, other], [both])) === 'c,o');
const good: SetPrice = { ...both, avoidedInr: 14_500 };
ok('a second move that is worth what it adds is proposed', ids(pick([customs, express], [good])) === 'c,x' && savingOf(pick([customs, express], [good])) === 14_500);
ok('with room for one only, one is chosen', ids(pick([customs, express], [good], { ...lim, budget: 9000 })) === 'c');
ok('capacity counts every move of a set', ids(pick([customs, express], [good], { ...lim, capacity: ((r: string) => (r === 'EXPRESS_ROAD' ? 0 : 1)) as () => number })) === 'c');
ok('two moves never priced together are never both chosen', pick([customs, express], []).length === 1);
const three = [customs, express, mv('h', 's', 'HOT_BOX', 1000, 3000, 0.8, 0.5)];
const priced = priceSets(three, (set) => ({ avoidedInr: 7000 + set.length * 500, pPlan: 0.1, savedH: 9 }));
ok('every set on a shipment is priced, and none across shipments', priced.length === 4 && priceSets([customs, other], () => ({ avoidedInr: 1, pPlan: 0, savedH: 0 })).length === 0, String(priced.length));

// ---- a premium client ----
const pc = { ...customs, clientId: 'AUR' }, px = { ...express, clientId: 'AUR' };
ok('a second move for a premium client must still cut its late chance by 20 points', ids(pick([pc, px], [both])) === 'c' && ids(pick([pc, px], [{ ...both, avoidedInr: 7200, pPlan: -0.05 }])) === 'c,x');

// ---- acting alone ----
const LIM = { level: 2, perActionInr: 50_000, perIncidentInr: 50_000, perDayInr: 50_000 } as unknown as Limits;
const EARNED = new Set<LeverKind>(['PRIORITY_CUSTOMS', 'EXPRESS_ROAD']);
const plan = (actions: M[], avoided: number, x: object = {}) => ({ actions, resources: ['PRIORITY_CUSTOMS', 'EXPRESS_ROAD'].map((id) => ({ id, cap: 9 })), budgetInr: 60_000, forecast: { exposureBase: 100_000, exposurePlan: 100_000 - avoided, costInr: actions.reduce((a, m) => a + m.costInr, 0) }, ...x }) as unknown as Plan;
const alone = (p: Plan, earned = EARNED) => withinLimits(p, LIM, earned, 0, Infinity).sort().join();
ok('a plan that loses money is never ordered alone', alone(plan([customs, express], 7613)) === '' && alone(plan([other, pc, px], 5000)) === '');
ok('nor is a move that costs more than it adds, in a plan that gains', alone(plan(asPlanned([customs, express, other], [both]), 16_613)) === 'c,o');
ok('a pair worth it goes together', alone(plan(asPlanned([customs, express], [good]), 14_500)) === 'c,x');
ok('the second never goes without the first', alone(plan(asPlanned([customs, express], [good]), 14_500), new Set<LeverKind>(['EXPRESS_ROAD'])) === '');
ok('a plan from before, with both at their own saving, orders the better one at most', alone(plan([customs, express, other], 17_000)) === 'c,o');
ok('and no other once one was ordered', alone(plan([customs, express, other], 17_000, { decided: { approved: ['x'] } })) === 'o');
ok('a premium move that loses is for a person', paysAlone([{ ...pc, avoidedInr: 3000 }]).length === 0);

// ---- one figure everywhere ----
const joint = asPlanned([customs, express, other], [both]);
ok('a plan’s moves add up to what they save together', joint.reduce((a, m) => a + m.avoidedInr, 0) === 16_613 && savingOf(joint) === 16_613);
ok('approve only the second and it is worth what it avoids alone', savingOf(joint.filter((m) => m.id === 'x')) === 6730);
ok('an old plan counts one move a shipment', savingOf([customs, express, other]) === 16_153);
const decided = (actions: M[]) => [{ id: 'p', ref: 'P', incidentTitle: 'Mundra', actions, perShip: [], decided: { at: 5, approved: actions.map((a) => a.id) } }];
const value = (actions: M[]) => valueDelivered({ from: 0, to: 10 }, { invoices: [], plans: decided(actions) as never, staging: [], exceptions: [], shipments: new Map() }).lines.find((l) => l.id === 'plans')!.amount;
ok('Value delivered reads the same figure', value(joint) === 16_613 - 16_500 && value([customs, express]) === 7153 - 11_500, `${value(joint)} ${value([customs, express])}`);
const full = { id: 'p', ref: 'OPS-1', budgetInr: 60_000, actions: [customs, other], candidates: [customs, express, other], sets: [good], resources: [], transcript: [], forecast: { ships: 2, lateBase: 1.4, latePlan: 0.4, exposureBase: 40_000, exposurePlan: 20_000, costInr: 10_000 } } as unknown as Plan;
const pts = frontier(full, (set) => ({ late: 2 - set.length * 0.5, exposure: 40_000 - savingOf(asPlanned([customs, express, other].filter((m) => set.includes(m.id)), [good])) }));
const top = pts.find((p) => p.ids.length === 3)!;
ok('the trade-off offers the pair at what it saves together', !!top && top.net === 14_500 + 9000 - 16_500, JSON.stringify(pts.map((p) => [p.ids.join('+'), p.net])));
ok('a plan revised from it keeps what each move adds', savingOf(revisedPlan(full, top, 'ana', 1).actions) === 23_500);
done();
