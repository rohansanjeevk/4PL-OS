// ML bench, volume forecast (#938): shipments a week for the next 4 full weeks on a lane, for a client or into a site.
//
//   lane           legs leaving in a week, exactly as kernel/allocation.ts counts them (weeklyVolumes)
//   site           the same legs, on every lane that ends at the site, in the week they leave (as the labour plan does)
//   client         shipments, by the week their first leg leaves
//   weeks used     complete ones only. This week is unfinished, and the week of the first shipment is usually cut short,
//                  so both are left out
//   asked for      the 4 weeks after this one. They sit 2 to 5 weeks after the last complete week, so the check against
//                  the past leaves the same gap
//   used           the average of the last 8 weeks, unless change() calls another way closer on past weeks; then the
//                  closest of those. Going by the smallest miss alone would switch from one day to the next
import type { ShipmentState } from './types';
import { weeklyVolumes, weekStart, WEEK } from './allocation';
import { change, VOLUME_MISS, volumeRows, type Cell, type Change } from './metrics';
import { MIN_WEEKS, type VolumeFit, type VolumeMethod, type WeekAhead } from './work/mlets';

export type VolumeKind = 'lane' | 'client' | 'site';
export interface VolumeSeries {
  key: string;
  /** Monday of the first week in y; the rest follow week by week */
  from: number;
  y: number[];
  total: number;
  /** this week, not finished */
  thisWeek: number;
  /** already booked for each of the 4 weeks after this one: measured, shown beside the forecast and never added to it */
  booked: number[];
  /** why there is not enough to forecast, or null */
  short: string | null;
}
export const AHEAD_W = 4;

export function volumeSeries(ships: Iterable<ShipmentState>, kind: VolumeKind, now: number): VolumeSeries[] {
  const by = new Map<string, Map<number, number>>();
  const add = (k: string, w: number, n: number) => {
    const m = by.get(k) ?? new Map<number, number>();
    m.set(w, (m.get(w) ?? 0) + n);
    by.set(k, m);
  };
  if (kind === 'client') {
    for (const s of ships) {
      const first = s.legs.find((l) => l.mode !== 'warehouse')?.milestones[0];
      if (first) add(s.plan.clientId, weekStart(first.act ?? first.est ?? first.plannedAt), 1);
    }
  } else
    for (const [lane, weeks] of weeklyVolumes(ships))
      for (const [w, parties] of weeks) add(kind === 'lane' ? lane : lane.split('|')[2], w, [...parties.values()].reduce((a, b) => a + b, 0));
  const thisWeek = weekStart(now);
  return [...by]
    .map(([key, m]) => {
      const from = Math.min(...m.keys()) + WEEK;
      const y: number[] = [];
      for (let w = from; w < thisWeek; w += WEEK) y.push(m.get(w) ?? 0);
      return {
        key,
        from,
        y,
        total: y.reduce((a, b) => a + b, 0),
        thisWeek,
        booked: Array.from({ length: AHEAD_W }, (_, i) => m.get(thisWeek + (i + 1) * WEEK) ?? 0),
        short: y.length < MIN_WEEKS ? `${y.length} complete week${y.length === 1 ? '' : 's'} of history; a forecast needs at least ${MIN_WEEKS}.` : null,
      };
    })
    .sort((a, b) => b.total - a.total || (a.key < b.key ? -1 : 1));
}

export const METHOD_TEXT: Record<VolumeMethod, { label: string; plain: string }> = {
  average: { label: 'Average of the last 8 weeks', plain: 'the average of the last 8 weeks' },
  lastYear: { label: 'Same week last year', plain: 'the same week last year' },
  ets: { label: 'Trained model', plain: 'the trained model' },
};
export interface VolumeScore {
  method: VolumeMethod;
  /** average miss, shipments a week, over the past forecasts */
  miss: Cell;
  /** past weeks that fell inside its range */
  inside: number;
  tests: number;
  ahead: WeekAhead[];
}
export interface VolumeCheck {
  /** smallest miss first */
  scores: VolumeScore[];
  used: VolumeScore;
  /** past dates a forecast was made from */
  made: number;
  /** the trained model against the average of the last 8 weeks */
  change: Change;
}
export function judgeVolume(fit: VolumeFit): VolumeCheck {
  const misses = (m: VolumeFit['methods'][number]) => volumeRows(m.past.map((p) => p.reduce((a, x) => a + Math.abs(x.actual - x.mid), 0) / p.length));
  const scores = fit.methods
    .map((m) => {
      const all = m.past.flat();
      return { method: m.method, miss: VOLUME_MISS.calc(misses(m)), inside: all.filter((x) => x.actual >= x.lo && x.actual <= x.hi).length, tests: all.length, ahead: m.ahead };
    })
    .sort((a, b) => a.miss.value! - b.miss.value!); // stable, and methods arrive simplest first
  const of = (id: VolumeMethod) => fit.methods.find((m) => m.method === id);
  const ets = of('ets');
  const plain = misses(of('average')!);
  const used = scores.find((s) => s.method !== 'average' && change(VOLUME_MISS, misses(of(s.method)!), plain).verdict === 'better') ?? scores.find((s) => s.method === 'average')!;
  return { scores, used, made: fit.methods[0].past.length, change: ets ? change(VOLUME_MISS, misses(ets), plain) : { delta: null, verdict: 'few' } };
}

/** What the forecast rests on, in figures a person can check: the recent level, where it is heading and how much it swings. */
export function volumeFacts(y: number[]) {
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const last8 = y.slice(-8);
  const s = [...last8].sort((a, b) => a - b);
  return { level: mean(last8), last4: mean(y.slice(-4)), before4: mean(y.slice(-8, -4)), low: s[0], high: s[s.length - 1] };
}
