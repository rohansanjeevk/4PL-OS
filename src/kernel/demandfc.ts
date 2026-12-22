// Statistical demand forecasts (#712, IBP part 1): the methods, chosen per series by holdout error, each with
// a range. Pure functions on plain numbers, so the same call gives the same answer in a background worker
// (work/tasks.ts `demandForecast`) or on the main thread, and the tests run them on worked examples.
//
//   series      one SKU for one customer at one site, as quantities per week (Monday to Sunday, UTC) or per
//               calendar month, oldest first, zeros where nothing sold (kernel/demand.ts builds them)
//   methods     a small set, each one a person can check by hand:
//                 recent average        the mean of the last 13 weeks or 3 months, flat ahead. The baseline
//                 seasonal naive        each period ahead repeats the same period a season before (52 weeks
//                                       or 12 months). Needs a full season
//                 exponential smoothing level, trend (damped or not) and, given a season plus a quarter of
//                                       one, an additive season (Holt-Winters); without that much history,
//                                       level and trend only (Holt). Smoothing weights are the ones with the
//                                       smallest one-step squared error over a fixed grid
//                 Croston               for intermittent demand (a quarter of periods or more with none):
//                                       the size of a demand and the gap between demands smoothed apart, with
//                                       the Syntetos-Boylan correction (1 − α/2). A flat rate per period
//   choice      the last 13 weeks or 6 months are held out; every method that can be fitted on the rest
//               forecasts them, and the one with the smallest mean absolute error is used, refitted on the
//               whole series. Ties go to the simpler method (the order above). A series shorter than the
//               holdout plus 8 periods is too short to compare: the recent average is used and it says so
//   range       from the chosen method's own past errors: its forecast from every earlier point in the series
//               at each horizon, against what came; the 10th to 90th percentile of those errors added to the
//               forecast (an 80% range), or the one-period errors widened by √h where a horizon has under 5.
//               Never below zero. The weights are fitted on the whole series, so the range is a little
//               narrower than an honest out-of-sample one: the holdout error is shown beside it
//   none        under 8 periods: no forecast, said on screen
export type Grain = 'week' | 'month';
export type Method = 'average' | 'seasonal-naive' | 'ets' | 'croston';
export const METHOD_ORDER: Method[] = ['average', 'seasonal-naive', 'croston', 'ets'];
export const METHOD_LABEL: Record<Method, string> = {
  average: 'Recent average',
  'seasonal-naive': 'Seasonal naive',
  ets: 'Exponential smoothing',
  croston: 'Croston (intermittent)',
};
export const SEASON: Record<Grain, number> = { week: 52, month: 12 };
export const HORIZON: Record<Grain, number> = { week: 13, month: 12 };
export const HOLDOUT: Record<Grain, number> = { week: 13, month: 6 };
export const AVG_SPAN: Record<Grain, number> = { week: 13, month: 3 };
export const MIN_PERIODS = 8;
/** share of periods with no demand from which Croston is offered */
export const INTERMITTENT = 0.25;

export interface EtsParams {
  alpha: number;
  beta: number;
  gamma: number;
  phi: number;
  seasonal: boolean;
}
export interface CrostonParams {
  alpha: number;
}
export type Params = { method: 'average'; span: number } | { method: 'seasonal-naive'; m: number } | ({ method: 'ets'; m: number } & EtsParams) | ({ method: 'croston' } & CrostonParams);

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const q = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  const i = (s.length - 1) * p;
  const lo = Math.floor(i);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo);
};

// ---------- the methods: each forecasts H periods from the first t values of y ----------
export function recentAverage(y: number[], span: number, H: number): number[] {
  const v = mean(y.slice(Math.max(0, y.length - span)));
  return Array.from({ length: H }, () => v);
}
export function seasonalNaive(y: number[], m: number, H: number): number[] | null {
  const n = y.length;
  if (n < m) return null;
  return Array.from({ length: H }, (_, i) => y[n - m + (i % m)]);
}
/** Croston with the Syntetos-Boylan correction. Null with under 2 demands. */
export function croston(y: number[], alpha: number, H: number): number[] | null {
  const r = crostonRun(y, alpha);
  if (!r) return null;
  return Array.from({ length: H }, () => r.rate);
}
function crostonRun(y: number[], alpha: number): { rate: number; sse: number } | null {
  const nz = y.filter((v) => v > 0).length;
  if (nz < 2) return null;
  let z = 0,
    p = 0,
    gap = 0,
    started = false,
    sse = 0;
  for (let t = 0; t < y.length; t++) {
    gap++;
    if (started) {
      const f = (1 - alpha / 2) * (z / p);
      sse += (y[t] - f) ** 2;
    }
    if (y[t] > 0) {
      if (!started) {
        z = y[t];
        p = gap;
        started = true;
      } else {
        z += alpha * (y[t] - z);
        p += alpha * (gap - p);
      }
      gap = 0;
    }
  }
  return { rate: (1 - alpha / 2) * (z / p), sse };
}

