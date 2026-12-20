// Uptime record and public status page (#488). Plain Node with no dependencies, so the Monitor workflow
// (.github/workflows/monitor.yml) needs no install. The pure functions are tested in tests/logic/statustest.ts.
//
//   node scripts/status.mjs <record.json> <status dir> [<incidents.json>]
//
// <record.json> is one monitor run: { at, runId, runUrl, event, forced?, intervalMin,
//   checks: { page|claude|act|worker: 'up'|'down'|'skip' }, problems: [..], pageErrorsLastHour: number|null }
// <status dir> is a checkout of the orphan `status` branch (history only; never merge it into main, like
// `scorecard`). It holds history.jsonl (one compact line per run, kept 400 days), latest.json and
// index.html, the static status page GitHub Pages serves from that branch. <incidents.json> is the
// `incident` issues as `gh api` returns them (number, title, state, created_at, closed_at, html_url).
//
// How availability is counted (also stated on the page, in plain words): each check that ran counts once.
// Availability for a period is up checks / (up + down checks); a part that was not checked ('skip', for
// example the worker before it is scheduled) and a gap where the monitor itself did not run count neither
// way. Estimated down time is down checks x the check interval recorded with the run (15 minutes), so a
// short outage between checks can be missed and one that is caught counts at least one interval.
// A forced failure (a manual test run) is recorded and listed as an incident, but left out of every
// availability figure, so testing the alarm does not spend the month's allowance.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const COMPONENTS = [
  { id: 'page', label: 'The page', what: 'The hosted page answers.' },
  { id: 'claude', label: 'Claude proxy', what: 'The proxy is on and its recent calls mostly worked.' },
  { id: 'act', label: 'Approve / reject links', what: 'The link function answers and reaches the database.' },
  { id: 'worker', label: 'Scheduled worker', what: 'The background worker ran recently and its last run was fine.' },
];
export const TARGET_PCT = 99.9;
/** 0.1% of a 30-day month, in minutes: the down-time allowance the 99.9% target allows. */
export const ALLOWANCE_MIN = 43;
export const KEEP_DAYS = 400;

const ms = (t) => {
  const n = typeof t === 'number' ? t : Date.parse(t ?? '');
  return Number.isFinite(n) ? n : NaN;
};
export const escapeHtml = (t) =>
  String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** One run, cleaned to the fields the record keeps. Anything unknown is dropped: the page is public. */
export function cleanRecord(r) {
  const checks = {};
  for (const { id } of COMPONENTS) {
    const v = r?.checks?.[id];
    checks[id] = v === 'up' || v === 'down' ? v : 'skip';
  }
  const at = new Date(ms(r?.at));
  return {
    v: 1,
    at: Number.isNaN(at.getTime()) ? new Date(0).toISOString() : at.toISOString(),
    runId: String(r?.runId ?? ''),
    ...(r?.runUrl ? { runUrl: String(r.runUrl) } : {}),
    event: String(r?.event ?? 'schedule'),
    ...(r?.forced ? { forced: true } : {}),
    intervalMin: Number(r?.intervalMin) > 0 ? Number(r.intervalMin) : 15,
    checks,
    problems: (Array.isArray(r?.problems) ? r.problems : []).map((p) => String(p).slice(0, 300)).slice(0, 10),
    pageErrorsLastHour: Number.isFinite(r?.pageErrorsLastHour) ? Math.max(0, Math.round(r.pageErrorsLastHour)) : null,
  };
}

/** history.jsonl back into records, oldest first. A line that does not parse is skipped, not fatal. */
export function parseHistory(text) {
  const out = [];
  for (const line of String(text ?? '').split('\n')) {
    if (!line.trim()) continue;
    try {
      const r = cleanRecord(JSON.parse(line));
      if (r.runId) out.push(r);
    } catch {
      /* a torn line from an interrupted write: the rest of the record still stands */
    }
  }
  return out.sort((a, b) => ms(a.at) - ms(b.at));
}

/** The history with one run added: the same run twice is kept once, and runs older than KEEP_DAYS go. */
export function appendRecord(records, record, now = Date.now()) {
  const rec = cleanRecord(record);
  const kept = records.filter((r) => r.runId !== rec.runId && ms(r.at) >= now - KEEP_DAYS * 86400_000);
  return [...kept, rec].sort((a, b) => ms(a.at) - ms(b.at));
}

/** Availability of one part between two times (ms). Forced runs and 'skip' checks count neither way. */
export function availability(records, component, from, to) {
  let up = 0;
  let down = 0;
  let downMin = 0;
  for (const r of records) {
    if (r.forced) continue;
    const t = ms(r.at);
    if (!(t >= from && t < to)) continue;
    const v = r.checks?.[component];
    if (v === 'up') up++;
    else if (v === 'down') {
      down++;
      downMin += r.intervalMin || 15;
    }
  }
  const n = up + down;
  return { up, down, checks: n, pct: n ? (100 * up) / n : null, downMin };
}

