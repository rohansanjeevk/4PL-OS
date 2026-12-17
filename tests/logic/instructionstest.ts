// Client handling instructions (#133): scoped to a client, site, lane or item and a step; shown where the step is on
// the shipment, ticked when followed, counted as missed when the step happened without a tick, and fed into what
// worked last time.
import { ok, done } from './_ok';
import { dueFor, inScope, instructionErrors, missedInstructions, projectInstructions, sampleInstructions, savedByFollowed, scopeText, FOLLOW_GRACE_H, type Instruction, type InstructionEvent } from '../../src/kernel/instructions';
import { casesFrom } from '../../src/kernel/precedent';
import { OTHER_DEFINITIONS } from '../../src/kernel/metrics';
import type { ExceptionState, KernelEvent, MilestoneCode, ShipmentState } from '../../src/kernel/types';

const H = 36e5;
const D = 864e5;
const now = Date.UTC(2026, 11, 17, 6);
let seq = 0;
const ev = (e: InstructionEvent, actor = 'u1', at = now): KernelEvent => ({ ...e, id: `e${++seq}`, aggregateId: '_hi', shipmentId: '_hi', occurredAt: at, recordedAt: at, source: 'manual', actor }) as unknown as KernelEvent;
const ms = (code: MilestoneCode, locationId: string, plannedAt: number, act?: number) => ({ code, locationId, plannedAt, act });
const ship = (id: string, client: string, legs: { seq: number; milestones: ReturnType<typeof ms>[] }[], lines?: { sku: string }[]) =>
  ({ id, createdAt: now - 20 * D, plan: { ref: `R-${id}`, clientId: client, origin: 'BHW', destination: 'GGN', pieces: 10, weightKg: 500, lines: lines?.map((l) => ({ ...l, description: l.sku, qty: 5, needBy: 0 })) }, legs: legs.map((l) => ({ ...l, mode: 'road', partyId: 'P', from: 'BHW', to: 'GGN', status: 'done', details: {} })) }) as unknown as ShipmentState;

const call: Instruction = { id: 'I1', scope: 'client', value: 'AUR', step: 'DELIVERED', text: '  Call the site 2 hours before  ', from: now - 30 * D };
const gate: Instruction = { id: 'I2', scope: 'site', value: 'GGN', step: 'DELIVERED', text: 'Gate 3 only', from: now - 30 * D };
const stack: Instruction = { id: 'I3', scope: 'item', value: 'PUMP-1', step: 'LOADED', text: 'No double stacking', from: now - 30 * D };
const lane: Instruction = { id: 'I4', scope: 'lane', value: 'BHW|GGN', step: 'PICKED_UP', text: 'Check the seal', from: now - 30 * D };

// 1. validation and scope
ok('a sound instruction passes', instructionErrors(call).length === 0);
ok('an empty text is refused', instructionErrors({ ...call, text: '  ' }).length > 0);
ok('an unknown client is refused', instructionErrors({ ...call, value: 'ZZZ' }).length > 0);
ok('a lane with the same ends is refused', instructionErrors({ ...lane, value: 'GGN|GGN' }).length > 0);
ok('an item code with spaces is refused', instructionErrors({ ...stack, value: 'a b' }).length > 0);
const s1 = ship('S1', 'AUR', [{ seq: 1, milestones: [ms('PICKED_UP', 'BHW', now - 5 * D, now - 5 * D), ms('LOADED', 'BHW', now - 5 * D, now - 5 * D + H), ms('DELIVERED', 'GGN', now - 3 * D, now - 3 * D)] }], [{ sku: 'PUMP-1' }]);
ok('a client instruction takes in that client only', inScope(call, s1, 'X') && !inScope({ ...call, value: 'NWA' }, s1, 'X'));
ok('a site instruction takes in that place only', inScope(gate, s1, 'GGN') && !inScope(gate, s1, 'BHW'));
ok('a lane and an item take in the shipment that matches', inScope(lane, s1, 'X') && inScope(stack, s1, 'X') && !inScope({ ...stack, value: 'OTHER' }, s1, 'X'));
ok('the scope reads in words', scopeText(lane).includes(' to ') && scopeText(call) === 'Aurum Pharma');

