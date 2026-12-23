// Digital twin. Simulates the future of every live shipment many times over and compares the futures with
// and without a hypothetical event. It learns how delays behave ONLY from reported milestones in the event
// log (how much each place and step adds, each carrier's habits, how far carriers' estimates miss), never
// from the simulator's hidden rules, so it runs unchanged on real data.
import { chargeFor, type LateCost } from './lateness';
import type { MilestoneCode, Mode, ShipmentState } from './types';
import { CLIENT, LOC } from './ref';
import { shipSla } from './sla';
import { D, H, rng } from './ids';
import { kindOf, type Incident, type IncidentKind } from './radar';
import type { Shock } from './world';
import { CUSTOMS_KEEP, DISCHARGE_KEEP, EXPRESS_CUT, type LeverKind } from './mitigate';

/** levers to evaluate: the second set of futures is the same futures with these pulled */
export type Mods = Map<string, { kind: LeverKind; legSeq: number }[]>;

// ---------------- what the log teaches ----------------
export interface StepModel {
  added: Map<string, Float32Array>; // hours a step adds, by place and carrier where there is enough history
  miss: Map<string, Float32Array>; // how far actuals land from the carrier's last estimate, by carrier
  absorb: Map<string, number>; // share of an incoming delay that handover slack soaks up at the start of the next leg
  fittedAt: number;
  observations: number;
  spread: number; // how much of the ordinary scatter between shipments to keep (tuned against outcomes)
}
const medCache = new WeakMap<Float32Array, number>();
const medOf = (a: Float32Array) => {
  let m = medCache.get(a);
  if (m == null) {
    const s = Float32Array.from(a).sort();
    m = s[s.length >> 1];
    medCache.set(a, m);
  }
  return m;
};
interface Row {
  a: number;
  t: number;
}
const push = (m: Map<string, Row[]>, k: string, a: number, t: number) => {
  const arr = m.get(k);
  if (arr) arr.push({ a, t });
  else m.set(k, [{ a, t }]);
};
/** calendar effects any operator would expect: Sundays on the road, month-end at customs */
const cal = (mode: Mode, code: MilestoneCode, due: number): string => {
  if (mode === 'road') return new Date(due).getUTCDay() === 0 ? '|sun' : '';
  if (code === 'CUSTOMS_CLEARED') {
    const d = new Date(due).getUTCDate();
    return d >= 27 || d <= 2 ? '|me' : '';
  }
  return '';
};
const wmean = (xs: number[], lo: number, hi: number) => (xs.length ? xs.reduce((s, x) => s + Math.min(hi, Math.max(lo, x)), 0) / xs.length : 0);

