// The GDELT scan (#440): one pass per worker run for every team together, since BigQuery bills by the columns read,
// not the rows matched; a scan per team would multiply the cost by the number of teams.
//
//   1. Each team's watch list (kernel/worldnews.ts `watchFor`) is merged. Places go to BigQuery as rounded
//      coordinates with opaque keys (p0, p1, ...) and names as patterns (n0, ...): no team id, place name or
//      client reaches Google, and nothing typed by a person is spliced into the SQL (query parameters only).
//   2. `planScan` decides whether a scan is due (every 6 hours by default) and its window, and refuses once the
//      month's cap is reached.
//   3. Both queries are dry-run first. If the estimate is over the per-scan cap, or would take the month over its
//      cap, nothing runs. Each real query carries maximumBytesBilled, so BigQuery refuses rather than overspends.
//   4. Matches are mapped back to each team's places and carriers and returned as events for that team's log.
import { evtId } from '../../src/kernel/ids';
import type { KernelEvent } from '../../src/kernel/types';
import {
  DEFAULT_SCAN_POLICY,
  DISRUPTION_WORDS,
  DISRUPTIVE_CODES,
  NEWS_AGG,
  dayOf,
  domainOf,
  gdeltNumber,
  gdeltTime,
  mb,
  planScan,
  rankSignals,
  titleFromUrl,
  type AttentionDay,
  type NewsScan,
  type NewsSignal,
  type ScanPolicy,
  type Watch,
} from '../../src/kernel/worldnews';
import type { BigQuery, BqParam } from './bigquery';

export const EVENTS_TABLE = 'gdelt-bq.gdeltv2.events_partitioned';
export const GKG_TABLE = 'gdelt-bq.gdeltv2.gkg_partitioned';

// Both tables are partitioned by the day GDELT loaded a batch (UTC), which is the day of its batch time. Reading a
// partition costs the full size of each column named, whatever the WHERE clause, so only lean columns are read:
// events about 40 MB a day; GKG's Locations (v1, with coordinates), Organizations, V2Tone, DocumentIdentifier
// and DATE about 115 MB a day.
const PARTITIONS = `_PARTITIONTIME >= TIMESTAMP_TRUNC(@from_ts, DAY) AND _PARTITIONTIME < TIMESTAMP_ADD(TIMESTAMP_TRUNC(@to_ts, DAY), INTERVAL 1 DAY)`;
const NEAR = (lat: string, lon: string) =>
  `ABS(${lat} - p.lat) < p.km / 100 AND ST_DWITHIN(SAFE.ST_GEOGPOINT(${lon}, ${lat}), ST_GEOGPOINT(p.lon, p.lat), p.km * 1000)`;

/** Disruptive events (strikes, blockades, riots, attacks) geocoded to a town or landmark near a watched place. */
export const EVENTS_SQL = `
SELECT CAST(e.GLOBALEVENTID AS STRING) AS id, e.DATEADDED AS added, e.EventCode AS code, e.NumArticles AS articles,
  e.AvgTone AS tone, e.SOURCEURL AS url, STRING_AGG(DISTINCT p.k) AS keys
FROM \`${EVENTS_TABLE}\` AS e
JOIN UNNEST(@places) AS p ON ${NEAR('e.ActionGeo_Lat', 'e.ActionGeo_Long')}
WHERE e.${PARTITIONS}
  AND e.DATEADDED > @from_n AND e.DATEADDED <= @to_n
  AND e.EventCode IN UNNEST(@codes)
  AND e.ActionGeo_Type IN (3, 4)
GROUP BY id, added, code, articles, tone, url
ORDER BY articles DESC, added DESC
LIMIT @max_rows`;

/**
 * GKG articles, three kinds of row in one query (one 10 MB minimum, one scan):
 *   total    all articles per day (the denominator for attention)
 *   place    articles geocoded near each place per day, with their summed tone
 *   name     articles naming each watched party per day, with their summed tone
 *   article  the articles worth showing: those naming a party, and those near a place whose address has a
 *            disruption word (strike, port, flood...), most negative first
 * Only GDELT location types 3 and 4 (a town or landmark) count: a country or state is geocoded to its middle.
 */
