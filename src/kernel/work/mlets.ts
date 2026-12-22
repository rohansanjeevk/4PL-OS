// Volume forecasts for the ML bench (#938): AutoETS (exponential smoothing that picks its own form, from the open-source
// augurs library) beside the average of the last 8 weeks and, with enough history, the same week last year. Each is
// also made again from past dates, seeing only the weeks before that date, so the misses and the ranges are tested.
// A range is as wide as past misses say: the width that held 80% of the misses known by that date (split conformal).
//
// Runs in a background worker. The library and its 240 KB engine load only when a forecast is asked for.
export type VolumeMethod = 'average' | 'lastYear' | 'ets';
export interface WeekAhead {
  mid: number;
  lo: number; // 10%
  hi: number; // 90%
}
export interface VolumeFit {
  /** simplest first; a way that could not be made at every past date is left out */
  methods: { method: VolumeMethod; ahead: WeekAhead[]; past: (WeekAhead & { actual: number })[][] }[];
}
/** The week after the last complete one is under way, so the first week asked for is 2 ahead. */
export const GAP = 1;
export const H = 4;
export const MIN_FIT = 8;
export const MAX_TESTS = 12;
const YEAR = 52;
export const AVG = 8;
/** how often a range should hold */
const LEVEL = 0.8;
/** past dates before the first test date whose misses also set the ranges */
const EARLIER = 26;
/** fewer known misses than this and the way's own range stands */
const MIN_MISSES = 8;
/** 8 weeks to learn from, then 8 past forecasts of 4 weeks after a gap of one */
export const MIN_WEEKS = MIN_FIT + 7 + GAP + H;
/** from here every past date has a year and 5 weeks behind it, so the same week last year can be compared */
export const YEAR_WEEKS = YEAR + 5 + MAX_TESTS - 1 + GAP + H;

export type Ets = new (season: number, spec: string) => { fit(y: number[]): void; predict(h: number, level: number): { point: number[]; intervals?: { lower: number[]; upper: number[] } }; free(): void };
let loader: Promise<Ets> | null = null;
export function loadEts(): Promise<Ets> {
  loader ??= (async () => {
    const mod = await import('@bsull/augurs/ets');
    const inBrowser = typeof window !== 'undefined' || typeof (globalThis as { importScripts?: unknown }).importScripts === 'function';
    if (inBrowser) await mod.default();
    else {
      // in Node (tests, scripts) the engine is read from node_modules under the working folder
      const p = (globalThis as unknown as { process: { cwd(): string; getBuiltinModule(n: string): { readFileSync(f: string): Uint8Array<ArrayBuffer> } } }).process;
      mod.initSync({ module: p.getBuiltinModule('fs').readFileSync(`${p.cwd()}/node_modules/@bsull/augurs/ets_bg.wasm`) });
    }
    return mod.AutoETS as unknown as Ets;
  })();
  loader.catch(() => (loader = null));
  return loader;
}

const q = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  const i = (s.length - 1) * p;
  const lo = Math.floor(i);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo);
};
const weeks = (f: (h: number) => WeekAhead): WeekAhead[] =>
  Array.from({ length: H }, (_, i) => {
    const w = f(GAP + 1 + i);
    return { mid: Math.max(0, w.mid), lo: Math.max(0, w.lo), hi: Math.max(0, w.hi) };
  });

/** Each way of forecasting the weeks after y, from y alone. */
const WAYS: Record<VolumeMethod, (y: number[], E: Ets) => WeekAhead[] | null> = {
  average: (y) => {
    const r = y.slice(-AVG);
    const w = { mid: r.reduce((a, b) => a + b, 0) / r.length, lo: q(r, 0.1), hi: q(r, 0.9) };
    return weeks(() => w);
  },
  lastYear: (y) => {
    if (y.length < YEAR + 5) return null;
    const moved = y.slice(YEAR).map((v, i) => v - y[i]); // how far weeks have been from the year before
    return weeks((h) => {
      const v = y[y.length - 1 + h - YEAR];
      return { mid: v, lo: v + Math.min(0, q(moved, 0.1)), hi: v + Math.max(0, q(moved, 0.9)) };
    });
  },
  // no season: a yearly one needs years of weeks. Additive errors, because a week can have no shipments
  ets: (y, E) => {
    const m = new E(1, 'AZN');
    try {
      m.fit(y);
      const f = m.predict(GAP + H, 0.8);
      const r = f.intervals;
      if (!r || ![...f.point, ...r.lower, ...r.upper].every(Number.isFinite)) return null;
      return weeks((h) => ({ mid: f.point[h - 1], lo: r.lower[h - 1], hi: r.upper[h - 1] }));
    } catch {
      return null; // no form fits this series
    } finally {
      m.free();
    }
  },
};

/** The half-width that held LEVEL of these past misses, with the small-sample correction of split conformal prediction. */
const halfOf = (misses: number[]) => [...misses].sort((a, b) => a - b)[Math.min(misses.length, Math.ceil((misses.length + 1) * LEVEL)) - 1];
/** The whole numbers of shipments inside a range: a week is a count, so 3.2 to 7.8 means 4 to 7. Never without the forecast as it is read. */
const whole = (w: WeekAhead): WeekAhead => ({ mid: w.mid, lo: Math.min(Math.round(w.mid), Math.ceil(w.lo - 1e-9)), hi: Math.max(Math.round(w.mid), Math.floor(w.hi + 1e-9)) });

export async function fitVolume(y: number[]): Promise<VolumeFit> {
  if (y.length < MIN_WEEKS) throw new Error(`a forecast needs at least ${MIN_WEEKS} complete weeks`);
  const E = await loadEts();
  const last = y.length - GAP - H; // the newest date whose 4 weeks are all known
  const first = Math.max(MIN_FIT, last - MAX_TESTS + 1);
  const methods: VolumeFit['methods'] = [];
  for (const method of Object.keys(WAYS) as VolumeMethod[]) {
    const ahead = WAYS[method](y, E);
    if (!ahead) continue;
    // every past forecast, those before the first test date included: their misses set the ranges
    const made = new Map<number, WeekAhead[]>();
    for (let t = Math.max(MIN_FIT, first - EARLIER); t <= last; t++) {
      const f = WAYS[method](y.slice(0, t), E);
      if (f) made.set(t, f);
    }
    /** the ranges of a forecast made at t, from the misses that were known by then */
    const ranged = (f: WeekAhead[], t: number): WeekAhead[] => {
      const misses = [...made].filter(([s]) => s + GAP + H <= t).flatMap(([s, g]) => g.map((w, i) => Math.abs(y[s + GAP + i] - w.mid)));
      if (misses.length < MIN_MISSES) return f.map(whole);
      const half = halfOf(misses);
      return f.map((w) => whole({ mid: w.mid, lo: Math.max(0, w.mid - half), hi: w.mid + half }));
    };
    const past: VolumeFit['methods'][number]['past'] = [];
    for (let t = first; t <= last; t++) {
      const f = made.get(t);
      if (!f) break;
      past.push(ranged(f, t).map((w, i) => ({ ...w, actual: y[t + GAP + i] })));
    }
    if (past.length === last - first + 1) methods.push({ method, ahead: ranged(ahead, y.length), past });
  }
  return { methods };
}
