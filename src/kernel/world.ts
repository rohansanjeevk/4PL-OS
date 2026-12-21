// The world model. One set of hidden physics drives the live simulator AND the training worlds the
// evolution engine learns from: port congestion that builds and clears, monsoon and festival seasons,
// Chinese New Year, peak season, strikes and outages, customs load, carriers with their own reliability
// (and honesty of their ETAs) that drifts over time, and air capacity crunches.
// Everything is a pure, random-access function of (seed, place, time): no state, any tab gets the same answer,
// and shipments that pass the same port at the same time feel the same congestion. That shared structure is
// what makes the data learnable: a smart module can read today's network and predict tomorrow's delays.
import { D, H } from './ids';
import { LOC, PARTIES } from './ref';
import type { FamilyId } from './eventfamily';

export interface WorldOpts {
  seed: number;
  monsoon: boolean;
  cny: boolean;
  peak: boolean;
  shocks: boolean;
  drift: boolean;
  /** 0.5 = calm, 1 = normal, 2 = chaotic */
  volatility: number;
}
export const DEFAULT_WORLD: WorldOpts = { seed: 2026, monsoon: true, cny: true, peak: true, shocks: true, drift: true, volatility: 1 };

export interface Shock {
  kind: 'Port strike' | 'Typhoon / storm' | 'Customs system outage' | 'Airport capacity crunch';
  loc: string;
  start: number;
  end: number;
  magnitudeH: number;
}

/** An event someone triggered in the simulator (or a what-if in the twin), layered on top of the world's own weather. */
export interface Overlay {
  id: string;
  kind: Shock['kind'];
  loc: string;
  start: number;
  end: number;
  magnitudeH: number;
  createdAt: number; // nobody can know about it before this
  fast?: boolean; // guided demo: carriers' revised schedules land in about a minute instead of 1 to 15
}

export type WorldEvent =
  | { type: 'WORLD_EVENT'; overlay: Overlay }
  | { type: 'WORLD_EVENT_ENDED'; overlayId: string; endedAt: number }
  | { type: 'RADAR_RAISED'; exceptionId: string }; // the moment the radar first warned about a shipment: starts its SLA clock

/** Security-pack family of each WorldEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const WORLD_EVENT_FAMILY: Record<WorldEvent['type'], FamilyId> = {
  WORLD_EVENT: 'radar',
  WORLD_EVENT_ENDED: 'radar',
  RADAR_RAISED: 'radar',
};

const strInt = new Map<string, number>();
const sid = (s: string) => {
  let v = strInt.get(s);
  if (v == null) {
    v = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) v = Math.imul(v ^ s.charCodeAt(i), 16777619);
    v >>>= 0;
    strInt.set(s, v);
  }
  return v;
};
function mix(a: number, b: number, c: number, d: number) {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul(c ^ 0x165667b1, 0x27d4eb2f) ^ Math.imul(d + 0x61c88647, 0x9e3779b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

const dayOfYear = (t: number) => {
  const d = new Date(t);
  return Math.floor((t - Date.UTC(d.getUTCFullYear(), 0, 1)) / D);
};
/** smooth bump: 1 in the middle of [a,b] days-of-year, 0 outside */
const season = (doy: number, a: number, b: number) => (doy < a || doy > b ? 0 : Math.sin((Math.PI * (doy - a)) / (b - a)));

