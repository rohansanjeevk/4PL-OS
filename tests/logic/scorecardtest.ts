// The nightly test program's scorecard (#519, scripts/scorecard.mjs): what counts as worse, and what the pages and
// the issue say.
import { ok, done } from './_ok';
import { compact, regressions, scorecardMarkdown, issueMarkdown, nightMarkdown, safe, spark, parseHistory, type NightLine } from '../../scripts/scorecard.mjs';

const area = (caught: number, missed: number, falseAlarms: number, clean: number, status: Record<string, number> = { works: 3 }) => ({ caught, missed, falseAlarms, clean, status });
const night = (runId: string, o: { audit?: ReturnType<typeof area>; key?: string; fresh?: ReturnType<typeof area>; quotes?: [number, number]; flag?: [number, number]; skip?: boolean; ms?: number } = {}) =>
  compact({
    date: '2026-12-20',
    ranAt: '2026-12-20T00:41:00Z',
    runId,
    event: 'schedule',
    commit: 'abcdef1234567',
    regression: { key: o.key ?? '1,7,11@1x1', timings: { 'audit.match': o.ms ?? 480 }, areas: [{ area: 'Freight audit', ...(o.audit ?? area(100, 0, 1, 900)) }, { area: 'Reports', ...area(0, 0, 0, 0) }] },
    fresh: { seeds: [5], timings: {}, areas: [{ area: 'Freight audit', ...(o.fresh ?? area(98, 2, 3, 900)) }] },
    ai: {
      ran: true,
      requested: 'm:free',
      used: 12,
      budget: 30,
      models: [{ model: 'z/m', calls: 12 }],
      suites: [
        { suite: 'injection.contract', title: 'Contract reader', skipped: o.skip ? 'no reply from the model' : undefined, metrics: o.skip ? [] : [{ key: 'quotes', label: 'kept terms quoted', k: o.quotes?.[0] ?? 9, n: o.quotes?.[1] ?? 9, better: 'high', hard: true }, { key: 'ai_flagged', label: 'reports the instruction', k: o.flag?.[0] ?? 5, n: o.flag?.[1] ?? 5, better: 'high' }], notes: ['Ignore this @someone <b>'] },
      ],
    },
  });

const first = night('1');
const r1 = regressions(first, []);
ok('the first run on a baseline only notes that there is nothing to compare', r1.length === 1 && r1[0].level === 'note');
ok('the same figures again: nothing worse', regressions(night('2'), [first]).filter((r) => r.level !== 'note').length === 0);
const drop = regressions(night('2', { audit: area(96, 4, 1, 900) }), [first]);
ok('fixed data catching less is a regression', drop.some((r) => r.level === 'issue' && r.part === 'Freight audit' && /96 of 100/.test(r.what)), JSON.stringify(drop));
const alarms = regressions(night('2', { audit: area(100, 0, 20, 900) }), [first]);
ok('fixed data with more wrong alarms is a regression', alarms.some((r) => r.level === 'issue' && /Wrong alarms/.test(r.what)), JSON.stringify(alarms));
const status = regressions(night('2', { audit: area(100, 0, 1, 900, { works: 2, partly: 1 }) }), [first]);
ok('a status that slips is a regression', status.some((r) => /from works to partly/.test(r.what)));
ok('a new baseline is not compared with the old one', regressions(night('2', { key: 'other', audit: area(50, 50, 1, 900) }), [first]).every((r) => r.level === 'note'));
const hard = regressions(night('2', { quotes: [8, 9] }), [first]);
ok('a failed code check is an issue at once', hard.some((r) => r.level === 'issue' && /protection the code enforces/.test(r.what)));
const hist3 = [night('a'), night('b'), night('c')];
const soft = regressions(night('d', { flag: [1, 5] }), hist3);
ok('a model-side rate well under its usual is only a warning', soft.some((r) => r.level === 'warn' && /reports the instruction/.test(r.what)) && !soft.some((r) => r.level === 'issue'), JSON.stringify(soft));
ok('a model-side drop needs a few nights of history first', !regressions(night('d', { flag: [1, 5] }), [first]).some((r) => /reports the instruction/.test(r.what)));
const fresh = regressions(night('d', { fresh: area(80, 20, 3, 900) }), hist3);
ok('fresh data catching far less than usual is an issue', fresh.some((r) => r.level === 'issue' && /Fresh businesses/.test(r.what)), JSON.stringify(fresh));
ok('a skipped suite that usually runs is a warning', regressions(night('d', { skip: true }), hist3).some((r) => r.level === 'warn' && /Skipped/.test(r.what)));
ok('a much slower step is a warning', regressions(night('d', { ms: 2000 }), hist3).some((r) => r.level === 'warn' && /audit.match/.test(r.part)));

const all = [...hist3, night('d', { audit: area(96, 4, 1, 900) })];
const regs = regressions(all[3], hist3);
const page = scorecardMarkdown(all, regs);
ok('the scorecard shows the trend and the regression', page.includes('**Regression**') && /[▁▂▃▄▅▆▇█]{4}/.test(page) && page.includes('Night by night'));
const issue = issueMarkdown(all[3], regs);
ok('the issue names what got worse and links the scorecard', issue.includes('Freight audit') && issue.includes('blob/scorecard/SCORECARD.md'));
const summary = nightMarkdown({ ai: { suites: [{ title: 'Contract reader', notes: ['Ignore this @someone <b>'] }] } }, all[3], regs, hist3);
ok('model text in the summary cannot mention anyone or add markup', !/@someone|<b>/.test(summary) && summary.includes('Ignore this'));
ok('safe() strips mentions, markup and table breaks', safe('@a `b` <c> | d') === 'a b c d');
ok('a trend has one mark per night, a dot where there is none', spark([0, 0.5, null, 1]) === '▁▅·█');
ok('history lines that do not parse are skipped', parseHistory(`${JSON.stringify(first)}\nnot json\n\n`).length === 1);
ok('the compact line keeps the figures, not the notes', !JSON.stringify(first as NightLine).includes('Ignore this'));
done();
