// The public status page figures (#488, #925): scripts/status-lib.mjs turns the Monitor workflow's
// check lines and the incident issues into a page with no team data. A forced-failure test check is
// not an outage, a skipped check counts neither way, stale checks read as unknown, and incident
// notes come only from the Monitor bot with its run links stripped.
import { ok, done } from './_ok';
import { availability, current, daily, incidentsFrom, monthly, parseChecks, render } from '../../scripts/status-lib.mjs';

const at = (iso: string) => Date.parse(iso);
const rows = parseChecks(
  [
    '{"t":"2026-12-22T10:10:00Z","page":"down","proxy":"up","act":"skip","worker":"up"}',
    '',
    'not json',
    '{"t":"2026-12-22T10:00:00Z","page":"up","proxy":"up","act":"up","worker":"skip"}',
    '{"t":"not a date","page":"down"}',
    '{"t":"2026-12-22T10:20:00Z","page":"down","test":true}',
    '{"t":"2026-11-30T23:50:00Z","page":"up","proxy":"down","act":"up","worker":"up"}',
  ].join('\n'),
);
ok('malformed and undated check lines are skipped, the rest sorted oldest first', rows.length === 4 && rows[0].t < rows[3].t && rows[3].page === 'down');

const dec = availability(rows, 'page', at('2026-12-01T00:00:00Z'), at('2027-01-01T00:00:00Z'));
ok('a forced-failure test check does not count as an outage', dec.up === 1 && dec.down === 1 && dec.pct === 50, JSON.stringify(dec));
ok('a skipped check counts neither way', availability(rows, 'worker', at('2026-12-01T00:00:00Z'), at('2027-01-01T00:00:00Z')).pct === 100);
ok('a window with no checks is null, not 100%', availability(rows, 'page', at('2026-10-01T00:00:00Z'), at('2026-11-01T00:00:00Z')).pct === null);

const now = at('2026-12-22T10:30:00Z');
const cur = current(rows, now);
ok('the latest real check is current, test rows ignored', cur.known && cur.page === 'down' && cur.act === 'skip');
ok('checks older than two hours read as unknown, not up', !current(rows, now + 3 * 3600e3).known);
ok('no checks at all reads as unknown', !current([], now).known && current([], now).at === null);

const days = daily(rows, now, 3);
ok('daily gives one bar a day per part, oldest first', days.page.length === 3 && days.page[2].day === at('2026-12-22T00:00:00Z') && days.page[2].down === 1);
const months = monthly(rows);
ok('monthly is newest first and keeps months apart', months.map((m) => m.month).join() === '2026-12,2026-11' && months[1].proxy.pct === 0);

const incidents = incidentsFrom([
  {
    number: 1,
    createdAt: '2026-12-22T10:05:00Z',
    closedAt: '2026-12-22T10:25:00Z',
    author: { login: 'github-actions[bot]' },
    body: 'The app check failed. Run: https://example.invalid/runs/1',
    comments: [
      { author: { login: 'a-person' }, body: 'private team note that must not appear' },
      { author: { login: 'app/github-actions' }, body: 'Recovered. See https://example.invalid/details' },
    ],
  },
  { number: 2, createdAt: 'not a date', author: { login: 'github-actions[bot]' }, body: 'undated' },
]);
ok('incident notes come only from the Monitor bot', incidents.length === 1 && incidents[0].notes.join(' ').includes('The app check failed') && !incidents[0].notes.join(' ').includes('private'));
ok('run links and urls are stripped from incident notes', !incidents[0].notes.join(' ').includes('example.invalid') && !incidents[0].notes.join(' ').includes('Run:'));

const page = render({ rows, issues: [{ number: 1, createdAt: '2026-12-22T10:05:00Z', closedAt: null, author: { login: 'github-actions[bot]' }, body: 'Down <b>now</b>', comments: [] }], now });
ok('the page says something is down and carries no script', page.includes('Something is down') && !page.includes('<script'));
ok('incident text is escaped on the page', page.includes('Down &lt;b&gt;now&lt;/b&gt;') && !page.includes('Down <b>now</b>'));
ok('an empty record says so instead of claiming uptime', render({ rows: [], issues: [], now }).includes('No checks recorded yet'));

done();