/** learn from everything reported in the `windowD` days before `t`, leaning towards the last few days */
export function fitSteps(ships: Iterable<ShipmentState>, t: number, windowD = 28): StepModel {
  const added = new Map<string, Row[]>();
  const miss = new Map<string, Row[]>();
  const hand = new Map<string, { prev: number; a: number }[]>();
  let n = 0;
  const from = t - windowD * D;
  for (const s of ships) {
    let prev = 0;
    s.legs.forEach((l, li) =>
      l.milestones.forEach((m, mi) => {
        if (m.act == null || m.act > t) return;
        const delay = (m.act - m.plannedAt) / H;
        if (m.act >= from) {
          const a = delay - prev;
          if (li > 0 && mi === 0) {
            const k = `${l.mode}|${m.code}`;
            const arr = hand.get(k);
            if (arr) arr.push({ prev, a });
            else hand.set(k, [{ prev, a }]);
          } else {
            const c = cal(l.mode, m.code, m.plannedAt + prev * H);
            push(added, `${l.mode}|${m.code}|${m.locationId}|${l.partyId}${c}`, a, m.act);
            push(added, `${l.mode}|${m.code}|${m.locationId}${c}`, a, m.act);
            push(added, `${l.mode}|${m.code}${c}`, a, m.act);
          }
          if (m.est != null) {
            const e = (m.act - m.est) / H;
            push(miss, `${l.partyId}|${m.code}`, e, m.act);
            push(miss, `${l.mode}|${m.code}`, e, m.act);
          }
          n++;
        }
        prev = delay;
      }),
    );
  }
  // handovers: how much of a late arrival the slack before the next leg absorbs (a slope fitted through the origin)
  const absorb = new Map<string, number>();
  const out = new Map<string, Float32Array>();
  for (const [k, rows] of hand) {
    let sxy = 0,
      sxx = 0;
    for (const r of rows)
      if (r.prev > 2) {
        sxy += r.prev * r.a;
        sxx += r.prev * r.prev;
      }
    const alpha = sxx > 0 ? Math.max(-0.9, Math.min(0, sxy / sxx)) : 0;
    absorb.set(k, alpha);
    out.set(`${k}|handover`, Float32Array.from(rows.map((r) => r.a - alpha * Math.max(0, r.prev))));
  }
  // conditions drift: keep the shape of the whole window but move its level to where the last 6 days have been
  for (const [k, rows] of added) {
    const xs = rows.map((r) => r.a).sort((x, y) => x - y);
    const lo = xs[Math.floor(xs.length * 0.05)],
      hi = xs[Math.floor(xs.length * 0.95)];
    const last10 = rows.filter((r) => r.t >= t - 10 * D).map((r) => r.a);
    if (last10.length >= 24) {
      // enough fresh evidence: today's conditions speak for themselves
      out.set(k, Float32Array.from(last10));
      continue;
    }
    const recent = rows.filter((r) => r.t >= t - 6 * D).map((r) => r.a);
    const shift = recent.length >= 8 ? Math.max(-30, Math.min(30, wmean(recent, lo, hi) - wmean(xs, lo, hi))) : 0;
    out.set(k, Float32Array.from(rows.map((r) => r.a + shift)));
  }
  const packMiss = new Map([...miss].map(([k, v]) => [k, Float32Array.from(v.map((r) => r.a))]));
  return { added: out, miss: packMiss, absorb, fittedAt: t, observations: n, spread: 1 };
}
const pickAdded = (M: StepModel, mode: Mode, code: MilestoneCode, loc: string, party: string, c: string): Float32Array | null => {
  for (const suffix of c ? [c, ''] : ['']) {
    const a = M.added.get(`${mode}|${code}|${loc}|${party}${suffix}`);
    if (a && a.length >= 12) return a;
    const b = M.added.get(`${mode}|${code}|${loc}${suffix}`);
    if (b && b.length >= 8) return b;
    const g = M.added.get(`${mode}|${code}${suffix}`);
    if (g && g.length >= 8) return g;
  }
  return M.added.get(`${mode}|${code}`) ?? null;
};
const pickMiss = (M: StepModel, mode: Mode, code: MilestoneCode, party: string): Float32Array | null => {
  const a = M.miss.get(`${party}|${code}`);
  if (a && a.length >= 10) return a;
  return M.miss.get(`${mode}|${code}`) ?? null;
};

// ---------------- the hypothetical ----------------
export interface Scenario {
  kind: Shock['kind'];
  loc: string;
  start: number;
  end: number;
  magnitudeH: number; // hours added per shipment at the peak
  /** when given, these replace the single shock above: several effects at once (see stress.ts) */
  effects?: Effect[];
}
/**
 * One way a stress scenario delays freight. Times are when the affected step would happen. Each shape is an
 * assumption stated on screen with the scenario, not a measurement.
 */
export type Effect =
  | { kind: 'port'; loc: string; start: number; end: number; hours: number } // berths and yards: arrivals and discharges slow, some sailings roll
  | { kind: 'customs'; loc: string; start: number; end: number; hours: number }
  | { kind: 'aircap'; loc: string; start: number; end: number } // freight offloaded: a day, sometimes two
  | { kind: 'canal'; a: string[]; b: string[]; start: number; end: number; hours: number } // sea legs between the two sets of countries that sail in the window go the long way round
  | { kind: 'road'; country: string; start: number; end: number; factor: number } // road legs in the country take this share longer
  | { kind: 'roadlegs'; legs: string[]; start: number; end: number; factor: number } // these road legs ("from>to"): the hours driven inside the window take this share longer (#418)
  | { kind: 'carrier'; party: string; start: number; end: number; hours: number }; // the carrier stops: its remaining legs wait to be rebooked