/** Exponential smoothing: additive level, trend damped by phi and, when `seasonal`, an additive season of m. */
export function ets(y: number[], p: EtsParams, m: number, H: number): number[] | null {
  const r = etsRun(y, p, m);
  if (!r) return null;
  const out: number[] = [];
  let damp = 0;
  for (let h = 1; h <= H; h++) {
    damp += p.phi ** h;
    out.push(r.level + damp * r.trend + (p.seasonal ? r.season[(y.length + h - 1) % m] : 0));
  }
  return out;
}
/** Can the seasonal form be fitted on n values? A season plus a quarter of one (at least 4). */
export const canSeason = (n: number, m: number) => n >= m + Math.max(4, Math.ceil(m / 4));
function etsRun(y: number[], p: EtsParams, m: number): { level: number; trend: number; season: number[]; sse: number } | null {
  const n = y.length;
  if (p.seasonal ? !canSeason(n, m) : n < 3) return null;
  let level: number, trend: number, start: number;
  const season = new Array<number>(Math.max(1, m)).fill(0);
  if (p.seasonal) {
    // the first season's mean is the level at its middle; the season is what is left once level and trend are taken out
    const mid0 = mean(y.slice(0, m));
    trend = n >= 2 * m ? (mean(y.slice(m, 2 * m)) - mid0) / m : 0;
    for (let i = 0; i < m; i++) season[i] = y[i] - (mid0 + trend * (i - (m - 1) / 2));
    start = m;
    level = mid0 + trend * ((m - 1) / 2);
  } else {
    level = y[0];
    trend = y[1] - y[0];
    start = 1;
  }
  let sse = 0;
  for (let t = start; t < n; t++) {
    const s = p.seasonal ? season[t % m] : 0;
    const f = level + p.phi * trend + s;
    const e = y[t] - f;
    sse += e * e;
    const prevLevel = level;
    level = p.alpha * (y[t] - s) + (1 - p.alpha) * (prevLevel + p.phi * trend);
    trend = p.beta * (level - prevLevel) + (1 - p.beta) * p.phi * trend;
    if (p.seasonal) season[t % m] = p.gamma * (y[t] - level) + (1 - p.gamma) * s;
  }
  return { level, trend, season, sse };
}
const ALPHAS = [0.05, 0.1, 0.2, 0.3, 0.5, 0.8];
const BETAS = [0, 0.02, 0.1, 0.2];
const GAMMAS = [0.05, 0.15, 0.3];
const PHIS = [0.9, 1];
/** The smoothing weights with the smallest one-step squared error over the grid. */
export function fitEts(y: number[], m: number): EtsParams | null {
  const seasonal = canSeason(y.length, m);
  let best: { p: EtsParams; sse: number } | null = null;
  for (const alpha of ALPHAS)
    for (const beta of BETAS)
      for (const phi of PHIS)
        for (const gamma of seasonal ? GAMMAS : [0]) {
          const p = { alpha, beta, gamma, phi, seasonal };
          const r = etsRun(y, p, m);
          if (r && (!best || r.sse < best.sse - 1e-9)) best = { p, sse: r.sse };
        }
  return best?.p ?? null;
}
export function fitCroston(y: number[]): CrostonParams | null {
  let best: { a: number; sse: number } | null = null;
  for (const a of [0.05, 0.1, 0.2, 0.3]) {
    const r = crostonRun(y, a);
    if (r && (!best || r.sse < best.sse - 1e-9)) best = { a, sse: r.sse };
  }
  return best ? { alpha: best.a } : null;
}
export const zeroShare = (y: number[]) => (y.length ? y.filter((v) => v <= 0).length / y.length : 0);

/** Fit a method on y. Null when the method cannot be fitted on that much history. */
export function fit(method: Method, y: number[], grain: Grain): Params | null {
  const m = SEASON[grain];
  if (method === 'average') return y.length ? { method, span: AVG_SPAN[grain] } : null;
  if (method === 'seasonal-naive') return y.length >= m ? { method, m } : null;
  if (method === 'croston') {
    if (zeroShare(y) < INTERMITTENT) return null;
    const c = fitCroston(y);
    return c ? { method, ...c } : null;
  }
  const e = fitEts(y, m);
  return e ? { method, m, ...e } : null;
}
/** Forecast H periods from y with fitted params (y may be a prefix of the series the params were fitted on). */
export function predict(p: Params, y: number[], H: number): number[] | null {
  switch (p.method) {
    case 'average':
      return y.length ? recentAverage(y, p.span, H) : null;
    case 'seasonal-naive':
      return seasonalNaive(y, p.m, H);
    case 'croston':
      return croston(y, p.alpha, H);
    case 'ets':
      return ets(y, p, p.m, H);
  }
}

