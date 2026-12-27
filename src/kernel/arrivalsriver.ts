// The arrivals river (#1074): open shipments by the day they are due, for the picture and the list that open the Tower.
// Nothing is measured a new way here. The due date is the planned delivery, late is `isLate` (kernel/sla.ts), at risk is
// what the control room shows (an open exception or a radar warning on a shipment that is not late), and the range is
// the one on the shipment's own page (kernel/conformal.ts).
import { primaryMode } from './analytics';
import { rangeFor, type Calibration } from './conformal';
import { isLate } from './sla';
import type { ExceptionState, Mode, ShipmentState } from './types';

export const RIVER_DAYS = 14;
/** The column before today: due on an earlier day and still not delivered. */
export const PAST = -1;
export const RIVER_MODES: Mode[] = ['ocean', 'air', 'road', 'warehouse'];

export type Course = 'late' | 'risk' | 'ok';
export const COURSE_LABEL: Record<Course, string> = { late: 'Late', risk: 'At risk', ok: 'On time' };

/** Why a shipment that is not late is at risk, by shipment: its open exception, or else the radar warning that covers it. */
export function riskReasons(
  exceptions: Pick<ExceptionState, 'state' | 'shipmentId' | 'title'>[],
  incidents: { title: string; affected: { sid: string; alreadyLate: boolean }[] }[],
): Map<string, string> {
  const out = new Map<string, string>();
  for (const x of exceptions) if ((x.state === 'open' || x.state === 'acknowledged') && !out.has(x.shipmentId)) out.set(x.shipmentId, x.title);
  for (const i of incidents) for (const a of i.affected) if (!a.alreadyLate && !out.has(a.sid)) out.set(a.sid, i.title);
  return out;
}
export const courseOf = (s: ShipmentState, reasons: { has(id: string): boolean }): Course => (isLate(s) ? 'late' : reasons.has(s.id) ? 'risk' : 'ok');

export interface RiverItem {
  id: string;
  ref: string;
  clientId: string;
  from: string;
  to: string;
  mode: Mode;
  due: number;
  expected: number;
  /** the arrival range, when the team has enough delivered shipments to give one */
  lo?: number;
  hi?: number;
  driftH: number;
  course: Course;
  reason?: string;
  /** the day it is due: PAST, 0 (today) to RIVER_DAYS - 1, or RIVER_DAYS for later than the picture shows */
  day: number;
}
export interface RiverData {
  /** the start of each day shown, and the end of the last one: RIVER_DAYS + 1 times */
  days: number[];
  items: RiverItem[]; // by due date
}

/** Local midnights from today on. Dates, not steps of 24 hours, so a clock change does not shift a day. */
export function riverDays(now: number): number[] {
  const d = new Date(now);
  return Array.from({ length: RIVER_DAYS + 1 }, (_, i) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + i).getTime());
}

export function riverData(ships: Iterable<ShipmentState>, now: number, reasons: Map<string, string>, cal: Calibration | null): RiverData {
  const days = riverDays(now);
  const items: RiverItem[] = [];
  for (const s of ships) {
    if (s.actualDelivery || !Number.isFinite(s.plannedEta) || !Number.isFinite(s.predictedEta)) continue;
    const r = cal ? rangeFor(s, cal, now) : null;
    const course = courseOf(s, reasons);
    let day = PAST;
    while (day < RIVER_DAYS && s.plannedEta >= days[day + 1]) day++;
    items.push({
      id: s.id, ref: s.plan.ref, clientId: s.plan.clientId, from: s.plan.origin, to: s.plan.destination, mode: primaryMode(s),
      due: s.plannedEta, expected: s.predictedEta, lo: r?.lo, hi: r?.hi, driftH: s.driftH, course,
      reason: course === 'risk' ? reasons.get(s.id) : undefined, day,
    });
  }
  items.sort((a, b) => a.due - b.due || (a.id < b.id ? -1 : 1));
  return { days, items };
}

/** A stretch of days, both ends included; PAST counts as the day before today. Null is everything shown. */
export interface Stretch { a: number; b: number }
export const stretch = (x: number, y: number): Stretch => ({ a: Math.min(x, y), b: Math.max(x, y) });
export const inStretch = (day: number, s: Stretch | null) => (s ? day >= s.a && day <= s.b : day < RIVER_DAYS);

export const chosen = (items: RiverItem[], s: Stretch | null, course: Course | null) => items.filter((i) => inStretch(i.day, s) && (!course || i.course === course));

export type Tally = Record<Course, number> & { total: number };
export function tally(items: Pick<RiverItem, 'course'>[]): Tally {
  const t: Tally = { late: 0, risk: 0, ok: 0, total: items.length };
  for (const i of items) t[i.course]++;
  return t;
}