// 2. projection, due and ticks
const base = [call, gate, stack, lane].map((i) => ev({ type: 'INSTRUCTION_SET', instruction: i }, 'u1', i.from));
let st = projectInstructions(base);
ok('instructions in force are listed, trimmed', st.active.length === 4 && st.active.find((i) => i.id === 'I1')!.text === 'Call the site 2 hours before');
ok('an invalid instruction is not recorded', projectInstructions([ev({ type: 'INSTRUCTION_SET', instruction: { ...call, id: 'BAD', text: '' } })]).active.length === 0);
let due = dueFor(s1, st, now);
ok('each instruction shows at its step on the leg', due.length === 4 && due.map((d) => d.step).join(',') === 'PICKED_UP,LOADED,DELIVERED,DELIVERED', due.map((d) => d.step).join(','));
ok('steps that happened with no tick are missed', due.every((d) => d.state === 'missed'));
const ticks = [
  ev({ type: 'INSTRUCTION_DONE', sid: 'S1', instructionId: 'I1', legSeq: 1, done: true, at: now - 3 * D - H }),
  ev({ type: 'INSTRUCTION_DONE', sid: 'S1', instructionId: 'I2', legSeq: 1, done: true, at: now - 3 * D + (FOLLOW_GRACE_H + 1) * H }), // too late
  ev({ type: 'INSTRUCTION_DONE', sid: 'S1', instructionId: 'I3', legSeq: 1, done: true, at: now - 5 * D }),
  ev({ type: 'INSTRUCTION_DONE', sid: 'S1', instructionId: 'I3', legSeq: 1, done: false, at: now - 5 * D }), // taken back
];
st = projectInstructions([...base, ...ticks]);
due = dueFor(s1, st, now);
const by = (id: string) => due.find((d) => d.instruction.id === id)!;
ok('a tick before the step is followed', by('I1').state === 'done' && by('I1').tick!.by === 'u1');
ok('a tick after the grace is missed', by('I2').state === 'missed');
ok('a tick taken back counts as none', by('I3').state === 'missed' && by('I3').tick === null);
ok('a leg filter keeps only that leg', dueFor(s1, st, now, 2).length === 0 && dueFor(s1, st, now, 1).length === 4);

// a step still to come: due soon or later, and a tick before it counts as done
const s2 = ship('S2', 'AUR', [{ seq: 1, milestones: [ms('DELIVERED', 'GGN', now + 10 * H)] }, { seq: 2, milestones: [ms('DELIVERED', 'GGN', now + 5 * D)] }]);
const d2 = dueFor(s2, st, now).filter((d) => d.instruction.id === 'I1');
ok('a step within a day is due, one further off later', d2[0].state === 'due' && d2[1].state === 'later');
const st3 = projectInstructions([...base, ev({ type: 'INSTRUCTION_DONE', sid: 'S2', instructionId: 'I1', legSeq: 1, done: true })]);
ok('a tick on a step still to come is done', dueFor(s2, st3, now).find((d) => d.instruction.id === 'I1' && d.legSeq === 1)!.state === 'done');

// an instruction set after the step does not apply to it; a removed one does not apply after its removal
const late = projectInstructions([ev({ type: 'INSTRUCTION_SET', instruction: { ...call, from: now - D } }, 'u1', now - D)]);
ok('an instruction set after the step does not count against it', dueFor(s1, late, now).length === 0);
const removed = projectInstructions([...base, ev({ type: 'INSTRUCTION_REMOVED', instructionId: 'I1' }, 'u1', now - 4 * D)]);
ok('a removed instruction leaves the active list', !removed.active.some((i) => i.id === 'I1'));
ok('a removed instruction does not apply to a step after its removal', !dueFor(s1, removed, now).some((d) => d.instruction.id === 'I1'));
ok('nor to a step still to come', !dueFor(s2, removed, now).some((d) => d.instruction.id === 'I1'));
const edited = projectInstructions([...base, ev({ type: 'INSTRUCTION_SET', instruction: { ...call, text: 'Call 3 hours before', from: now - D } }, 'u1', now - D)]);
ok('an edit keeps the old wording for a step that already happened', dueFor(s1, edited, now).find((d) => d.instruction.id === 'I1')!.instruction.text === 'Call the site 2 hours before');
ok('and shows the new wording for a step still to come', dueFor(s2, edited, now).find((d) => d.instruction.id === 'I1')!.instruction.text === 'Call 3 hours before');
ok('an edit replaces the version in force', edited.active.filter((i) => i.id === 'I1').length === 1);

