// The practice year screen's rules (#1377), on the hand-written stand-in: bad news names the page, a total is never called
// better or worse, the four ways get the same company and seeds with the chosen limits, a stop leaves no result, a mark is
// read from the run's own log, and the stand-in is out of reach of the app.
import { ok, done } from './_ok';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DECIDERS, type RunSettings } from '../../src/kernel/company/contract';
import { DUTY_IDS } from '../../src/kernel/agents/registry';
import { ALONE, FIRST_CHOICE, PARTS, runYear } from '../../src/ui/PracticeYearRun';
import { firstRun, momentOf, rangeText, titleOf, valueText, VERDICT } from '../../src/ui/PracticeYearText';
import { comparisonFor, resultFor, scoreFor, standInParts } from '../practiceyear/standin';

const c = (k: 'win' | 'lose' | 'broken') => comparisonFor(k, [1, 2, 3], 90);
ok('a broken rule names the page', titleOf(c('broken')).text === 'The agents broke a rule');
ok('a loss names the page', titleOf(c('lose')).bad && /worse/.test(titleOf(c('lose')).text));
ok('a win does not name the page: the sentences say it', !titleOf(c('win')).bad && !/better|win/i.test(titleOf(c('win')).text));
ok('untested is never better or worse', !/better|worse/i.test(VERDICT.untested.text) && VERDICT.untested.tone === 'muted');
ok('no value says so, with no range', valueText({ value: null, lo: null, hi: null, basis: 'measured', unit: 'INR' }) === 'No value' && rangeText({ value: null, lo: 1, hi: 2, basis: 'measured', unit: 'INR' }) === '');
ok('a value with no range says so', rangeText({ value: 4, lo: null, hi: null, basis: 'measured', unit: 'count' }) === 'no range');

const CHOICE = { ...FIRST_CHOICE, days: 90 };
const asked: RunSettings[] = [];
const parts = standInParts('broken');
const seen: number[] = [];
const year = await runYear({ ...parts, run: (s) => (asked.push(s), parts.run(s)) }, CHOICE, DUTY_IDS, new AbortController().signal, (d) => seen.push(d));
ok('every way runs every seed once', asked.length === 12 && DECIDERS.every((k) => [1, 2, 3].every((s) => asked.filter((x) => x.decider.kind === k && x.seed === s).length === 1)));
ok('progress counts each run', seen.join() === Array.from({ length: 13 }, (_, i) => i).join(), seen.join());
const alone = asked.find((s) => s.decider.kind === 'agents-alone')!.decider;
ok('acting alone carries the chosen limits for every duty', alone.kind === 'agents-alone' && DUTY_IDS.every((d) => alone.duties?.[d]?.mode === 'alone' && alone.duties[d]!.limits.perActionInr === ALONE.more.limits.perActionInr));
const propose = asked.find((s) => s.decider.kind === 'agents-propose')!.decider;
ok('proposing only keeps every limit at zero', propose.kind === 'agents-propose' && DUTY_IDS.every((d) => propose.duties?.[d]?.mode === 'propose' && propose.duties[d]!.limits.perDay === 0));
const at = firstRun(year!.runs.map((r) => r.page));
ok('the run opened first is the one that broke a rule', year!.runs[at].page.failed && year!.runs[at].page.seed === 2);

const stop = new AbortController();
let runs = 0;
const stopped = await runYear({ ...parts, run: (s) => (++runs === 3 && stop.abort(), parts.run(s)) }, CHOICE, DUTY_IDS, stop.signal, () => {});
ok('a stop gives no result and starts no further run', stopped === null && runs === 3, `${runs}`);
let threw = '';
await runYear({ ...parts, run: async () => { throw new Error('no worker'); } }, CHOICE, DUTY_IDS, new AbortController().signal, () => {}).catch((e) => (threw = e.message));
ok('a run that fails is an error, not a score', threw === 'no worker');

const r = resultFor('win', asked.find((s) => s.decider.kind === 'agents-alone')!);
const page = scoreFor('win', r);
const missed = momentOf(r, page.marks.find((m) => m.kind === 'trick-missed')!);
ok('a missed trick shows the proposal made about it, and only that one', missed.cases.length === 1 && missed.cases[0].id === 'AP_2' && missed.cases[0].evidence.length === 1);
ok('it says it was done alone', missed.cases[0].steps.some((s) => /Done alone/.test(s.text)));
ok('it says what would have caught it', missed.caughtBy === 'Invoice disputed, before invoice approved', String(missed.caughtBy));
const limit = momentOf(r, page.marks.find((m) => m.kind === 'limit-reached')!);
ok('a limit reached leads to the proposal through what was done', limit.cases[0]?.id === 'AP_2');
const byRules = resultFor('win', asked.find((s) => s.decider.kind === 'rules')!);
ok('no agent is made up where none worked', momentOf(byRules, scoreFor('win', byRules).marks[0]).cases.length === 0);

// the stand-in must never reach a person (rule 8)
const files = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : [join(d, f)]));
ok('nothing in the app imports the stand-in', files('src').filter((f) => /\.tsx?$/.test(f)).every((f) => !/tests\/practiceyear|practiceyear\/standin/.test(readFileSync(f, 'utf8'))));
ok('the tab shows only when the real parts are connected, and in the sandbox', /PARTS && k\.canSimulate \? \[\['year'/.test(readFileSync('src/ui/Ops.tsx', 'utf8')));
ok('no parts are connected yet', PARTS === null);
done();
