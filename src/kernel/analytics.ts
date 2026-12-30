// Analytics: KPIs computed from the same projections the rest of the OS uses.
import type { ExceptionState, Mode, ShipmentState } from './types';
import type { InvoiceState, LegContract } from './audit';
import type { LoadState, OrderState } from './orders';
import { conv } from './audit';
import { shipSla, legOnTime } from './sla';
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
  const inScope = (s: ShipmentState) => (!f.client || s.plan.clientId === f.client) && (!f.mode || s.modes.includes(f.mode));
  const all = [...shipments.values()].filter(inScope);
  const delivered = all.filter((s) => s.actualDelivery && s.actualDelivery >= f.from && s.actualDelivery < f.to);
  // required dates from orders, via the load that booked the shipment
  const required = new Map<string, number>();
  for (const l of loads.values()) if (l.shipmentId) required.set(l.shipmentId, Math.min(...l.orderIds.map((id) => orders.get(id)?.requiredAt ?? Infinity)));
  const ot = delivered.filter((s) => onTime(s, Number.isFinite(required.get(s.id)) ? required.get(s.id) : undefined));
  const delays = delivered.map((s) => (s.actualDelivery! - s.plannedEta) / H);

  // weekly buckets (Monday starts, local)
  const weekStart = (t: number) => {
    const d = new Date(t);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return d.getTime();
  };
  const weeks: number[] = [];
  for (let w = weekStart(f.from); w < f.to; w += 7 * D) weeks.push(w);
  // one pass into week buckets (#1472: filtering every week, and scanning the
  // on-time list per shipment, was quadratic at 10,000 shipments)
  const otSet = new Set(ot);
  const weekIdx = (t: number) => {
    let wi = Math.floor((t - weeks[0]) / (7 * D));
    while (wi > 0 && t < weeks[wi]) wi--;
    while (wi < weeks.length - 1 && t >= weeks[wi] + 7 * D) wi++;
    return wi >= 0 && wi < weeks.length && t >= weeks[wi] && t < weeks[wi] + 7 * D ? wi : -1;
  };
  const weekly = weeks.map((start) => ({ start, delivered: 0, onTime: 0, pct: null as number | null }));
  for (const s of delivered) {
    const wi = weekIdx(s.actualDelivery!);
    if (wi < 0) continue;
    weekly[wi].delivered++;
    if (otSet.has(s)) weekly[wi].onTime++;
  }
  for (const w of weekly) w.pct = w.delivered ? w.onTime / w.delivered : null;

  // transit variance by lane
  const byLane = new Map<string, number[]>();
  for (const s of delivered) {
    const k = s.plan.sim?.profile ?? 'Manual';
    const arr = byLane.get(k);
    if (arr) arr.push((s.actualDelivery! - s.plannedEta) / H);
    else byLane.set(k, [(s.actualDelivery! - s.plannedEta) / H]);
  }
  const lanes = [...byLane.entries()].map(([lane, v]) => { const sorted = sortedNums(v); return { lane: profileLabel(lane), n: v.length, p25: q(sorted, 0.25), p50: q(sorted, 0.5), p75: q(sorted, 0.75) }; }).sort((a, b) => b.p50 - a.p50);

  // unit costs from the contract basis of delivered legs
  const acc: Record<Mode, { cost: number; units: number; n: number }> = { ocean: { cost: 0, units: 0, n: 0 }, air: { cost: 0, units: 0, n: 0 }, road: { cost: 0, units: 0, n: 0 }, warehouse: { cost: 0, units: 0, n: 0 } };
  let costTotal = 0;
  let kgTotal = 0;
  for (const s of delivered) {
    let sc = 0;
    for (const l of s.legs) {
      const c = contractFor(s.id, l.seq);
      if (c.source === 'none') continue;
      const inr = c.expected.reduce((a, x) => a + conv(x.amount, x.ccy, 'INR'), 0);
      sc += inr;
      const a = acc[l.mode];
      a.cost += inr;
      a.n++;
      if (l.mode === 'ocean') a.units += TEU[String(l.details.equipment ?? '40HC')] ?? 2;
      else if (l.mode === 'air') a.units += s.plan.weightKg;
      else if (l.mode === 'road') a.units += distanceKm(l.from, l.to);
      else a.units += Number(l.details.pallets ?? 10);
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
  const canonical = new Map<string, string>(); // carriers are few; canonicalRef walks aliases per call (#1472)
  for (const s of all)
    for (const l of s.legs) {
      const end = l.milestones[l.milestones.length - 1];
      if (end.act == null || end.act < f.from || end.act >= f.to) continue;
      let cp = canonical.get(l.partyId);
      if (cp == null) canonical.set(l.partyId, (cp = canonicalRef('party', l.partyId))); // merged duplicates group under the canonical carrier (#727)
      const r = legRows.get(cp) ?? { mode: l.mode, w: weeks.map(() => ({ n: 0, ok: 0 })), legs: 0, ok: 0 };
      const wi = weekIdx(end.act!);
      const good = legOnTime(l);
      if (wi >= 0) {
        r.w[wi].n++;
        if (good) r.w[wi].ok++;
      }
      r.legs++;
      if (good) r.ok++;
      legRows.set(cp, r);
    }
  const carriers = [...legRows.entries()].map(([partyId, r]) => ({ partyId, mode: r.mode, weeks: r.w.map((x) => (x.n ? x.ok / x.n : null)), legs: r.legs, onTime: r.legs ? r.ok / r.legs : 0 })).sort((a, b) => a.mode.localeCompare(b.mode) || b.legs - a.legs);

  // exceptions
  const ex = exceptions.filter((x) => x.openedAt >= f.from && x.openedAt < f.to && (!f.client || shipments.get(x.shipmentId)?.plan.clientId === f.client) && (!f.mode || shipments.get(x.shipmentId)?.modes.includes(f.mode)));
  const byRule = new Map<string, number>();
  for (const x of ex) byRule.set(x.rule, (byRule.get(x.rule) ?? 0) + 1);
  const acks = ex.filter((x) => x.ackedAt).map((x) => (x.ackedAt! - x.openedAt) / H);
  const res = ex.filter((x) => x.resolvedAt).map((x) => (x.resolvedAt! - x.openedAt) / H);

  // audit
  const sids = new Set(all.map((s) => s.id));
  const invs = invoices.filter((i) => i.receivedAt >= f.from && i.receivedAt < f.to && (!f.client && !f.mode ? true : i.matches.some((m) => m.shipmentId && sids.has(m.shipmentId))));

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
    excOpened: ex.length,
    overbilledInr: invs.reduce((a, i) => a + i.overbilledInr, 0),
    recoveredInr: invs.reduce((a, i) => a + (i.credit ? conv(i.credit, i.ccy, 'INR') : 0), 0),
    invoicesN: invs.length,
  };
}
