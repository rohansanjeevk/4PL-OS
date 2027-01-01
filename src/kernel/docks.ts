// Dock appointments at sites (#129): slots per site and dock, appointments against expected arrivals, what
// happened at the gate, and where an appointment no longer fits the ETA.
//
//   setup         per site: how many docks, the slot length, the hours the site receives (in its own time
//                 zone) and the free time a truck may spend on site before detention starts. Entered per
//                 site; a site with no setup takes no appointments
//   appointment   one delivery into a site: a dock and a slot. A dock holds one appointment per slot, and a
//                 booking outside the receiving hours, off the slot grid, on a dock the site does not have or
//                 on a taken slot is refused in code. A shipment has at most one live appointment
//   gate times    arrival at the gate, start on the dock and release, as recorded (a gate log in the sandbox
//                 sample; a yard system or the driver app later). Measured
//   waiting       start on the dock less arrival at the gate. On time for the slot means arriving no later
//                 than 30 minutes after the slot starts
//   detention     time on site (release less arrival) beyond the site's free time, in hours. Hours only: what
//                 an hour costs is in the carrier's contract, not here
//   will miss     a booked appointment whose shipment is now expected more than 30 minutes after its slot
//                 starts; missed, one whose slot ended two hours ago with no arrival
//   proposals     for an open shipment into a site with docks and no appointment: the first free slot at or
//                 after its expected arrival. For an appointment that will be missed: the first free slot at
//                 or after the new expected arrival. A person books and moves; a move at a client's own site
//                 is approved one at a time, with a reason, and nothing is sent to the site from here
import type { KernelEvent, ShipmentState } from './types';
import { LOC } from './ref';
import { wilson } from './stats';
import { unconfirmed } from './stock';
import type { FamilyId } from './eventfamily';
import { dateFormat } from './intl';

const H = 36e5;
const MIN = 6e4;
const D = 864e5;
export const LATE_GRACE_MIN = 30;
export const MISSED_AFTER_H = 2;

export interface DockSetup {
  site: string;
  docks: number;
  slotMin: number; // 30, 60 or 120
  openFrom: number; // hour of the site's day, 0 to 23
  openTo: number; // hour the last slot must end by, 1 to 24
  freeH: number;
}
export interface Appt {
  id: string;
  site: string;
  dock: number; // 1-based
  start: number;
  sid: string; // the shipment delivering
}
export type DockEvent =
  | { type: 'DOCK_SETUP_SET'; sites: DockSetup[]; sample?: boolean }
  | { type: 'DOCK_BOOKED'; appts: Appt[]; sample?: boolean }
  | { type: 'DOCK_MOVED'; apptId: string; dock: number; start: number; reason: string }
  | { type: 'DOCK_CANCELLED'; apptId: string; reason: string }
  | { type: 'DOCK_GATE'; rows: { apptId: string; arrivedAt?: number; startedAt?: number; releasedAt?: number }[]; sample?: boolean };

/** Security-pack family of each DockEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const DOCK_EVENT_FAMILY: Record<DockEvent['type'], FamilyId> = {
  DOCK_SETUP_SET: 'orders',
  DOCK_BOOKED: 'orders',
  DOCK_MOVED: 'orders',
  DOCK_CANCELLED: 'orders',
  DOCK_GATE: 'orders',
};

export type ApptStatus = 'booked' | 'arrived' | 'on dock' | 'done' | 'missed' | 'cancelled';
export interface ApptState extends Appt {
  ref: string;
  end: number;
  status: ApptStatus;
  by: string;
  moves: number;
  lastReason?: string;
  arrivedAt?: number;
  startedAt?: number;
  releasedAt?: number;
  waitH?: number;
  detentionH?: number;
  /** arrived no later than 30 minutes after the slot started; undefined until it arrives */
  onTime?: boolean;
  /** when the shipment is now expected at the site, while it is still on its way */
  eta?: number;
  willMiss: boolean;
}
export interface DockState {
  setup: Map<string, DockSetup>;
  appts: ApptState[];
  hasSample: boolean;
}

