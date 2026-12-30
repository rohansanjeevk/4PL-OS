// Analytics: KPIs computed from the same projections the rest of the OS uses.
import type { ExceptionState, Mode, ShipmentState } from './types';
import type { InvoiceState, LegContract } from './audit';
import type { LoadState, OrderState } from './orders';
import { conv } from './audit';
import { shipSla, legSla } from './sla';
import { distanceKm } from './sim';
import { profileLabel } from './lanes';
import { sortedNums } from './stats';
import { D, H } from './ids';
import { canonicalRef } from './ref';

export interface Filter {
  from: number;
  to: number;
  client?: string;
  mode?: Mode;
}

/** The analytics date window on the projections' coarse 5-minute clock (#1665): the 20-second screen tick
 *  must not recompute every figure, so the window only moves when the coarse slot does. It ends at the end of
 *  the current slot, so anything recorded up to now (an invoice simulated a minute ago) is inside it. */
export function analyticsWindow(range: string, now: number): { from: number; to: number } {
  const to = Math.floor(now / 300_000) * 300_000 + 300_000;
  const from = range === 'mtd' ? new Date(new Date(to).getFullYear(), new Date(to).getMonth(), 1).getTime() : to - Number(range) * D;
  return { from, to };
}

export const primaryMode = (s: ShipmentState): Mode => (s.modes.includes('ocean') ? 'ocean' : s.modes.includes('air') ? 'air' : s.modes.includes('road') ? 'road' : 'warehouse');

/** On time = delivered within the mode's grace of plan, or by the order's required date when the shipment came from an order. */
export function onTime(s: ShipmentState, required?: number) {
  if (!s.actualDelivery) return false;
  if (required) return s.actualDelivery <= required;
  return s.actualDelivery - s.plannedEta <= shipSla(s).etaDriftH * H;
}

export interface Analytics {
  delivered: ShipmentState[];
  otif: number; // 0..1
  onTimeN: number;
  medianDelayH: number;
  weekly: { start: number; delivered: number; onTime: number; pct: number | null }[];
  lanes: { lane: string; n: number; p25: number; p50: number; p75: number }[];
  cost: { mode: Mode; unit: string; value: number; n: number; total: number }[];
  costTotalInr: number;
  costPerKg: number;
  carriers: { partyId: string; mode: Mode; weeks: (number | null)[]; legs: number; onTime: number }[];
  exc: { rule: string; n: number }[];
  ackMedianH: number | null;
  resolveMedianH: number | null;
  excOpened: number;
  overbilledInr: number;
  recoveredInr: number;
  invoicesN: number;
}

