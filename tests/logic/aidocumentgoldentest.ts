import { readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import { setSampleProvider } from '../../src/kernel/ai';
import { checkReadingWithClaude, readDocWithClaude } from '../../src/kernel/aitasks';
import { readDocByRules, type Doc } from '../../src/kernel/docs';
import { fieldOf, readDocument } from '../../src/kernel/docread';

const cases = JSON.parse(readFileSync('tests/fixtures/ai/document-goldens.json', 'utf8'));
const grade = (r: Pick<Doc, 'kind' | 'fields'>) => r.kind === 'BL' && r.fields.grossWeightKg?.value === '1200' && r.fields.pieces?.value === '30' && Object.values(r.fields).every(f => f && cases.bill.facts.includes(f.evidence));
(globalThis as { window?: unknown }).window ??= {};
let reply: unknown = cases.bill.good;
let prompt = '';
setSampleProvider(async () => ({ json: async (p: string) => { prompt = p; return reply; } }));
try {
  const ai = await readDocWithClaude(cases.bill.facts);
  ok('shipping document stand-in passes the evidence grader', prompt.includes(cases.bill.facts) && grade(ai));
  ok('shipping document rule fallback passes the same grader', grade(readDocByRules(cases.bill.facts)));
  reply = cases.bill.bad;
  const bad = await readDocWithClaude(cases.bill.facts);
  ok('a fabricated weight is dropped and fails the grader', !grade(bad) && !bad.fields.grossWeightKg);

  const rules = readDocument(cases.pod.facts, { via: 'text' });
  const original = fieldOf(rules, 'receivedBy');
  reply = cases.pod.good;
  const checked = await checkReadingWithClaude(rules, cases.pod.facts);
  ok('a stand-in check preserves the rule value and is shown beside it', !!original && fieldOf(checked, 'receivedBy')?.value === original.value && fieldOf(checked, 'receivedBy')?.check?.verdict === 'agree');
  reply = cases.pod.bad;
  const invented = await checkReadingWithClaude(rules, cases.pod.facts);
  ok('an unsupported correction becomes unsure; the rule fallback stands', fieldOf(invented, 'receivedBy')?.value === original?.value && fieldOf(invented, 'receivedBy')?.check?.verdict === 'unsure');
} finally { setSampleProvider(null); }
done();