export class World {
  readonly o: WorldOpts;
  readonly anchor: number;
  overlays: Overlay[] = [];
  private s: number;
  constructor(o: WorldOpts, anchor = Date.UTC(2026, 11, 1)) {
    this.o = o;
    this.anchor = anchor;
    this.s = o.seed >>> 0;
  }
  private u(key: string, i: number, j = 0) {
    return mix(this.s, sid(key), i, j);
  }
  /** autocorrelated noise in 0..1 with roughly `periodDays` memory */
  private smooth(key: string, t: number, periodDays: number) {
    const x = t / D / periodDays + this.u(key, -1) * 7;
    const i = Math.floor(x),
      f = x - i;
    const a = this.u(key, i),
      b = this.u(key, i + 1);
    return a + (b - a) * ((1 - Math.cos(Math.PI * f)) / 2);
  }
  private shockAt(kind: Shock['kind'], loc: string, t: number, blockDays: number, p: number, minD: number, maxD: number, minH: number, maxH: number): Shock | null {
    if (!this.o.shocks) return null;
    const day = t / D;
    const blk = Math.floor(day / blockDays);
    for (const b of [blk, blk - 1]) {
      const key = `${kind}:${loc}`;
      if (this.u(key, b, 1) > p * this.o.volatility) continue;
      const start = (b * blockDays + this.u(key, b, 2) * blockDays) * D;
      const end = start + (minD + this.u(key, b, 3) * (maxD - minD)) * D;
      if (t >= start && t < end) return { kind, loc, start, end, magnitudeH: minH + this.u(key, b, 4) * (maxH - minH) };
    }
    return null;
  }
  /** the triggered event bearing on this place and kind of step at time t, if any */
  overlayAt(kinds: Shock['kind'][], loc: string, t: number): Overlay | null {
    for (const o of this.overlays) if (o.loc === loc && t >= o.start && t < o.end && kinds.includes(o.kind)) return o;
    return null;
  }
  private overlayH(kinds: Shock['kind'][], loc: string, t: number) {
    const o = this.overlayAt(kinds, loc, t);
    if (!o) return 0;
    const f = (t - o.start) / (o.end - o.start);
    return o.magnitudeH * (f > 0.75 ? (1 - f) / 0.25 : 1); // a triggered event bites at once and eases off at the end
  }
  private shockShape(s: { start: number; end: number; magnitudeH: number }, t: number) {
    const f = (t - s.start) / (s.end - s.start);
    return s.magnitudeH * Math.min(1, f * 4) * (f > 0.7 ? (1 - f) / 0.3 : 1); // ramps up fast, clears slowly
  }

