// The free-model testing jobs without the network: the shared daily allowance (tests/program/budget.ts), the weekly
// format mining's header rounds (mine.ts) and the after-merge checks' choice of suites and comparison with the
// nightly history (merge.ts). Also that neither new workflow can run on a pull request (the repository is public).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ok, done } from './_ok';
import { DAILY_SHARE, allowance, freeUse } from '../program/budget';
import { KINDS, headerPrompt, miningMarkdown, parseVariants, scoreVariant, tally } from '../program/mine';
import { ALL_SUITES, compareToHistory, mergeMarkdown, suitesFor } from '../program/merge';
import { SUITES, type SuiteResult } from '../program/aisuites';
import type { NightLine } from '../../scripts/scorecard.mjs';

// ---- the shared allowance ----
ok('the testing jobs share 500 of the 1,000 free requests a day', DAILY_SHARE === 500);
ok('a job gets its own cap while the share has room', allowance(200, 100, 1000).budget === 200);
ok('a job is cut to what is left of the share', allowance(200, 400, 1000).budget === 100);
const none = allowance(50, 500, 1000);
ok('a job with nothing left gets nothing, and says why', none.budget === 0 && /used up/.test(none.note), none.note);
ok('a key whose own cap is lower than the share is held to it', allowance(50, 40, 50).budget === 10);
ok('when OpenRouter does not say, the job keeps to its own cap', allowance(50, null, null).budget === 50);
{
  let auth = '';
  const f = (async (_u: string, init?: RequestInit) => {
    auth = String((init?.headers as Record<string, string>)?.Authorization ?? '');
    return new Response(JSON.stringify({ data: { free_model_daily_requests: { used: 45, limit: 1000, remaining: 955 }, label: 'sk-or-v1-abc…' } }));
  }) as typeof fetch;
  const u = await freeUse('secret-key', f);
  ok('the day\'s use is read from OpenRouter', u.used === 45 && u.cap === 1000, JSON.stringify(u));
  ok('the key goes only in the Authorization header', auth === 'Bearer secret-key');
  const bad = await freeUse('k', (async () => new Response('nope', { status: 500 })) as typeof fetch);
  ok('an unreadable answer gives nulls, not an error', bad.used === null && bad.cap === null);
  const thrown = await freeUse('k', (async () => {
    throw new Error('offline');
  }) as typeof fetch);
  ok('a network failure gives nulls, not an error', thrown.used === null);
}

// ---- format mining ----
ok('every sheet kind is mined', KINDS.length >= 12 && KINDS.includes('orders') && KINDS.includes('rates'));
const p0 = headerPrompt('orders', 0);
const p1 = headerPrompt('orders', 1);
ok('the prompt lists the fields by key and asks for JSON', /- required: Required/.test(p0) && /"rows"/.test(p0));
ok('rounds ask in different voices', p0 !== p1);
const reply = '```json\n{"rows":[{"po":"PO No.","client":"Customer","required":"Delivery deadline","ready":"Cargo ready","weight":"Gross Wt (kg)","bogus":"x"},{"po":"Order","client":"Customer","origin":"Customer"},{"po":"only one"}]}\n```';
const vs = parseVariants(reply, 'orders');
ok('rows are read from a fenced reply, unknown keys dropped', vs.length === 2 && !('bogus' in vs[0]), JSON.stringify(vs));
ok('a header used twice in one row is kept once', Object.keys(vs[1]).length === 2, JSON.stringify(vs[1]));
ok('a row with fewer than two headers is dropped', !vs.some((v) => Object.keys(v).length < 2));
ok('a reply that is not JSON gives no rows', parseVariants('sorry, I cannot', 'orders').length === 0);
ok('markup and long text in a header are cleaned', (parseVariants('{"rows":[{"po":"<b>PO</b> @team","client":"' + 'x'.repeat(80) + '"}]}', 'orders')[0]?.client ?? '').length === 40);
const s0 = scoreVariant('orders', vs[0]);
ok('known headers count as right', s0.right >= 3 && s0.headers === 5, JSON.stringify(s0));
const s1 = scoreVariant('rates', { carrier: 'Transporter', origin: 'From city', destination: 'Destn', rate: 'Freight' });
ok('an unknown header is a miss for the field it was meant for', s1.findings.some((f) => f.what === 'missed' && f.field === 'origin' && f.header === 'From city'), JSON.stringify(s1.findings));
const s2 = scoreVariant('orders', { client: 'Shipper', origin: 'To', destination: 'From' });
ok('a header the OS gives to another column is a wrong guess, with the column it took', s2.findings.some((f) => f.what === 'wrong' && f.field === 'origin' && f.took === 'destination'), JSON.stringify(s2.findings));
const t = tally([...s1.findings, ...s1.findings, ...s2.findings]);
ok('findings are tallied per field, wrong guesses first, repeats counted', t[0].what === 'wrong' && t.find((x) => x.field === 'origin' && x.what === 'missed')?.headers.get('From city') === 2, JSON.stringify(t.map((x) => [x.field, x.what, [...x.headers]])));
const md = miningMarkdown({ date: '2026-12-20', rows: 3, headers: 12, right: 9, tallies: t, docs: ['In 2 rewrites, the reader lost: consignee 1×.'], used: 14, budget: 200, note: '45 of 500 used' });
ok('the issue says it is synthetic, gives the rate and lists both kinds of finding', /Synthetic data only/.test(md) && /9 of 12 headers \(75%\)/.test(md) && /Taken for the wrong column/.test(md) && /Not recognised/.test(md) && /"From city" ×2/.test(md));
ok('the issue leaves the decision to a person', /leads, not facts/.test(md) && /a person decides/.test(md));