/** One entry per UTC day for the last `days` days, oldest first: the 90 bars on the page. */
export function daily(records, component, now, days = 90) {
  const day = 86400_000;
  const start = Math.floor(now / day) * day - (days - 1) * day;
  return Array.from({ length: days }, (_, i) => {
    const from = start + i * day;
    const a = availability(records, component, from, from + day);
    return { date: new Date(from).toISOString().slice(0, 10), ...a };
  });
}

/** The most recent real (not forced) result for each part, and when it was checked. */
export function currentStatus(records) {
  const out = {};
  for (const { id } of COMPONENTS) {
    out[id] = { state: 'unknown', at: null };
    for (let i = records.length - 1; i >= 0; i--) {
      const v = records[i].checks?.[id];
      if (v === 'up' || v === 'down') {
        out[id] = { state: v, at: records[i].at, forced: !!records[i].forced };
        break;
      }
    }
  }
  return out;
}

const pctText = (pct) => (pct == null ? 'no checks yet' : `${pct.toFixed(pct >= 99.95 || pct === 100 ? 2 : 1)}%`);
const dayText = (iso) => String(iso ?? '').slice(0, 10);
const timeText = (iso) => `${String(iso ?? '').slice(0, 16).replace('T', ' ')} UTC`;

/** The static status page. Plain words, no team data: part names, check results and incident titles only. */
export function statusHtml({ records, incidents = [], now = Date.now() }) {
  const cur = currentStatus(records);
  const latest = records[records.length - 1];
  const anyDown = COMPONENTS.some(({ id }) => cur[id].state === 'down');
  const monthStart = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), 1);
  const lastMonthStart = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth() - 1, 1);
  const since90 = now - 90 * 86400_000;

  const bars = (id) =>
    daily(records, id, now)
      .map((d) => {
        const cls = d.checks === 0 ? 'none' : d.down === 0 ? 'up' : d.up === 0 ? 'down' : 'part';
        const label =
          d.checks === 0
            ? `${d.date}: not checked`
            : `${d.date}: ${pctText(d.pct)} of ${d.checks} checks up${d.down ? `, about ${d.downMin} minutes down` : ''}`;
        return `<span class="bar ${cls}" title="${escapeHtml(label)}"></span>`;
      })
      .join('');

  const rows = COMPONENTS.map(({ id, label, what }) => {
    const c = cur[id];
    const state = c.state === 'up' ? 'Working' : c.state === 'down' ? 'Not working' : 'Not checked yet';
    const month = availability(records, id, monthStart, now + 1);
    const lastMonth = availability(records, id, lastMonthStart, monthStart);
    const ninety = availability(records, id, since90, now + 1);
    return `<section class="part">
      <h2><span class="dot ${c.state}"></span>${escapeHtml(label)} <span class="state">${state}</span></h2>
      <p class="what">${escapeHtml(what)}${c.at ? ` Last checked ${escapeHtml(timeText(c.at))}.` : ''}</p>
      <div class="bars" role="img" aria-label="${escapeHtml(label)}, last 90 days, one bar a day">${bars(id)}</div>
      <p class="figs">Last 90 days: <strong>${pctText(ninety.pct)}</strong> (${ninety.checks} checks) ·
      This month: <strong>${pctText(month.pct)}</strong>${month.checks ? `, about ${month.downMin} minutes down` : ''} ·
      Last month: <strong>${pctText(lastMonth.pct)}</strong>${lastMonth.checks ? `, about ${lastMonth.downMin} minutes down` : ''}</p>
    </section>`;
  }).join('\n');

  const recent = [...incidents]
    .filter((i) => i && i.created_at && ms(i.created_at) >= since90)
    .sort((a, b) => ms(b.created_at) - ms(a.created_at))
    .slice(0, 30);
  const incidentList = recent.length
    ? `<ul>${recent
        .map(
          (i) =>
            `<li>${escapeHtml(dayText(i.created_at))} — ${escapeHtml(i.title ?? 'Incident')} ` +
            `(${i.state === 'open' ? 'still open' : `closed ${escapeHtml(dayText(i.closed_at))}`})` +
            `${i.html_url ? ` · <a href="${escapeHtml(i.html_url)}">details</a>` : ''}</li>`,
        )
        .join('')}</ul>`
    : '<p>No incidents in the last 90 days.</p>';

  const pageErrors =
    latest?.pageErrorsLastHour == null
      ? 'Page errors are not being counted yet.'
      : `The page itself reported ${latest.pageErrorsLastHour} error${latest.pageErrorsLastHour === 1 ? '' : 's'} in the hour before the last check.`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>4PL OS status</title>
