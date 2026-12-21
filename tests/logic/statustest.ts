// The uptime record and status page (#488): availability from real check lines, a forced failure kept out of the
// figures, incidents from the monitor's own lines only, a page with no scripts or outside resources; and the page
// error counter: scrubbed messages, rate limits, counts for the monitor.
import { ok, done } from './_ok';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { availability, current, daily, incidentsFrom, monthly, parseChecks, render } from '../../scripts/status-lib.mjs';
import { counts, report, scrub, PER_SENDER_PER_MINUTE, type ErrorRow, type ErrorStore } from '../../server/errors/errors';
import { handleErrors } from '../../server/errors/edge';

const now = Date.parse('2026-12-20T06:00:00Z');
const line = (t: string, s: Record<string, unknown>) => JSON.stringify({ t, page: 'up', proxy: 'up', act: 'up', worker: 'skip', ...s });
const text = [
  line('2026-12-19T00:00:00Z', {}),
  line('2026-12-19T00:10:00Z', { proxy: 'down' }),
  line('2026-12-19T00:20:00Z', {}),
  line('2026-12-19T00:30:00Z', { page: 'down', test: true }),
  'not json',
  line('2026-11-30T23:50:00Z', {}),
  line('2026-12-20T05:50:00Z', {}),
].join('\n');
const rows = parseChecks(text);
ok('check lines are read, oldest first, and a broken line is skipped', rows.length === 6 && rows[0].t === Date.parse('2026-11-30T23:50:00Z'));
const day = availability(rows, 'proxy', Date.parse('2026-12-19T00:00:00Z'), Date.parse('2026-12-20T00:00:00Z'));
ok('availability is the share of checks that passed', day.up === 2 && day.down === 1 && Math.abs((day.pct ?? 0) - 66.67) < 0.01, JSON.stringify(day));
ok('a forced failure is not counted as downtime', availability(rows, 'page', 0, now + 1).down === 0);
ok('a part not checked has no figure', availability(rows, 'worker', 0, now + 1).pct === null);
const d = daily(rows, now);
ok('90 days per part, the last one today', d.page.length === 90 && d.page[89].day === Date.parse('2026-12-20T00:00:00Z') && d.page[89].up === 1);
const m = monthly(rows);
ok('one row a month, newest first', m.length === 2 && m[0].month === '2026-12' && m[1].month === '2026-11');
ok('the current state is the latest real check', current(rows, now).known && current(rows, now).page === 'up');
ok('with no check in two hours it says so', !current(rows, now + 3 * 3600e3).known);

const issues = [
  { number: 9, createdAt: '2026-12-19T00:10:30Z', closedAt: '2026-12-19T00:40:00Z', author: { login: 'github-actions' }, body: '2026-12-19 00:10 UTC: The Claude proxy answered 502. Run: https://github.com/x/y/actions/runs/1', comments: [{ author: { login: 'someone' }, body: 'customer ACME called about this' }] },
];
const inc = incidentsFrom(issues);
ok("an incident keeps only the monitor's own lines, without links", inc.length === 1 && inc[0].notes.length === 1 && /proxy answered 502/.test(inc[0].notes[0]) && !/ACME|https/.test(inc[0].notes.join()));
const html = render({ rows, issues, now });
ok('the page shows each part, the incident and the method', /Claude proxy/.test(html) && /resolved after 30 minutes/.test(html) && /99.9% a month/.test(html));
ok('the page has no scripts and loads nothing from anywhere', !/<script|src=|href=/i.test(html));

// the builder, end to end
const dir = mkdtempSync(join(tmpdir(), 'status-'));
mkdirSync(join(dir, 'checks'));
writeFileSync(join(dir, 'checks', '2026-12.jsonl'), text);
writeFileSync(join(dir, 'incidents.json'), JSON.stringify(issues));
execFileSync(process.execPath, ['scripts/status-page.mjs', join(dir, 'checks'), join(dir, 'incidents.json'), join(dir, 'site')]);
ok('the builder writes the page and the monthly figures', /4PL OS status/.test(readFileSync(join(dir, 'site', 'index.html'), 'utf8')) && JSON.parse(readFileSync(join(dir, 'site', 'availability.json'), 'utf8')).months.length === 2);

// ---- page errors
ok('a message loses links, addresses, ids, numbers and keys', scrub('Failed for priya@acme.in at https://x.test/a?b=1 shipment 4PL-0042 team 11111111-2222-3333-4444-555555555555 key sb_secret_abc') === 'Failed for [email] at [link] shipment # team [id] key [key]', scrub('Failed for priya@acme.in at https://x.test/a?b=1 shipment 4PL-0042 team 11111111-2222-3333-4444-555555555555 key sb_secret_abc'));
const kept: (ErrorRow & { at: number })[] = [];
let clock = now;
const store: ErrorStore = {
  insert: async (r) => void kept.push({ ...r, at: clock }),
  count: async (since, sender) => kept.filter((r) => r.at >= Date.parse(since) && (!sender || r.sender === sender)).length,
  tidy: async () => {},
};
const r1 = await report(store, { kind: 'render', message: 'Cannot read properties of undefined', build: 'b1', screen: '#/ops' }, '1.2.3.4', clock);
ok('an error is kept with its kind, message, build and screen', r1.kept && kept[0].kind === 'render' && kept[0].screen === '/ops' && kept[0].sender!.length === 32 && !kept[0].sender!.includes('1.2.3.4'));
ok('an unknown kind or an empty message is refused', (await report(store, { kind: 'x', message: 'a' }, '', clock)).status === 400 && (await report(store, { kind: 'error', message: '' }, '', clock)).status === 400);
for (let i = 0; i < 10; i++) await report(store, { kind: 'error', message: `again ${i}` }, '9.9.9.9', clock);
ok('one sender is held to a few a minute', kept.filter((r) => r.message.startsWith('again')).length === PER_SENDER_PER_MINUTE);
clock += 2 * 3600e3;
const c = await counts(store, clock);
ok('the monitor gets counts only', c.lastHour === 0 && c.last24h === kept.length && Object.keys(c).sort().join() === 'last24h,lastHour');
const res = await handleErrors(new Request('http://fn.test/errors', { method: 'POST', body: JSON.stringify({ kind: 'error', message: 'Boom' }) }), {}, clock, store);
ok('the function takes a POST', res.status === 202 && (await res.json()).kept === true);
ok('the function answers the monitor', (await (await handleErrors(new Request('http://fn.test/errors'), {}, clock, store)).json()).lastHour === 1);
ok('a body too large is refused', (await handleErrors(new Request('http://fn.test/errors', { method: 'POST', body: 'x'.repeat(5000) }), {}, clock, store)).status === 413);
ok('not set up without its keys', (await handleErrors(new Request('http://fn.test/errors'), {})).status === 503);
done();
