// When to leave (#2310, part of #564): departure times for a waiting road order, tried against
// the road-time estimate the app already uses (kernel/roadtime.ts: driving, rest stops, an
// optional night rest, and waiting at a city edge for its no-entry hours), so a dispatcher does
// not have to guess a departure time and nobody leaves early only to sit and wait.
//
// A suggestion for a person only. Nothing here records, books, tenders or contacts anyone, and
// whether a carrier has a truck free is not in the log. Every time is an estimate: the km are
// place distance (kernel/sim.ts distanceKm) driven at the timing's off-network speed, because
// this advisor does not route the trip; the trip planner's routed times may differ.
import type { OrderState } from './orders';
import { LOC } from './ref';
import { legTime, truckSize, windowsAt, type NoEntry, type RoadTiming } from './roadtime';
import { distanceKm } from './sim';

const STEP_MIN = 30;
const HORIZON_H = 72;

export interface DepartureOption {
  departAt: number;
  /** when the truck reaches the destination's city edge, before any no-entry wait */
  reachAt: number;
  /** when it may deliver: after the wait */
  arriveAt: number;
  driveMin: number;
  stopMin: number; // rest stops on the way
  restMin: number; // night rest
  waitMin: number; // waiting for a no-entry window to end
  waitForCity?: string;
  /** minutes after the required date, 0 when on time */
  lateMin: number;
  /** minutes in hand at arrival against the required date, negative when late */
  slackMin: number;
}

export interface DepartureAdvice {
  orderId: string;
  /** estimate, place distance */
  km: number;
  /** every departure time tried, earliest first */
  options: DepartureOption[];
  /** leaving as soon as the goods are ready (or now, if later) */
  earliest: DepartureOption;
  /** the latest departure that still arrives by the required date, null when none does */
  latestOnTime: DepartureOption | null;
  /**
   * The latest departure that arrives no later than leaving at once, when leaving later loses
   * nothing because the truck would only wait at the city edge (or rest). Null when every later
   * departure arrives later.
   */
  leaveLaterSameArrival: DepartureOption | null;
}

/**
 * Advice for one waiting open order, or null when there is nothing to advise on (not open, same
 * place both ends, no weight, or a place the app does not know). Departures are tried every
 * 30 minutes from the later of now and the goods being ready, up to the required date and at
 * most 72 hours ahead; an order already past its required date gets the one earliest option.
 */
export function departureAdvice(order: OrderState, now: number, timing: RoadTiming, windows: NoEntry[]): DepartureAdvice | null {
  if (order.status !== 'Open' || order.origin === order.destination || !(order.weightKg > 0)) return null;
  const dest = LOC[order.destination];
  if (!LOC[order.origin] || !dest) return null;
  const km = distanceKm(order.origin, order.destination);
  if (!(km > 0)) return null;
  const win = windowsAt(windows, dest, truckSize(order.weightKg));
  const step = STEP_MIN * 6e4;
  const start = Math.ceil(Math.max(now, order.readyAt) / step) * step;
  const end = Math.min(order.requiredAt, start + HORIZON_H * 3600_000);
  const options: DepartureOption[] = [];
  for (let departAt = start; ; departAt += step) {
    const t = legTime(departAt, { estimated: km }, timing, { windows: win });
    options.push({
      departAt,
      reachAt: t.reachAt,
      arriveAt: t.arriveAt,
      driveMin: t.driveMin,
      stopMin: t.stopMin,
      restMin: t.restMin,
      waitMin: t.waitMin,
      ...(t.waitFor ? { waitForCity: t.waitFor.city } : {}),
      lateMin: Math.max(0, (t.arriveAt - order.requiredAt) / 6e4),
      slackMin: (order.requiredAt - t.arriveAt) / 6e4,
    });
    if (departAt >= end) break;
  }
  const earliest = options[0];
  const onTime = options.filter((o) => o.lateMin === 0);
  const same = options.filter((o) => o.departAt > earliest.departAt && o.arriveAt <= earliest.arriveAt + 6e4);
  return {
    orderId: order.id,
    km,
    options,
    earliest,
    latestOnTime: onTime.length ? onTime[onTime.length - 1] : null,
    leaveLaterSameArrival: same.length ? same[same.length - 1] : null,
  };
}
