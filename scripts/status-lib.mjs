// The uptime record and the public status page (issue #488). The Monitor workflow appends one line per check to
// checks/<YYYY-MM>.jsonl on the `status-data` branch; this turns those lines and the `incident` issues into a static
// page with no team data: current status, the last 90 days per component, monthly availability and incidents.
//
// Method, stated on the page too: a component's availability is the share of its checks that passed. A check that
// did not run (GitHub starts scheduled runs late or skips them under load) counts neither way; a component not
// checked yet (the worker before it is scheduled) is "not checked".

export const COMPONENTS = [
  { id: 'page', name: 'The app' },
  { id: 'proxy', name: 'Claude proxy' },
  { id: 'act', name: 'Approve and reject links' },
  { id: 'worker', name: 'Scheduled worker' },
];
export const TARGET = 99.9;
const DAY = 864e5;

/** Check lines, oldest first; a malformed line is skipped. */
export function parseChecks(text) {
  const out = [];
  for (const line of String(text).split('\n')) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line);
      const t = Date.parse(r.t);
      if (Number.isFinite(t)) out.push({ ...r, t });
    } catch {
      /* skip */
    }
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Up and down checks of one component between two times, and the share up (null with no checks). */
export function availability(rows, id, from, to) {
  let up = 0, down = 0;
  for (const r of rows) {
    if (r.t < from || r.t >= to || r.test) continue; // a forced failure tests the monitor; it is not an outage
    if (r[id] === 'up') up++;
    else if (r[id] === 'down') down++;
  }
  return { up, down, pct: up + down ? (100 * up) / (up + down) : null };
}

const dayStart = (t) => Math.floor(t / DAY) * DAY;
/** The last `days` UTC days per component, oldest first. */
export function daily(rows, now, days = 90) {
  const end = dayStart(now) + DAY;
  const out = {};
  for (const c of COMPONENTS) out[c.id] = Array.from({ length: days }, (_, i) => ({ day: end - (days - i) * DAY, ...availability(rows, c.id, end - (days - i) * DAY, end - (days - i - 1) * DAY) }));
  return out;
}

/** Each calendar month (UTC) that has checks, newest first, with availability per component. */
export function monthly(rows) {
  const months = [...new Set(rows.map((r) => new Date(r.t).toISOString().slice(0, 7)))].sort().reverse();
  return months.map((m) => {
    const from = Date.parse(`${m}-01T00:00:00Z`);
    const d = new Date(from);
    const to = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
    return { month: m, ...Object.fromEntries(COMPONENTS.map((c) => [c.id, availability(rows, c.id, from, to)])) };
  });
}

/** The latest check, and whether it is recent enough to say anything (a check is due every 10 minutes). */
export function current(rows, now) {
  const last = rows.filter((r) => !r.test).pop();
  if (!last || now - last.t > 2 * 3600e3) return { known: false, at: last?.t ?? null };
  return { known: true, at: last.t, ...Object.fromEntries(COMPONENTS.map((c) => [c.id, last[c.id] ?? 'skip'])), pageErrorsLastHour: last.pageErrorsLastHour ?? null };
}

