// The ops room's ceiling for a day (#1395): what it orders alone is counted over every plan in the last 24 hours. It only makes the
// rules stricter: with no ceiling set nothing is ordered alone, and nothing goes alone now that needed a person before.
import { ok, done } from './_ok';
import { actsAlone, decisionEvents, DEFAULT_LIMITS, guardRoom, projectLimits, projectPlans, spentAlone, withinLimits, type Limits } from '../../src/kernel/ops';
import { candidatesFor, type LeverKind } from '../../src/kernel/mitigate';
import { exact } from '../../src/kernel/select';
import { sharedLeft } from '../../src/kernel/sharedlimit';
import { settingsOf, worstDay } from '../../src/kernel/exposure';
import { allows } from '../../src/kernel/roles';
import { rng } from '../../src/kernel/ids';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const H = 36e5;
const T0 = Date.UTC(2026, 11, 1);
const ev = (type: string, body: object, at = T0, actor = 'boss') => ({ id: `${type}${at}${JSON.stringify(body).length}`, aggregateId: 'x', shipmentId: '_ops', type, occurredAt: at, recordedAt: at, source: 'manual', actor, ...body }) as unknown as KernelEvent;
const said = (f: () => unknown) => { try { f(); return ''; } catch (e) { return (e as Error).message; } };
const shipAt = (i: number, to: string) => ({ id: `s${i}`, mitigations: [], plan: { ref: `R${i}`, clientId: 'KES', refs: {}, weightKg: 1000 }, legs: [{ seq: 1, mode: 'ocean', from: 'SHA', to, partyId: 'MAEU', details: {}, milestones: [{ code: 'CUSTOMS_CLEARED' }] }] }) as unknown as ShipmentState;
const EARNED = new Set<LeverKind>(['PRIORITY_CUSTOMS']);
/** A room with its own log: each plan takes two shipments, is saved, and orders alone what it may, as the app does. */
const makeRoom = (lim: Limits, ships: number) => {
  const fleet = new Map(Array.from({ length: ships }, (_, i) => shipAt(i, ['NSA', 'SIN', 'RTM'][i % 3])).map((s) => [s.id, s]));
  const log: KernelEvent[] = [ev('OPS_LIMITS_SET', lim), ev('AGENT_SHARED_LIMIT_SET', { perDayInr: 1e9 })];
  let next = 0;
  const convene = (at: number, price?: () => number) => {
    const mine = [...fleet.values()].slice(next, (next += 2)).map((s) => ({ ...candidatesFor(s)[0], ...(price ? { costInr: price() } : {}), avoidedInr: 1e6 }));
    const saved = ev('OPS_PLAN', { plan: { id: `P${next}`, ref: `OPS-${next}`, incidentId: 'one incident', incidentTitle: 'x', createdAt: at, budgetInr: lim.perIncidentInr, actions: mine, exceptions: [], resources: [] } }, at, 'ann');
    log.push(saved);
    const plan = projectPlans([saved])[0];
    const limits = projectLimits(log);
    const spentInr = spentAlone(log, at);
    const ids = withinLimits(plan, limits, EARNED, spentInr, sharedLeft(log, at));
    if (!ids.length) return { inr: 0, plan };
    const d = decisionEvents(plan, ids, fleet, [], 'ann', true, at, { limits, earned: EARNED, spentInr, sharedLeftInr: sharedLeft(log, at) });
    // one document at a time, as the kernel writes them, each through the last check
    for (const e of d.events) {
      guardRoom([e], () => log, at);
      log.push(e);
    }
    return { inr: d.events.reduce((n, e) => n + (e.type === 'MITIGATION' ? e.costInr : 0), 0), plan };
  };
  return { log, fleet, convene };
};

// ---------- the example that had no end ----------
const LIM: Limits = { level: 2, perActionInr: 6000, perIncidentInr: 10_000, perDayInr: 25_000 };
const six = makeRoom(LIM, 20);
const each = Array.from({ length: 6 }, (_, p) => six.convene(T0 + p * H).inr);
ok('six plans on one incident in six hours stop at the ceiling for the day, not at six budgets', each.join() === '10000,10000,5000,0,0,0', each.join());
ok('and the worst day says the same figure', worstDay(settingsOf(six.log, 'sandbox')).moneyInr === 25_000);
ok('what was ordered alone is counted over every plan', spentAlone(six.log, T0 + 6 * H) === 25_000);
ok('a move leaves the count 24 hours after it was made, and the day has its room back', spentAlone(six.log, T0 + 24 * H) === 15_000 && six.convene(T0 + 24 * H).inr === 10_000 && six.convene(T0 + 24 * H + 1).inr === 0);

