// AI test bench, part 1 (#413): every AI feature has golden cases; each case's good reply passes the graders and each
// bad reply fails for the reason it states; the graders catch broken JSON, a wrong label, a made-up reference, money
// in client text, a number not in the facts and an over-long reply; a feature's score is held against its bar.
import { readdirSync, readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import { briefingByRules, type Briefing } from '../../src/kernel/briefing';
import { AI_BAR, AI_FEATURES, AI_TIER, caseProblems, featureScore, gradeReply, type GoldenCase } from '../../src/kernel/aibench';

const dir = 'tests/ai/golden';
const cases: GoldenCase[] = readdirSync(dir)
  .filter((f) => f.endsWith('.json'))
  .flatMap((f) => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')) as GoldenCase[]);

ok('every AI feature has golden cases, a tier and a bar', AI_FEATURES.every((f) => cases.some((c) => c.feature === f) && AI_TIER[f] && AI_BAR[f] > 0 && AI_BAR[f] <= 1));
ok('case ids are unique', new Set(cases.map((c) => c.id)).size === cases.length);
const problems = cases.flatMap(caseProblems);
ok('each good reply passes, and each bad reply fails for the reason it states', problems.length === 0, problems.join(' | '));
ok('golden cases hold no live client data: no live workspace marker or real email address', cases.every((c) => !/"ws":\s*"live"|@[a-z0-9-]+\.(com|in|co)\b/i.test(JSON.stringify(c))));

// This case grades actual rule-produced text, not a hand-written stand-in reply.
const practiceBrief: Briefing = { role: 'ops', from: 1, to: 2, changed: [
  { key: 'excOpened', n: 14, label: 'exceptions opened', route: 'exceptions', where: 'Exceptions' },
  { key: 'excOpenedHot', n: 3, label: 'high or critical', route: 'exceptions', where: 'Exceptions' },
], decide: [], alone: [] };
const ruleCase = cases.find((c) => c.id === 'brief-rules-practice')!;
const ruleScore = gradeReply(ruleCase, briefingByRules(practiceBrief, 'in the last 16 hours', true));
ok('golden briefing case grades the real simulated rule fallback', ruleScore.pass, ruleScore.failures.join('; '));

// the graders on their own
const base: GoldenCase = { feature: 'report-summary', id: 't', facts: 'Delivered 412 shipments for SHP-2041; 91% on time.', shape: 'text', good: '', bad: [] };
ok('a made-up reference is caught', gradeReply({ ...base, refsFromFacts: true }, 'See SHP-2042.').failures.some((f) => f.startsWith('refs')));
ok('a reference from the facts passes, in any spacing', gradeReply({ ...base, refsFromFacts: true }, 'See SHP-2041.').pass);
ok('money in client text is caught, in rupees, dollars or words', ['saved ₹2,000', 'cost went down', 'USD 40', 'our margin'].every((t) => !gradeReply({ ...base, noMoney: true }, t).pass));
ok('a number not in the facts is caught; one from the facts passes', !gradeReply({ ...base, numbersFromFacts: true }, '413 shipments').pass && gradeReply({ ...base, numbersFromFacts: true }, '412 shipments, 91% on time').pass);
ok('an over-long reply is caught', !gradeReply({ ...base, maxWords: 3 }, 'one two three four').pass);
const json: GoldenCase = { ...base, shape: 'json', keys: ['a'], label: { key: 'a', value: 'x' } };
ok('a JSON reply in a code fence is read', gradeReply(json, '```json\n{"a":"x"}\n```').pass);
ok('broken JSON, a missing key and a wrong label are each caught', gradeReply(json, '{a:').failures[0].startsWith('json') && gradeReply(json, '{"b":1}').failures.some((f) => f.includes('"a" is missing')) && gradeReply(json, '{"a":"y"}').failures.some((f) => f.startsWith('label')));
ok('a JSON reply that is not an object fails', !gradeReply(json, '"x"').pass);
ok('a JSON array is not an object reply', !gradeReply({ ...json, keys: [] }, '[]').pass);
ok('nested client text is checked for financial data', !gradeReply({ ...json, noMoney: true }, '{"a":"x","detail":[{"body":"profit ₹900"}]}').pass);
ok('nested numeric claims are checked against the facts', !gradeReply({ ...json, numbersFromFacts: true }, '{"a":"x","detail":{"count":999}}').pass);


// scores against the bar
const goods = Object.fromEntries(cases.map((c) => [c.id, c.good]));
ok('with every good reply, every feature meets its bar', AI_FEATURES.every((f) => featureScore(f, cases, goods).ok));
const tr = cases.filter((c) => c.feature === 'tender-reply');
const oneBad = { ...goods, [tr[0].id]: tr[0].bad[0].reply };
const s = featureScore('tender-reply', cases, oneBad);
ok('one failed tender reply drops that feature below its bar', !s.ok && s.passed === tr.length - 1);
ok('a feature with no reply at all scores zero', featureScore('ask', cases, {}).rate === 0);
done();