// 3. missed counts with ranges
const m = missedInstructions([s1, s2], st, now - 30 * D, now, now);
ok('missed counts only steps that happened in the period', m.all.n === 4 && m.all.missed === 3, `${m.all.missed}/${m.all.n}`);
ok('the missed rate has its Wilson range', m.all.lo < 0.75 && m.all.hi > 0.75 && m.all.lo >= 0 && m.all.hi <= 1);
ok('by instruction, client and step', m.byInstruction.length === 4 && m.byClient[0].label === 'Aurum' && m.byStep.find((x) => x.key === 'DELIVERED')!.n === 2);
ok('missed per shipment, and the list of misses', m.perShipment.get('S1') === 3 && !m.perShipment.has('S2') && m.missed.length === 3 && m.missed[0].ref === 'R-S1');
ok('no instructions give no rows', missedInstructions([s1], projectInstructions([]), 0, now, now).all.n === 0);

// 4. fed into what worked last time
const exc = (id: string, sid: string): ExceptionState => ({ id, shipmentId: sid, rule: 'ETA_DRIFT', title: '', detail: '', severity: 'medium', legSeq: 1, openedAt: now - 6 * D, ackDueAt: 0, resolveDueAt: 0, state: 'resolved', resolvedAt: now - 5 * D, reason: 'CLIENT_INFORMED', comments: [] });
const withDel = (s: ShipmentState, onTime: boolean) => ({ ...s, actualDelivery: now - 3 * D, plannedEta: now - 3 * D + (onTime ? H : -3 * D), predictedEta: now - 3 * D, mitigations: [] }) as unknown as ShipmentState;
const ships = new Map([
  ['S1', withDel(s1, false)],
  ['S3', withDel({ ...s1, id: 'S3' } as ShipmentState, true)],
  ['S4', withDel({ ...s1, id: 'S4' } as ShipmentState, true)],
]);
const cases = casesFrom([exc('X1', 'S1'), exc('X3', 'S3'), exc('X4', 'S4')], ships, undefined, new Map([['S1', 2], ['S3', 0]]));
ok('a case carries the instructions missed on its shipment', cases.find((c) => c.sid === 'S1')!.missed === 2 && cases.find((c) => c.sid === 'S3')!.missed === 0 && cases.find((c) => c.sid === 'S4')!.missed === undefined);
const split = savedByFollowed(cases);
ok('cases split by followed and missed, with no instruction left out', split.known === 2 && split.followed.n === 1 && split.missed.n === 1);
ok('each side has its saved share and range', split.followed.rate === 1 && split.missed.rate === 0 && split.missed.hi > 0);

// 5. sample
const sample = sampleInstructions([s1, s2, ship('S5', 'NWA', [{ seq: 1, milestones: [ms('WH_IN', 'BHW', now - 9 * D, now - 9 * D), ms('DELIVERED', 'GGN', now - 8 * D, now - 8 * D)] }])], now);
ok('the sample is marked as sample', sample.length > 0 && sample.every((x) => x.e.sample));
ok('the sample sets instructions and ticks', sample.some((x) => x.e.type === 'INSTRUCTION_SET') && sample.some((x) => x.e.type === 'INSTRUCTION_DONE'));
ok('the sample is in time order', sample.every((x, i) => i === 0 || x.at >= sample[i - 1].at));
ok('sample ticks are not in the future', sample.every((x) => x.at <= now));
const sst = projectInstructions(sample.map((x) => ev(x.e, 'sim', x.at)));
ok('the projection says the sample is there', sst.hasSample && sst.active.length >= 3);
ok('the sample is the same each time', JSON.stringify(sampleInstructions([s1, s2], now)) === JSON.stringify(sampleInstructions([s1, s2], now)));

// 6. definitions
ok('the measures are defined once', !!OTHER_DEFINITIONS.instructionsMissed && !!OTHER_DEFINITIONS.instructionsAndSaved);
done();
