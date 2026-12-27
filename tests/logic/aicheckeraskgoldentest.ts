import { readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import { checkerLook, setSampleProvider } from '../../src/kernel/ai';
import { askWithClaude } from '../../src/kernel/aitasks';
import { gradeAskReply, gradeCheckerReply } from '../../src/kernel/aicheckeraskbench';
import { checkProposal, lookFacts, lookPrompt, readLook } from '../../src/kernel/checker';
import { makeFacts, type Proposal } from '../../src/kernel/agents/contract';
import { answerByRules, factLine, parseQuestion, retrieve } from '../../src/kernel/ask';
import { makePlan, creationEvent } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import type { KernelEvent } from '../../src/kernel/types';

const golden = JSON.parse(readFileSync('tests/fixtures/ai/checker-ask-goldens.json', 'utf8'));
const now = Date.UTC(2026, 11, 16, 10);
const invoice = { id: 'I1', partyId: 'TCI', number: 'SIM-INV-1', date: now - 1000, ccy: 'INR', total: 700, lines: [{ n: 1, code: 'TAX', description: 'GST', ref: '', amount: 500 }] };
const received = { id: 'received', aggregateId: 'I1', shipmentId: '_audit', type: 'INVOICE_RECEIVED', invoice, occurredAt: now - 1000, recordedAt: now - 1000, source: 'sim', actor: 'sim' } as unknown as KernelEvent;
const effect = { id: 'effect', aggregateId: 'I1', shipmentId: '_audit', type: 'INVOICE_APPROVED', invoiceId: 'I1', amount: 700, occurredAt: now, recordedAt: now, source: 'sim', actor: 'sim' } as unknown as KernelEvent;
const proposal: Proposal = { id: 'p1', duty: 'finance.audit', simulated: true, action: 'approve', target: { kind: 'invoice', id: 'I1', ref: 'SIM-INV-1' }, key: 'one', title: 'Approve practice invoice', reason: 'Review invoice', evidence: [], moneyInr: 700, contacts: 'none' };
const facts = makeFacts({ events: [received], shipments: new Map(), exceptions: [], staging: [], incidents: [], workspace: 'sandbox' });
const checkerFacts = lookFacts(proposal, [effect], facts, now);
const checkerPrompt = lookPrompt(proposal, [effect], facts, now);
ok('checker good golden is grounded in the proposed effect', gradeCheckerReply(golden.checker.good, checkerFacts).length === 0);
ok('checker grader rejects an invented quote and number', gradeCheckerReply(golden.checker.bad, checkerFacts).includes('unsupported evidence'));
const byRules = checkProposal(proposal, [effect], facts, now);
ok('without AI the independent Checker rules still catch the invoice mismatch', byRules.some(f => f.check === 'money' && /add up/i.test(f.why)));

const plan = makePlan(7, 77, now - 1000);
const ship = project([creationEvent(plan.id, { ...plan.plan, ref: '4PL-2612-0042' }, plan.createdAt)], now).get(plan.id)!;
const parsed = parseQuestion(golden.ask.question, now);
const matches = retrieve([ship], [], parsed);
const lines = matches.map(m => factLine(m.s, []));
ok('ask golden names only the retrieved practice shipment', matches.length === 1 && gradeAskReply(golden.ask.good, matches).length === 0);
ok('ask grader rejects the fabricated shipment', gradeAskReply(golden.ask.bad, matches).includes('unknown reference'));
let reply: unknown = golden.checker.good;
let prompt = '';
const previous = (globalThis as { window?: unknown }).window;
Object.assign(globalThis, { window: {} });
setSampleProvider(async () => ({ json: async (p: string) => { prompt = p; return reply; } }));
try {
  const check = await checkerLook(checkerPrompt);
  ok('checker gateway returns the golden fault against its real prompt', prompt === checkerPrompt && gradeCheckerReply(check, checkerFacts).length === 0 && readLook(check, checkerFacts)?.[0].check === 'money');
  reply = golden.checker.bad;
  ok('checker gateway flags an unsupported stand-in claim', gradeCheckerReply(await checkerLook(checkerPrompt), checkerFacts).includes('unsupported evidence'));
  reply = golden.ask.good;
  const answer = await askWithClaude(golden.ask.question, lines, parsed, 1, true, matches);
  ok('ask gateway uses the practice facts and retains the correct citation', prompt.includes(lines[0]) && answer.cites[0] === ship.id && !answer.struck.length);
  reply = golden.ask.bad;
  const invented = await askWithClaude(golden.ask.question, lines, parsed, 1, true, matches);
  ok('ask gateway exposes an invented reference', invented.struck.includes('4PL-9999-0001'));
  setSampleProvider(null);
  let checkerUnavailable = false;
  try { await checkerLook(checkerPrompt); } catch { checkerUnavailable = true; }
  ok('without AI the Checker rule fault still stands', checkerUnavailable && checkProposal(proposal, [effect], facts, now).some(f => f.check === 'money' && /add up/i.test(f.why)));
  let unavailable = false;
  try { await askWithClaude(golden.ask.question, lines, parsed, 1, true, matches); } catch { unavailable = true; }
  const fallback = answerByRules(parsed, matches, 1);
  ok('without AI the rule answer retains the matching shipment', unavailable && fallback.by === 'rules' && fallback.cites[0] === ship.id);
} finally { setSampleProvider(null); Object.assign(globalThis, { window: previous }); }
done();
