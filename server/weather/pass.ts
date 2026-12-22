// The worker's weather forecast pass (#425): one Open-Meteo fetch every 3 hours for all teams together, after the
// team passes. Each team's points, switches and earlier fetches are read while its settings are held (runTeam calls
// `onWeather`); this pass decides whether a fetch is due, makes it, and writes each team its warnings, withdrawals
// and a record of the fetch. Nothing here fails a run: a limit or an error stops the pass with a note.
import { evtId } from '../../src/kernel/ids';
import type { KernelEvent } from '../../src/kernel/types';
import type { WarningEntry } from '../../src/kernel/weather';
import { DEFAULT_POLICY, FEED_ID, feedOff, fetchDue, forecastWarnings, withdrawn, type FeedPoint, type FeedPolicy, type FeedSettings } from '../../src/kernel/openmeteo';
import { fetchForecasts } from './openmeteo';

const H = 36e5;

export interface WeatherOptions {
  /** fetch, for tests; the global fetch otherwise */
  get?: typeof fetch;
  policy?: FeedPolicy;
}
export interface TeamWeather {
  settings: FeedSettings;
  points: FeedPoint[];
  /** the team's warnings from this feed now on record */
  existing: WarningEntry[];
}
export interface PassStore {
  insertEvents(teamId: string, events: KernelEvent[]): Promise<void>;
}
export interface PassResult {
  note: string;
  fetched: boolean;
  /** events written, by team */
  events: Map<string, KernelEvent[]>;
}

const live = (e: Omit<KernelEvent, 'ws'>) => ({ ...e, ws: 'live' }) as KernelEvent;

export async function weatherPass(store: PassStore, o: WeatherOptions, teams: Map<string, TeamWeather>, ctx: { now: number; left: number }): Promise<PassResult> {
  const policy = o.policy ?? DEFAULT_POLICY;
  const events = new Map<string, KernelEvent[]>();
  const say = (note: string, fetched = false) => ({ note: `Weather forecasts: ${note}`, fetched, events });
  const on = [...teams].filter(([, t]) => !feedOff(t.settings));
  if (!on.length) return say(teams.size ? [...teams.values()].map((t) => feedOff(t.settings)).find(Boolean)! : 'no team');
  const due = fetchDue([...teams.values()].flatMap((t) => t.settings.runs), ctx.now, policy);
  if (!due.go) return say(due.note ?? 'not due');
  if (ctx.left < 15_000) return say('not enough time left in this run; the next run fetches');
  // the teams' points together, one per grid cell, within the allowance
  const points = new Map<string, FeedPoint>();
  for (const [, t] of on) for (const p of t.points) if (!points.has(p.key) && points.size < due.allowance) points.set(p.key, p);
  if (!points.size) return say('no sites, ports or road legs in flight to fetch for');

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), Math.max(5_000, Math.min(30_000, ctx.left - 10_000)));
  let res;
  try {
    res = await fetchForecasts([...points.values()], o.get ?? fetch, ctl.signal);
  } finally {
    clearTimeout(timer);
  }
  const slot = Math.floor(ctx.now / (policy.everyH * H));
  let written = 0,
    off = 0,
    failed = '';
  for (const [team, t] of on) {
    const base = (id: string) => ({ id, aggregateId: '_wx', shipmentId: '_wx', occurredAt: ctx.now, recordedAt: ctx.now, source: 'system', actor: `worker:${FEED_ID}` });
    const out: KernelEvent[] = [];
    // the fetch itself, in every team's log that took part: it paces the free plan's calls across runs
    if (res.asked) out.push(live({ ...base(evtId('openmeteo', 'run', slot)), type: 'WEATHER_FEED_RUN', at: ctx.now, locations: res.asked, ...(res.stopped ? { note: res.stopped.slice(0, 200) } : {}) } as KernelEvent));
    const had = new Map(t.existing.map((w) => [w.id, w]));
    const fresh = new Set<string>();
    const fetched = new Set<string>();
    for (const p of t.points) {
      const f = res.byKey.get(p.key);
      if (!f) continue; // not fetched this time: its warnings stand
      fetched.add(p.key);
      for (const w of forecastWarnings(p, f, t.settings.thresholds, ctx.now)) {
        if (fresh.has(w.id)) continue;
        fresh.add(w.id);
        const old = had.get(w.id);
        if (old && old.level === w.level && old.source === w.source && old.to === w.to) continue; // unchanged
        out.push(live({ ...base(evtId('openmeteo', w.id, w.level, slot)), type: 'WEATHER_WARNING_SET', warning: w, via: FEED_ID } as KernelEvent));
        written++;
      }
    }
    for (const w of withdrawn(t.existing, fetched, fresh, ctx.now)) {
      const { by: _by, at: _at, via: _via, ...warning } = w;
      out.push(live({ ...base(evtId('openmeteo', w.id, 'off', slot)), type: 'WEATHER_WARNING_SET', warning, removed: true, via: FEED_ID } as KernelEvent));
      off++;
    }
    if (!out.length) continue;
    try {
      await store.insertEvents(team, out);
      events.set(team, out);
    } catch (e) {
      failed = `; not written for one team: ${String((e as Error)?.message ?? e).slice(0, 120)}`;
    }
  }
  return say(`${res.asked} locations, ${written} warning${written === 1 ? '' : 's'} written, ${off} withdrawn${res.stopped ? `; ${res.stopped}` : ''}${failed}`.slice(0, 480), true);
}