/** The site's own clock: the offset of its time zone from UTC at `t`, in ms. */
export function tzOffset(t: number, tz?: string): number {
  if (!tz) return 0;
  try {
    const p = Object.fromEntries(dateFormat('en-US', { timeZone: tz, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(t).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - Math.floor(t / 1000) * 1000;
  } catch {
    return 0;
  }
}
const off = (site: string, t: number) => tzOffset(t, LOC[site]?.tz);
/** The start of the site's day that holds `t`. */
export const dayStart = (site: string, t: number) => {
  const o = off(site, t);
  return Math.floor((t + o) / D) * D - o;
};
export const okSetup = (s: DockSetup) => !!s.site && Number.isInteger(s.docks) && s.docks >= 1 && s.docks <= 60 && [30, 60, 120].includes(s.slotMin) && s.openFrom >= 0 && s.openTo <= 24 && s.openTo - s.openFrom >= s.slotMin / 60 && s.freeH >= 0 && s.freeH <= 48;
/** The slot starts of one site day, in order. */
export function slotsOf(su: DockSetup, day0: number): number[] {
  const out: number[] = [];
  for (let t = day0 + su.openFrom * H; t + su.slotMin * MIN <= day0 + su.openTo * H; t += su.slotMin * MIN) out.push(t);
  return out;
}
const live = (a: { status: ApptStatus }) => a.status !== 'cancelled' && a.status !== 'missed';
/** Why a dock and slot cannot be booked for this shipment. `ignore` is the appointment being moved. */
export function bookErrors(st: DockState, a: { site: string; dock: number; start: number; sid: string }, ignore?: string): string[] {
  const su = st.setup.get(a.site);
  if (!su) return ['This site has no docks set up.'];
  const err: string[] = [];
  if (!Number.isInteger(a.dock) || a.dock < 1 || a.dock > su.docks) err.push(`The site has docks 1 to ${su.docks}.`);
  if (!slotsOf(su, dayStart(a.site, a.start)).includes(a.start)) err.push('That is not a slot in the site’s receiving hours.');
  if (st.appts.some((x) => x.id !== ignore && live(x) && x.status !== 'done' && x.site === a.site && x.dock === a.dock && x.start === a.start)) err.push('That dock is already taken for that slot.');
  if (st.appts.some((x) => x.id !== ignore && live(x) && x.sid === a.sid && x.status !== 'done')) err.push('This shipment already has an appointment.');
  return err;
}
/** The first free dock and slot at or after `from`, looking up to two weeks ahead. */
export function freeSlot(st: DockState, site: string, from: number, ignore?: string, taken: Set<string> = new Set()): { dock: number; start: number } | null {
  const su = st.setup.get(site);
  if (!su) return null;
  const busy = new Set(st.appts.filter((x) => x.id !== ignore && live(x) && x.status !== 'done' && x.site === site).map((x) => `${x.dock}|${x.start}`));
  for (let d = dayStart(site, from), i = 0; i < 14; i++, d = dayStart(site, d + D + 2 * H)) {
    for (const t of slotsOf(su, d)) {
      if (t < from) continue;
      for (let dock = 1; dock <= su.docks; dock++) if (!busy.has(`${dock}|${t}`) && !taken.has(`${site}|${dock}|${t}`)) return { dock, start: t };
    }
  }
  return null;
}

type Ev<T extends DockEvent['type']> = Extract<KernelEvent, { type: T }>;
export function projectDocks(events: KernelEvent[], ships: Map<string, ShipmentState>, now: number, archived?: Map<string, ShipmentState>): DockState {
  const st: DockState = { setup: new Map(), appts: [], hasSample: false };
  const byId = new Map<string, ApptState>();
  const shipOf = (id: string) => ships.get(id) ?? archived?.get(id);
  for (const e of events) {
    if (e.type === 'DOCK_SETUP_SET') {
      const x = e as Ev<'DOCK_SETUP_SET'>;
      if (x.sample) st.hasSample = true;
      for (const s of x.sites ?? []) if (okSetup(s)) st.setup.set(s.site, { site: s.site, docks: s.docks, slotMin: s.slotMin, openFrom: s.openFrom, openTo: s.openTo, freeH: s.freeH });
    } else if (e.type === 'DOCK_BOOKED') {
      const x = e as Ev<'DOCK_BOOKED'>;
      if (x.sample) st.hasSample = true;
      for (const a of x.appts ?? []) {
        if (!a?.id || byId.has(a.id) || bookErrors(st, a).length) continue;
        const su = st.setup.get(a.site)!;
        const row: ApptState = { id: a.id, site: a.site, dock: a.dock, start: a.start, sid: a.sid, ref: shipOf(a.sid)?.plan.ref ?? a.sid, end: a.start + su.slotMin * MIN, status: 'booked', by: e.actor, moves: 0, willMiss: false };
        byId.set(a.id, row);
        st.appts.push(row);
      }
    } else if (e.type === 'DOCK_MOVED') {
      const x = e as Ev<'DOCK_MOVED'>;
      const a = byId.get(x.apptId);
      if (!a || a.status !== 'booked' || !x.reason?.trim() || bookErrors(st, { site: a.site, dock: x.dock, start: x.start, sid: a.sid }, a.id).length) continue;
      a.dock = x.dock;
      a.start = x.start;
      a.end = x.start + st.setup.get(a.site)!.slotMin * MIN;
      a.moves++;
      a.lastReason = x.reason.trim().slice(0, 200);
    } else if (e.type === 'DOCK_CANCELLED') {
      const a = byId.get((e as Ev<'DOCK_CANCELLED'>).apptId);
      if (a && a.status === 'booked') a.status = 'cancelled';
    }
  }
  // gate times last, whatever order they were stored in: a gate file can be written in the same instant as the bookings it refers to
  for (const e of events) {
    if (e.type !== 'DOCK_GATE') continue;
    const x = e as Ev<'DOCK_GATE'>;
    if (x.sample) st.hasSample = true;
    for (const r of x.rows ?? []) {
      const a = byId.get(r.apptId);
      if (!a || a.status === 'cancelled') continue;
      if (Number.isFinite(r.arrivedAt)) a.arrivedAt = r.arrivedAt;
      if (Number.isFinite(r.startedAt)) a.startedAt = r.startedAt;
      if (Number.isFinite(r.releasedAt)) a.releasedAt = r.releasedAt;
      a.status = a.releasedAt != null ? 'done' : a.startedAt != null ? 'on dock' : a.arrivedAt != null ? 'arrived' : a.status;
    }
  }
  for (const a of st.appts) {
    const su = st.setup.get(a.site);
    if (a.arrivedAt != null) {
      a.onTime = a.arrivedAt <= a.start + LATE_GRACE_MIN * MIN;
      if (a.startedAt != null) a.waitH = Math.max(0, (a.startedAt - a.arrivedAt) / H);
      if (a.releasedAt != null && su) a.detentionH = Math.max(0, (a.releasedAt - a.arrivedAt) / H - su.freeH);
    } else if (a.status === 'booked') {
      const s = shipOf(a.sid);
      if (now > a.end + MISSED_AFTER_H * H) a.status = 'missed';
      else if (s && !s.actualDelivery) {
        a.eta = Math.max(now, s.predictedEta);
        a.willMiss = a.eta > a.start + LATE_GRACE_MIN * MIN;
      }
    }
  }
  st.appts.sort((a, b) => a.start - b.start || a.dock - b.dock);
  return st;
}

export interface Proposal {
  kind: 'book' | 'move';
  sid: string;
  ref: string;
  site: string;
  eta: number;
  dock: number;
  start: number;
  /** the appointment to move, and where it sits now */
  apptId?: string;
  from?: { dock: number; start: number };
  /** the site is a client's own (a plant or a consignee): a move there is approved one at a time */
  clientSite: boolean;
}
export const isClientSite = (site: string) => LOC[site]?.kind === 'customer' || LOC[site]?.kind === 'plant';
export type ProposalQueue = 'all' | 'book' | 'move' | 'own-approval';
/** The book-or-move list by queue (#1898): to book, to move, moves at a client's own site that a
 *  person approves one at a time with a reason, or all. The same kind and client-site meanings the
 *  bulk book/move actions use, so the queues and those actions never disagree. */
export function filterProposals<T extends Pick<Proposal, 'kind' | 'clientSite'>>(list: readonly T[], queue: ProposalQueue): T[] {
  if (queue === 'all') return [...list];
  if (queue === 'own-approval') return list.filter((p) => p.kind === 'move' && p.clientSite);
  return list.filter((p) => p.kind === queue);
}
/** What to book and what to move, soonest first. Each proposal takes a different slot. */
export function proposals(st: DockState, ships: Iterable<ShipmentState>, now: number): Proposal[] {
  const out: Proposal[] = [];
  const taken = new Set<string>();
  const take = (site: string, p: { dock: number; start: number }) => taken.add(`${site}|${p.dock}|${p.start}`);
  const has = new Set(st.appts.filter((a) => a.status === 'booked' || a.status === 'arrived' || a.status === 'on dock').map((a) => a.sid));
  for (const a of st.appts.filter((x) => x.willMiss && x.eta != null).sort((x, y) => x.eta! - y.eta!)) {
    const p = freeSlot(st, a.site, a.eta!, a.id, taken);
    if (!p || (p.dock === a.dock && p.start === a.start)) continue;
    take(a.site, p);
    out.push({ kind: 'move', sid: a.sid, ref: a.ref, site: a.site, eta: a.eta!, ...p, apptId: a.id, from: { dock: a.dock, start: a.start }, clientSite: isClientSite(a.site) });
  }
  const open = [...ships].filter((s) => !s.actualDelivery && !has.has(s.id) && st.setup.has(s.plan.destination) && !unconfirmed(s, now)).sort((a, b) => a.predictedEta - b.predictedEta);
  for (const s of open) {
    const eta = Math.max(now, s.predictedEta);
    const p = freeSlot(st, s.plan.destination, eta, undefined, taken);
    if (!p) continue;
    take(s.plan.destination, p);
    out.push({ kind: 'book', sid: s.id, ref: s.plan.ref, site: s.plan.destination, eta, ...p, clientSite: isClientSite(s.plan.destination) });
  }
  return out;
}

const sorted = (a: number[]) => [...a].sort((x, y) => x - y);
/** The median with the range of the values ranked around the middle (the same rule as the metrics catalogue). */
function median(v: number[]): { value: number; lo: number; hi: number } | null {
  const s = sorted(v);
  if (!s.length) return null;
  const q = (p: number) => {
    const i = (s.length - 1) * p;
    const lo = Math.floor(i);
    return s[lo] + (s[Math.min(s.length - 1, lo + 1)] - s[lo]) * (i - lo);
  };
  const half = 0.98 * Math.sqrt(s.length); // 95% range on the rank of the median
  const lo = Math.max(0, Math.floor(s.length / 2 - half)),
    hi = Math.min(s.length - 1, Math.ceil(s.length / 2 + half));
  return { value: q(0.5), lo: s[lo], hi: s[hi] };
}
export interface SiteStats {
  site: string;
  handled: number; // appointments with a gate arrival in the period
  onTime: { k: number; n: number; value: number | null; lo: number; hi: number };
  wait: { value: number; lo: number; hi: number; n: number } | null; // hours
  detained: number;
  detentionH: number;
  missed: number;
}
export function siteStats(st: DockState, site: string, from: number, to: number): SiteStats {
  const a = st.appts.filter((x) => x.site === site && x.start >= from && x.start < to);
  const came = a.filter((x) => x.arrivedAt != null);
  const k = came.filter((x) => x.onTime).length;
  const [lo, hi] = wilson(k, came.length);
  const waits = came.filter((x) => x.waitH != null).map((x) => x.waitH!);
  const m = median(waits);
  const det = came.filter((x) => (x.detentionH ?? 0) > 0);
  return { site, handled: came.length, onTime: { k, n: came.length, value: came.length ? k / came.length : null, lo, hi }, wait: m ? { ...m, n: waits.length } : null, detained: det.length, detentionH: Math.round(det.reduce((s, x) => s + x.detentionH!, 0) * 10) / 10, missed: a.filter((x) => x.status === 'missed').length };
}
export interface DayView {
  slots: number[];
  rows: { dock: number; cells: (ApptState | null)[] }[];
  free: number;
  total: number;
}
/** One site day: docks down, slots across. Cancelled and missed appointments free their slot. */
export function dayView(st: DockState, site: string, t: number): DayView | null {
  const su = st.setup.get(site);
  if (!su) return null;
  const slots = slotsOf(su, dayStart(site, t));
  const at = new Map(st.appts.filter((a) => a.site === site && live(a)).map((a) => [`${a.dock}|${a.start}`, a]));
  const rows = Array.from({ length: su.docks }, (_, i) => ({ dock: i + 1, cells: slots.map((s) => at.get(`${i + 1}|${s}`) ?? null) }));
  const used = rows.reduce((n, r) => n + r.cells.filter(Boolean).length, 0);
  return { slots, rows, free: slots.length * su.docks - used, total: slots.length * su.docks };
}

// ---------- sample docks for the sandbox ----------
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/**
 * Made-up dock records for practice: a setup for every site shipments deliver to, past appointments with gate
 * times for deliveries of the last ten days, and appointments for half of what is on its way (booked against
 * the planned arrival, so some no longer fit the ETA). Sandbox only; the caller gates it and the events say `sample`.
 */
export function sampleDocks(ships: Iterable<ShipmentState>, now: number, seed = 11): DockEvent[] {
  const r = rng(seed);
  const all = [...ships].sort((a, b) => (a.id < b.id ? -1 : 1));
  const sites = [...new Set(all.map((s) => s.plan.destination))].filter((x) => LOC[x] && LOC[x].kind !== 'port' && LOC[x].kind !== 'airport').sort();
  if (!sites.length) return [];
  const setups: DockSetup[] = sites.map((site, i) => ({ site, docks: 2 + (i % 3), slotMin: 60, openFrom: 6, openTo: 22, freeH: 2 }));
  const st: DockState = { setup: new Map(setups.map((s) => [s.site, s])), appts: [], hasSample: true };
  const appts: Appt[] = [];
  const rows: Extract<DockEvent, { type: 'DOCK_GATE' }>['rows'] = [];
  const book = (s: ShipmentState, from: number) => {
    const p = freeSlot(st, s.plan.destination, from);
    if (!p) return null;
    const a: Appt = { id: `ap_${s.id}`, site: s.plan.destination, sid: s.id, ...p };
    appts.push(a);
    st.appts.push({ ...a, ref: s.plan.ref, end: p.start + 60 * MIN, status: 'booked', by: 'sample', moves: 0, willMiss: false });
    return a;
  };
  for (const s of all) {
    if (!st.setup.has(s.plan.destination)) continue;
    if (s.actualDelivery) {
      if (s.actualDelivery < now - 10 * D) continue;
      // the truck was booked for about when it came; most arrive near the slot, some late, a few wait long
      const a = book(s, s.actualDelivery - (0.5 + r() * 1.5) * H);
      if (!a) continue;
      const arrivedAt = a.start + Math.round((r() < 0.25 ? 35 + r() * 150 : -25 + r() * 45) * MIN);
      const startedAt = arrivedAt + Math.round((r() < 0.2 ? 60 + r() * 150 : 5 + r() * 35) * MIN);
      const releasedAt = startedAt + Math.round((35 + r() * 70) * MIN);
      if (releasedAt < now) rows.push({ apptId: a.id, arrivedAt, startedAt, releasedAt });
    } else if (r() < 0.5 && s.plannedEta > now - D) book(s, Math.max(now, s.plannedEta));
  }
  return [
    { type: 'DOCK_SETUP_SET', sites: setups, sample: true },
    { type: 'DOCK_BOOKED', appts, sample: true },
    { type: 'DOCK_GATE', rows, sample: true },
  ];
}