export interface Ahead {
  /** periods ahead, from 1 */
  h: number;
  mid: number;
  lo: number;
  hi: number;
}
export interface Score {
  method: Method;
  /** mean absolute error over the holdout, in units a period */
  mae: number;
}
export interface SeriesForecast {
  method: Method;
  /** the method's form in words, e.g. "level, damped trend and season" */
  form: string;
  /** every method compared on the holdout, best first; empty when the series was too short to compare */
  scores: Score[];
  /** periods held out, 0 when too short to compare */
  holdout: number;
  ahead: Ahead[];
  /** how many past errors the range at 1 period ahead rests on */
  errorsAt1: number;
}
const formOf = (p: Params): string =>
  p.method === 'ets'
    ? `${[['level'], p.beta === 0 ? [] : [p.phi < 1 ? 'damped trend' : 'trend'], p.seasonal ? ['season'] : []].flat().join(', ').replace(/, ([^,]+)$/, ' and $1')}${p.beta === 0 ? ', no trend' : ''}; α ${p.alpha}, β ${p.beta}${p.seasonal ? `, γ ${p.gamma}` : ''}${p.phi < 1 ? `, φ ${p.phi}` : ''}`
    : p.method === 'croston'
      ? `size and gap smoothed apart, α ${p.alpha}`
      : p.method === 'average'
        ? `mean of the last ${p.span} periods`
        : `the same period ${p.m} periods before`;

/** Errors of fitted params from every earlier point of y, by horizon (index h − 1). */
export function pastErrors(p: Params, y: number[], H: number): number[][] {
  const errs: number[][] = Array.from({ length: H }, () => []);
  for (let t = 3; t < y.length; t++) {
    const f = predict(p, y.slice(0, t), Math.min(H, y.length - t));
    if (!f) continue;
    f.forEach((v, i) => errs[i].push(y[t + i] - v));
  }
  return errs;
}

/** The forecast for one series: methods compared on the holdout, the best refitted on all of it, with its range. */
export function forecastSeries(y: number[], grain: Grain, H = HORIZON[grain]): SeriesForecast | null {
  if (y.length < MIN_PERIODS) return null;
  const hold = HOLDOUT[grain];
  let chosen: Method = 'average';
  const scores: Score[] = [];
  const compare = y.length >= hold + MIN_PERIODS;
  if (compare) {
    const train = y.slice(0, y.length - hold);
    const test = y.slice(y.length - hold);
    for (const method of METHOD_ORDER) {
      const p = fit(method, train, grain);
      const f = p && predict(p, train, hold);
      if (!f) continue;
      scores.push({ method, mae: mean(f.map((v, i) => Math.abs(test[i] - Math.max(0, v)))) });
    }
    // stable sort keeps the simpler method first on a tie
    scores.sort((a, b) => a.mae - b.mae);
    chosen = scores[0]?.method ?? 'average';
  }
  const p = fit(chosen, y, grain) ?? fit('average', y, grain)!;
  const mid = predict(p, y, H)!.map((v) => Math.max(0, v));
  const errs = pastErrors(p, y, H);
  const band = (h: number): [number, number] | null => {
    const e = errs[h - 1];
    if (e.length >= 5) return [q(e, 0.1), q(e, 0.9)];
    if (errs[0].length >= 5) return [q(errs[0], 0.1) * Math.sqrt(h), q(errs[0], 0.9) * Math.sqrt(h)];
    return null;
  };
  const ahead = mid.map((v, i) => {
    const b = band(i + 1) ?? [0, 0];
    return { h: i + 1, mid: v, lo: Math.max(0, v + Math.min(0, b[0])), hi: Math.max(0, v + Math.max(0, b[1])) };
  });
  return { method: p.method, form: formOf(p), scores, holdout: compare ? hold : 0, ahead, errorsAt1: errs[0].length };
}

export interface SeriesIn {
  key: string;
  y: number[];
}
/** Every series at once: the background task. Series too short to forecast come back with `fc: null`. */
export function forecastAll(series: SeriesIn[], grain: Grain): { key: string; fc: SeriesForecast | null }[] {
  return series.map((s) => ({ key: s.key, fc: forecastSeries(s.y, grain) }));
}
