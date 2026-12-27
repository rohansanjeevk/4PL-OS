import { readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import { caseProblems, gradeReply, type GoldenCase } from '../../src/kernel/aibench';
import { setSampleProvider } from '../../src/kernel/ai';
import { extractText, scenarioFromText } from '../../src/kernel/aitasks';
import { candidatesOf, readDocument } from '../../src/kernel/docread';
import { readScenario } from '../../src/kernel/scenario';

const cases = JSON.parse(readFileSync('tests/ai/golden/offline-readers.json', 'utf8')) as GoldenCase[];
const status = cases.find(c => c.feature === 'status-extract')!;
const scenario = cases.find(c => c.feature === 'scenario-read')!;
const now = Date.UTC(2026, 11, 22, 12);
ok('reader goldens reject the deliberate wrong classifications and fields', cases.flatMap(caseProblems).length === 0);
ok('missing nested arrays fail the field grader', !gradeReply(status, '{"docKind":"STATUS_UPDATE","references":{"lr":"KLR123456"},"events":[]}').pass);

(globalThis as { window?: unknown }).window ??= {};
let answer: unknown = JSON.parse(status.good);
let prompt = '';
setSampleProvider(async () => ({ json: async (p: string) => { prompt = p; return answer; } }));
try {
  const ai = await extractText('email', status.facts);
  const rules = candidatesOf(readDocument(status.facts, { via: 'text', now }));
  ok('status gateway passes the facts to the stand-in and retains an actual delivery', prompt.includes(status.facts) && ai.candidates[0]?.code === 'DELIVERED' && ai.candidates[0]?.classifier === 'ACT');
  ok('status rule fallback also finds the actual delivery', rules[0]?.code === 'DELIVERED' && rules[0]?.classifier === 'ACT');
  answer = JSON.parse(scenario.good);
  const aiScenario = await scenarioFromText(scenario.facts, now);
  const ruleScenario = readScenario(scenario.facts, now);
  ok('scenario gateway passes the facts and retains port, place and duration', prompt.includes(scenario.facts) && aiScenario.settings.kind === 'port' && aiScenario.settings.locs.includes('INNSA') && aiScenario.settings.days === 10);
  ok('scenario rule fallback finds the same port and duration', ruleScenario.settings.kind === 'port' && ruleScenario.settings.locs.includes('INNSA') && ruleScenario.settings.days === 10);
} finally { setSampleProvider(null); }
done();
