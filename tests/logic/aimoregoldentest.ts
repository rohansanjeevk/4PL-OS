import { readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import { setSampleProvider } from '../../src/kernel/ai';
import { digestProse, incidentBrief } from '../../src/kernel/aitasks';
import { caseProblems, gradeReply, type GoldenCase } from '../../src/kernel/aibench';
import { digestByRules, digestFacts, type Digest } from '../../src/kernel/digest';

const cases = JSON.parse(readFileSync('tests/ai/golden/more-offline.json', 'utf8')) as GoldenCase[];
const digestCase = cases.find(c => c.feature === 'weekly-digest')!;
const incidentCase = cases.find(c => c.feature === 'incident-brief')!;
ok('additional goldens detect their deliberate failures', cases.flatMap(caseProblems).length === 0);

// Exercise the actual gateway with a deterministic local stand-in, including the facts passed to its prompt.
const prompts: string[] = [];
let reply = digestCase.good;
const fake = async (prompt: string) => { prompts.push(prompt); return { text: reply }; };
const originalWindow = (globalThis as { window?: unknown }).window;
Object.assign(globalThis, { window: {} });
setSampleProvider(async () => fake);
try {
  const digest = await digestProse(digestCase.facts);
  reply = incidentCase.good;
  const incident = await incidentBrief(incidentCase.facts);
  ok('stand-in digest follows its golden', gradeReply(digestCase, digest).pass && prompts[0].includes(digestCase.facts));
  ok('stand-in incident follows its golden', gradeReply(incidentCase, incident).pass && prompts[1].includes(incidentCase.facts));
  reply = incidentCase.bad[0].reply;
  ok('grader catches a fabricated shipment from the gateway', !gradeReply(incidentCase, await incidentBrief(incidentCase.facts)).pass);
} finally {
  setSampleProvider(null);
  Object.assign(globalThis, { window: originalWindow });
}

const practice: Digest = { role: 'ops', weekEnding: 1, simulated: true, sections: [
  { title: 'At a glance', tab: 'tree', items: [{ key: 'count', text: '12 shipments', tab: 'tree' }], empty: '' },
] };
const fallback = digestByRules(practice);
ok('real rule fallback keeps the recorded figure and simulation label', gradeReply({ ...digestCase, facts: digestFacts(practice) }, fallback).pass);
done();