const median = (a: number[]) => {
  if (!a.length) return NaN;
  const s = sortedNums(a);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const q = (s: ArrayLike<number>, p: number) => {
  if (!s.length) return NaN;
  const i = (s.length - 1) * p;
  const lo = Math.floor(i);
  return s[lo] + (s[Math.min(s.length - 1, lo + 1)] - s[lo]) * (i - lo);
};
const TEU: Record<string, number> = { '20GP': 1, '40GP': 2, '40HC': 2 };

export function compute(
  f: Filter,
  shipments: Map<string, ShipmentState>,
  exceptions: ExceptionState[],
  invoices: InvoiceState[],
  contractFor: (sid: string, seq: number) => LegContract,
  orders: Map<string, OrderState>,
  loads: Map<string, LoadState>,
): Analytics {
  // one pass for the shipments in scope and those delivered in range (#1472)
  const all: ShipmentState[] = [];
  const delivered: ShipmentState[] = [];
  for (const s of shipments.values()) {
    if ((f.client && s.plan.clientId !== f.client) || (f.mode && !s.modes.includes(f.mode))) continue;
    all.push(s);
    if (s.actualDelivery && s.actualDelivery >= f.from && s.actualDelivery < f.to) delivered.push(s);
  }
  // required dates from orders, via the load that booked the shipment
  const required = new Map<string, number>();
  for (const l of loads.values()) {
    if (!l.shipmentId) continue;
    let req = Infinity;
    for (const id of l.orderIds) req = Math.min(req, orders.get(id)?.requiredAt ?? Infinity);
    required.set(l.shipmentId, req);
  }

  // weekly buckets (Monday starts, local)
  const weekStart = (t: number) => {
    const d = new Date(t);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return d.getTime();
  };
  const weeks: number[] = [];
  for (let w = weekStart(f.from); w < f.to; w += 7 * D) weeks.push(w);
  const weekIdx = (t: number) => {
    let wi = Math.floor((t - weeks[0]) / (7 * D));
    while (wi > 0 && t < weeks[wi]) wi--;
    while (wi < weeks.length - 1 && t >= weeks[wi] + 7 * D) wi++;
    return wi >= 0 && wi < weeks.length && t >= weeks[wi] && t < weeks[wi] + 7 * D ? wi : -1;
  };
  const weekly = weeks.map((start) => ({ start, delivered: 0, onTime: 0, pct: null as number | null }));
  // on-time, delays, week buckets and transit variance by lane in one pass
  // over the delivered shipments (#1472), each in delivered order as before
  const ot: ShipmentState[] = [];
  const delays: number[] = [];
  const byLane = new Map<string, number[]>();
  // SLA drift allowances repeat by client and lane (#1472): shipSla/legSla
  // still define each value, cached here for this one compute pass, since
  // neither allowance can change while it runs
  type DriftCache = Map<string, Map<string, Map<string, Map<string | null, number>>>>;
  const driftOf = (cache: DriftCache, k1: string, k2: string, k3: string, k4: string | null, fill: () => number) => {
    let m2 = cache.get(k1);
    if (!m2) cache.set(k1, (m2 = new Map()));
    let m3 = m2.get(k2);
    if (!m3) m2.set(k2, (m3 = new Map()));
    let m4 = m3.get(k3);
    if (!m4) m3.set(k3, (m4 = new Map()));
    let v = m4.get(k4);
    if (v == null) m4.set(k4, (v = fill()));
    return v;
  };
  const shipDrift: DriftCache = new Map();
  for (const s of delivered) {
    const req = required.get(s.id);
    // onTime's rule, with the shipment's drift allowance cached as above
    let good: boolean;
    if (req && Number.isFinite(req)) good = s.actualDelivery! <= req;
    else {
      const main = primaryMode(s);
      const leg = s.legs.find((l) => l.mode === main);
      const drift = driftOf(shipDrift, s.plan.clientId, main, leg?.from ?? '', leg ? leg.to : null, () => shipSla(s).etaDriftH);
      good = s.actualDelivery! - s.plannedEta <= drift * H;
    }
    if (good) ot.push(s);
    const delayH = (s.actualDelivery! - s.plannedEta) / H;
    delays.push(delayH);
    const wi = weekIdx(s.actualDelivery!);
    if (wi >= 0) {
      weekly[wi].delivered++;
      if (good) weekly[wi].onTime++;
    }
    const k = s.plan.sim?.profile ?? 'Manual';
    const arr = byLane.get(k);
    if (arr) arr.push(delayH);
    else byLane.set(k, [delayH]);
  }
  for (const w of weekly) w.pct = w.delivered ? w.onTime / w.delivered : null;
  const lanes = [...byLane.entries()].map(([lane, v]) => { const sorted = sortedNums(v); return { lane: profileLabel(lane), n: v.length, p25: q(sorted, 0.25), p50: q(sorted, 0.5), p75: q(sorted, 0.75) }; }).sort((a, b) => b.p50 - a.p50);

  // unit costs from the contract basis of delivered legs
  const acc: Record<Mode, { cost: number; units: number; n: number }> = { ocean: { cost: 0, units: 0, n: 0 }, air: { cost: 0, units: 0, n: 0 }, road: { cost: 0, units: 0, n: 0 }, warehouse: { cost: 0, units: 0, n: 0 } };
  let costTotal = 0;
  let kgTotal = 0;
  const kmByLane = new Map<string, Map<string, number>>(); // road lanes repeat (#1472)
  for (const s of delivered) {
    let sc = 0;
    for (const l of s.legs) {
      const c = contractFor(s.id, l.seq);
      if (c.source === 'none') continue;
      let inr = 0;
      for (const x of c.expected) inr += conv(x.amount, x.ccy, 'INR');
      sc += inr;
      const a = acc[l.mode];
      a.cost += inr;
      a.n++;
      if (l.mode === 'ocean') a.units += TEU[String(l.details.equipment ?? '40HC')] ?? 2;
      else if (l.mode === 'air') a.units += s.plan.weightKg;
      else if (l.mode === 'road') {
        let byTo = kmByLane.get(l.from);
        if (!byTo) kmByLane.set(l.from, (byTo = new Map()));
        let km = byTo.get(l.to);
        if (km == null) byTo.set(l.to, (km = distanceKm(l.from, l.to)));
        a.units += km;
      } else a.units += Number(l.details.pallets ?? 10);
    }
    if (sc > 0) {
      costTotal += sc;
      kgTotal += s.plan.weightKg;
    }
  }
  const cost = (
    [
      ['ocean', 'per TEU'],
      ['air', 'per chargeable kg'],
      ['road', 'per km'],
      ['warehouse', 'per pallet'],
    ] as [Mode, string][]
  )
    .filter(([m]) => acc[m].n)
    .map(([m, unit]) => ({ mode: m, unit, value: acc[m].cost / Math.max(1, acc[m].units), n: acc[m].n, total: acc[m].cost }));

  // carrier on-time by week (legs finishing in range)
  const legRows = new Map<string, { mode: Mode; w: { n: number; ok: number }[]; legs: number; ok: number }>();
  const legDrift: DriftCache = new Map();
  const canonical = new Map<string, string>(); // carriers are few; canonicalRef walks aliases per call (#1472)
  for (const s of all)
    for (const l of s.legs) {
      const end = l.milestones[l.milestones.length - 1];
      if (end.act == null || end.act < f.from || end.act >= f.to) continue;
      let cp = canonical.get(l.partyId);
      if (cp == null) canonical.set(l.partyId, (cp = canonicalRef('party', l.partyId))); // merged duplicates group under the canonical carrier (#727)
      // get-or-create without building the week buckets for a carrier already
      // seen (#1472: the fallback object was built for every leg)
      let r = legRows.get(cp);
      if (!r) legRows.set(cp, (r = { mode: l.mode, w: weeks.map(() => ({ n: 0, ok: 0 })), legs: 0, ok: 0 }));
      const wi = weekIdx(end.act!);
      // legOnTime's rule (the leg has finished, checked above), drift cached
      const good = (end.act - end.plannedAt) / H <= driftOf(legDrift, l.mode, l.from, l.to, null, () => legSla(l).etaDriftH);
      if (wi >= 0) {
        r.w[wi].n++;
        if (good) r.w[wi].ok++;
      }
      r.legs++;
      if (good) r.ok++;
    }
  const carriers = [...legRows.entries()].map(([partyId, r]) => ({ partyId, mode: r.mode, weeks: r.w.map((x) => (x.n ? x.ok / x.n : null)), legs: r.legs, onTime: r.legs ? r.ok / r.legs : 0 })).sort((a, b) => a.mode.localeCompare(b.mode) || b.legs - a.legs);

  // exceptions, in one pass (#1472)
  const byRule = new Map<string, number>();
  const acks: number[] = [];
  const res: number[] = [];
  let excOpened = 0;
  for (const x of exceptions) {
    if (x.openedAt < f.from || x.openedAt >= f.to) continue;
    if (f.client || f.mode) {
      const s = shipments.get(x.shipmentId);
      if ((f.client && s?.plan.clientId !== f.client) || (f.mode && !s?.modes.includes(f.mode))) continue;
    }
    excOpened++;
    byRule.set(x.rule, (byRule.get(x.rule) ?? 0) + 1);
    if (x.ackedAt) acks.push((x.ackedAt - x.openedAt) / H);
    if (x.resolvedAt) res.push((x.resolvedAt - x.openedAt) / H);
  }

  // audit, in one pass; the in-scope id set is only needed under a filter (#1472)
  const sids = f.client || f.mode ? new Set(all.map((s) => s.id)) : null;
  let overbilledInr = 0;
  let recoveredInr = 0;
  let invoicesN = 0;
  for (const i of invoices) {
    if (i.receivedAt < f.from || i.receivedAt >= f.to) continue;
    if (sids && !i.matches.some((m) => m.shipmentId && sids.has(m.shipmentId))) continue;
    invoicesN++;
    overbilledInr += i.overbilledInr;
    if (i.credit) recoveredInr += conv(i.credit, i.ccy, 'INR');
  }

  return {
    delivered,
    otif: delivered.length ? ot.length / delivered.length : NaN,
    onTimeN: ot.length,
    medianDelayH: median(delays),
    weekly,
    lanes,
    cost,
    costTotalInr: costTotal,
    costPerKg: kgTotal ? costTotal / kgTotal : NaN,
    carriers,
    exc: [...byRule.entries()].map(([rule, n]) => ({ rule, n })).sort((a, b) => b.n - a.n),
    ackMedianH: acks.length ? median(acks) : null,
    resolveMedianH: res.length ? median(res) : null,
    excOpened,
    overbilledInr,
    recoveredInr,
    invoicesN,
  };
}
