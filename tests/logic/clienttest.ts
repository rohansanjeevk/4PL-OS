// Client updates: a client's tracking view holds only its own shipments and no money; a delay past the
// threshold offers a drafted notice once per level; the weekly summary is built from the event log.
import { ok, done } from './_ok';
import { delayNoticeByRules, keepsFacts, nextStepTimeNote, noticeAfterH, noticesDue, projectNotices, trackingView, weekly, weeklyByRules } from '../../src/kernel/client';
import { project } from '../../src/kernel/projector';
import { oneClient } from '../../src/kernel/orders';
import { makePlan, creationEvent } from '../../src/kernel/sim';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const now = Date.UTC(2026, 11, 15, 10);
const H = 3600_000;
const evs: KernelEvent[] = [];
for (let i = 0; i < 40; i++) {
  const p = makePlan(i, 777, now - 20 * 24 * H + i * 10 * H, 0);
  evs.push(creationEvent(p.id, { ...p.plan, ref: `4PL-T-${String(i).padStart(3, '0')}` }, p.createdAt));
}
const ships = project(evs, now);
const list = [...ships.values()];
const clients = [...new Set(list.map((s) => s.plan.clientId))];
ok('the sample covers several clients', clients.length >= 3, clients.join(', '));
const c = clients[0];
const view = trackingView(list, c);
ok('the tracking view holds exactly that client\'s shipments', view.length === list.filter((s) => s.plan.clientId === c).length && view.every((r) => ships.get(r.id)!.plan.clientId === c));
const json = JSON.stringify(view);
ok('no money field and no other client\'s name in the view', !/revenue|cost|margin|Inr|price|rate"/i.test(json) && clients.slice(1).every((o) => !list.filter((s) => s.plan.clientId === o).some((s) => json.includes(s.plan.ref))));

// make one shipment late
const s0 = list.find((s) => s.plan.clientId === c)!;
const originalStep = s0.legs[0].milestones[0];
const stepShip = (est?: number): ShipmentState => ({ ...s0, actualDelivery: undefined, legs: [{ ...s0.legs[0], milestones: [{ ...originalStep, plannedAt: now - H, act: undefined, est }] }] });
const plannedStep = trackingView([stepShip()], c)[0].next!;
const expectedStep = trackingView([stepShip(now + H)], c)[0].next!;
ok('an unreported past plan is marked planned and not reported yet', plannedStep.at === now - H && nextStepTimeNote(plannedStep, now) === 'Planned; not reported yet');
ok('a carrier estimate is marked expected, with overdue status based on the estimate', expectedStep.at === now + H && nextStepTimeNote(expectedStep, now) === 'Expected' && nextStepTimeNote(expectedStep, now + 2 * H) === 'Expected; not reported yet');
const late: ShipmentState = { ...s0, actualDelivery: undefined, predictedEta: s0.plannedEta + 3 * noticeAfterH('ocean') * H, driftH: 3 * noticeAfterH('ocean') };
const onTimeS: ShipmentState = { ...list.filter((s) => s.plan.clientId === c)[1], actualDelivery: undefined, driftH: 1 };
let due = noticesDue([late, onTimeS], c, []);
ok('a shipment past its threshold is offered a notice; one on plan is not', due.length === 1 && due[0].s.id === late.id);
const n = delayNoticeByRules(late, true);
ok('the drafted notice names the shipment, both dates and the practice-data line, with no money', n.body.includes(late.plan.ref) && /Planned delivery/.test(n.body) && /Expected delivery now/.test(n.body) && /Practice data/.test(n.body) && !/INR|USD|EUR|₹|\$/.test(n.body));
const base = { aggregateId: late.id, shipmentId: late.id, source: 'manual' as const, actor: 'u1', occurredAt: now - H, recordedAt: now - H };
const approved = projectNotices([{ ...base, id: 'n1', type: 'CLIENT_NOTICE_APPROVED', clientId: c, kind: 'delay', subject: n.subject, body: n.body, driftH: late.driftH, by: 'rules' } as KernelEvent]);
due = noticesDue([late], c, approved);
ok('once approved, the same delay is not offered again', due.length === 0);
const worse: ShipmentState = { ...late, driftH: late.driftH + noticeAfterH(late.modes.includes('ocean') ? 'ocean' : late.modes.includes('air') ? 'air' : 'road') };
ok('a further slip of one threshold offers it again', noticesDue([worse], c, approved).length === 1);
const skipped = projectNotices([{ ...base, id: 'n2', type: 'CLIENT_NOTICE_SKIPPED', clientId: c, driftH: late.driftH, note: 'Client already told by phone' } as KernelEvent]);
ok('a skipped notice is recorded and not offered again at that level', skipped[0].kind === 'skipped' && noticesDue([late], c, skipped).length === 0);
ok('a delivered shipment is never offered a notice', noticesDue([{ ...late, actualDelivery: now }], c, []).length === 0);

// rewrite checks
ok('a rewrite that keeps every fact passes', keepsFacts(n.body, n.body.replace('Kind regards', 'Best')).length === 0);
const dropped = keepsFacts(n.body, n.body.replace(late.plan.ref, 'your shipment'));
ok('a rewrite that drops the reference is caught', dropped.includes(late.plan.ref), dropped.join(', '));

// weekly
const w = weekly(list, c, now, approved, { value: 0.8, n: 5, lo: 0.38, hi: 0.96 });
const mine = list.filter((s) => s.plan.clientId === c);
ok('the week counts come from the log', w.booked.length === mine.filter((s) => s.createdAt >= now - 7 * 24 * H).length && w.delivered.length === mine.filter((s) => s.actualDelivery && s.actualDelivery >= now - 7 * 24 * H && s.actualDelivery < now).length && w.noticesSent === 1);
const wb = weeklyByRules(w, true);
ok('the summary states the on-time rate with its range, and no money', /80% on time \(5 delivered; likely range 38% to 96%\)/.test(wb.body) && !/INR|USD|₹/.test(wb.body) && /Practice data/.test(wb.body), wb.body.slice(0, 300));
ok('another client\'s shipments never reach the summary', clients.slice(1).every((o) => !list.filter((s) => s.plan.clientId === o).some((s) => wb.body.includes(s.plan.ref))));
// a load, and so a shipment and what a client portal shows of it, belongs to one client (#106)
ok('a load of one client\'s orders is that client\'s', oneClient([{ clientId: 'KES' }, { clientId: 'KES' }]) === 'KES');
let mixed = '';
try {
  oneClient([{ clientId: 'KES' }, { clientId: 'AUR' }]);
} catch (e) {
  mixed = (e as Error).message;
}
ok('orders of two clients are refused as one load', /one client's orders/.test(mixed) && /KES, AUR/.test(mixed), mixed);
done();
