// Fetches daily rain forecasts from Open-Meteo for the worker (#425). No key and no account: the free plan, for
// non-commercial use only. Only rounded coordinates are sent (kernel/openmeteo.ts `feedPoints`): no names, no team.
// Several locations go in one request; Open-Meteo answers with a list (or one object for a single location), and an
// error as { error: true, reason }, with status 429 when a limit is reached.
import { FORECAST_DAYS, type DailyForecast, type FeedPoint } from '../../src/kernel/openmeteo';

export const API = 'https://api.open-meteo.com/v1/forecast';
export const BATCH = 50;

export interface FetchResult {
  /** forecasts by point key, for the points whose batch came back */
  byKey: Map<string, DailyForecast>;
  /** locations asked for, including batches that failed: each counts against the free plan */
  asked: number;
  /** why it stopped early: a limit answer, an error or out of time; the points not fetched keep their warnings */
  stopped?: string;
}

export function forecastUrl(points: FeedPoint[]): string {
  const q = new URLSearchParams({
    latitude: points.map((p) => p.lat.toFixed(2)).join(','),
    longitude: points.map((p) => p.lon.toFixed(2)).join(','),
    daily: 'precipitation_sum',
    timezone: 'auto',
    timeformat: 'unixtime',
    forecast_days: String(FORECAST_DAYS),
  });
  return `${API}?${q}`;
}

/** Forecasts for the points, a batch at a time, stopping at the first refusal or when the signal aborts. */
export async function fetchForecasts(points: FeedPoint[], get: typeof fetch = fetch, signal?: AbortSignal): Promise<FetchResult> {
  const byKey = new Map<string, DailyForecast>();
  let asked = 0;
  for (let i = 0; i < points.length; i += BATCH) {
    if (signal?.aborted) return { byKey, asked, stopped: 'Out of time: the rest wait for the next fetch.' };
    const batch = points.slice(i, i + BATCH);
    asked += batch.length;
    let res: Response;
    try {
      res = await get(forecastUrl(batch), { signal, headers: { accept: 'application/json' } });
    } catch (e) {
      return { byKey, asked, stopped: `Open-Meteo did not answer: ${String((e as Error)?.message ?? e).slice(0, 120)}` };
    }
    const body = (await res.json().catch(() => null)) as DailyForecast | DailyForecast[] | { error?: boolean; reason?: string } | null;
    if (!res.ok || !body || (body as { error?: boolean }).error) {
      const reason = String((body as { reason?: string } | null)?.reason ?? '').slice(0, 160);
      return { byKey, asked, stopped: res.status === 429 ? `Open-Meteo says a limit is reached${reason ? `: ${reason}` : ''}. Stopped until the next fetch.` : `Open-Meteo answered ${res.status}${reason ? `: ${reason}` : ''}.` };
    }
    const list = Array.isArray(body) ? body : [body as DailyForecast];
    if (list.length !== batch.length) return { byKey, asked, stopped: `Open-Meteo returned ${list.length} forecasts for ${batch.length} locations.` };
    batch.forEach((p, j) => byKey.set(p.key, list[j]));
  }
  return { byKey, asked };
}
