// The control room (#835): a wall-display view of the control tower. This file shapes what is already projected
// (open exceptions with their clocks, radar warnings, the Processes hub's decisions waiting) into a ticker and a few
// large counts. It defines no new figure: "past the clock" is rules.isBreached, decisions waiting are the hub's.
import type { ExceptionState, Severity } from './types';
import type { Incident } from './radar';
import type { DecisionWaiting } from './exechome';
import { isBreached, slaDue } from './rules';

export interface TickerItem {
  id: string;
  kind: 'exception' | 'radar';
  severity: Severity;
  title: string;
  /** a shipment reference or a place */
  where: string;
  /** true when its acknowledge or resolve clock has run out */
  pastClock: boolean;
  /** when its clock runs out (exceptions) or when it started (radar warnings) */
  at: number;
  shipmentId?: string;
  incidentId?: string;
}

export interface ControlRoomModel {
  ticker: TickerItem[];
  counts: { open: number; pastClock: number; highOrCritical: number; radar: number; decisions: number; overdueDecisions: number };
  decisions: DecisionWaiting[];
  /** one sentence for a screen reader, refreshed with the figures */
  summary: string;
}

const RANK: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };
export const TICKER_MAX = 40;

export function controlRoomModel(o: {
  exceptions: readonly ExceptionState[];
  incidents: readonly Incident[];
  decisions: readonly DecisionWaiting[];
  now: number;
  refOf: (shipmentId: string) => string | undefined;
}): ControlRoomModel {
  const open = o.exceptions.filter((x) => x.state === 'open' || x.state === 'acknowledged');
  const items: TickerItem[] = [
    ...o.incidents.map(
      (i): TickerItem => ({ id: i.id, kind: 'radar', severity: i.severity, title: i.title, where: i.place, pastClock: false, at: i.startedAt, incidentId: i.id }),
    ),
    ...open.map(
      (x): TickerItem => ({
        id: x.id,
        kind: 'exception',
        severity: x.severity,
        title: x.title,
        where: o.refOf(x.shipmentId) ?? x.shipmentId,
        pastClock: isBreached(x, o.now),
        at: slaDue(x),
        shipmentId: x.shipmentId,
        ...(x.incidentId ? { incidentId: x.incidentId } : {}),
      }),
    ),
  ];
  // worst first: severity, then past the clock, then the clock that runs out soonest
  items.sort((a, b) => RANK[a.severity] - RANK[b.severity] || Number(b.pastClock) - Number(a.pastClock) || a.at - b.at || a.id.localeCompare(b.id));
  const pastClock = open.filter((x) => isBreached(x, o.now)).length;
  const highOrCritical = open.filter((x) => x.severity === 'high' || x.severity === 'critical').length;
  const decisions = [...o.decisions];
  const counts = {
    open: open.length,
    pastClock,
    highOrCritical,
    radar: o.incidents.length,
    decisions: decisions.reduce((n, d) => n + d.waiting, 0),
    overdueDecisions: decisions.reduce((n, d) => n + d.overdue, 0),
  };
  const summary = `${counts.open} open exceptions, ${counts.pastClock} past the clock, ${counts.radar} radar warnings, ${counts.decisions} decisions waiting across processes.`;
  return { ticker: items.slice(0, TICKER_MAX), counts, decisions, summary };
}

/** A point on the globe (x, y, z on the unit sphere, as kernel/geo's toV makes it) back to latitude and longitude. */
export function latLonOf(v: readonly [number, number, number]): { lat: number; lon: number } {
  const r = Math.hypot(v[0], v[1], v[2]) || 1;
  return { lat: (Math.asin(Math.max(-1, Math.min(1, v[1] / r))) * 180) / Math.PI, lon: (Math.atan2(v[0], v[2]) * 180) / Math.PI };
}
