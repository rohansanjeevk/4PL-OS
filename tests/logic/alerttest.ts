// Alerts (server/notify, issue #104) and the decision rules both approval paths share (kernel/ops.ts):
// quiet hours, the email text, ids and budget checked in code, and a rejection that a later approval clears.
import { ok, done } from './_ok';
import { sendAfter, planMessage, withLink, newToken, tokenHash } from '../../server/notify/notify';
import { decisionEvents, projectPlans, rejectionEvent, type Plan } from '../../src/kernel/ops';
import type { KernelEvent } from '../../src/kernel/types';
import { reviewPlan } from '../../src/kernel/review';

const at = (h: number, m = 0) => Date.UTC(2026, 11, 17, h, m); // UTC; Asia/Kolkata is +5:30
// quiet 22:00 to 07:00 in India
const prefs = { plans: true, channel: 'email' as const, quiet_from: 22, quiet_to: 7, tz: 'Asia/Kolkata' };
ok('outside quiet hours, now', sendAfter(prefs, at(6)) === at(6)); // 11:30 in India
ok('inside quiet hours, when they end', sendAfter(prefs, at(18)) === at(1, 30) + 864e5); // 23:30 in India -> 07:00 = 01:30 UTC
ok('no quiet hours, now', sendAfter(null, at(18)) === at(18) && sendAfter({ ...prefs, quiet_from: 5, quiet_to: 5 }, at(18)) === at(18));
ok('quiet hours that do not wrap midnight', sendAfter({ ...prefs, quiet_from: 12, quiet_to: 14 }, at(7)) === at(8, 30)); // 12:30 -> 14:00 India

const plan = {
  id: 'plan-1', ref: 'OP-1', incidentId: 'inc', incidentTitle: 'Port strike at Nhava Sheva', createdAt: at(5), by: 'system', mode: 'rules', transcript: [], options: 2,
  actions: [
    { id: 'a1', ref: 'M1', sid: 's1', kind: 'HOT_BOX', legSeq: 1, costInr: 20000, where: 'INNSA', pBase: 0.8, pPlan: 0.3, avoidedInr: 50000 },
    { id: 'a2', ref: 'M2', sid: 's2', kind: 'HOT_BOX', legSeq: 1, costInr: 30000, where: 'INNSA', pBase: 0.7, pPlan: 0.4, avoidedInr: 40000 },
  ],
  notices: [], carrierAsk: '', summary: 'Expedite two premium boxes.', watch: [], forecast: { ships: 5, lateBase: 3.2, latePlan: 1.4 }, perShip: [], exceptions: [], budgetInr: 60000,
} as unknown as Plan;

const msg = planMessage(plan);
ok('the email names the plan, the moves and the forecast', msg.subject === 'Ops plan waiting: Port strike at Nhava Sheva' && /OP-1/.test(msg.text) && /M1/.test(msg.text) && /3\.2 of 5/.test(msg.text) && /₹50,000 in total/.test(msg.text));
ok('the stored text has no link', !/http|#t=/.test(msg.text));
const t = newToken();
ok('the link is added only when sending', withLink(msg.text, `https://x.test/act.html#t=${t}`).includes(t));
ok('tokens are long and random; only the hash is kept', t.length === 43 && newToken() !== t && (await tokenHash(t)).length === 64 && (await tokenHash(t)) !== t);

const ships = new Map([
  ['s1', { id: 's1', legs: [], mitigations: [] }],
  ['s2', { id: 's2', legs: [], mitigations: [] }],
]) as never;
const d = decisionEvents(plan, ['a1', 'a2'], ships, [], 'user-1', false, at(6));
ok('approving orders the moves and records the person', d.moves === 2 && d.events.filter((e) => e.type === 'MITIGATION').every((e) => e.actor === 'user-1') && d.events.at(-1)!.type === 'OPS_PLAN_DECIDED');
let refused = '';
try {
  decisionEvents(plan, ['a1', 'zz'], ships, [], 'user-1', false, at(6));
} catch (e) {
  refused = String(e);
}
ok('an id that is not one of the plan\'s moves is refused', /Not moves of plan OP-1: zz/.test(refused));
refused = '';
try {
  decisionEvents({ ...plan, budgetInr: 40000 }, ['a1', 'a2'], ships, [], 'user-1', false, at(6));
} catch (e) {
  refused = String(e);
}
ok('moves over the plan budget are refused', /over the plan's budget/.test(refused));

const created = { id: 'p', aggregateId: 'plan-1', shipmentId: '_ops', type: 'OPS_PLAN', plan, occurredAt: at(5), recordedAt: at(5), source: 'system', actor: 'system' } as KernelEvent;
const rej = rejectionEvent(plan, 'user-1', at(6));
for (const automatic of [false, true]) {
  const limited = { ...plan, budgetInr: 40000 };
  const first = decisionEvents(limited, ['a1'], ships, [], 'user-1', automatic, at(6), {
    limits: { level: 2, perActionInr: 20000, perIncidentInr: 40000 }, earned: new Set(['HOT_BOX']),
  }).events;
  const state = projectPlans([{ ...created, plan: limited } as KernelEvent, ...first])[0];
  refused = '';
  try {
    decisionEvents(state, ['a2'], ships, [], 'user-2', false, at(7));
  } catch (e) {
    refused = String(e);
  }
  ok('later approval counts the earlier ' + (automatic ? 'automatic' : 'manual') + ' order', /over the plan's budget/.test(refused));
  const exact = decisionEvents({ ...state, budgetInr: 50000 }, ['a1', 'a2'], ships, [], 'user-2', false, at(7));
  ok('exact budget orders only the remaining move after auto=' + automatic, exact.moves === 1 && exact.events[0].shipmentId === 's2');
}
const p1 = projectPlans([created, rej])[0];
ok('a rejection shows as rejected, by the person', p1.decided?.rejected === true && p1.decided.by === 'user-1' && p1.decided.approved.length === 0);
const later = decisionEvents(plan, ['a1'], ships, [], 'user-2', false, at(7)).events;
const p2 = projectPlans([created, rej, ...later])[0];
ok('approving later in the app clears the rejection', !p2.decided?.rejected && p2.decided?.approved.join() === 'a1');

ok('a rejected plan counts as decided, with nothing approved', !!p1.decided && p1.decided.approved.length === 0);
ok('a rejected plan is not reviewed (it ordered nothing)', reviewPlan(p1, new Map(), () => 24, at(9)) === null);

done();
