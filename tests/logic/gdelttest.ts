// World news from GDELT (#440): what is watched, when a scan is due and what it may cost, the dry run and the caps,
// the BigQuery client (stubbed fetch), the worker pass, and what is read back (spikes, stories, tone).
import { ok, done } from './_ok';
import { newsByPlace, attentionSpikes, DEFAULT_SCAN_POLICY, gdeltNumber, gdeltTime, groupStories, namePattern, partyTone, planScan, projectNews, titleFromUrl, watchFor, type AttentionDay, type NewsScan, type NewsSignal, type Watch } from '../../src/kernel/worldnews';
import { mergeWatches, scanGdelt } from '../../server/gdelt/scan';
import { bigQueryRest, parseKey, serviceAccountToken, type BigQuery, type BqParam } from '../../server/gdelt/bigquery';
import { gdeltFrom } from '../../server/worker/edge';
import { runAll, gdeltNote, type RunRow, type WorkerStore } from '../../server/worker/run';
import type { KernelEvent } from '../../src/kernel/types';
import type { Location, Party } from '../../src/kernel/ref';

const H = 36e5,
  D = 24 * H;
const now = Date.UTC(2026, 11, 19, 12, 0);

// ---- what is watched
ok('a name becomes a word-bounded pattern without legal words', namePattern('Blue Dart Express Pvt Ltd') === '\\bblue[^a-z0-9]+dart[^a-z0-9]+express\\b');
ok('a name too short to match safely is left out', namePattern('XY Co') === null && namePattern('DHL Ltd') === null);
const locs: Location[] = [
  { id: 'INNSA', name: 'Nhava Sheva', code: 'INNSA', kind: 'port', country: 'IN', lat: 18.95, lon: 72.95, tz: 'Asia/Kolkata' },
  { id: 'PNQ', name: 'Pune DC', code: 'PNQ', kind: 'dc', country: 'IN', lat: 18.52, lon: 73.85, tz: 'Asia/Kolkata' },
  { id: 'CNSHA', name: 'Shanghai', code: 'CNSHA', kind: 'port', country: 'CN', lat: 31.23, lon: 121.47, tz: 'Asia/Shanghai' },
  { id: 'NOWHERE', name: 'Unplaced', code: 'X', kind: 'dc', country: 'IN', lat: 0, lon: 0, tz: 'Asia/Kolkata' },
];
const parties: Party[] = [
  { id: 'MAEU', name: 'Maersk', kind: 'ocean', code: 'MAEU', feed: 'api' },
  { id: 'BDX', name: 'Blue Dart Express', kind: 'road', code: 'BDX', feed: 'api' },
];
const watch = watchFor({
  locations: [{ ...locs[1] }, { ...locs[3] }],
  parties: [],
  lanes: [{ id: 'L1', label: 'JNPT to Pune', legs: [{ mode: 'road', from: 'INNSA', to: 'PNQ', transitH: 8 }] }],
  legs: [{ from: 'INNSA', to: 'PNQ', partyId: 'BDX' }],
  loc: (id) => locs.find((l) => l.id === id),
  party: (id) => parties.find((p) => p.id === id),
});
ok('the watch list is the team own places, lane ends and shipment carriers, not every built-in sample', watch.places.map((p) => p.id).join() === 'INNSA,PNQ' && watch.names.map((n) => n.id).join() === 'BDX');
ok('a place with no position is not watched, and a port counts from further away than a site', !watch.places.some((p) => p.id === 'NOWHERE') && watch.places[0].km > watch.places[1].km);
const removed = watchFor({ locations: [{ ...locs[1], removed: true }], parties: [], lanes: [], legs: [], loc: (id) => locs.find((l) => l.id === id), party: () => undefined });
ok('a place the team removed is not watched', removed.places.length === 0);

