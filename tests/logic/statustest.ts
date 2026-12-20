// The uptime record and status page (#488, scripts/status.mjs) and page-error reporting
// (server/pageerror/handler.ts, src/pageerrors.ts): how availability is counted, what the public page
// shows, and that no personal data is kept.
import { ok, done } from './_ok';
import { appendRecord, availability, cleanRecord, currentStatus, daily, parseHistory, statusHtml } from '../../scripts/status.mjs';
import { cleanReport, pageErrorHandler } from '../../server/pageerror/handler';
import { cleanPageMessage, reportingHost } from '../../src/pageerrors';

const run = (runId: string, at: string, checks: Record<string, string>, extra: Record<string, unknown> = {}) =>
  cleanRecord({ at, runId, event: 'schedule', intervalMin: 15, checks, problems: [], pageErrorsLastHour: 0, ...extra });
const allUp = { page: 'up', claude: 'up', act: 'up', worker: 'up' };
const now = Date.parse('2026-12-20T12:00:00Z');
const records = [
  run('1', '2026-12-20T11:07:00Z', allUp),
  run('2', '2026-12-20T11:22:00Z', { ...allUp, page: 'down' }),
  run('3', '2026-12-20T11:37:00Z', { ...allUp, worker: 'skip' }),
  run('4', '2026-12-20T11:52:00Z', { ...allUp, page: 'down' }, { forced: true }),
];

// counting: up / (up + down); skip and forced count neither way; down time is one interval per failed check
const page = availability(records, 'page', now - 3600_000, now);
ok('availability counts up over up plus down', page.up === 2 && page.down === 1 && Math.abs((page.pct ?? 0) - 200 / 3) < 0.01, JSON.stringify(page));
ok('a forced failure is left out of the figures', page.checks === 3 && page.downMin === 15);
const worker = availability(records, 'worker', now - 3600_000, now);
ok('a part that was not checked counts neither way', worker.checks === 2 && worker.pct === 100, JSON.stringify(worker));
ok('no checks is no figure, not 100%', availability(records, 'page', 0, 1).pct === null);
const days = daily(records, 'page', now);
ok('90 days of bars, oldest first, today last', days.length === 90 && days[89].date === '2026-12-20' && days[89].down === 1 && days[0].checks === 0);
const cur = currentStatus(records);
ok('current status is the latest result per part', cur.page.state === 'down' && cur.page.forced === true && cur.worker.state === 'up');

// the record: unknown fields dropped, a torn line skipped, the same run kept once, old runs pruned
const cleaned = cleanRecord({ at: '2026-12-20T11:07:00Z', runId: '9', checks: { page: 'up', secret: 'x' }, team: 'acme', problems: ['p'] });
ok('the kept record drops anything unknown', !('team' in cleaned) && !('secret' in cleaned.checks) && cleaned.checks.claude === 'skip');
const history = parseHistory(`${JSON.stringify(records[0])}\nnot json\n${JSON.stringify(records[1])}\n`);
ok('a torn history line is skipped, the rest stands', history.length === 2);
const appended = appendRecord(records, records[0], now);
ok('the same run twice is kept once', appended.filter((r) => r.runId === '1').length === 1 && appended.length === 4);
const pruned = appendRecord([run('old', '2025-01-01T00:00:00Z', allUp)], records[0], now);
ok('runs older than the kept window go', pruned.length === 1 && pruned[0].runId === '1');

// the page: plain words, 90 days, incidents, the method and the target; nothing about any team
const html = statusHtml({
  records,
  now,
  incidents: [
    { number: 1, title: 'Monitor: a part of the hosted build is down', state: 'closed', created_at: '2026-12-20T11:22:00Z', closed_at: '2026-12-20T11:40:00Z', html_url: 'https://example.test/issues/1' },
    { number: 2, title: 'Old <script>alert(1)</script>', state: 'open', created_at: '2026-01-01T00:00:00Z', closed_at: null, html_url: 'https://example.test/issues/2' },
  ],
});
ok('the page names each part and its state', /The page/.test(html) && /Claude proxy/.test(html) && /Approve \/ reject links/.test(html) && /Scheduled worker/.test(html));
ok('the page states the method and the 99.9% target', /share of those checks that worked/.test(html) && /99\.9%/.test(html) && /43 minutes/.test(html));
ok('incidents from the last 90 days are listed, older ones are not', /closed 2026-12-20/.test(html) && !/Old/.test(html));
ok('incident text cannot inject markup', !html.includes('<script>alert'));
ok('the page-error count is shown as a count only', /reported 0 errors in the hour/.test(html));
const empty = statusHtml({ records: [], now });
ok('before the first check the page says so, with no invented figure', /No checks have been recorded yet/.test(empty) && /no checks yet/.test(empty));

// page errors: cleaned on both sides, rate-limited, counted for the monitor
ok('the client cleans addresses, keys and query strings', cleanPageMessage(new Error('failed for a@b.example with sk-ant-1234567890abcdef at https://x.test/p?t=secret')) === 'failed for [address] with [key] at https://x.test/p');
ok('reporting is on only on the hosted build', reportingHost('4pl-os.pages.dev') && reportingHost('pr-1.4pl-os.pages.dev') && !reportingHost('claude.ai') && !reportingHost('localhost'));
const report = cleanReport({ kind: 'screen', message: 'boom a@b.example', path: '/shipments?t=secret#x', team: 'acme' });
ok('the server keeps kind, cleaned message and path only', report?.message === 'boom [address]' && report?.path === '/shipments' && !('team' in (report ?? {})));
ok('a report of the wrong shape is refused', cleanReport({ kind: 'nope', message: 'x' }) === null && cleanReport(null) === null);

const logs: string[] = [];
let clock = now;
const handle = pageErrorHandler({ now: () => clock, perCallerPerHour: 2, totalPerHour: 3, log: (l) => logs.push(l) });
const post = (ip: string, body: unknown) =>
  handle(new Request('https://4pl-os.pages.dev/api/page-error', { method: 'POST', headers: { 'cf-connecting-ip': ip, 'content-type': 'application/json' }, body: JSON.stringify(body) }));
const health = async () => (await (await handle(new Request('https://4pl-os.pages.dev/api/page-error?health=1'))).json()) as { errorsLastHour: number; durable: boolean };

const first = await post('203.0.113.1', { kind: 'error', message: 'boom', path: '/' });
ok('a page error is accepted', first.status === 204);
ok('and counted for the monitor', (await health()).errorsLastHour === 1 && (await health()).durable === false);
ok('the log carries no caller address', logs.length === 1 && !logs[0].includes('203.0.113.1'));
await post('203.0.113.1', { kind: 'error', message: 'boom again', path: '/' });
const third = await post('203.0.113.1', { kind: 'error', message: 'and again', path: '/' });
ok('one caller is rate-limited', third.status === 429 && (await health()).errorsLastHour === 2);
await post('203.0.113.2', { kind: 'rejection', message: 'other caller', path: '/' });
const overTotal = await post('203.0.113.3', { kind: 'error', message: 'one too many', path: '/' });
ok('the total is rate-limited too', overTotal.status === 429 && (await health()).errorsLastHour === 3);
clock += 2 * 3600_000;
ok('the count is for the last hour', (await health()).errorsLastHour === 0);
const bad = await post('203.0.113.9', { kind: 'nope' });
ok('a malformed report is refused, not counted', bad.status === 400 && (await health()).errorsLastHour === 0);

done();
