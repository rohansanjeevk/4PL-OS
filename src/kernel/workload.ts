// Team workload (#132): who has how much open, what is coming in each shift, how fast each person and shift
// acknowledges and resolves, whether the shifts are staffed for the forecast volume, and a suggested rebalance.
// Read-only: it writes no events. A move happens only when a team lead presses Assign (the existing EXC_ASSIGN).
// For team leads only, and never shown to a client.
import type { ExceptionState, ShipmentState } from './types';
import { H } from './ids';
import { medianRange, sortedNums } from './stats';
import { byUrgency, dueAt } from './work';
import { forecastLane, weeklyVolumes, weekStart, WEEK } from './allocation';
import { creditTo, shiftOf, shiftStart, PRACTICE_TEAM, SHIFT_LABEL, SHIFTS, type ShiftId } from './workloadseam';
export { creditTo, isPractice, practiceName, shiftOf, shiftStart, PRACTICE_TEAM, SHIFT_LABEL, SHIFTS, TEAM_OFFSET, type ShiftId } from './workloadseam';

const D = 24 * H;

export interface Med {
  n: number;
  /** hours */
  median: number | null;
  /** the 95% range of the median, from the order statistics; null under 6 */
  range: [number, number] | null;
}
const med = (hours: number[]): Med => {
  const s = sortedNums(hours);
  if (!s.length) return { n: 0, median: null, range: null };
  const m = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
  return { n: s.length, median: m, range: medianRange(s) };
};
const quant = (xs: number[], p: number) => {
  const s = sortedNums(xs);
  if (!s.length) return NaN;
  const i = (s.length - 1) * p;
  const lo = Math.floor(i);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo);
};
export interface Spread {
  mean: number;
  lo: number;
  hi: number;
}

export interface PersonLoad {
  id: string;
  /** the shift they are rostered on (practice names) or did most of their steps in; null when they have none yet */
  shift: ShiftId | null;
  open: number;
  pastClock: number;
  /** their share of the new exceptions expected on their shift each day, an estimate */
  incoming: Spread | null;
  ack: Med;
  resolve: Med;
}

/** The by-person queues (#2006): needs attention is past the clock, clear is nothing open. */
export type WorkloadQueue = 'attention' | 'open' | 'clear' | 'all';
export function filterPeople<T extends { open: number; pastClock: number }>(people: readonly T[], queue: WorkloadQueue): T[] {
  if (queue === 'attention') return people.filter((p) => p.pastClock > 0);
  if (queue === 'open') return people.filter((p) => p.open > 0);
  if (queue === 'clear') return people.filter((p) => p.open === 0);
  return [...people];
}
export interface ShiftLoad {
  shift: ShiftId;
  people: number;
  open: number;
  /** new exceptions expected in this shift each day, an estimate */
  expected: Spread;
  /** exceptions one person resolved in a shift they worked, median; or the assumed figure */
  pace: { perPerson: number; basis: 'measured' | 'assumed'; n: number };
  /** people needed to keep up with the expected volume at that pace, an estimate */
  needed: Spread;
  ack: Med;
  resolve: Med;
}
export interface Move {
  excId: string;
  shipmentId: string;
  title: string;
  from?: string;
  to: string;
  why: string;
}
export interface Workload {
  now: number;
  shift: ShiftId;
  windowDays: number;
  people: PersonLoad[];
  shifts: ShiftLoad[];
  /** open, owned by nobody */
  queue: ExceptionState[];
  moves: Move[];
  basis: 'forecast' | 'history';
  /** forecast legs a week over legs a week in the last 4 complete weeks; 1 when there is no forecast */
  scale: number;
  notes: string[];
  practice: boolean;
}

export const ASSUMED_PACE = 12;
const isOpen = (x: ExceptionState) => x.state === 'open' || x.state === 'acknowledged';

export interface WorkloadInput {
  exceptions: ExceptionState[];
  ships: Iterable<ShipmentState>;
  now: number;
  me: string;
  /** the sandbox: credit simulator steps to the practice team */
  practice: boolean;
  windowDays?: number;
}

/** The owner of an open exception: its assignee, or in the sandbox the practice name a simulator acknowledgement is credited to. */
export const ownerOf = (x: ExceptionState, practice: boolean) => x.assignee ?? (x.ackedBy === 'sim' && practice ? creditTo(x.id, 'sim', x.ackedAt ?? x.openedAt, true) : undefined);

