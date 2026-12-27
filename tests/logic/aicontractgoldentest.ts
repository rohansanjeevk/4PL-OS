import { readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import { setSampleProvider } from '../../src/kernel/ai';
import { readClientContractWithClaude, readContractWithClaude } from '../../src/kernel/aitasks';
import { readByRules, verify, type Reading } from '../../src/kernel/contract';
import { readClientContract, verifyClient, type CReading } from '../../src/kernel/clientcontractread';

const cases = JSON.parse(readFileSync('tests/fixtures/ai/contract-goldens.json', 'utf8'));
// The graders require the expected value and only evidence from the supplied synthetic document.
const carrierGrade = (r: Reading) => r.terms.some(t => t.kind === 'base' && t.amount === 1180 && t.ccy === 'USD' && t.equipment === '20GP') && r.terms.every(t => cases.carrier.facts.includes(t.evidence));
const clientGrade = (r: CReading) => r.terms.some(t => t.key === 'onTimeTarget' && t.value === 0.95) && r.terms.every(t => cases.client.facts.includes(t.evidence));
(globalThis as { window?: unknown }).window ??= {};
let answer: unknown = cases.carrier.good;
let prompt = '';
setSampleProvider(async () => ({ json: async (p: string) => { prompt = p; return answer; } }));
try {
  const carrier = await readContractWithClaude(cases.carrier.facts);
  ok('carrier stand-in is graded against its synthetic document', prompt.includes(cases.carrier.facts) && carrierGrade(carrier));
  ok('carrier rule fallback finds the rate with evidence', carrierGrade(verify(cases.carrier.facts, readByRules(cases.carrier.facts))));
  answer = cases.carrier.bad;
  const badCarrier = await readContractWithClaude(cases.carrier.facts);
  ok('an invented carrier rate is set aside and fails the grader', !carrierGrade(badCarrier) && badCarrier.unclear.length > 0);

  answer = cases.client.good;
  const client = await readClientContractWithClaude(cases.client.facts);
  ok('client stand-in is graded against its synthetic agreement', prompt.includes(cases.client.facts) && clientGrade(client));
  ok('client rule fallback finds the service target with evidence', clientGrade(verifyClient(cases.client.facts, readClientContract(cases.client.facts))));
  answer = cases.client.bad;
  const badClient = await readClientContractWithClaude(cases.client.facts);
  ok('an invented client target is set aside and fails the grader', !clientGrade(badClient) && badClient.unclear.length > 0);
} finally { setSampleProvider(null); }
done();