<style>
  body { font: 16px/1.5 system-ui, sans-serif; color: #1c1e21; background: #f7f7f5; margin: 0; }
  main { max-width: 760px; margin: 0 auto; padding: 32px 20px 64px; }
  h1 { font-size: 28px; margin: 0 0 4px; }
  .overall { font-size: 18px; margin: 0 0 24px; }
  .part { background: #fff; border: 1px solid #e2e2de; border-radius: 8px; padding: 16px 20px; margin: 0 0 16px; }
  .part h2 { font-size: 18px; margin: 0; }
  .state { font-weight: 400; color: #5d6168; }
  .what, .figs { color: #44484e; margin: 6px 0; }
  .dot { display: inline-block; width: 11px; height: 11px; border-radius: 50%; margin-right: 8px; background: #b9bcbf; }
  .dot.up { background: #1e8e3e; } .dot.down { background: #c5221f; }
  .bars { display: flex; gap: 1px; margin: 10px 0 4px; }
  .bar { flex: 1; height: 28px; border-radius: 1px; background: #e2e2de; }
  .bar.up { background: #34a853; } .bar.part { background: #f9ab00; } .bar.down { background: #c5221f; }
  footer { color: #5d6168; font-size: 14px; }
  a { color: #1a56db; }
</style>
</head>
<body>
<main>
<h1>4PL OS status</h1>
<p class="overall">${records.length === 0 ? 'No checks have been recorded yet.' : anyDown ? 'Something is not working. See below.' : 'All parts are working.'}</p>
${rows}
<section class="part">
  <h2>Incidents, last 90 days</h2>
  ${incidentList}
</section>
<footer>
<p>${escapeHtml(pageErrors)} Only a count is kept: no names, no shipment details, nothing about any team.</p>
<p>How this is counted: every 15 minutes an automatic check tries each part above, the same way a person
would reach it, and the result is kept. A part's availability is the share of those checks that worked.
Time down is estimated as one 15-minute interval for each failed check, so a very short outage between
checks can be missed, and one that is caught counts at least 15 minutes. Times when a part was not
checked, and gaps where the check itself did not run, count neither for nor against it. A test run that
fails on purpose is listed as an incident but left out of the figures.</p>
<p>Our target is ${TARGET_PCT}% each month for each part: about ${ALLOWANCE_MIN} minutes down in a 30-day month.
Planned work that takes a part down still counts; there is no separate allowance for it.</p>
<p>Last updated ${escapeHtml(timeText(new Date(now).toISOString()))}${latest?.runUrl ? ` · <a href="${escapeHtml(latest.runUrl)}">latest check</a>` : ''}.
This page is rebuilt after every check from the kept record.</p>
</footer>
</main>
</body>
</html>
`;
}

function main() {
  const [recordPath, dir, incidentsPath] = process.argv.slice(2);
  if (!recordPath || !dir) {
    console.error('Usage: node scripts/status.mjs <record.json> <status dir> [<incidents.json>]');
    process.exit(2);
  }
  mkdirSync(dir, { recursive: true });
  const historyPath = join(dir, 'history.jsonl');
  const before = existsSync(historyPath) ? parseHistory(readFileSync(historyPath, 'utf8')) : [];
  const record = cleanRecord(JSON.parse(readFileSync(recordPath, 'utf8')));
  const now = ms(record.at) || Date.now();
  const records = appendRecord(before, record, now);
  const incidents = incidentsPath && existsSync(incidentsPath) ? JSON.parse(readFileSync(incidentsPath, 'utf8')) : [];
  writeFileSync(historyPath, records.map((r) => JSON.stringify(r)).join('\n') + '\n');
  writeFileSync(join(dir, 'latest.json'), JSON.stringify(record, null, 2) + '\n');
  writeFileSync(join(dir, 'index.html'), statusHtml({ records, incidents, now }));
  writeFileSync(join(dir, '.nojekyll'), '');
  writeFileSync(
    join(dir, 'README.md'),
    '# 4PL OS status record\n\nWritten by the Monitor workflow (`.github/workflows/monitor.yml`, issue #488) after every check. ' +
      '`history.jsonl` is one line per run, `index.html` is the public status page GitHub Pages serves from this branch. ' +
      'History only: never merge this branch into `main`. The branch is rewritten as one commit each run, so the record ' +
      'is the file, not the git history. No team data is kept here.\n',
  );
  const down = COMPONENTS.filter(({ id }) => record.checks[id] === 'down').map(({ label }) => label);
  console.log(`Recorded run ${record.runId}: ${records.length} runs kept${down.length ? `; down: ${down.join(', ')}` : '; all checked parts up'}.`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    const cur = currentStatus(records);
    const lines = COMPONENTS.map(({ id, label }) => `- ${label}: ${cur[id].state}`).join('\n');
    writeFileSync(process.env.GITHUB_STEP_SUMMARY, `### Status record\n\n${lines}\n\n${records.length} checks kept on the \`status\` branch.\n`, { flag: 'a' });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