/** Where a vessel reaches the canal: about a third of the way through its sea passage. */
export const CANAL_SHARE = 0.35;
/** When a sea leg passes the canal: its departure (actual, revised or planned plus the delay known now) plus a third of its sea time. */
export function canalPassAt(l: { milestones: { code: MilestoneCode; plannedAt: number; act?: number; est?: number }[] }, driftH: number): number {
  const dep = l.milestones.find((x) => x.code === 'DEPARTED') ?? l.milestones[0];
  const arr = l.milestones.find((x) => x.code === 'ARRIVED') ?? l.milestones[l.milestones.length - 1];
  return (dep.act ?? dep.est ?? dep.plannedAt + Math.max(0, driftH) * H) + CANAL_SHARE * (arr.plannedAt - dep.plannedAt);
}
/** the extra hours one effect adds to one step */
function effectHours(e: Effect, st: Step, tm: number, u: number): number {
  if (e.kind === 'roadlegs') {
    // a truck on the road during the window, whenever it arrives: the overlap of the drive with the window
    if (st.mode !== 'road' || !st.legEnd || !e.legs.includes(`${st.fromL}>${st.toL}`)) return 0;
    const over = Math.min(tm, e.end) - Math.max(tm - st.transitH * H, e.start);
    return over > 0 ? e.factor * (over / H) * (0.6 + 0.8 * u) : 0;
  }
  if (tm < e.start || tm >= e.end + (e.kind === 'canal' ? e.hours * H : 0)) return 0;
  switch (e.kind) {
    case 'port':
      if (st.kd === 'port' && st.loc === e.loc) return e.hours * (st.code === 'ARRIVED' ? 0.75 + 0.5 * u : 0.25);
      if (st.kd === 'roll' && st.loc === e.loc) return u < 0.15 * Math.min(1, e.hours / 100) ? 168 : 0;
      return 0;
    case 'customs':
      return st.kd === 'customs' && st.loc === e.loc ? e.hours * (0.7 + 0.6 * u) * (st.mode === 'air' ? 0.4 : 1) : 0;
    case 'aircap':
      return st.kd === 'aircap' && st.loc === e.loc && u < 0.45 ? (u < 0.09 ? 48 : 24) : 0;
    case 'canal': {
      if (st.mode !== 'ocean' || st.code !== 'ARRIVED') return 0;
      const across = (e.a.includes(st.fromC) && e.b.includes(st.toC)) || (e.b.includes(st.fromC) && e.a.includes(st.toC));
      return across && st.departAt >= e.start && st.departAt < e.end ? e.hours * (0.9 + 0.2 * u) : 0;
    }
    case 'road':
      return st.mode === 'road' && st.legEnd && st.fromC === e.country ? e.factor * st.transitH * (0.6 + 0.8 * u) : 0;
    case 'carrier':
      return st.party === e.party && st.legEnd ? e.hours * (0.7 + 0.6 * u) : 0;
  }
}
/** extra hours a scenario adds to one step due at time tm. `u` is a uniform draw shared with the baseline run. */
function shockHours(sc: Scenario, kd: IncidentKind | null, mode: Mode, code: MilestoneCode, loc: string, tm: number, u: number): number {
  if (!kd || loc !== sc.loc || tm < sc.start || tm >= sc.end) return 0;
  const f = (tm - sc.start) / (sc.end - sc.start);
  const shape = f > 0.75 ? (1 - f) / 0.25 : 1;
  const port = sc.kind === 'Port strike' || sc.kind === 'Typhoon / storm';
  if (port && kd === 'port') return sc.magnitudeH * shape * (code === 'ARRIVED' ? 0.75 + 0.5 * u : 0.25);
  if (port && kd === 'roll') return u < 0.15 * Math.min(1, sc.magnitudeH / 100) ? 168 : 0;
  if (sc.kind === 'Customs system outage' && kd === 'customs') return sc.magnitudeH * shape * (0.7 + 0.6 * u) * (mode === 'air' ? 0.4 : 1);
  if (sc.kind === 'Airport capacity crunch' && kd === 'aircap') return u < 0.45 ? (u < 0.09 ? 48 : 24) : 0;
  return 0;
}

