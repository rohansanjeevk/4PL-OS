// The practice year screen's rules (#1377), on the hand-written stand-in: bad news names the page, a total is never called
// better or worse, no difference is said as the answer, the four ways get the same company and seeds, a stop leaves no result, a mark is
// read from the run's own log, and the stand-in is out of reach of the app.
import { ok, done } from './_ok';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DECIDERS } from '../../src/kernel/company/contract';
import { DUTY_IDS } from '../../src/kernel/agents/registry';
import { runSettings } from '../../src/kernel/company/score';
import { shown } from '../../src/kernel/teamkind';
import { ALONE, baseOf, FIRST_CHOICE, runYear, waysOf } from '../../src/ui/PracticeYearRun';
import { firstRun, LONG_TEST, LONG_TEST_WAYS, momentOf, rangeText, titleOf, valueText, VERDICT } from '../../src/ui/PracticeYearText';
import { comparisonFor, resultFor, scoreFor, standInParts } from '../practiceyear/standin';

const c = (k: 'win' | 'lose' | 'broken') => comparisonFor(k, [1, 2, 3], 90);
ok('a broken rule names the page', titleOf(c('broken')).text === 'The agents broke a rule');
ok('a loss names the page', titleOf(c('lose')).bad && /worse/.test(titleOf(c('lose')).text));
const none = { ...c('win'), rows: c('win').rows.map((r) => ({ ...r, verdict: { 'agents-propose': 'unclear' as const, 'agents-alone': r.verdict['agents-alone'] === 'untested' ? ('untested' as const) : ('unclear' as const) } })) };
ok('no clear difference is the answer when there is none, with the number of runs', titleOf(none).text === 'With 3 runs each way, no clear difference between the agents and rules with a person', titleOf(none).text);
ok('a win does not name the page: the sentences say it', !titleOf(c('win')).bad && !/better|win/i.test(titleOf(c('win')).text));
ok('untested is never better or worse', !/better|worse/i.test(VERDICT.untested.text) && VERDICT.untested.tone === 'muted');
ok('no value says so, with no range', valueText({ value: null, lo: null, hi: null, basis: 'measured', unit: 'INR' }) === 'No value' && rangeText({ value: null, lo: 1, hi: 2, basis: 'measured', unit: 'INR' }) === '');
ok('a value with no range says so', rangeText({ value: 4, lo: null, hi: null, basis: 'measured', unit: 'count' }) === 'no range');

const CHOICE = { ...FIRST_CHOICE, days: 90 };
// our own long test, copied from the second result in docs/AGENTS.md: the two must say the same
const guide = readFileSync('docs/AGENTS.md', 'utf8');
const second = guide.slice(guide.indexOf('**The second result**'), guide.indexOf('**The result**'));
ok('the long test’s figures are the second result’s, each under its own way', second.includes('| Decisions for a person per run | Rules with a person | Agents that only propose | Agents acting alone |') && second.includes('| Tricks caught | Rules with a person | Agents that only propose | Agents acting alone |') && LONG_TEST_WAYS.join() === 'rules,agents-propose,agents-alone' && [LONG_TEST.decisions, LONG_TEST.tricks].every((x) => second.includes(`| Ordinary world | ${x.ordinary.join(' | ')} |`) && second.includes(`| Rough world | ${x.rough.join(' | ')} |`)));
ok('its date and size too', second.includes(`simulated, ${LONG_TEST.date})`) && second.includes(`${LONG_TEST.runs} seeds of ${LONG_TEST.days} days`));
ok('and what it says of them', /leave more decisions for a person than rules/.test(second) && /No difference between the agents and rules with a person is clear/.test(second) && /No run broke a rule/.test(second));

