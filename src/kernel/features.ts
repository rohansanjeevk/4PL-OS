// Plain-data feature snapshots handed to self-written modules. No functions, no references:
// the sandbox sees only what is listed here.
import type { Mode, ShipmentState } from './types';
import { MODE_SLA } from './sla';
import { H, D } from './ids';
import { primaryMode } from './analytics';
import { CLIENT } from './ref';

export interface LaneStats {
  n: number;
  medianH: number;
  p75H: number;
  lateShare: number;
}
export interface CarrierStats {
  n: number;
  onTimePct: number;
  avgDelayH: number;
}

export interface Features {
  ref: string;
  lane: string;
  mode: Mode;
  modes: Mode[];
  carriers: string[];
  clientTier: string;
  plannedTotalH: number; // planned door-to-door duration
  plannedRemainingH: number; // planned delivery minus now
  fractionDone: number; // share of milestones reported
  carriedDelayH: number; // the built-in predictor's delay (predicted - planned)
  lastActDelayH: number | null; // delay at the most recent reported milestone
  estDelayH: number | null; // carrier's latest estimate for a future milestone, as delay
  lastEventAgeH: number;
  overdue: { code: string; mode: Mode; lateH: number }[]; // planned milestones past due with nothing reported
  disruptions: string[];
  customsDwellH: number | null;
  ewayHoursLeft: number | null;
  currentLegMode: Mode;
  lateThresholdH: number; // the fixed definition of "late" for this shipment's mode
  laneStats: LaneStats;
  carrierStats: CarrierStats;
  hourOfDay: number;
  dayOfWeek: number;
  month: number; // 1-12
  dayOfYear: number;
  route: { code: string; mode: Mode; loc: string; inH: number; net7dH: number | null; netN: number }[]; // remaining steps, with what the network saw there in the last 7 days
  carrierRecent14d: { addedH: number | null; n: number };
}

const median = (a: number[]) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const q = (a: number[], p: number) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor((s.length - 1) * p))];
};

/** History stats built only from shipments delivered before `asOf` (no peeking at the future). */
export function historyStats(delivered: ShipmentState[], asOf: number) {
  const lanes = new Map<string, number[]>();
  const carriers = new Map<string, { n: number; ok: number; delay: number }>();
  for (const s of delivered) {
    if (!s.actualDelivery || s.actualDelivery > asOf) continue;
    const lane = s.plan.sim?.profile ?? 'Manual';
    const d = (s.actualDelivery - s.plannedEta) / H;
    lanes.set(lane, [...(lanes.get(lane) ?? []), d]);
    for (const l of s.legs) {
      const end = l.milestones[l.milestones.length - 1];
      if (end.act == null || end.act > asOf) continue;
      const c = carriers.get(l.partyId) ?? { n: 0, ok: 0, delay: 0 };
      const ld = (end.act - end.plannedAt) / H;
      c.n++;
      if (ld <= MODE_SLA[l.mode].etaDriftH) c.ok++;
      c.delay += Math.max(0, ld);
      carriers.set(l.partyId, c);
    }
  }
  const laneStats = new Map<string, LaneStats>();
  for (const [k, v] of lanes) {
    const lim = 24;
    laneStats.set(k, { n: v.length, medianH: +median(v).toFixed(1), p75H: +q(v, 0.75).toFixed(1), lateShare: +(v.filter((x) => x > lim).length / v.length).toFixed(2) });
  }
  const carrierStats = new Map<string, CarrierStats>();
  for (const [k, c] of carriers) carrierStats.set(k, { n: c.n, onTimePct: +(c.ok / c.n).toFixed(2), avgDelayH: +(c.delay / c.n).toFixed(1) });
  return { laneStats, carrierStats };
}