  /** expected extra hours of berth/yard congestion at a port at time t */
  port(loc: string, t: number) {
    const v = this.o.volatility;
    const base = 4 + this.u(`base:${loc}`, 0) * 22;
    let h = base * (0.35 + 1.3 * this.smooth(`port:${loc}`, t, 21)) * v + 10 * v * this.smooth(`portf:${loc}`, t, 4);
    const doy = dayOfYear(t);
    const c = LOC[loc]?.country;
    if (this.o.monsoon && c === 'IN') h += 24 * season(doy, 152, 270);
    if (this.o.peak) h += 14 * season(doy, 244, 335);
    if (this.o.cny && c === 'CN') h += 30 * season(doy, 26, 58);
    const s1 = this.shockAt('Port strike', loc, t, 60, 0.18, 3, 10, 50, 140);
    const s2 = this.shockAt('Typhoon / storm', loc, t, 45, c === 'CN' || c === 'SG' || c === 'IN' ? 0.2 : 0.08, 2, 5, 24, 72);
    if (s1) h += this.shockShape(s1, t);
    if (s2) h += this.shockShape(s2, t);
    return h + this.overlayH(['Port strike', 'Typhoon / storm'], loc, t);
  }
  /** probability that a container is rolled to the next weekly sailing */
  rollProb(loc: string, t: number) {
    let p = 0.015 + 0.15 * Math.min(1, this.port(loc, t) / 100);
    if (this.o.cny && LOC[loc]?.country === 'CN') p += 0.35 * season(dayOfYear(t), 18, 45);
    if (this.o.peak) p += 0.08 * season(dayOfYear(t), 244, 320);
    return Math.min(0.7, p);
  }
  /** expected extra customs dwell hours */
  customs(loc: string, t: number) {
    const base = 4 + this.u(`cbase:${loc}`, 0) * 14;
    let h = base * (0.4 + 1.2 * this.smooth(`cust:${loc}`, t, 14)) * this.o.volatility;
    const dom = new Date(t).getUTCDate();
    if (dom >= 27 || dom <= 2) h += 9; // month-end filing rush
    const s = this.shockAt('Customs system outage', loc, t, 50, 0.14, 1, 4, 30, 70);
    if (s) h += this.shockShape(s, t);
    return h + this.overlayH(['Customs system outage'], loc, t);
  }
  /** probability that air cargo is offloaded at the origin station */
  offloadProb(loc: string, t: number) {
    let p = 0.015 + 0.12 * this.smooth(`air:${loc}`, t, 10) * this.o.volatility;
    if (this.o.peak) p += 0.07 * season(dayOfYear(t), 250, 345);
    const s = this.shockAt('Airport capacity crunch', loc, t, 40, 0.15, 2, 6, 1, 1);
    if (s) p += 0.35;
    if (this.overlayAt(['Airport capacity crunch'], loc, t)) p += 0.45;
    return Math.min(0.85, p);
  }
  /** extra road hours from season, weekday and corridor conditions */
  road(from: string, to: string, t: number) {
    const india = LOC[from]?.country === 'IN';
    const doy = dayOfYear(t);
    let h = 3 * this.smooth(`road:${from}:${to}`, t, 7) * this.o.volatility;
    if (india && this.o.monsoon) h += 9 * season(doy, 180, 245);
    if (india && this.o.peak) h += 11 * season(doy, 290, 322); // Diwali freight rush
    const wd = new Date(t).getUTCDay();
    if (wd === 0) h += india ? 6 : 10; // Sunday: fewer drivers, closed docks abroad
    return h;
  }
  /** multiplier on delay for a carrier (1 = average); drifts, and one carrier deteriorates if drift is on */
  carrier(party: string, t: number) {
    let m = 0.7 + this.u(`carrier:${party}`, 0) * 0.75;
    m *= 0.85 + 0.3 * this.smooth(`carrierT:${party}`, t, 45);
    if (this.o.drift && party === this.decliner()) {
      const f = Math.max(0, Math.min(1, (t - (this.anchor - 120 * D)) / (60 * D)));
      m *= 1 + 0.8 * f;
    }
    return m;
  }
  /** share of a delay a carrier admits in its ETAs (1 = honest, 0.5 = reports half) */
  honesty(party: string) {
    return 0.45 + this.u(`honest:${party}`, 0) * 0.55;
  }
  decliner() {
    const pool = PARTIES.filter((p) => p.kind === 'ocean' || p.kind === 'road');
    return pool[Math.floor(this.u('decliner', 0) * pool.length)].id;
  }
  /** document quality by client: multiplies customs time and inspection risk */
  docRisk(clientId: string) {
    return ({ KES: 1, AUR: 0.6, NWA: 1.15, VEL: 1.7 } as Record<string, number>)[clientId] ?? 1;
  }
  /** shocks active over a window, for display */
  shocks(from: number, to: number): Shock[] {
    const out = new Map<string, Shock>();
    for (let t = from; t <= to; t += D)
      for (const l of Object.values(LOC)) {
        const c = l.country;
        const list = [
          l.kind === 'port' ? this.shockAt('Port strike', l.id, t, 60, 0.18, 3, 10, 50, 140) : null,
          l.kind === 'port' ? this.shockAt('Typhoon / storm', l.id, t, 45, c === 'CN' || c === 'SG' || c === 'IN' ? 0.2 : 0.08, 2, 5, 24, 72) : null,
          l.kind === 'port' || l.kind === 'airport' ? this.shockAt('Customs system outage', l.id, t, 50, 0.14, 1, 4, 30, 70) : null,
          l.kind === 'airport' ? this.shockAt('Airport capacity crunch', l.id, t, 40, 0.15, 2, 6, 1, 1) : null,
        ];
        for (const s of list) if (s) out.set(`${s.kind}:${s.loc}:${s.start}`, s);
      }
    for (const o of this.overlays) if (o.end >= from && o.start <= to) out.set(`ov:${o.id}`, { kind: o.kind, loc: o.loc, start: o.start, end: o.end, magnitudeH: o.magnitudeH });
    return [...out.values()].sort((a, b) => a.start - b.start);
  }
}

export const LIVE_WORLD = new World(DEFAULT_WORLD);
export const hoursToMs = (h: number) => h * H;
