import { readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import { AiError, setSampleProvider } from '../../src/kernel/ai';
import { incidentBrief } from '../../src/kernel/aitasks';
import { ruleIncidentBrief } from '../../src/kernel/incidentbrief';
import type { Incident } from '../../src/kernel/radar';

const golden = JSON.parse(readFileSync('tests/fixtures/ai/incident-rule-golden.json', 'utf8'));
const inc = golden.incident as Incident;
const facts = ruleIncidentBrief(inc, id => id === 'sample' ? 'Practice client' : id, true);
const grade = (text: string) => /simulated/i.test(text) && [...text.matchAll(/\bSHP-\d+\b/g)].every(m => facts.includes(m[0]));
ok('rule draft labels simulation and the estimated exposure assumption', /Simulated practice data/.test(facts) && /estimated to become late if the incident persists/i.test(facts) && facts.includes('SHP-2041'));
ok('carrier estimates and unreported readings remain separately labelled', facts.includes('4 carrier-revised estimates') && facts.includes('3 shipments are overdue without a report'));
ok('rule draft does not repeat the mixed observed-and-estimated aggregate', !facts.includes('20 shipments observed') && !facts.includes('12 hours over'));
ok('reference grader rejects an invented shipment', grade(golden.good) && !grade(golden.bad));
(globalThis as { window?: unknown }).window ??= {};
setSampleProvider(async () => async () => ({ text: golden.good }));
try {
  ok('incident gateway stand-in passes the golden grader', grade(await incidentBrief(facts)));
  setSampleProvider(null);
  let unavailable = false;
  try { await incidentBrief(facts); } catch (e) { unavailable = e instanceof AiError && e.code === 'unavailable'; }
  ok('no AI leaves a usable rule draft from the original incident', unavailable && grade(ruleIncidentBrief(inc, () => 'Practice client', true)));
} finally { setSampleProvider(null); }
done();
