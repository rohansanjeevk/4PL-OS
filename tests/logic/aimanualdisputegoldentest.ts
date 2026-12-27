import { readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import { AiError, setSampleProvider } from '../../src/kernel/ai';
import { draftDispute, draftEscalation, escalationPrompt, readRoutine } from '../../src/kernel/aitasks';
import { gradeReply, type GoldenCase } from '../../src/kernel/aibench';
import { readReply, routinePrompt } from '../../src/kernel/agents/taughtread';
import { routineErrors } from '../../src/kernel/agents/taughtlist';
import { SIM_NOTE, letterProblem, ruleLetter, type DisputePack } from '../../src/kernel/dispute';
import { makePlan, creationEvent } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import type { ExceptionState } from '../../src/kernel/types';

const g = JSON.parse(readFileSync('tests/fixtures/ai/manual-dispute-goldens.json', 'utf8'));
const now = Date.UTC(2026, 11, 16, 10);
const p = makePlan(7, 77, now - 1000);
const ship = project([creationEvent(p.id, { ...p.plan, ref: '4PL-2612-0042', refs: { LR: 'LR-55120' } }, p.createdAt)], now).get(p.id)!;
const exception: ExceptionState = { id: 'x1', shipmentId: ship.id, rule: 'SILENT_LEG', title: 'Carrier update overdue', detail: 'No recent report.', severity: 'high', legSeq: 1, openedAt: now - 3600000, ackDueAt: now, resolveDueAt: now + 3600000, state: 'open', comments: [] };
const ePrompt = escalationPrompt(exception, ship, 'firm', now);
const escalationCase: GoldenCase = { feature: 'escalation', id: 'sandbox-escalation', facts: ePrompt, shape: 'json', keys: ['subject', 'body'], mustInclude: ['4PL-2612-0042', 'LR-55120'], refsFromFacts: true, good: JSON.stringify(g.escalation.good), bad: [] };
const pack: DisputePack = { invoiceId: 'I1', invoiceNo: 'SIM-INV-1', carrier: 'Practice Carrier', partyId: 'TCI', date: now, ccy: 'INR', amount: 500, simulated: true, attached: [], missing: [], lines: [{ n: 1, code: 'DETENTION', description: 'Detention', ref: 'LR-55120', status: 'over', billed: 1000, payable: 500, disputed: 500, why: 'Contract rate', passage: { text: g.dispute.passage, doc: 'Practice contract' }, times: [], missing: [] }] };
const rule = ruleLetter(pack);
ok('dispute rule fallback produces a labelled letter with the exact passage', rule.body.includes(SIM_NOTE) && rule.body.includes(g.dispute.passage) && !letterProblem(pack, rule.body));
ok('dispute grader rejects a changed passage and an invented amount', !!letterProblem(pack, rule.body.replace(g.dispute.passage, 'Different clause')) && !!letterProblem(pack, `${rule.body}\n${g.dispute.invented}`));
const routineGrade = (reply: unknown) => {
  const parsed = readReply(reply, g.routine.words, []);
  return { parsed, valid: !routineErrors(parsed.routine).length && parsed.routine.steps.length === 2 && !parsed.left.length };
};
ok('taught-routine good golden uses the allowed list and stated hours', routineGrade(g.routine.good).valid);
ok('taught-routine grader flags a forbidden action and invented hours', !routineGrade(g.routine.bad).valid && routineGrade(g.routine.bad).parsed.left.some(x => x.includes('99 hours')));
ok('escalation grader accepts the synthetic answer and rejects a made-up reference', gradeReply(escalationCase, JSON.stringify(g.escalation.good)).pass && !gradeReply(escalationCase, JSON.stringify(g.escalation.bad)).pass);

let reply: unknown = g.routine.good;
let prompt = '';
const original = (globalThis as { window?: unknown }).window;
Object.assign(globalThis, { window: {} });
setSampleProvider(async () => ({ json: async (p: string) => { prompt = p; return reply; } }));
try {
  const taught = await readRoutine(routinePrompt(g.routine.words));
  ok('routine gateway passes the description to the stand-in and its reply passes the grader', prompt.includes(g.routine.words) && routineGrade(taught).valid);
  reply = g.routine.bad;
  ok('routine gateway reply keeps forbidden actions out and flags invented hours', !routineGrade(await readRoutine(routinePrompt(g.routine.words))).valid);
  reply = g.escalation.good;
  const escalation = await draftEscalation(exception, ship, 'firm', undefined, now);
  ok('escalation gateway passes the actual synthetic facts and is graded', prompt === ePrompt && gradeReply(escalationCase, JSON.stringify(escalation)).pass);
  reply = g.escalation.bad;
  ok('escalation gateway invented reference fails the grader', !gradeReply(escalationCase, JSON.stringify(await draftEscalation(exception, ship, 'firm', undefined, now))).pass);
  reply = rule;
  const input = { carrier: pack.carrier, invoiceNo: pack.invoiceNo, invoiceDate: '16 Dec 2026', ccy: 'INR', lines: [], total: '500', pack: { letter: rule.body, passages: [g.dispute.passage], simNote: SIM_NOTE } };
  const dispute = await draftDispute(input);
  ok('dispute gateway passes the pack and its stand-in letter passes the existing grader', prompt.includes(rule.body) && prompt.includes(g.dispute.passage) && !letterProblem(pack, dispute.body));
  reply = { ...rule, body: `${rule.body}\n${g.dispute.invented}` };
  ok('dispute gateway invented figure fails the existing grader', !!letterProblem(pack, (await draftDispute(input)).body));
  setSampleProvider(null);
  const unavailable = async (f: () => Promise<unknown>) => { try { await f(); return false; } catch (e) { return e instanceof AiError && e.code === 'unavailable'; } };
  ok('without AI the dispute rule letter remains available', await unavailable(() => draftDispute(input)) && !letterProblem(pack, ruleLetter(pack).body));
  ok('without AI routine and escalation requests report unavailable', await unavailable(() => readRoutine(routinePrompt(g.routine.words))) && await unavailable(() => draftEscalation(exception, ship, 'firm', undefined, now)));
} finally { setSampleProvider(null); Object.assign(globalThis, { window: original }); }
done();