/** History stats memoised per day over a trailing window, so replaying thousands of shipments stays fast. */
export class HistCache {
  private sorted: ShipmentState[];
  private memo = new Map<number, ReturnType<typeof historyStats>>();
  private windowDays: number;
  constructor(delivered: ShipmentState[], windowDays = 120) {
    this.windowDays = windowDays;
    this.sorted = delivered.filter((s) => s.actualDelivery).sort((a, b) => a.actualDelivery! - b.actualDelivery!);
  }
  at(asOf: number) {
    const day = Math.floor(asOf / D);
    let v = this.memo.get(day);
    if (!v) {
      const end = (day + 1) * D,
        start = end - this.windowDays * D;
      let lo = 0,
        hi = this.sorted.length;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (this.sorted[m].actualDelivery! < start) lo = m + 1;
        else hi = m;
      }
      const win: ShipmentState[] = [];
      for (let i = lo; i < this.sorted.length && this.sorted[i].actualDelivery! <= day * D; i++) win.push(this.sorted[i]);
      v = historyStats(win, day * D);
      this.memo.set(day, v);
    }
    return v;
  }
}

interface Obs {
  t: number;
  added: number;
}
/** What the whole network observed: delay added at each place/step and by each carrier, by time it became known. */
export class NetIndex {
  private byKey = new Map<string, Obs[]>();
  constructor(ships: Iterable<ShipmentState>) {
    const push = (k: string, o: Obs) => {
      let a = this.byKey.get(k);
      if (!a) this.byKey.set(k, (a = []));
      a.push(o);
    };
    for (const s of ships) {
      let prev = 0;
      for (const l of s.legs)
        for (const m of l.milestones) {
          if (m.act == null) continue;
          const delay = (m.act - m.plannedAt) / H;
          const o = { t: m.act + 6 * H, added: delay - prev }; // known a few hours after it happened
          prev = delay;
          push(`${m.locationId}|${m.code}`, o);
          push(`c|${l.partyId}`, o);
        }
    }
    for (const a of this.byKey.values()) a.sort((x, y) => x.t - y.t);
  }
  query(key: string, from: number, to: number): { mean: number | null; n: number } {
    const a = this.byKey.get(key);
    if (!a) return { mean: null, n: 0 };
    let lo = 0,
      hi = a.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (a[m].t <= from) lo = m + 1;
      else hi = m;
    }
    let sum = 0,
      n = 0;
    for (let i = lo; i < a.length && a[i].t <= to; i++) {
      sum += a[i].added;
      n++;
    }
    return { mean: n ? +(sum / n).toFixed(1) : null, n };
  }
}

export interface FeatureCtx {
  hc: HistCache;
  net: NetIndex;
}