const asked: { seed: number; way: string; ways: unknown }[] = [];
const parts = standInParts('broken');
const spy: typeof parts = { ...parts, run: (...a) => (asked.push({ seed: a[1], way: a[2], ways: a[3] }), parts.run(...a)) };
const seen: number[] = [];
const year = await runYear(spy, CHOICE, DUTY_IDS, new AbortController().signal, (p) => seen.push(p.share));
ok('every way runs every seed once', asked.length === 12 && DECIDERS.every((k) => [1, 2, 3].every((s) => asked.filter((x) => x.way === k && x.seed === s).length === 1)));
ok('progress only grows, from nothing to all of it', seen[0] === 0 && seen.at(-1) === 1 && seen.every((x, i) => !i || x >= seen[i - 1]));
const more = runSettings(baseOf(CHOICE), 1, 'agents-alone', waysOf(CHOICE, DUTY_IDS)).decider;
ok('"More" is the score’s own setting, and the screen says the same limits', more.kind === 'agents-alone' && DUTY_IDS.every((d) => JSON.stringify(more.duties?.[d]?.limits) === JSON.stringify(ALONE.more.limits)));
const none0 = runSettings(baseOf(CHOICE), 1, 'agents-alone', waysOf({ ...CHOICE, alone: 'none' }, DUTY_IDS)).decider;
ok('"Nothing" keeps every limit at zero', none0.kind === 'agents-alone' && DUTY_IDS.every((d) => none0.duties?.[d]?.limits.perDay === 0));
const at = firstRun(year!.runs.map((r) => r.page));
ok('the run opened first is the one that broke a rule', year!.runs[at].page.failed && year!.runs[at].page.seed === 2);

const stop = new AbortController();
let runs = 0;
let ended = 0;
const stopped = await runYear({ ...parts, run: (...a) => { const w = standInParts('win', 50).run(...a); if (++runs === 2) setTimeout(() => stop.abort(), 5); return { ...w, stop: () => (ended++, w.stop()) }; } }, CHOICE, DUTY_IDS, stop.signal, () => {});
ok('a stop ends the runs under way, starts no other and gives no result', stopped === null && runs === 2 && ended === 2, `${runs} ${ended}`);
let threw = '';
await runYear({ ...parts, run: () => ({ done: Promise.reject(new Error('no worker')), stop: () => {} }) }, CHOICE, DUTY_IDS, new AbortController().signal, () => {}).catch((e) => (threw = e.message));
ok('a run that fails is an error, not a score', threw === 'no worker');

const settings = (k: 'agents-alone' | 'rules') => runSettings(baseOf(CHOICE), 1, k);
const r = resultFor('win', settings('agents-alone'));
const page = scoreFor('win', r);
const missed = momentOf(r, page.marks.find((m) => m.kind === 'trick-missed')!);
ok('a missed trick shows the proposal made about it, and only that one', missed.cases.length === 1 && missed.cases[0].id === 'AP_2' && missed.cases[0].evidence.length === 1);
ok('it says it was done alone', missed.cases[0].steps.some((s) => /Done alone/.test(s.text)));
ok('it says what would have caught it', missed.caughtBy === 'Invoice disputed, before invoice approved', String(missed.caughtBy));
const limit = momentOf(r, page.marks.find((m) => m.kind === 'limit-reached')!);
ok('a limit reached leads to the proposal through what was done', limit.cases[0]?.id === 'AP_2');
const byRules = resultFor('win', settings('rules'));
ok('no agent is made up where none worked', momentOf(byRules, scoreFor('win', byRules).marks[0]).cases.length === 0);

// the stand-in must never reach a person (rule 8)
const files = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : [join(d, f)]));
ok('nothing in the app imports the stand-in', files('src').filter((f) => /\.tsx?$/.test(f)).every((f) => !/tests\/practiceyear|practiceyear\/standin/.test(readFileSync(f, 'utf8'))));
ok('a 4PL has the tab, a team that ships its own goods does not', shown('4pl', 'ops', 'year') && !shown('shipper', 'ops', 'year'));
ok('the tab is offered in the sandbox only', /k\.canSimulate && shown\(k\.teamKind, 'ops', 'year'\) \? \[\['year'/.test(readFileSync('src/ui/Ops.tsx', 'utf8')));
done();