// ---------- no ceiling, nothing alone ----------
ok('it starts with none, so nothing is ordered alone', DEFAULT_LIMITS.perDayInr === 0 && !actsAlone({ ...LIM, perDayInr: 0 }) && makeRoom({ ...LIM, perDayInr: 0 }, 2).convene(T0).inr === 0);
const { perDayInr: _none, ...before } = LIM;
const old = [ev('OPS_LIMITS_SET', before)];
ok('a setting saved before there was a ceiling lets nothing go alone until an admin sets one', projectLimits(old).perDayInr === 0 && !actsAlone(projectLimits(old)) && projectLimits(old).perActionInr === 6000);
const turnOn = (body: object) => said(() => guardRoom([ev('OPS_LIMITS_SET', body)], () => [], T0));
ok('turning on acting alone without one is refused', /24 hours before it may act alone/.test(turnOn(before)) && /24 hours/.test(turnOn({ ...LIM, perDayInr: 0 })) && /24 hours/.test(turnOn({ ...LIM, perDayInr: NaN })) && /24 hours/.test(turnOn({ ...LIM, perDayInr: -1 })) && !turnOn(LIM));
ok('turning it off, or only proposing, needs none', !turnOn({ ...before, level: 1 }) && !turnOn({ level: 0, perActionInr: 0, perIncidentInr: 0, perDayInr: 0 }));
ok('and still only an admin sets it', allows('admin', 'OPS_LIMITS_SET') && !allows('contributor', 'OPS_LIMITS_SET'));

// ---------- the last check, whatever the screen did ----------
const move = (sid: string, costInr: number, at: number, actor = 'system') => ({ ...ev('MITIGATION', { kind: 'PRIORITY_CUSTOMS', legSeq: 1, costInr, planId: 'P' }, at, actor), id: `m${sid}`, shipmentId: sid }) as KernelEvent;
const on = [ev('OPS_LIMITS_SET', LIM)];
const held: KernelEvent[] = [...on, move('a', 20_000, T0)];
ok('a move that takes the day over the ceiling is not written', /Over the most.*25000 INR, 20000 INR used/.test(said(() => guardRoom([move('b', 5001, T0 + H)], () => held, T0 + H))) && !said(() => guardRoom([move('b', 5000, T0 + H)], () => held, T0 + H)));
ok('nor two in one document that do so together', /Over the most/.test(said(() => guardRoom([move('b', 3000, T0), move('c', 3000, T0)], () => held, T0))));
ok('nor any while acting alone is off', /person must approve/.test(said(() => guardRoom([move('b', 1, T0)], () => [], T0))) && /person must approve/.test(said(() => guardRoom([move('b', 1, T0)], () => old, T0))));
ok('a move a person approved is not counted and not held back', !said(() => guardRoom([move('b', 9e6, T0 + H, 'ann')], () => held, T0 + H)) && spentAlone([...held, move('b', 9e6, T0, 'ann')], T0 + H) === 20_000);
const high = [ev('OPS_LIMITS_SET', { level: 2, perActionInr: 1e9, perIncidentInr: 1e9, perDayInr: 1e9 })];
const aloneDecision = ev('OPS_PLAN_DECIDED', { planId: 'P', approved: ['a'], auto: true }, T0, 'system');
const aloneReceipt = ev('OPS_ACTED_ALONE', { planId: 'P', approved: ['a'], costInr: 5000, limits: LIM }, T0, 'system');
ok('in Live even a small assumed-price move waits for a person regardless of a high limit', [move('b', 1, T0), aloneDecision, aloneReceipt].every(e => /assumed.*person must approve/i.test(said(() => guardRoom([e], () => high, T0, 'live')))));
ok('in Live a person can approve a move and an empty automatic decision is allowed', !said(() => guardRoom([move('b', 1, T0, 'ann')], () => high, T0, 'live', () => 'ann')) && !said(() => guardRoom([ev('OPS_PLAN_DECIDED', { planId: 'P', approved: [], auto: true })], () => high, T0, 'live', () => 'ann')));
ok('an agent or someone else cannot present a move as the signed-in person’s approval', ['system', 'desk:carrier', 'sim', 'other', ''].every(actor => !!said(() => guardRoom([move('b', 1, T0, actor)], () => high, T0, 'live', () => 'ann'))));
ok('the sandbox still permits an assumed move within its limits', !said(() => guardRoom([move('b', 1, T0)], () => high, T0, 'sandbox')));
const plan = six.convene(T0 + 100 * H).plan;
const late = decisionEvents.bind(null, plan, plan.actions.map((a) => a.id), six.fleet, [], 'ann', true, T0 + 200 * H);
ok('an order over what is left of the day is refused with the reason, even if the screen asked for it', /Over the most the ops room may order alone in 24 hours \(25000 INR, 20000 INR used\)/.test(said(() => late({ limits: LIM, earned: EARNED, spentInr: 20_000, sharedLeftInr: Infinity }))) && !said(() => late({ limits: LIM, earned: EARNED, spentInr: 15_000, sharedLeftInr: Infinity })));