export function features(s: ShipmentState, now: number, ctx: FeatureCtx): Features {
  const hist = ctx.hc.at(now);
  const tier = CLIENT[s.plan.clientId]?.sla ?? 'standard';
  const all = s.legs.flatMap((l) => l.milestones.map((m) => ({ m, l })));
  const done = all.filter((x) => x.m.act != null);
  const lastAct = [...all].reverse().find((x) => x.m.act != null);
  const futureEst = all.find((x) => x.m.act == null && x.m.est != null);
  const cur = s.legs.find((l) => l.seq === s.currentLeg) ?? s.legs[0];
  const lane = s.plan.sim?.profile ?? 'Manual';
  const carriers = [...new Set(s.legs.map((l) => l.partyId))];
  const cs = carriers.map((c) => hist.carrierStats.get(c)).filter(Boolean) as CarrierStats[];
  const customsLeg = s.legs.find((l) => l.milestones.some((m) => m.code === 'CUSTOMS_CLEARED' && m.act == null) && l.milestones.some((m) => (m.code === 'DISCHARGED' || m.code === 'ARRIVED') && m.act != null));
  const arr = customsLeg?.milestones.find((m) => (m.code === 'DISCHARGED' || m.code === 'ARRIVED') && m.act != null)?.act;
  const ewayLeg = s.legs.find((l) => typeof l.details.ewayExpiresAt === 'number' && l.milestones[l.milestones.length - 1].act == null);
  const d = new Date(now);
  const mode = primaryMode(s);
  return {
    ref: s.plan.ref,
    lane,
    mode,
    modes: s.modes,
    carriers,
    clientTier: tier,
    plannedTotalH: +((s.plannedEta - all[0].m.plannedAt) / H).toFixed(1),
    plannedRemainingH: +((s.plannedEta - now) / H).toFixed(1),
    fractionDone: +(done.length / all.length).toFixed(2),
    carriedDelayH: +((s.predictedEta - s.plannedEta) / H).toFixed(1),
    lastActDelayH: lastAct ? +((lastAct.m.act! - lastAct.m.plannedAt) / H).toFixed(1) : null,
    estDelayH: futureEst ? +((futureEst.m.est! - futureEst.m.plannedAt) / H).toFixed(1) : null,
    lastEventAgeH: +((now - s.lastEventAt) / H).toFixed(1),
    overdue: all.filter((x) => x.m.act == null && x.m.plannedAt < now).slice(0, 4).map((x) => ({ code: x.m.code, mode: x.l.mode, lateH: +((now - x.m.plannedAt) / H).toFixed(1) })),
    disruptions: s.disruptions.map((x) => x.kind),
    customsDwellH: arr ? +((now - arr) / H).toFixed(1) : null,
    ewayHoursLeft: ewayLeg ? +(((ewayLeg.details.ewayExpiresAt as number) - now) / H).toFixed(1) : null,
    currentLegMode: cur.mode,
    lateThresholdH: MODE_SLA[mode].etaDriftH,
    laneStats: hist.laneStats.get(lane) ?? { n: 0, medianH: 0, p75H: 0, lateShare: 0 },
    carrierStats: cs.length ? { n: cs.reduce((a, c) => a + c.n, 0), onTimePct: +(cs.reduce((a, c) => a + c.onTimePct, 0) / cs.length).toFixed(2), avgDelayH: +(cs.reduce((a, c) => a + c.avgDelayH, 0) / cs.length).toFixed(1) } : { n: 0, onTimePct: 0.82, avgDelayH: 0 },
    hourOfDay: d.getUTCHours(),
    dayOfWeek: d.getUTCDay(),
    month: d.getUTCMonth() + 1,
    dayOfYear: Math.floor((now - Date.UTC(d.getUTCFullYear(), 0, 1)) / D),
    route: s.legs
      .flatMap((l) => l.milestones.filter((m) => m.act == null).map((m) => ({ m, l })))
      .slice(0, 8)
      .map(({ m, l }) => {
        const q = ctx.net.query(`${m.locationId}|${m.code}`, now - 7 * D, now);
        return { code: m.code, mode: l.mode, loc: m.locationId, inH: +((m.plannedAt - now) / H).toFixed(1), net7dH: q.mean, netN: q.n };
      }),
    carrierRecent14d: (() => {
      const q = ctx.net.query(`c|${cur.partyId}`, now - 14 * D, now);
      return { addedH: q.mean, n: q.n };
    })(),
  };
}

export const FEATURE_DOC = `Features (all plain numbers/strings; hours are hours, delays are positive when late):
ref, lane (route profile id), mode ('ocean'|'air'|'road'|'warehouse' = main mode), modes[], carriers[] (party ids), clientTier ('standard'|'premium'),
plannedTotalH, plannedRemainingH (planned delivery minus now; negative = planned delivery already passed),
fractionDone (0..1 share of milestones reported), carriedDelayH (the built-in predictor's delay at delivery),
lastActDelayH (delay at the latest reported milestone, or null), estDelayH (carrier's latest estimate as delay, or null),
lastEventAgeH, overdue[] ({code, mode, lateH} planned milestones past due with nothing reported),
disruptions[] (kinds reported so far), customsDwellH (hours in customs so far, or null), ewayHoursLeft (or null),
currentLegMode, lateThresholdH (delivery later than this many hours past plan counts as LATE for this mode),
laneStats {n, medianH, p75H, lateShare} from earlier deliveries on this lane, carrierStats {n, onTimePct, avgDelayH},
hourOfDay, dayOfWeek (UTC), month (1-12), dayOfYear,
route[] (up to 8 remaining planned steps: {code, mode, loc, inH = hours until planned, net7dH = mean delay ADDED at this exact place+step by other shipments in the last 7 days (null if none), netN = how many}),
carrierRecent14d {addedH = mean delay added per step by the current leg's carrier across the network in the last 14 days, n}.
The network fields are live intelligence: congestion, outages and seasons show up there before they hit this shipment.`;

export { D };