export const GKG_SQL = `
WITH docs AS (
  SELECT GKGRECORDID AS id, DATE AS d, DocumentIdentifier AS url, Locations AS locs, LOWER(IFNULL(Organizations, '')) AS orgs,
    SAFE_CAST(SPLIT(V2Tone, ',')[SAFE_OFFSET(0)] AS FLOAT64) AS tone
  FROM \`${GKG_TABLE}\`
  WHERE ${PARTITIONS} AND DATE > @from_n AND DATE <= @to_n
),
loc AS (
  SELECT id, SPLIT(l, '#') AS f FROM docs, UNNEST(SPLIT(IFNULL(locs, ''), ';')) AS l WHERE l != ''
),
geo AS (
  SELECT DISTINCT loc.id, p.k FROM loc JOIN UNNEST(@places) AS p
    ON loc.f[SAFE_OFFSET(0)] IN ('3', '4')
   AND ${NEAR("SAFE_CAST(loc.f[SAFE_OFFSET(4)] AS FLOAT64)", "SAFE_CAST(loc.f[SAFE_OFFSET(5)] AS FLOAT64)")}
),
org AS (
  SELECT docs.id, n.k FROM docs JOIN UNNEST(@names) AS n ON REGEXP_CONTAINS(docs.orgs, n.pattern)
),
hits AS (
  SELECT id, k FROM geo UNION ALL SELECT id, k FROM org
)
SELECT 'total' AS kind, DIV(d, 1000000) AS day, '' AS k, COUNT(*) AS n, 0.0 AS tone_sum, '' AS id, 0 AS d, '' AS url, '' AS keys
  FROM docs GROUP BY day
UNION ALL
SELECT IF(STARTS_WITH(hits.k, 'p'), 'place', 'name'), DIV(docs.d, 1000000), hits.k, COUNT(*), SUM(IFNULL(docs.tone, 0)), '', 0, '', ''
  FROM hits JOIN docs USING (id) GROUP BY 1, 2, 3
UNION ALL
SELECT * FROM (
  SELECT 'article', DIV(docs.d, 1000000), '', 1, IFNULL(docs.tone, 0), docs.id, docs.d, docs.url, STRING_AGG(DISTINCT hits.k)
  FROM docs JOIN hits USING (id)
  GROUP BY docs.id, docs.d, docs.url, docs.tone
  HAVING LOGICAL_OR(STARTS_WITH(hits.k, 'n')) OR REGEXP_CONTAINS(LOWER(docs.url), @words)
  ORDER BY IFNULL(docs.tone, 0) ASC
  LIMIT @max_rows
)`;

export const WORDS_RE = `(^|[^a-z])(${DISRUPTION_WORDS.join('|')})([^a-z]|$)`;