// ---------- the count holds when records are missing or doubled ----------
const day = six.log.filter((e) => e.recordedAt < T0 + 6 * H);
ok('a delivered shipment takes its moves out of the log, and they still count', spentAlone(day.filter((e) => e.type !== 'MITIGATION'), T0 + 6 * H) === 25_000);
ok('and so do moves whose decision is not in the log yet', spentAlone(day.filter((e) => e.type !== 'OPS_ACTED_ALONE' && e.type !== 'OPS_PLAN_DECIDED'), T0 + 6 * H) === 25_000);
ok('the same record twice counts once', spentAlone([...day, ...day], T0 + 6 * H) === 25_000);
ok('without the plan, the cost on the record counts', spentAlone(day.filter((e) => e.type === 'OPS_ACTED_ALONE'), T0 + 6 * H) === 25_000);
const blind = [...on, ev('OPS_PLAN_DECIDED', { planId: 'gone', approved: ['x'], auto: true }, T0, 'system')];
ok('a decision with neither its plan nor a cost leaves no room at all', withinLimits(plan, LIM, EARNED, spentAlone(blind, T0 + H), Infinity).length === 0 && /use unknown/.test(said(() => guardRoom([move('b', 1, T0 + H)], () => blind, T0 + H))));
ok('a record dated ahead by a fast clock counts too', spentAlone([...on, move('a', 7000, T0 + 3 * H)], T0) === 7000);

// ---------- random days ----------
const r = rng(1395);
const pick = (n: number) => Math.floor(r() * n);
let above = '',
  reached = 0,
  orders = 0;
const RUNS = 60;
for (let i = 0; i < RUNS; i++) {
  const lim: Limits = { level: 2, perActionInr: (2 + pick(6)) * 1000, perIncidentInr: (3 + pick(10)) * 1000, perDayInr: (4 + pick(25)) * 1000 };
  const x = makeRoom(lim, 60);
  let at = T0;
  const did: { at: number; inr: number }[] = [];
  for (let p = 0; p < 30; p++) {
    at += Math.round(r() * 4 * H);
    const { inr } = x.convene(at, () => (1 + pick(8)) * 1000);
    if (inr) did.push({ at, inr }), orders++;
    if (inr > lim.perIncidentInr) above = `one plan ${inr}`;
  }
  const most = worstDay(settingsOf(x.log, 'sandbox')).moneyInr;
  // a limit per move under the cheapest real move counts as nothing in the worst day; these prices go lower
  const cap = lim.perDayInr;
  for (const s of did) {
    const w = did.filter((y) => y.at >= s.at && y.at < s.at + 24 * H).reduce((n, y) => n + y.inr, 0);
    if (w > cap) above = `${JSON.stringify(lim)}: ${w}`;
    if (w === cap) reached++;
  }
  if (most !== 0 && most !== cap) above = `worst day ${most}, ceiling ${cap}`;
}
ok(`no 24 hours of any run goes over the ceiling (${RUNS} runs, ${orders} plans that ordered something)`, !above && orders > RUNS, above);
ok('and some reach it exactly', reached > 0, `${reached}`);

// ---------- only stricter ----------
let looser = '';
for (let i = 0; i < 400; i++) {
  const actions = Array.from({ length: 1 + pick(7) }, (_, n) => ({ id: `a${n}`, kind: r() < 0.7 ? 'PRIORITY_CUSTOMS' : 'HOT_BOX', costInr: pick(9) * 1000, avoidedInr: pick(12) * 1500, uses: [] }));
  const lim: Limits = { level: pick(3) as 0 | 1 | 2, perActionInr: pick(8) * 1000, perIncidentInr: pick(12) * 1000, perDayInr: pick(12) * 1000 };
  const spent = pick(10) * 1000;
  const now = withinLimits({ actions, resources: [] } as unknown as Parameters<typeof withinLimits>[0], lim, EARNED, spent, Infinity);
  // the rule as it was: the level, both limits, an earned kind that pays for itself, and the best set inside one plan's budget
  const could = lim.level === 2 && lim.perActionInr > 0 && lim.perIncidentInr > 0 ? actions.filter((a) => a.kind === 'PRIORITY_CUSTOMS' && a.costInr <= lim.perActionInr && a.avoidedInr >= a.costInr) : [];
  const worth = (xs: typeof actions) => xs.reduce((n, a) => n + Math.max(1, a.avoidedInr - a.costInr), 0);
  const then = could.filter((a) => exact(could.map((c) => ({ id: c.id, value: worth([c]), cost: c.costInr, uses: [] })), { budget: lim.perIncidentInr, capacity: () => 9 }).ids.includes(a.id));
  const got = actions.filter((a) => now.includes(a.id));
  const cost = got.reduce((n, a) => n + a.costInr, 0);
  if (!got.every((a) => could.includes(a)) || cost > lim.perIncidentInr || worth(got) > worth(then) || cost > Math.max(0, lim.perDayInr - spent) || (!(lim.perDayInr > 0) && now.length)) looser = JSON.stringify({ lim, spent, now });
}
ok('every move ordered alone would have been allowed alone before, in a set no larger in cost or worth than the old limits gave', !looser, looser);
done();