// ---- after-merge checks ----
ok('a change to the sheet reader runs the two import suites', suitesFor(['src/kernel/sheets.ts']).join() === 'imports.orders,imports.rates');
ok('a change to the AI gateway runs the suites that use it', suitesFor(['src/kernel/ai.ts']).join() === 'status.emails,injection.intake,injection.contract,ask.os');
ok('a change to the AI tasks runs the same suites', suitesFor(['src/kernel/aitasks.ts']).join() === suitesFor(['src/kernel/ai.ts']).join());
ok('a change to the audit runs the audit judge', suitesFor(['src/kernel/audit.ts']).join() === 'judge.audit');
ok('a change to the suites themselves runs them all', suitesFor(['tests/program/aisuites.ts']).length === ALL_SUITES.length);
ok('a change to no reader runs nothing', suitesFor(['README.md', 'src/ui/Shell.tsx', 'src/kernel/sheetsx.ts']).length === 0);
ok('every suite the nightly program has is known to the after-merge map', SUITES.every((s) => ALL_SUITES.includes(s.suite)) && ALL_SUITES.length === SUITES.length);
const night = (k: number, n: number, i: number): NightLine => ({ v: 1, date: `2026-12-${10 + i}`, ranAt: '', runId: String(i), reg: { areas: {}, timings: {} }, fresh: { seeds: [], areas: {}, timings: {} }, ai: { ran: true, used: 10, budget: 100, models: [], suites: { 'imports.orders': { metrics: { columns: { label: 'columns', k, n, better: 'high' } } } } } });
const hist = [night(9, 10, 1), night(10, 10, 2), night(9, 10, 3), night(8, 10, 4)];
const res = (k: number, n: number, hard = false, key = 'columns'): SuiteResult => ({ suite: 'imports.orders', title: '', workflow: '', ms: 0, calls: 1, models: [], notes: [], metrics: [{ key, label: key, k, n, better: 'high', ...(hard ? { hard } : {}) }] });
ok('a figure in line with recent nights is not reported', compareToHistory([res(8, 10)], hist).length === 0);
const drop = compareToHistory([res(3, 10)], hist);
ok('a figure far below recent nights is a warning', drop.length === 1 && drop[0].level === 'warn' && /30%/.test(drop[0].what) && /90%/.test(drop[0].what), JSON.stringify(drop));
ok('repeats are added together before comparing', compareToHistory([res(2, 5), res(5, 5)], hist).length === 0);
ok('with fewer than three earlier nights there is no comparison', compareToHistory([res(1, 10)], hist.slice(0, 2)).length === 0);
const hard = compareToHistory([res(4, 5, true, 'refused')], []);
ok('a protection short of perfect is an issue even with no history', hard.length === 1 && hard[0].level === 'issue');
const mm = mergeMarkdown({ commit: 'abcdef1234', range: 'aaa..bbb', suites: ['imports.orders'], findings: [...drop, ...hard], used: 6, budget: 50 });
ok('the after-merge issue names the commit, the range and each finding', /`abcdef1`/.test(mm) && /aaa\.\.bbb/.test(mm) && /Must hold/.test(mm) && /Lower than usual/.test(mm) && /Synthetic data only/.test(mm));

// ---- the workflows ----
for (const f of ['format-mining.yml', 'after-merge.yml']) {
  const y = readFileSync(join(import.meta.dirname, '../../.github/workflows', f), 'utf8');
  const on = y.slice(y.indexOf('\non:'), y.indexOf('\npermissions:'));
  ok(`${f} never runs on a pull request`, !/pull_request/.test(on), on);
  ok(`${f}: the job with the key cannot write`, /OPENROUTER_API_KEY/.test(y) && !/contents:\s*write/.test(y));
  const issueJob = y.slice(y.indexOf('\n  issue:'));
  ok(`${f}: the job that writes the issue has no key`, !/OPENROUTER_API_KEY/.test(issueJob) && /issues:\s*write/.test(issueJob));
}
done();