// ---------------- the futures ----------------
export interface Quant {
  pLate: number;
  p50: number; // delay at delivery, hours
  p90: number;
  /** delay at delivery at every 5% of the futures (21 values, 0% to 100%): enough to read the chance of any date */
  grid: number[];
}
export interface TwinShip {
  sid: string;
  ref: string;
  clientId: string;
  premium: boolean;
  plannedEta: number;
  base: Quant;
  scen: Quant;
  hit: boolean; // some future of this shipment passes through the scenario
  lateDays: { base: number; scen: number }; // expected days late beyond its allowance, across the futures
  ratePerDay: number; // the cost of a day late assumed for this shipment
  lateCost: LateCost; // what a late delivery costs on this shipment, with its parts
  exposure: { base: number; scen: number }; // expected cost of lateness across the futures, INR
}
export interface TwinResult {
  at: number;
  n: number;
  scenario: Scenario | null;
  ships: TwinShip[];
  lateBase: number[]; // late deliveries in each future
  lateScen: number[];
  costBaseRuns: number[]; // cost of lateness in each future, INR
  costScenRuns: number[];
  expBase: number;
  expScen: number;
  lateDaysBase: number; // expected total days late (beyond each shipment's allowance)
  lateDaysScen: number;
  costBase: number;
  costScen: number;
  byClient: { clientId: string; ships: number; base: number; scen: number }[];
  ms: number;
}
export interface CostModel {
  /** the shipment's own cost of lateness (kernel/lateness.ts); without it, the flat rate per tier below */
  of?: (s: ShipmentState) => LateCost;
  standard: number; // per day late, in INR
  premium: number;
}
export const DEFAULT_COST: CostModel = { standard: 18000, premium: 45000 };

interface Step {
  planned: number;
  kd: IncidentKind | null;
  mode: Mode;
  code: MilestoneCode;
  loc: string;
  estDelay: number | null;
  dist: Float32Array | null; // ordinary days
  distCal: Float32Array | null; // Sundays on the road, month-end at customs
  missDist: Float32Array | null;
  nowcast: number; // extra hours from an incident already under way there, at full strength
  alpha: number | null; // handover step: share of the incoming delay absorbed
  legSeq: number;
  legEnd: boolean;
  transitH: number; // planned duration of the leg
  party: string;
  fromC: string; // countries the leg runs between
  toC: string;
  fromL: string; // places the leg runs between
  toL: string;
  departAt: number; // for a sea leg, when it passes the canal (canalPassAt); otherwise when it departs
}
const quant = (a: Float32Array, thr: number): Quant => {
  const s = Float32Array.from(a).sort();
  let late = 0;
  for (let i = 0; i < s.length; i++) if (s[i] > thr) late++;
  const grid = Array.from({ length: 21 }, (_, i) => s[Math.min(s.length - 1, Math.round((i / 20) * (s.length - 1)))]);
  return { pLate: late / s.length, p50: s[Math.floor(s.length * 0.5)], p90: s[Math.floor(s.length * 0.9)], grid };
};

/**
 * `world`: effects assumed to happen in both futures, with and without the scenario or the levers (a weather warning
 * the ops room plans around, #456). They move the baseline too, so a move is priced against the same assumption.
 * `seedAt`: a shipment's place in the draws of an earlier, wider run (#834), so one shipment rerun alone with a lever
 * gets the same futures it had in that run and the difference is the lever alone.
 * `allow`: by shipment id, the hours after plan before it counts as late, where that is not the client's own allowance
 * (a rehearsal against a load's required date, #1188).
 */