// ---- merging teams: opaque keys, rounded positions, no names
const w2: Watch = { places: [{ id: 'JN', name: 'JNPT', lat: 18.97, lon: 72.96, km: 30 }], names: [{ id: 'M', name: 'Blue Dart', pattern: watch.names[0].pattern }] };
const m = mergeWatches(new Map([['team-a', watch], ['team-b', w2]]));
ok('teams watching the same town and name share one key', m.places.length === 2 && m.names.length === 1 && m.back.get('p0')!.length === 2 && m.back.get('n0')!.length === 2);
ok('what goes to BigQuery carries no team id or place name, and positions to about 11 km', !JSON.stringify([m.places, m.names]).match(/team-|Nhava|Pune|JNPT/) && m.places.every((p) => Math.round(p.lat * 10) === p.lat * 10));

// ---- when a scan is due
const scan = (to: number, billed = 3e8): NewsScan => ({ from: to - 6 * H, to, bytesEstimated: billed, bytesProcessed: billed, bytesBilled: billed, rows: 10 });
const first = planScan([], now);
ok('the first scan looks back a day and leaves the latest hour', first.due && first.to === now - H && first.from === now - 25 * H);
const soon = planScan([scan(now - 3 * H)], now);
ok('a scan within six hours of the last is not due, and says when it is', !soon.due && soon.reason.includes('next scan due'));
const later = planScan([scan(now - 8 * H)], now);
ok('the next scan starts where the last ended', later.due && later.from === now - 8 * H);
const old = planScan([scan(now - 20 * D)], now);
ok('after a long gap a scan reaches back no more than two days', old.due && old.from === old.to - 48 * H);
const full = planScan([scan(now - 7 * H, 200e9), scan(now - 30 * D, 500e9)], now);
const notFull = planScan([scan(now - 7 * H, 150e9), scan(now - 30 * D, 500e9)], now);
ok('the monthly cap stops scans, counting only this month', !full.due && full.reason.includes('monthly cap') && full.monthBilled === 200e9 && notFull.due && notFull.monthBilled === 150e9);
ok('GDELT times read both ways', gdeltTime(20261219104500) === Date.UTC(2026, 11, 19, 10, 45) && gdeltNumber(Date.UTC(2026, 11, 19, 10, 45)) === 20261219104500 && Number.isNaN(gdeltTime('2026')));
ok('headline words come from the address', titleFromUrl('https://x.com/news/380938/port-workers-strike-hits-jnpt.html') === 'port workers strike hits jnpt' && titleFromUrl('not a url') === '');

// ---- a stubbed BigQuery
interface Call {
  sql: string;
  params: BqParam[];
  dryRun: boolean;
  max?: number;
}
function stubBq(opts: { estimate?: number; billed?: number; events?: Record<string, string | number | null>[]; gkg?: Record<string, string | number | null>[]; fail?: boolean; failGkg?: boolean }) {
  const calls: Call[] = [];
  const bq: BigQuery = {
    project: 'test',
    async query(sql, params, q) {
      calls.push({ sql, params, dryRun: !!q.dryRun, max: q.maxBytesBilled });
      if (opts.fail && !q.dryRun) throw new Error('BigQuery 400: bytes billed limit exceeded');
      const isEvents = sql.includes('events_partitioned');
      if (opts.failGkg && !isEvents && !q.dryRun) throw new Error('BigQuery did not finish in time');
      if (q.dryRun) return { rows: [], bytesProcessed: (opts.estimate ?? 1.5e8) / 2, bytesBilled: 0, dryRun: true };
      return { rows: (isEvents ? opts.events : opts.gkg) ?? [], bytesProcessed: (opts.billed ?? 1.5e8) / 2, bytesBilled: (opts.billed ?? 1.5e8) / 2, dryRun: false };
    },
  };
  return { bq, calls };
}
const day = 20261219;
const gkgRows = [
  { kind: 'total', day, k: '', n: 100000, tone_sum: 0, id: '', d: 0, url: '', keys: '' },
  { kind: 'place', day, k: 'p0', n: 400, tone_sum: -800, id: '', d: 0, url: '', keys: '' },
  { kind: 'name', day, k: 'n0', n: 6, tone_sum: -12, id: '', d: 0, url: '', keys: '' },
  { kind: 'article', day, k: '', n: 1, tone_sum: -6.5, id: '20261219103000-17', d: 20261219103000, url: 'https://news.example/mumbai/truckers-strike-blocks-jnpt-road', keys: 'p0,n0' },
];
const evRows = [{ id: '123456', added: 20261219094500, code: '143', articles: 12, tone: -4, url: 'https://paper.example/2026/12/19/dock-workers-strike-at-nhava-sheva', keys: 'p0' }];
const watches = new Map([['team-a', watch]]);

