// The agents' control room figures (#1181): shares come with their cases, a shadow answer is a count and nothing more
// until a person has decided, and what may act alone is read from the settings in force.
import { ok, done } from './_ok';
import type { KernelEvent } from '../../src/kernel/types';
import { projectAgents } from '../../src/kernel/agents/book';
import { sharedAt } from './_shared';
import { actingAlone, dutyFigures, existingStatus } from '../../src/kernel/agents/figures';
import { OTHER_DEFINITIONS } from '../../src/kernel/metrics';

const D = 'finance.audit' as const;
const DAY = 864e5;
const now = Date.UTC(2026, 11, 20);
let n = 0;
const ev = (at: number, actor: string, body: object) => ({ id: `e${n++}`, aggregateId: '_agents', shipmentId: '_agents', occurredAt: at, recordedAt: at, source: 'system', actor, ...body }) as unknown as KernelEvent;
const prop = (id: string, inr = 100) => ({ id, duty: D, simulated: true, action: 'approve', target: { kind: 'invoice', id, ref: id }, key: 'k', title: `Approve ${id}`, reason: 'r', evidence: [{ text: 't', source: 's' }], moneyInr: inr, contacts: 'none' });
const desk = `desk:${D}`;
const limits = { perDay: 5, perActionInr: 1000, perDayInr: 5000 };
const log = [
  ev(now - 5 * DAY, desk, { type: 'AGENT_PROPOSED', duty: D, shadow: true, proposals: [prop('s1'), prop('s2'), prop('s3')], withdrawn: [], ai: { calls: 2, chars: 900 } }),
  ev(now - 4 * DAY, desk, { type: 'AGENT_COMPARED', duty: D, items: [{ proposalId: 's1', agreed: true, did: 'Approved' }, { proposalId: 's2', agreed: false, did: 'Disputed' }] }),
  ev(now - 3 * DAY, 'asha', { type: 'AGENT_MODE_SET', duty: D, mode: 'alone' }),
  ev(now - 3 * DAY, 'asha', { type: 'AGENT_LIMITS_SET', duty: D, limits }),
  ev(now - 2 * DAY, desk, { type: 'AGENT_PROPOSED', duty: D, shadow: false, proposals: [prop('p1'), prop('p2', 300), prop('p3')], withdrawn: [] }),
  ev(now - 1.5 * DAY, desk, { type: 'AGENT_DONE', proposalId: 'p1', duty: D, action: 'approve', alone: true, moneyInr: 100, effects: [], limits }),
  ev(now - 0.2 * DAY, desk, { type: 'AGENT_DONE', proposalId: 'p2', duty: D, action: 'approve', alone: true, moneyInr: 300, effects: [], limits }),
  ev(now - 0.1 * DAY, desk, { type: 'AGENT_OUTCOME', duty: D, items: [{ proposalId: 'p1', good: true, why: 'Matched' }] }),
];
const b = projectAgents(log);
const f = dutyFigures(b, D, now);
ok('waiting counts only what a person has been shown', f.waiting === 1);
ok('today is the last 24 hours, with the money', f.aloneToday === 1 && f.aloneInr === 300 && f.doneToday === 1);
ok('turned out well counts known outcomes only', f.turnedOut.k === 1 && f.turnedOut.n === 1);
ok('agreement counts the cases a person has decided', f.agreed.k === 1 && f.agreed.n === 2 && f.differed.map((p) => p.id).join() === 's2');
ok('the undecided shadow answer is a number and nothing else', f.hidden === 1 && !JSON.stringify(f).includes('s3'));
ok('calls to Claude are counted', f.aiCalls === 2);
ok('the job shows as acting alone, and not once it is stopped', actingAlone(b, 1).join() === D && actingAlone(projectAgents([...log, ev(now, 'ravi', { type: 'AGENT_STOPPED', scope: 'finance' })]), 1).length === 0);
ok('nor with its limits back at zero', actingAlone(projectAgents([...log, ev(now, 'asha', { type: 'AGENT_LIMITS_SET', duty: D, limits: { perDay: 0, perActionInr: 0, perDayInr: 0 } })]), 1).length === 0);
ok('nothing acts alone on an empty log', actingAlone(projectAgents([]), 1).length === 0);
ok('a job that only spends money does not count while the limit all agents share is unset (#1459)', actingAlone(b, 0).length === 0);
const room = existingStatus('lead.room', { events: [], plans: [], reviews: [] }, now);
ok('the ops room reads its own limits: a person approves until an admin says otherwise', /person approves/.test(room.how) && room.aloneToday === 0);
const on = ev(now, 'asha', { type: 'OPS_LIMITS_SET', level: 2, perActionInr: 5000, perIncidentInr: 5000, perDayInr: 5000 });
const how = (events: KernelEvent[]) => existingStatus('lead.room', { events, plans: [], reviews: [] }, now).how;
ok('the ops room is said to act alone only once the shared limit is set too', /approves until the limit all agents share/.test(how([on])) && /^Acts alone/.test(how([on, sharedAt(now, 1)])));
ok('each figure has one definition, and the estimate says it is one', ['agentAgreement', 'agentTimeSaved', 'agentTurnedOut'].every((k) => !!OTHER_DEFINITIONS[k]) && /estimate/i.test(OTHER_DEFINITIONS.agentTimeSaved.name));
done();