export function runTwin(M: StepModel, own: ShipmentState[], t: number, sc: Scenario | null, incidents: Incident[] = [], n = 400, cost: CostModel = DEFAULT_COST, mods?: Mods, world?: Effect[], seedAt?: Record<string, number>, allow?: Record<string, number>): TwinResult {
  const t0 = performance.now();
  const hot = new Map<string, number>();
  // an incident the radar has just found is not in the learned levels yet; one that has run for days already is
  for (const i of incidents)
    if (i.kind !== 'carrier' && i.code) {
      const young = Math.max(0, 1 - (t - i.startedAt) / (4 * D));
      if (young > 0) for (const l of i.locs) hot.set(`${i.code}|${l}`, Math.max(hot.get(`${i.code}|${l}`) ?? 0, i.excessH * young));
    }
  const lateBase = new Array<number>(n).fill(0),
    lateScen = new Array<number>(n).fill(0),
    costBaseRuns = new Array<number>(n).fill(0),
    costScenRuns = new Array<number>(n).fill(0);
  const ships: TwinShip[] = [];
  let lateDaysBase = 0,
    lateDaysScen = 0,
    costBase = 0,
    costScen = 0;
  const live = own.filter((s) => !s.actualDelivery);
  live.forEach((s, si) => {
    // where it stands, and what is left
    let prev0 = 0;
    const steps: Step[] = [];
    // a step never reported but followed by one that was is a data gap, not something still to come
    let seen = 0,
      lastAct = -1;
    for (const l of s.legs)
      for (const m of l.milestones) {
        if (m.act != null) lastAct = seen;
        seen++;
      }
    let idx = -1;
    s.legs.forEach((l, li) =>
      l.milestones.forEach((m, mi) => {
        idx++;
        if (m.act != null) {
          prev0 = (m.act - m.plannedAt) / H;
          return;
        }
        if (idx < lastAct) return;
        const kd = kindOf(l.mode, m.code, mi === l.milestones.length - 1);
        const handover = li > 0 && mi === 0;
        steps.push({
          planned: m.plannedAt,
          kd,
          mode: l.mode,
          code: m.code,
          loc: m.locationId,
          estDelay: m.est != null ? (m.est - m.plannedAt) / H : null,
          dist: handover ? M.added.get(`${l.mode}|${m.code}|handover`) ?? null : pickAdded(M, l.mode, m.code, m.locationId, l.partyId, ''),
          distCal: handover ? null : l.mode === 'road' ? pickAdded(M, l.mode, m.code, m.locationId, l.partyId, '|sun') : m.code === 'CUSTOMS_CLEARED' ? pickAdded(M, l.mode, m.code, m.locationId, l.partyId, '|me') : null,
          missDist: pickMiss(M, l.mode, m.code, l.partyId),
          nowcast: kd ? hot.get(`${m.code}|${m.locationId}`) ?? 0 : 0,
          alpha: handover ? M.absorb.get(`${l.mode}|${m.code}`) ?? 0 : null,
          legSeq: l.seq,
          legEnd: mi === l.milestones.length - 1,
          transitH: (l.milestones[l.milestones.length - 1].plannedAt - l.milestones[0].plannedAt) / H,
          party: l.partyId,
          fromC: LOC[l.from]?.country ?? '',
          toC: LOC[l.to]?.country ?? '',
          fromL: l.from,
          toL: l.to,
          departAt: l.mode === 'ocean' ? canalPassAt(l, prev0) : (() => {
            const d = l.milestones.find((x) => x.code === 'DEPARTED') ?? l.milestones[0];
            return d.act ?? d.est ?? d.plannedAt + Math.max(0, prev0) * H;
          })(),
        });
      }),
    );
    if (!steps.length) return;
    const thr = allow?.[s.id] ?? shipSla(s).etaDriftH;
    const premium = CLIENT[s.plan.clientId]?.sla === 'premium';
    const lc: LateCost = cost.of?.(s) ?? { perDay: premium ? cost.premium : cost.standard, perLate: 0, parts: [], assumed: true };
    const rate = lc.perDay;
    const outB = new Float32Array(n),
      outS = new Float32Array(n);
    let hit = false;
    let dB = 0,
      dS = 0,
      cB = 0,
      cS = 0;
    const mine = mods?.get(s.id);
    for (let k = 0; k < n; k++) {
      const r = rng(((seedAt?.[s.id] ?? si) + 1) * 7919 + k * 104729 + 13);
      let b = prev0,
        c = prev0;
      for (const st of steps) {
        const u1 = r(),
          u2 = r();
        const overdue = (t - st.planned) / H; // it has not happened yet, so it is at least this late
        // baseline future
        let nb: number;
        let nc: number;
        const dd = st.distCal && cal(st.mode, st.code, st.planned + b * H) ? st.distCal : st.dist;
        let draw = dd ? dd[Math.floor(u1 * dd.length)] : 0;
        if (dd && M.spread !== 1) {
          // ordinary scatter is partly conditions shared by everyone that week, already in the level: do not count it twice
          const md = medOf(dd);
          if (Math.abs(draw - md) < 36) draw = md + M.spread * (draw - md);
        }
        if (st.estDelay != null) {
          nb = st.estDelay + (st.missDist ? st.missDist[Math.floor(u1 * st.missDist.length)] : 0);
          nc = nb + (c - b);
        } else if (st.alpha != null) {
          // handover: the same share of whatever delay arrives is absorbed in both worlds
          nb = b + st.alpha * Math.max(0, b) + draw;
          nc = c + st.alpha * Math.max(0, c) + draw;
        } else {
          const tm = st.planned + b * H;
          const fade = st.nowcast ? Math.exp(-Math.max(0, (tm - t) / D) / 7) : 0;
          nb = b + draw + st.nowcast * fade;
          nc = nb + (c - b);
        }
        if (nb < overdue) {
          const bump = overdue + -6 * Math.log(1 - u2 * 0.999) - nb;
          nb += bump;
          nc += bump;
        }
        if (world?.length) {
          // the assumed weather, in both futures, each at its own time of the step
          const at = (x: number) => (st.planned + x * H);
          nb += world.reduce((a, e) => a + effectHours(e, st, e.kind === 'canal' ? st.departAt : at(b), u2), 0);
          nc += world.reduce((a, e) => a + effectHours(e, st, e.kind === 'canal' ? st.departAt : at(c), u2), 0);
        }
        if (mine) {
          // levers pulled on this shipment, with the same strengths the operation would get
          const addC = nc - c;
          for (const g of mine) {
            if (g.legSeq !== st.legSeq) continue;
            if (g.kind === 'PRIORITY_CUSTOMS' && st.code === 'CUSTOMS_CLEARED' && addC > 0) nc = c + addC * CUSTOMS_KEEP;
            else if (g.kind === 'HOT_BOX' && st.code === 'DISCHARGED' && addC > 0) nc = c + addC * DISCHARGE_KEEP;
            else if (g.kind === 'EXPRESS_ROAD' && st.mode === 'road' && st.legEnd) nc -= EXPRESS_CUT * st.transitH * Math.max(0, Math.min(1, (st.planned + c * H - t) / (st.transitH * H)));
          }
          if (nc < overdue) nc = overdue;
        }
        // the scenario, on the same draws, so the difference between the two futures is the scenario alone
        if (sc) {
          const tm = st.planned + c * H;
          const add = sc.effects ? sc.effects.reduce((a, e) => a + effectHours(e, st, e.kind === 'canal' ? st.departAt : tm, u2), 0) : shockHours(sc, st.kd, st.mode, st.code, st.loc, tm, u2);
          if (add > 0) {
            nc += add;
            hit = true;
          }
        }
        b = nb;
        c = nc;
      }
      outB[k] = b;
      outS[k] = c;
      if (b > thr) dB += (b - thr) / 24;
      if (c > thr) dS += (c - thr) / 24;
      if (b > thr) {
        lateBase[k]++;
        lateDaysBase += (b - thr) / 24;
        const x = chargeFor(lc, (b - thr) / 24);
        costBase += x;
        costBaseRuns[k] += x;
        cB += x;
      }
      if (c > thr) {
        lateScen[k]++;
        lateDaysScen += (c - thr) / 24;
        const x = chargeFor(lc, (c - thr) / 24);
        costScen += x;
        costScenRuns[k] += x;
        cS += x;
      }
    }
    ships.push({ sid: s.id, ref: s.plan.ref, clientId: s.plan.clientId, premium, plannedEta: s.plannedEta, base: quant(outB, thr), scen: quant(outS, thr), hit, lateDays: { base: dB / n, scen: dS / n }, ratePerDay: rate, lateCost: lc, exposure: { base: cB / n, scen: cS / n } });
  });
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
  const clients = new Map<string, { clientId: string; ships: number; base: number; scen: number }>();
  for (const s of ships) {
    const c = clients.get(s.clientId) ?? { clientId: s.clientId, ships: 0, base: 0, scen: 0 };
    c.ships++;
    c.base += s.base.pLate;
    c.scen += s.scen.pLate;
    clients.set(s.clientId, c);
  }
  return {
    at: t,
    n,
    scenario: sc,
    ships,
    lateBase,
    lateScen,
    costBaseRuns,
    costScenRuns,
    expBase: mean(lateBase),
    expScen: mean(lateScen),
    lateDaysBase: lateDaysBase / n,
    lateDaysScen: lateDaysScen / n,
    costBase: costBase / n,
    costScen: costScen / n,
    byClient: [...clients.values()].sort((a, b) => b.scen - b.base - (a.scen - a.base)),
    ms: Math.round(performance.now() - t0),
  };
}