const off = await scanGdelt(watches, [], now, { bq: null, off: 'GDELT scan off: no key set (GDELT_GCP_KEY)' });
ok('with no key the scan is off, says why, and writes nothing', off.status === 'off' && off.note.includes('GDELT_GCP_KEY') && off.events.size === 0);

const big = stubBq({ estimate: 3e9 });
const refused = await scanGdelt(watches, [], now, { bq: big.bq });
ok('an estimate over the per-scan cap runs nothing', refused.status === 'refused' && big.calls.every((c) => c.dryRun) && refused.note.includes('over the per-scan cap'));
const nearly = stubBq({ estimate: 5e8 });
const monthRefused = await scanGdelt(watches, [scan(now - 7 * H, 199.8e9)], now, { bq: nearly.bq });
ok('an estimate that would take the month over its cap runs nothing', monthRefused.status === 'refused' && nearly.calls.every((c) => c.dryRun));

const good = stubBq({ events: evRows, gkg: gkgRows, billed: 2e8 });
const res = await scanGdelt(watches, [], now, { bq: good.bq });
const real = good.calls.filter((c) => !c.dryRun);
ok('a scan dry-runs both queries first, then runs both with the cap set on the job', good.calls.slice(0, 2).every((c) => c.dryRun) && real.length === 2 && real.every((c) => (c.max ?? Infinity) <= DEFAULT_SCAN_POLICY.maxBytesPerScan));
ok('team input reaches BigQuery only as parameters, never in the SQL', !good.calls.some((c) => /Blue|Dart|Nhava|Pune|blue\[/.test(c.sql)) && real[1].params.some((p) => p.name === 'names'));
ok('the scan records its bytes and window', res.status === 'ok' && res.scan!.bytesBilled === 2e8 && res.scan!.from === now - 25 * H && res.note.includes('200 MB billed'));
const evs = res.events.get('team-a')!;
const st = projectNews(evs);
ok('matches come back as events for the team, mapped to its own places and carriers', st.signals.length === 2 && st.signals.some((s) => s.kind === 'event' && s.places.join() === 'INNSA' && s.what === 'Strike or boycott') && st.signals.some((s) => s.kind === 'article' && s.parties.join() === 'BDX'));
ok('attention is counted per day against all coverage', st.attention.get('2026-12-19')!.total === 100000 && st.attention.get('2026-12-19')!.places.INNSA === 400 && st.attention.get('2026-12-19')!.parties.BDX.n === 6);
ok('every news event is live-workspace, on the news aggregate, never a shipment', evs.every((e) => e.ws === 'live' && e.shipmentId === '_news'));
const again = await scanGdelt(watches, [], now, { bq: stubBq({ events: evRows, gkg: gkgRows }).bq });
ok('the same scan gives the same event ids, so writing it twice is harmless', JSON.stringify(again.events.get('team-a')!.map((e) => e.id)) === JSON.stringify(evs.map((e) => e.id)));
const twice = projectNews([...evs, ...again.events.get('team-a')!]);
ok('two copies of one scan are counted once', twice.attention.get('2026-12-19')!.places.INNSA === 400 && twice.scans.length === 1);
const failed = await scanGdelt(watches, [], now, { bq: stubBq({ fail: true }).bq });
ok('a query BigQuery refuses comes back as an error with its note, not a throw', failed.status === 'error' && failed.note.includes('limit exceeded'));
const half = await scanGdelt(watches, [], now, { bq: stubBq({ events: evRows, failGkg: true, billed: 8e7, estimate: 3e8 }).bq });
const halfScan = projectNews(half.events.get('team-a') ?? []).scans[0];
ok('a scan that fails after a real query is recorded as failed, counting the estimate against the month', half.status === 'error' && halfScan?.failed === true && halfScan.bytesBilled === 3e8 && !projectNews(half.events.get('team-a') ?? []).signals.length);
const retry = planScan([halfScan], now + 30 * 60_000);
const good8 = scan(now - 8 * H);
const retried = planScan([good8, { ...halfScan, to: now - H }], now + 2.5 * H);
ok('after a failed scan the next try waits two hours, the month counts it, and the window starts where the last good scan ended', !retry.due && retry.reason.includes('failed') && retry.monthBilled === 3e8 && retried.due && retried.from === now - 8 * H && retried.monthBilled === 3e8 + 3e8);

// ---- the worker pass
function memStore(teamEvents: Record<string, KernelEvent[]>) {
  const written = new Map<string, KernelEvent[]>();
  const runs: RunRow[] = [];
  const store: WorkerStore = {
    teams: async () => Object.keys(teamEvents),
    docs: async (t, c) => (c === 'events' ? [...(teamEvents[t] ?? []), ...(written.get(t) ?? [])].map((e) => ({ id: e.id, data: { kind: 'event', event: e } })) : []),
    insertEvents: async (t, e) => void written.set(t, [...(written.get(t) ?? []), ...e]),
    recordRun: async (r) => void runs.push(r),
  };
  return { store, written, runs };
}
const refLoc = (l: Location): KernelEvent => ({ id: `ref-${l.id}`, aggregateId: l.id, shipmentId: '_ref', type: 'REF_LOCATION_SET', location: l, occurredAt: now - D, recordedAt: now - D, source: 'manual', actor: 'u1', ws: 'live' }) as unknown as KernelEvent;
const w = memStore({ 'team-a': [refLoc(locs[0])], 'team-b': [] });
const runStub = stubBq({ events: evRows, gkg: gkgRows });
const rows = await runAll(w.store, () => null, { now, gdelt: { bq: runStub.bq, sandbox: false } });
ok('the worker scans once for every team and writes each team its own events', runStub.calls.filter((c) => !c.dryRun).length === 2 && (w.written.get('team-a') ?? []).some((e) => e.type === 'NEWS_SCAN') && !(w.written.get('team-b') ?? []).length);
ok('a scan that ran is logged as a run with no team, its bytes in the note', w.runs.some((r) => r.team_id === null && r.status === 'ok' && !!r.detail?.includes('MB billed')) && !!gdeltNote(rows)?.includes('MB billed'));
const rerun = stubBq({ events: evRows, gkg: gkgRows });
await runAll(w.store, () => null, { now: now + H, gdelt: { bq: rerun.bq, sandbox: false } });
ok('the next run within six hours reads the scan from the log and does not scan', rerun.calls.length === 0);
const w0 = memStore({ 'team-a': [refLoc(locs[0])] });
const rowsOff = await runAll(w0.store, () => null, { now, gdelt: { bq: null, off: 'GDELT scan off: no key set (GDELT_GCP_KEY)' } });
ok('with no key the worker runs as before, says why, and logs no extra run', w0.runs.length === 1 && w0.runs[0].team_id === 'team-a' && gdeltNote(rowsOff) === 'GDELT scan off: no key set (GDELT_GCP_KEY)');

// ---- the sandbox's sample network (#532): real news, sample watch list, written into the sandbox
const ws2 = memStore({ 'team-a': [refLoc(locs[0])], 'team-b': [] });
const sbStub = stubBq({ events: evRows, gkg: gkgRows });
await runAll(ws2.store, () => null, { now, gdelt: { bq: sbStub.bq } });
const a2 = ws2.written.get('team-a') ?? [];
const b2 = ws2.written.get('team-b') ?? [];
const sbParams = sbStub.calls.find((c) => !c.dryRun && c.sql.includes('gkg'))!.params;
const sbPlaces = (sbParams.find((p) => p.name === 'places') as { value: unknown[] }).value.length;
ok('the sandbox watch adds the sample places to the same single scan', sbStub.calls.filter((c) => !c.dryRun).length === 2 && sbPlaces > 1);
ok('sandbox matches are written without the live stamp, live ones with it', b2.some((e) => e.type === 'NEWS_ATTENTION' && !e.ws) && a2.some((e) => e.type === 'NEWS_SIGNAL' && e.ws === 'live') && a2.some((e) => e.type === 'NEWS_SIGNAL' && !e.ws));
ok('the scan record goes once into each team live log, even a team with only a sandbox watch', [a2, b2].every((evs) => evs.filter((e) => e.type === 'NEWS_SCAN').length === 1 && evs.filter((e) => e.type === 'NEWS_SCAN').every((e) => e.ws === 'live')));
const sbAgain = stubBq({ events: evRows, gkg: gkgRows });
await runAll(ws2.store, () => null, { now: now + H, gdelt: { bq: sbAgain.bq } });
ok('so a team with only a sandbox watch still keeps the six-hour cadence', sbAgain.calls.length === 0);
ok('GDELT_SANDBOX=off switches the sandbox watch off', gdeltFrom({ GDELT_SANDBOX: 'off' }).sandbox === false && gdeltFrom({}).sandbox === true);

// ---- settings from the secrets
const g0 = gdeltFrom({});
ok('no key: the scan is off and the reason names the secret', g0.bq === null && !!g0.off?.includes('GDELT_GCP_KEY'));
const g1 = gdeltFrom({ GDELT_GCP_KEY: '{"type":"service_account"}', GDELT_MAX_GB_PER_MONTH: '5000', GDELT_EVERY_HOURS: 'x' });
ok('a broken key is off with its reason; caps cannot pass the free tier and nonsense keeps the default', g1.bq === null && !!g1.off?.includes('missing') && g1.policy!.maxBytesPerMonth === 900e9 && g1.policy!.everyH === 6);
ok('a key that is not JSON is refused without echoing it', parseKey('secret-ish') === 'the key is not valid JSON');

// ---- the REST client and the service account token (stubbed fetch, a key made here)
const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...pkcs8))}\n-----END PRIVATE KEY-----\n`;
const key = parseKey(JSON.stringify({ type: 'service_account', client_email: 'scan@p.iam.gserviceaccount.com', private_key: pem, project_id: 'p' }));
let verified = false;
const sent: { url: string; body: Record<string, unknown> | null }[] = [];
const fakeFetch = (async (url: string, init?: RequestInit) => {
  if (url.includes('oauth2')) {
    const jwt = new URLSearchParams(String(init?.body)).get('assertion')!;
    const [h, c, s] = jwt.split('.');
    const unb = (x: string) => Uint8Array.from(atob(x.replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0));
    verified = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', pair.publicKey, unb(s), new TextEncoder().encode(`${h}.${c}`));
    const claims = JSON.parse(new TextDecoder().decode(unb(c)));
    verified &&= claims.scope === 'https://www.googleapis.com/auth/bigquery' && claims.iss === 'scan@p.iam.gserviceaccount.com';
    return new Response(JSON.stringify({ access_token: 'tok', expires_in: 3600 }));
  }
  sent.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
  if (url.includes('/jobs/')) return new Response(JSON.stringify({ statistics: { query: { totalBytesBilled: '20971520', totalBytesProcessed: '20000000' } } }));
  const b = JSON.parse(String(init?.body));
  if (b.dryRun) return new Response(JSON.stringify({ totalBytesProcessed: '20000000' }));
  return new Response(JSON.stringify({ jobComplete: true, jobReference: { jobId: 'j1' }, schema: { fields: [{ name: 'k', type: 'STRING' }, { name: 'n', type: 'INTEGER' }] }, rows: [{ f: [{ v: 'p0' }, { v: '7' }] }], totalBytesProcessed: '20000000' }));
}) as typeof fetch;
const client = bigQueryRest({ project: 'p', token: serviceAccountToken(key as Exclude<typeof key, string>, fakeFetch), fetch: fakeFetch });
const dry = await client.query('SELECT 1', [{ name: 'places', type: 'STRUCT_ARRAY', fields: { k: 'STRING', lat: 'FLOAT64' }, value: [{ k: 'p0', lat: 18.9 }] }], { dryRun: true });
const run = await client.query('SELECT 1', [], { maxBytesBilled: 1e9 });
ok('the service account token is a JWT signed with the key, for the BigQuery scope', verified);
ok('a dry run asks for an estimate only', dry.dryRun && dry.bytesProcessed === 2e7 && sent[0].body!.dryRun === true);
ok('struct array parameters are sent typed', JSON.stringify(sent[0].body!.queryParameters).includes('"structTypes"') && JSON.stringify(sent[0].body!.queryParameters).includes('18.9'));
ok('a real query carries maximumBytesBilled, and its billed bytes come from the job', sent[1].body!.maximumBytesBilled === '1000000000' && run.bytesBilled === 20971520 && run.rows[0].n === 7 && run.rows[0].k === 'p0');

// ---- read back: spikes, stories, tone
const att = new Map<string, AttentionDay>();
for (let i = 0; i < 20; i++) {
  const d = new Date(Date.UTC(2026, 10, 20 + i)).toISOString().slice(0, 10);
  att.set(d, { day: d, total: 100000, places: { INNSA: 100, PNQ: 50 }, parties: { BDX: { n: 2, toneSum: -2 } } });
}
att.set('2026-12-10', { day: '2026-12-10', total: 100000, places: { INNSA: 600, PNQ: 55 }, parties: { BDX: { n: 4, toneSum: -20 } } });
att.set('2026-12-11', { day: '2026-12-11', total: 400000, places: { INNSA: 400, PNQ: 200 }, parties: {} });
const spikes = attentionSpikes(att);
ok('a place with far more than its usual share of coverage is a spike, with its range and baseline', spikes.length === 1 && spikes[0].placeId === 'INNSA' && spikes[0].day === '2026-12-10' && spikes[0].lo < spikes[0].share && spikes[0].baseline === 0.001);
ok('more articles on a busy news day everywhere is not a spike', !spikes.some((s) => s.day === '2026-12-11'));
const short = new Map([...att].slice(0, 3));
short.set('2026-12-10', att.get('2026-12-10')!);
ok('without a week of history nothing is called a spike', attentionSpikes(short).length === 0);
const tone = partyTone(att, Date.UTC(2026, 11, 12));
ok('news tone per carrier is averaged over its articles, by day', tone[0].partyId === 'BDX' && tone[0].n === 44 && Math.abs(tone[0].tone - -60 / 44) < 1e-9 && tone[0].days.length === 21);
const sig = (key: string, at: number, title: string, places: string[], kind: 'event' | 'article' = 'article', code?: string): NewsSignal => ({ key, kind, at, url: `https://n.example/${key}`, domain: 'n.example', title, places, parties: [], tone: -3, code });
const stories = groupStories([
  sig('a', now, 'truckers strike blocks jnpt road', ['INNSA']),
  sig('b', now + 3 * H, 'jnpt truckers strike enters second day', ['INNSA']),
  sig('c', now + 4 * H, 'truckers strike blocks jnpt road', ['CNSHA']),
  sig('d', now + 5 * H, 'film festival opens in mumbai', ['INNSA']),
  sig('e', now + 6 * H, '', ['PNQ'], 'event', '143'),
  sig('f', now + 7 * H, '', ['PNQ'], 'event', '1432'),
]);
ok('articles on one story at one place group together; the same words elsewhere do not', stories.length === 4 && stories[0].signals.length === 2 && stories.some((s) => s.signals.map((x) => x.key).join() === 'a,b'));
ok('events of the same kind at a place on the same day with no headline group together, by rules', stories.some((s) => s.signals.map((x) => x.key).join() === 'e,f' && s.by === 'rules'));

const byPlace = newsByPlace({ scans: [], signals: [sig('x1', now - H, 'port strike at jnpt', ['INNSA']), sig('x2', now - 2 * H, 'jnpt port strike day two', ['INNSA']), sig('x3', now - 3 * H, 'fog at pune', ['PNQ']), sig('old', now - 10 * D, 'old news', ['CNSHA'])], attention: new Map(), triage: new Map() }, now);
ok('the globe lists places with news in the last 7 days, most first, with their stories', byPlace.map((p) => p.placeId).join() === 'INNSA,PNQ' && byPlace[0].n === 2 && byPlace[0].stories.length === 1);

done();
