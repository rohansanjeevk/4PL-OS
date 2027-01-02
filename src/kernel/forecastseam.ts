// Light seam for the month-end forecast (#2123): the kernel reads the kept-forecast
// projection on every screen and the SLA budget reads monthOf, so those pieces live
// here and the month-end simulation in monthend.ts arrives with its screens.
// monthend.ts re-exports everything here, so its screens and tests are unchanged.
import type { FamilyId } from './eventfamily';

export interface Band {
  p10: number;
  p50: number;
  p90: number;
}

export const monthOf = (t: number) => {
  const d = new Date(t);
  const from = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  const to = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  return { month: new Date(from).toISOString().slice(0, 7), from, to };
};

// ---------- kept forecasts ----------
export type ForecastEvent = { type: 'MONTH_FORECAST_KEPT'; month: string; scope: { client?: string; mode?: string }; madeAt: number; onTime: Band; delivered: Band; exceptions: Band };

/** Security-pack family of each ForecastEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const FORECAST_EVENT_FAMILY: Record<ForecastEvent['type'], FamilyId> = {
  MONTH_FORECAST_KEPT: 'automation',
};

export interface KeptForecast {
  month: string;
  scope: { client?: string; mode?: string };
  madeAt: number;
  by: string;
  onTime: Band;
  delivered: Band;
  exceptions: Band;
}
export function projectForecasts(events: { type: string; actor: string }[]): KeptForecast[] {
  const out: KeptForecast[] = [];
  for (const e0 of events) {
    const e = e0 as typeof e0 & Partial<ForecastEvent>;
    if (e.type === 'MONTH_FORECAST_KEPT' && e.month && e.onTime && e.delivered && e.exceptions) out.push({ month: e.month, scope: e.scope ?? {}, madeAt: e.madeAt ?? 0, by: e.actor, onTime: e.onTime, delivered: e.delivered, exceptions: e.exceptions });
  }
  return out.sort((a, b) => b.madeAt - a.madeAt);
}