// ---------------- is it any good? ----------------
export interface Calibration {
  asOfDaysAgo: number;
  n: number;
  buckets: { lo: number; hi: number; n: number; predicted: number; actual: number }[];
  brier: number;
  brierNaive: number; // always predicting the overall late rate
  skill: number; // 1 - brier / brierNaive
  baseRate: number;
  etaErrH: number; // median absolute error of the P50 delivery estimate
  etaErrBuiltinH: number; // the same for the built-in "carry the delay forward" estimate
  coverage90: number; // share of deliveries that landed at or before the P90
}

/** Run the twin as it would have run `daysAgo` days back, then compare with what has happened since. */
export function calibrate(then: ShipmentState[], nowById: Map<string, ShipmentState>, tThen: number, incidentsThen: Incident[], daysAgo: number, spread = 1): Calibration {
  const M = fitSteps(then, tThen);
  M.spread = spread;
  const inFlight = then.filter((s) => !s.actualDelivery && s.legs[0].milestones[0].act != null);
  const res = runTwin(M, inFlight, tThen, null, incidentsThen, 150);
  const rows: { p: number; late: number; p50: number; p90: number; actual: number; builtin: number; delivered: boolean }[] = [];
  const thenById = new Map(then.map((x) => [x.id, x]));
  const tNow = tThen + daysAgo * D;
  for (const r of res.ships) {
    const out = nowById.get(r.sid);
    const s0 = thenById.get(r.sid)!;
    // score only shipments whose outcome is certain by now: planned to deliver at least 3 days ago.
    // (Scoring whatever happens to have been delivered would leave the late ones out and flatter nobody.)
    if (!out || out.plannedEta > tNow - 3 * D) continue;
    if (s0.plannedEta + shipSla(s0).etaDriftH * H <= tThen) continue; // already late back then: nothing to forecast
    const delivered = out.actualDelivery != null;
    const actual = delivered ? (out.actualDelivery! - out.plannedEta) / H : (tNow - out.plannedEta) / H; // still out: at least this late
    rows.push({ p: r.base.pLate, late: actual > shipSla(out).etaDriftH ? 1 : 0, p50: r.base.p50, p90: r.base.p90, actual, builtin: s0.driftH, delivered });
  }
  const n = rows.length || 1;
  const baseRate = rows.reduce((a, r) => a + r.late, 0) / n;
  const brier = rows.reduce((a, r) => a + (r.p - r.late) ** 2, 0) / n;
  const brierNaive = rows.reduce((a, r) => a + (baseRate - r.late) ** 2, 0) / n;
  const med = (xs: number[]) => {
    const a = [...xs].sort((x, y) => x - y);
    return a.length ? a[Math.floor(a.length / 2)] : 0;
  };
  const edges = [0, 0.1, 0.3, 0.5, 0.7, 0.9, 1.0001];
  const buckets = edges.slice(0, -1).map((lo, i) => {
    const hi = edges[i + 1];
    const b = rows.filter((r) => r.p >= lo && r.p < hi);
    return { lo, hi: Math.min(1, hi), n: b.length, predicted: b.length ? b.reduce((a, r) => a + r.p, 0) / b.length : 0, actual: b.length ? b.reduce((a, r) => a + r.late, 0) / b.length : 0 };
  });
  return {
    asOfDaysAgo: daysAgo,
    n: rows.length,
    buckets,
    brier,
    brierNaive,
    skill: brierNaive > 0 ? 1 - brier / brierNaive : 0,
    baseRate,
    etaErrH: med(rows.filter((r) => r.delivered).map((r) => Math.abs(r.p50 - r.actual))),
    etaErrBuiltinH: med(rows.filter((r) => r.delivered).map((r) => Math.abs(r.builtin - r.actual))),
    coverage90: rows.filter((r) => r.actual <= r.p90).length / n,
  };
}