const BOT = /^(github-actions|app\/github-actions)/;
/** Incidents from the `incident` issues: when, how long, and only the lines the Monitor wrote (never people's comments). */
export function incidentsFrom(issues) {
  return (issues ?? [])
    .map((i) => {
      const lines = [];
      if (BOT.test(i.author?.login ?? '') && i.body) lines.push(i.body);
      for (const c of i.comments ?? []) if (BOT.test(c.author?.login ?? '')) lines.push(c.body);
      return {
        number: i.number,
        opened: Date.parse(i.createdAt),
        closed: i.closedAt ? Date.parse(i.closedAt) : null,
        notes: lines.map((l) => String(l).replace(/\s*Run: \S+/g, '').replace(/https?:\/\/\S+/g, '').trim().slice(0, 300)).filter(Boolean).slice(0, 10),
      };
    })
    .filter((i) => Number.isFinite(i.opened))
    .sort((a, b) => b.opened - a.opened);
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const when = (t) => new Date(t).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
const pct = (p) => (p == null ? 'no checks' : `${p >= 99.995 ? '100' : p.toFixed(2)}%`);
const span = (ms) => (ms < 3600e3 ? `${Math.max(1, Math.round(ms / 60e3))} minutes` : ms < 2 * DAY ? `${(ms / 3600e3).toFixed(1)} hours` : `${(ms / DAY).toFixed(1)} days`);
const WORD = { up: 'Up', down: 'Down', skip: 'Not checked' };

/** The page itself: plain HTML, no scripts, nothing fetched from anywhere. */
export function render({ rows, issues, now }) {
  const cur = current(rows, now);
  const days = daily(rows, now);
  const months = monthly(rows).slice(0, 12);
  const incidents = incidentsFrom(issues).filter((i) => i.opened >= now - 90 * DAY);
  const bar = (d) => {
    const cls = d.pct == null ? 'none' : d.pct >= TARGET ? 'ok' : d.pct >= 99 ? 'warn' : 'bad';
    return `<span class="d ${cls}" title="${esc(new Date(d.day).toISOString().slice(0, 10))}: ${esc(pct(d.pct))}${d.up + d.down ? ` of ${d.up + d.down} checks` : ''}"></span>`;
  };
  const anyDown = cur.known && COMPONENTS.some((c) => cur[c.id] === 'down');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>4PL OS status</title>
<style>
body{font:14px/1.5 system-ui,sans-serif;color:#1a1a1a;max-width:860px;margin:2rem auto;padding:0 1rem}
h1{font-size:20px}h2{font-size:16px;margin-top:2rem}table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:4px 8px;border-bottom:1px solid #ddd}
.d{display:inline-block;width:6px;height:22px;margin-right:1px;border-radius:1px}.ok{background:#2e7d32}.warn{background:#f9a825}.bad{background:#c62828}.none{background:#ddd}
.muted{color:#666}.state-up{color:#2e7d32}.state-down{color:#c62828}
</style></head><body>
<h1>4PL OS status</h1>
<p>${cur.known ? `${anyDown ? '<strong class="state-down">Something is down.</strong>' : '<strong class="state-up">Everything checked is up.</strong>'} Last check ${esc(when(cur.at))}.` : `<strong>No recent check.</strong> ${cur.at ? `The last was ${esc(when(cur.at))}.` : 'No checks recorded yet.'}`}</p>
<table><thead><tr><th>Part</th><th>Now</th><th>Last 90 days, one bar a day</th></tr></thead><tbody>
${COMPONENTS.map((c) => `<tr><td>${esc(c.name)}</td><td class="state-${cur.known ? cur[c.id] : ''}">${cur.known ? WORD[cur[c.id]] ?? 'Not checked' : '—'}</td><td>${days[c.id].map(bar).join('')}</td></tr>`).join('\n')}
</tbody></table>
<h2>Availability by month</h2>
${months.length ? `<table><thead><tr><th>Month</th>${COMPONENTS.map((c) => `<th>${esc(c.name)}</th>`).join('')}</tr></thead><tbody>
${months.map((m) => `<tr><td>${esc(m.month)}</td>${COMPONENTS.map((c) => `<td>${esc(pct(m[c.id].pct))}</td>`).join('')}</tr>`).join('\n')}
</tbody></table>` : '<p class="muted">No checks recorded yet.</p>'}
<h2>Incidents in the last 90 days</h2>
${incidents.length ? incidents.map((i) => `<p><strong>${esc(when(i.opened))}</strong>, ${i.closed ? `resolved after ${esc(span(i.closed - i.opened))}` : 'still open'}.${i.notes.length ? `<br><span class="muted">${i.notes.map(esc).join('<br>')}</span>` : ''}</p>`).join('\n') : '<p class="muted">None.</p>'}
<h2>How this is measured</h2>
<p class="muted">An automated check runs about every 10 minutes from GitHub Actions and asks each part for an open health answer that carries no customer data. A part's availability is the share of its checks that passed. A check GitHub did not run counts neither way. The target is ${TARGET}% a month, about 43 minutes down. Planned maintenance announced in advance, and problems in a customer's own network, are not counted against it. Errors inside the app are counted separately and do not change these figures.</p>
<p class="muted">Page made ${esc(when(now))}.</p>
</body></html>
`;
}