interface Key {
  team: string;
  id: string;
}
/** Every team's watch list merged into one set of query parameters, and the way back from a key to each team. */
export function mergeWatches(watches: Map<string, Watch>) {
  const places: { k: string; lat: number; lon: number; km: number }[] = [];
  const names: { k: string; pattern: string }[] = [];
  const back = new Map<string, Key[]>();
  const byPlace = new Map<string, string>();
  const byName = new Map<string, string>();
  for (const [team, w] of [...watches.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    for (const p of w.places) {
      // to about 11 km, with the radius widened to make up for it: the query gets a town, not a site
      const lat = Math.round(p.lat * 10) / 10,
        lon = Math.round(p.lon * 10) / 10,
        km = p.km + 8;
      const sig = `${lat},${lon},${km}`;
      let k = byPlace.get(sig);
      if (!k) {
        k = `p${places.length}`;
        byPlace.set(sig, k);
        places.push({ k, lat, lon, km });
      }
      back.set(k, [...(back.get(k) ?? []), { team, id: p.id }]);
    }
    for (const n of w.names) {
      let k = byName.get(n.pattern);
      if (!k) {
        k = `n${names.length}`;
        byName.set(n.pattern, k);
        names.push({ k, pattern: n.pattern });
      }
      back.set(k, [...(back.get(k) ?? []), { team, id: n.id }]);
    }
  }
  return { places, names, back };
}

export interface GdeltOptions {
  bq: BigQuery | null;
  /** why there is no client, for the run's note */
  off?: string;
  policy?: Partial<ScanPolicy>;
  /** most signals written per team per scan */
  maxSignals?: number;
  /** most rows asked of each query */
  maxRows?: number;
  /** also watch each team's sandbox network (the simulator's sample places and carriers) and write the real matches
   *  into its sandbox (#532); default on, GDELT_SANDBOX=off turns it off */
  sandbox?: boolean;
}

export interface ScanOutcome {
  status: 'off' | 'skipped' | 'refused' | 'ok' | 'error';
  note: string;
  bytesEstimated: number;
  bytesBilled: number;
  scan?: NewsScan;
  /** events to write, per team */
  events: Map<string, KernelEvent[]>;
}

const stamp = (e: Omit<KernelEvent, 'ws'>) => ({ ...e, ws: 'live' }) as KernelEvent;
/** A watch key `<team>#sandbox` is that team's sandbox network (#532): its matches are real news, written into the
 *  sandbox (no `ws`), while the scan's own record always goes to the team's live log, where the cadence and the
 *  monthly cap are read from. */
export const SANDBOX = '#sandbox';
const target = (key: string) => (key.endsWith(SANDBOX) ? { team: key.slice(0, -SANDBOX.length), sandbox: true } : { team: key, sandbox: false });
const put = (sandbox: boolean, e: Omit<KernelEvent, 'ws'>) => (sandbox ? (e as KernelEvent) : stamp(e));
function addTo(m: Map<string, KernelEvent[]>, team: string, evs: KernelEvent[]) {
  m.set(team, [...(m.get(team) ?? []), ...evs]);
}
const base = (id: string, at: number) => ({ id, aggregateId: NEWS_AGG, shipmentId: NEWS_AGG, occurredAt: at, recordedAt: at, source: 'system' as const, actor: 'system' });
const dayStr = (n: number) => `${String(n).slice(0, 4)}-${String(n).slice(4, 6)}-${String(n).slice(6, 8)}`;

/** One scan for every team. Never throws: a failure comes back as status 'error' with its note. */
export async function scanGdelt(watches: Map<string, Watch>, known: NewsScan[], now: number, o: GdeltOptions, signal?: AbortSignal): Promise<ScanOutcome> {
  const out: ScanOutcome = { status: 'skipped', note: '', bytesEstimated: 0, bytesBilled: 0, events: new Map() };
  if (!o.bq) return { ...out, status: 'off', note: o.off ?? 'GDELT scan off: no key set (GDELT_GCP_KEY)' };
  const policy = { ...DEFAULT_SCAN_POLICY, ...o.policy };
  const m = mergeWatches(watches);
  if (!m.places.length && !m.names.length) return { ...out, note: 'GDELT: no places or carriers to watch yet' };
  const plan = planScan(known, now, policy);
  if (!plan.due) return { ...out, note: `GDELT: ${plan.reason}` };

  const maxRows = o.maxRows ?? 2000;
  const window: BqParam[] = [
    { name: 'from_ts', type: 'TIMESTAMP', value: new Date(plan.from).toISOString() },
    { name: 'to_ts', type: 'TIMESTAMP', value: new Date(plan.to).toISOString() },
    { name: 'from_n', type: 'INT64', value: gdeltNumber(plan.from) },
    { name: 'to_n', type: 'INT64', value: gdeltNumber(plan.to) },
    { name: 'max_rows', type: 'INT64', value: maxRows },
  ];
  const placesP: BqParam = { name: 'places', type: 'STRUCT_ARRAY', fields: { k: 'STRING', lat: 'FLOAT64', lon: 'FLOAT64', km: 'FLOAT64' }, value: m.places };
  const namesP: BqParam = { name: 'names', type: 'STRUCT_ARRAY', fields: { k: 'STRING', pattern: 'STRING' }, value: m.names };
  const evParams = [...window, placesP, { name: 'codes', type: 'STRING_ARRAY', value: Object.keys(DISRUPTIVE_CODES) } as BqParam];
  const gkgParams = [...window, placesP, namesP, { name: 'words', type: 'STRING', value: WORDS_RE } as BqParam];
  const runEvents = m.places.length > 0;

  // once a real query is sent, bytes may be billed even if what follows fails: such an attempt is recorded too
  let sent = false;
  let billedSoFar = 0;
  let est = 0;
  try {
    // 1. estimates
    const [estE, estG] = await Promise.all([runEvents ? o.bq.query(EVENTS_SQL, evParams, { dryRun: true, signal }) : null, o.bq.query(GKG_SQL, gkgParams, { dryRun: true, signal })]);
    // BigQuery bills at least 10 MB for each table a query reads
    est = Math.max(estE?.bytesProcessed ?? 0, runEvents ? 10e6 : 0) + Math.max(estG.bytesProcessed, 10e6);
    out.bytesEstimated = est;
    if (est > policy.maxBytesPerScan) return { ...out, status: 'refused', note: `GDELT: estimate ${mb(est)} is over the per-scan cap of ${mb(policy.maxBytesPerScan)}; nothing run` };
    if (plan.monthBilled + est > policy.maxBytesPerMonth) return { ...out, status: 'refused', note: `GDELT: estimate ${mb(est)} would take the month over its cap (${mb(plan.monthBilled)} of ${mb(policy.maxBytesPerMonth)} used); nothing run` };

    // 2. the real queries, each capped by BigQuery itself
    sent = true;
    const ev = runEvents ? await o.bq.query(EVENTS_SQL, evParams, { maxBytesBilled: policy.maxBytesPerScan, signal }) : null;
    billedSoFar = ev?.bytesBilled ?? 0;
    const gk = await o.bq.query(GKG_SQL, gkgParams, { maxBytesBilled: Math.max(10e6, policy.maxBytesPerScan - (ev?.bytesBilled ?? 0)), signal });
    out.bytesBilled = (ev?.bytesBilled ?? 0) + gk.bytesBilled;
    const scan: NewsScan = { from: plan.from, to: plan.to, bytesEstimated: est, bytesProcessed: (ev?.bytesProcessed ?? 0) + gk.bytesProcessed, bytesBilled: out.bytesBilled, rows: (ev?.rows.length ?? 0) + gk.rows.length };
    out.scan = scan;

    // 3. back to each team
    const signals = new Map<string, NewsSignal[]>();
    const days = new Map<string, Map<string, AttentionDay>>();
    const teamsOf = (keys: string) => {
      const by = new Map<string, { places: string[]; parties: string[] }>();
      for (const k of keys.split(',').filter(Boolean))
        for (const t of m.back.get(k) ?? []) {
          const x = by.get(t.team) ?? { places: [], parties: [] };
          (k.startsWith('p') ? x.places : x.parties).push(t.id);
          by.set(t.team, x);
        }
      return by;
    };
    const push = (team: string, s: NewsSignal) => signals.set(team, [...(signals.get(team) ?? []), s]);
    const dayFor = (team: string, day: string) => {
      const t = days.get(team) ?? new Map<string, AttentionDay>();
      days.set(team, t);
      const d = t.get(day) ?? { day, total: 0, places: {}, parties: {} };
      t.set(day, d);
      return d;
    };
    for (const r of ev?.rows ?? []) {
      const url = String(r.url ?? '');
      const code = String(r.code ?? '');
      for (const [team, x] of teamsOf(String(r.keys ?? '')))
        push(team, { key: String(r.id), kind: 'event', at: gdeltTime(Number(r.added)), url, domain: domainOf(url), title: titleFromUrl(url), places: [...new Set(x.places)].sort(), parties: [], tone: Number(r.tone) || 0, code, what: DISRUPTIVE_CODES[code] ?? DISRUPTIVE_CODES[code.slice(0, 3)], articles: Number(r.articles) || 1 });
    }
    const totals = new Map<string, number>();
    for (const r of gk.rows) if (r.kind === 'total') totals.set(dayStr(Number(r.day)), Number(r.n));
    for (const r of gk.rows) {
      if (r.kind === 'place' || r.kind === 'name') {
        const day = dayStr(Number(r.day));
        for (const t of m.back.get(String(r.k)) ?? []) {
          const d = dayFor(t.team, day);
          if (r.kind === 'place') d.places[t.id] = Math.max(d.places[t.id] ?? 0, Number(r.n));
          else d.parties[t.id] = { n: Number(r.n), toneSum: Number(r.tone_sum) };
        }
      } else if (r.kind === 'article') {
        const url = String(r.url ?? '');
        for (const [team, x] of teamsOf(String(r.keys ?? '')))
          push(team, { key: String(r.id), kind: 'article', at: gdeltTime(Number(r.d)), url, domain: domainOf(url), title: titleFromUrl(url), places: [...new Set(x.places)].sort(), parties: [...new Set(x.parties)].sort(), tone: Number(r.tone_sum) || 0 });
      }
    }
    const max = o.maxSignals ?? 40;
    const scanned = new Set<string>();
    for (const [key, w] of watches) {
      if (!w.places.length && !w.names.length) continue; // a watch with nothing in it gets nothing written
      const { team, sandbox } = target(key);
      scanned.add(team);
      const t = days.get(key) ?? new Map<string, AttentionDay>();
      // every day in the window carries the day's total, so a quiet day is a zero, not a gap
      for (const [day, n] of totals) {
        const d = t.get(day) ?? { day, total: 0, places: {}, parties: {} };
        d.total = n;
        t.set(day, d);
      }
      const evs: KernelEvent[] = [];
      if (t.size) evs.push(put(sandbox, { ...base(evtId('gdelt', 'attention', scan.to), now), type: 'NEWS_ATTENTION', scanTo: scan.to, days: [...t.values()].sort((a, b) => (a.day < b.day ? -1 : 1)) } as Omit<KernelEvent, 'ws'>));
      for (const s of rankSignals(signals.get(key) ?? [], max)) evs.push(put(sandbox, { ...base(evtId('gdelt', s.kind, s.key), Number.isFinite(s.at) ? Math.min(s.at, now) : now), recordedAt: now, type: 'NEWS_SIGNAL', signal: s } as Omit<KernelEvent, 'ws'>));
      addTo(out.events, team, evs);
    }
    for (const team of scanned) addTo(out.events, team, [stamp({ ...base(evtId('gdelt', 'scan', scan.to), now), type: 'NEWS_SCAN', scan } as Omit<KernelEvent, 'ws'>)]);
    const found = [...signals.values()].reduce((a, s) => a + s.length, 0);
    return { ...out, status: 'ok', note: `GDELT: scanned ${dayOf(plan.from)} to ${new Date(plan.to).toISOString().slice(0, 16)}Z, ${mb(out.bytesBilled)} billed (estimate ${mb(est)}), ${mb(plan.monthBilled + out.bytesBilled)} this month; ${found} matches` };
  } catch (e) {
    const note = `GDELT: ${String((e as Error)?.message ?? e).slice(0, 240)}`;
    if (!sent) return { ...out, status: 'error', note, events: new Map() };
    // the attempt counts: what was billed if known, otherwise the estimate (a job cut off may still run and bill)
    const bytes = Math.max(billedSoFar, est);
    const scan: NewsScan = { from: plan.from, to: plan.to, bytesEstimated: est, bytesProcessed: 0, bytesBilled: bytes, rows: 0, failed: true };
    const events = new Map<string, KernelEvent[]>();
    const teams = new Set([...watches].filter(([, w]) => w.places.length || w.names.length).map(([k]) => target(k).team));
    for (const team of teams) events.set(team, [stamp({ ...base(evtId('gdelt', 'scan', scan.to), now), type: 'NEWS_SCAN', scan } as Omit<KernelEvent, 'ws'>)]);
    return { ...out, status: 'error', note: `${note} (counted as ${mb(bytes)} against the month; next try in ${policy.retryH} h)`, bytesBilled: billedSoFar, scan, events };
  }
}

