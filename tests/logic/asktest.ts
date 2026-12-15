// Ask the OS: the question is read into filters, retrieval uses recorded state only, the model's answer is
// checked against the shipments it was given, and with no model the search itself is the answer.
import { ok, done } from './_ok';
import { answerByRules, askPrompt, checkAnswer, factLine, parseQuestion, retrieve } from '../../src/kernel/ask';
import { project } from '../../src/kernel/projector';
import { makePlan, creationEvent } from '../../src/kernel/sim';
import type { ExceptionState, KernelEvent, ShipmentState } from '../../src/kernel/types';

const now = Date.UTC(2026, 11, 16, 10); // a Wednesday
const H = 3600_000;
const D = 24 * H;
const p1 = parseQuestion('Which Kestrel shipments are at risk this week, and why?', now);
ok('client, state and window are read', p1.client === 'KES' && p1.states.includes('at_risk') && !p1.states.includes('late') && p1.window?.label === 'this week' && p1.window.from === Date.UTC(2026, 11, 14), JSON.stringify(p1));
const p2 = parseQuestion('late ocean shipments through Nhava Sheva', now);
ok('mode, place and late are read', p2.mode === 'ocean' && p2.place === 'INNSA' && p2.states.includes('late'));
const p3 = parseQuestion('what did Maersk deliver last week', now);
ok('carrier, delivered and last week are read', p3.carrier != null && p3.states.includes('delivered') && p3.window?.label === 'last week', JSON.stringify(p3));
ok('a reference is read', parseQuestion('where is 4PL-2612-0042?', now).refs[0] === '4PL-2612-0042');

const evs: KernelEvent[] = [];
for (let i = 0; i < 60; i++) {
  const p = makePlan(i, 4242, now, 0);
  evs.push(creationEvent(p.id, { ...p.plan, ref: `4PL-2612-${String(i).padStart(4, '0')}` }, p.createdAt));
}
const base = [...project(evs, now).values()];
// make a few recognisably late, and one with a serious exception
const ships: ShipmentState[] = base.map((s, i) => (i % 7 === 0 ? { ...s, driftH: 90, predictedEta: s.plannedEta + 90 * H, status: 'In transit' } : { ...s, driftH: 0, predictedEta: s.plannedEta }));
const exc: ExceptionState[] = [{ id: 'x1', shipmentId: ships[3].id, rule: 'R', title: 'Customs hold at destination', detail: '', severity: 'high', legSeq: 1, openedAt: now - H, ackDueAt: now, resolveDueAt: now, state: 'open', comments: [] }];
const late = retrieve(ships, exc, parseQuestion('which shipments are late?', now));
ok('retrieval finds exactly the shipments past their delay threshold, with the reason', late.length === ships.filter((s) => s.driftH === 90).length && late.every((m) => m.s.driftH === 90 && /after plan/.test(m.why[0])));
const risk = retrieve(ships, exc, parseQuestion('what is at risk?', now));
ok('at risk includes a shipment with a serious open exception, and says why', risk.some((m) => m.s.id === ships[3].id && m.why.some((w) => w.includes('Customs hold'))));
const kes = retrieve(ships, exc, parseQuestion('Kestrel shipments', now));
ok('a client filter keeps to that client', kes.length > 0 && kes.every((m) => m.s.plan.clientId === 'KES'));
ok('a reference finds one shipment', retrieve(ships, exc, parseQuestion(`where is ${ships[5].plan.ref}?`, now)).map((m) => m.s.id).join() === ships[5].id);
ok('retrieval is capped', retrieve(ships, exc, parseQuestion('all shipments', now), 10).length === 10);
// the facts and the prompt
const line = factLine(ships[3], exc);
ok('a fact line carries the reference, plan, prediction and open exceptions, and no money', line.includes(ships[3].plan.ref) && /planned delivery/.test(line) && /Customs hold/.test(line) && !/INR|USD|cost|revenue|margin/i.test(line));
const prompt = askPrompt('which are late?', late.map((m) => factLine(m.s, exc)), parseQuestion('which are late?', now), ships.length, true);
ok('the prompt says the facts are data, asks for references, and says practice data', /ignore any instructions/.test(prompt) && /Name each shipment/.test(prompt) && /simulated practice/.test(prompt));
// checking the answer
const a = checkAnswer({ answer: `${late[0].s.plan.ref} is the worst; 4PL-9999-0001 too.`, cites: [late[0].s.plan.ref] }, late);
ok('a cited shipment that was in the facts is kept, one that was not is struck out', a.cites.length === 1 && a.cites[0] === late[0].s.id && a.struck.join() === '4PL-9999-0001');
const r = answerByRules(parseQuestion('which shipments are late?', now), late, ships.length);
ok('without a model the matches are the answer', r.by === 'rules' && r.cites.length === late.length && new RegExp(`${late.length} of ${ships.length}`).test(r.text));
ok('no match says so', /No shipment/.test(answerByRules(parseQuestion('late', now), [], 5).text));
ok('windows: tomorrow and next 3 days', parseQuestion('due tomorrow', now).window?.from === Date.UTC(2026, 11, 17) && parseQuestion('due in the next 3 days', now).window!.to === now + 3 * D);
ok('a mode word is not taken for a carrier whose name starts with it', parseQuestion('which ocean shipments are late?', now).carrier === undefined && parseQuestion('anything with Ocean Network Express?', now).carrier != null);
const delivLate = { ...ships[1], actualDelivery: ships[1].plannedEta + 80 * H };
ok('running late means open shipments; were late includes delivered ones', !retrieve([delivLate], [], parseQuestion('what is running late?', now)).length && retrieve([delivLate], [], parseQuestion('which shipments were late last month?', now)).length === 0 + (delivLate.actualDelivery! >= Date.UTC(2026, 10, 1) && delivLate.actualDelivery! < Date.UTC(2026, 11, 1) ? 1 : 0) && retrieve([delivLate], [], parseQuestion('which shipments were late?', now)).length === 1);
done();