export function workload({ exceptions, ships, now, me, practice, windowDays = 28 }: WorkloadInput): Workload {
  const from = now - windowDays * D;
  const notes: string[] = [];
  const shiftNow = shiftOf(now);

  // ---- history in the window ----
  const recent = exceptions.filter((x) => x.openedAt >= from && x.openedAt <= now);
  const ackBy = new Map<string, number[]>();
  const resBy = new Map<string, number[]>();
  const ackShift = new Map<ShiftId, number[]>();
  const resShift = new Map<ShiftId, number[]>();
  const stepsIn = new Map<string, Map<ShiftId, number>>();
  const resolvedInShift = new Map<string, number>(); // person|shiftStart -> resolved
  const push = <K>(m: Map<K, number[]>, k: K, v: number) => (m.get(k) ?? m.set(k, []).get(k)!).push(v);
  const step = (who: string, at: number) => {
    const m = stepsIn.get(who) ?? stepsIn.set(who, new Map()).get(who)!;
    m.set(shiftOf(at), (m.get(shiftOf(at)) ?? 0) + 1);
  };
  for (const x of recent) {
    const arrived = shiftOf(x.openedAt);
    if (x.ackedAt != null) {
      const h = Math.max(0, x.ackedAt - x.openedAt) / H;
      push(ackShift, arrived, h);
      const who = creditTo(x.id, x.ackedBy, x.ackedAt, practice);
      if (who) {
        push(ackBy, who, h);
        step(who, x.ackedAt);
      }
    }
    if (x.resolvedAt != null && x.state === 'resolved') {
      const h = Math.max(0, x.resolvedAt - x.openedAt) / H;
      push(resShift, arrived, h);
      const who = creditTo(x.id, x.resolvedBy, x.resolvedAt, practice);
      if (who) {
        push(resBy, who, h);
        step(who, x.resolvedAt);
        const key = `${who}|${shiftStart(x.resolvedAt)}`;
        resolvedInShift.set(key, (resolvedInShift.get(key) ?? 0) + 1);
      }
    }
  }

  // ---- open now ----
  const open = exceptions.filter(isOpen);
  const ownerOpen = new Map<string, ExceptionState[]>();
  const queue: ExceptionState[] = [];
  for (const x of open) {
    const o = ownerOf(x, practice);
    if (o) (ownerOpen.get(o) ?? ownerOpen.set(o, []).get(o)!).push(x);
    else queue.push(x);
  }
  queue.sort(byUrgency);

  // ---- who is on the team, and on which shift ----
  const ids = new Set<string>([me, ...ownerOpen.keys(), ...stepsIn.keys()]);
  if (practice) for (const p of PRACTICE_TEAM) ids.add(p.id);
  const shiftFor = (id: string): ShiftId | null => {
    const p = PRACTICE_TEAM.find((q) => q.id === id);
    if (p) return p.shift;
    const m = stepsIn.get(id);
    if (!m) return null;
    let best: ShiftId | null = null;
    for (const s of SHIFTS) if ((m.get(s.id) ?? 0) > (best ? m.get(best) ?? 0 : 0)) best = s.id;
    return best;
  };

  // ---- expected incoming per shift ----
  const days = Math.max(1, windowDays);
  const perDay = new Map<ShiftId, number[]>(SHIFTS.map((s) => [s.id, new Array(days).fill(0)]));
  for (const x of recent) {
    const d = Math.min(days - 1, Math.floor((x.openedAt - from) / D));
    perDay.get(shiftOf(x.openedAt))![d]++;
  }
  const vols = weeklyVolumes(ships);
  const thisWeek = weekStart(now);
  let forecastLegs = 0,
    lanes = 0,
    recentLegs = 0;
  for (const byWeek of vols.values()) {
    const f = forecastLane(byWeek, thisWeek);
    if (f) {
      forecastLegs += f.mean;
      lanes++;
    }
    for (let w = thisWeek - WEEK; w >= thisWeek - 4 * WEEK; w -= WEEK) for (const n of byWeek.get(w)?.values() ?? []) recentLegs += n;
  }
  recentLegs /= 4;
  const basis: Workload['basis'] = lanes && recentLegs > 0 ? 'forecast' : 'history';
  const scale = basis === 'forecast' ? forecastLegs / recentLegs : 1;
  if (basis === 'history') notes.push(`There is no volume forecast yet (it needs 4 complete weeks of shipments), so new exceptions are expected at the rate of the last ${windowDays} days.`);

  // ---- pace: resolved per person per shift worked ----
  const counts = [...resolvedInShift.values()];
  const pace: ShiftLoad['pace'] = counts.length >= 6 ? { perPerson: quant(counts, 0.5), basis: 'measured', n: counts.length } : { perPerson: ASSUMED_PACE, basis: 'assumed', n: counts.length };
  if (pace.basis === 'assumed') notes.push(`Too few shifts on record to measure a pace, so one person is assumed to resolve ${ASSUMED_PACE} exceptions in a shift.`);

  const people: PersonLoad[] = [...ids].map((id) => {
    const mine = ownerOpen.get(id) ?? [];
    return { id, shift: shiftFor(id), open: mine.length, pastClock: mine.filter((x) => dueAt(x) < now).length, incoming: null, ack: med(ackBy.get(id) ?? []), resolve: med(resBy.get(id) ?? []) };
  });

  const shifts: ShiftLoad[] = SHIFTS.map((s) => {
    const xs = perDay.get(s.id)!;
    const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
    const expected = { mean: mean * scale, lo: quant(xs, 0.1) * scale, hi: quant(xs, 0.9) * scale };
    const on = people.filter((p) => p.shift === s.id);
    for (const p of on) p.incoming = on.length ? { mean: expected.mean / on.length, lo: expected.lo / on.length, hi: expected.hi / on.length } : null;
    return {
      shift: s.id,
      people: on.length,
      open: on.reduce((a, p) => a + p.open, 0),
      expected,
      pace,
      needed: { mean: expected.mean / pace.perPerson, lo: expected.lo / pace.perPerson, hi: expected.hi / pace.perPerson },
      ack: med(ackShift.get(s.id) ?? []),
      resolve: med(resShift.get(s.id) ?? []),
    };
  });

  // ---- suggested rebalance for the shift now on ----
  const moves: Move[] = [];
  const onNow = people.filter((p) => p.shift === shiftNow).sort((a, b) => a.id.localeCompare(b.id));
  if (!onNow.length) notes.push(`Nobody is known to work the ${SHIFT_LABEL[shiftNow].split(',')[0].toLowerCase()} shift yet, so no rebalance is suggested.`);
  else {
    const load = new Map(onNow.map((p) => [p.id, p.open]));
    const owned = new Map(onNow.map((p) => [p.id, [...(ownerOpen.get(p.id) ?? [])].sort(byUrgency)]));
    const least = () => onNow.reduce((a, b) => (load.get(b.id)! < load.get(a.id)! ? b : a)).id;
    const most = () => onNow.reduce((a, b) => (load.get(b.id)! > load.get(a.id)! ? b : a)).id;
    for (const x of queue.slice(0, 20)) {
      const to = least();
      moves.push({ excId: x.id, shipmentId: x.shipmentId, title: x.title, to, why: 'Nobody owns it yet' });
      load.set(to, load.get(to)! + 1);
    }
    for (let i = 0; i < 10 && onNow.length > 1; i++) {
      const hi = most(),
        lo = least();
      if (load.get(hi)! - load.get(lo)! < 3) break;
      const x = owned.get(hi)!.pop(); // the least urgent of theirs
      if (!x) break;
      moves.push({ excId: x.id, shipmentId: x.shipmentId, title: x.title, from: hi, to: lo, why: `Evens the load: ${load.get(hi)} open against ${load.get(lo)}` });
      load.set(hi, load.get(hi)! - 1);
      load.set(lo, load.get(lo)! + 1);
    }
  }
  if (practice) notes.unshift('Sandbox: the simulator acts as one actor, so its steps are credited to six practice names by shift. They are not people, and their figures show how the screen works, not how anyone performs.');

  // people in shift order, then by name: never ranked by speed or load
  const order = (s: ShiftId | null) => (s ? SHIFTS.findIndex((q) => q.id === s) : SHIFTS.length);
  people.sort((a, b) => order(a.shift) - order(b.shift) || a.id.localeCompare(b.id));
  return { now, shift: shiftNow, windowDays, people, shifts, queue, moves, basis, scale, notes, practice };
}
