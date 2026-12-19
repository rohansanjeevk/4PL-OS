// Diagnostic, not a test (#440): one real GDELT scan against BigQuery with your own Google account, printing the
// bytes estimated and billed and what matched. The watch list is the built-in sample places and carriers.
//   GDELT_TOKEN="$(gcloud auth print-access-token)" GDELT_PROJECT="$(gcloud config get-value project)" pnpm check gdeltlive
// Optional: GDELT_HOURS (window, default 24); GDELT_OUT=file.json saves the sandbox events it would write (to load
// into a local copy of the app). Writes nothing else.
import { bigQueryRest } from '../../server/gdelt/bigquery';
import { scanGdelt } from '../../server/gdelt/scan';
import { writeFileSync } from 'node:fs';
import { LOCATIONS, PARTIES } from '../../src/kernel/ref';
import { groupStories, projectNews, watchFor, partyTone, mb, type NewsScan } from '../../src/kernel/worldnews';

const token = process.env.GDELT_TOKEN?.trim();
const project = process.env.GDELT_PROJECT?.trim();
if (!token || !project) {
  console.log('Set GDELT_TOKEN and GDELT_PROJECT (see the top of this file).');
  process.exit(0);
}
const hours = Number(process.env.GDELT_HOURS ?? 24);
const now = Date.now();
const watch = watchFor({ locations: LOCATIONS, parties: PARTIES, lanes: [], legs: [], loc: (id) => LOCATIONS.find((l) => l.id === id), party: (id) => PARTIES.find((p) => p.id === id) });
console.log(`watching ${watch.places.length} places and ${watch.names.length} carrier names, last ${hours} h, project ${project}`);
const bq = bigQueryRest({ project, token: async () => token });
// a recorded scan that ended `hours` ago makes this run cover exactly that window
const prior: NewsScan[] = [{ from: 0, to: now - 3600_000 - hours * 3600_000, bytesEstimated: 0, bytesProcessed: 0, bytesBilled: 0, rows: 0 }];
const t0 = Date.now();
const r = await scanGdelt(new Map([['local#sandbox', watch]]), prior, now, { bq, policy: { everyH: 0, maxWindowH: hours } });
console.log(`${r.status} in ${((Date.now() - t0) / 1000).toFixed(1)} s: ${r.note}`);
console.log(`estimated ${mb(r.bytesEstimated)} (${r.bytesEstimated} bytes), billed ${mb(r.bytesBilled)} (${r.bytesBilled} bytes)`);
const evs = r.events.get('local') ?? [];
if (process.env.GDELT_OUT) writeFileSync(process.env.GDELT_OUT, JSON.stringify(evs.map((e) => (e.type === 'NEWS_SCAN' ? { ...e, ws: undefined } : e))));
const st = projectNews(evs);
for (const [day, a] of st.attention) console.log(`attention ${day}: ${a.total} articles; ${Object.entries(a.places).map(([k, n]) => `${k} ${n}`).join(', ')}`);
for (const t of partyTone(st.attention, now)) console.log(`tone ${t.partyId}: ${t.n} articles, average ${t.tone.toFixed(2)}`);
const stories = groupStories(st.signals);
console.log(`${st.signals.length} signals in ${stories.length} stories`);
for (const s of stories.slice(0, 12)) console.log(` - [${s.places.concat(s.parties).join(' ')}] ${s.title || '(no headline)'} | ${s.signals.length} sources, tone ${s.tone.toFixed(1)} | ${s.signals[0].url}`);
