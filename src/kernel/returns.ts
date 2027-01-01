// Returns (#131): goods coming back from where a shipment delivered, as a record of its own kind linked to the
// original shipment.
//
//   steps        requested → authorised (or refused) → picked up → received at the return site → inspected →
//                disposed of, line by line, as restock, repair or scrap. Each step is recorded by a person
//                (or the sandbox sample); nothing is made up for a live return
//   SLAs         a target in days for each step from the one before (RETURN_SLA_DAYS; the trip back from the
//                road distance). A step done after its due time is late; an open step past it is overdue
//   authorising  commits the cost of the trip back and the handling, so it is a person's decision, admin only.
//                Nothing is sent to the client or the carrier from here
//   cost         internal and estimated: the trip back as a part load on a light truck and the handling per
//                unit, from stated assumptions (RETURN_COST). Never added to a charge or to a measured cost
//   charge       what the client agreed to pay for returns (RETURN_RATE_SET, admin only): a fee per return
//                and per unit by what happened to it. Charged once a return is disposed of, on the quantities
//                recorded, and billed on the client invoice as a line of its own
//   return rate  by client and lane: the share of delivered shipments with a return; by item: the share of
//                delivered units returned. Both with their Wilson range
import type { KernelEvent, ShipmentState } from './types';
import { LOC } from './ref';
import { distanceKm } from './sim';
import { medianRange, wilson } from './stats';
import type { InvoiceLineOut } from './billing';
import type { FamilyId } from './eventfamily';

const D = 864e5;

export type ReturnReason = 'damaged' | 'wrong item' | 'faulty' | 'not needed' | 'other';
export const REASON_LABEL: Record<ReturnReason, string> = { damaged: 'Damaged in transit', 'wrong item': 'Wrong item sent', faulty: 'Faulty', 'not needed': 'No longer needed', other: 'Other' };
export type Condition = 'resaleable' | 'repairable' | 'beyond repair';
export type Disposition = 'restock' | 'repair' | 'scrap';
export const DISPOSITION_LABEL: Record<Disposition, string> = { restock: 'Restock', repair: 'Repair', scrap: 'Scrap' };

export interface ReturnLine {
  sku: string;
  description: string;
  qty: number;
}
export interface ReturnRequest {
  id: string;
  /** the original shipment */
  shipmentId: string;
  clientId: string;
  reason: ReturnReason;
  lines: ReturnLine[];
  /** where the goods are collected: the original destination */
  from: string;
  /** the return site: a DC, plant or consolidation point */
  to: string;
  requestedAt: number;
  note?: string;
}
export interface ReturnRate {
  clientId: string;
  perReturnInr: number;
  perUnitInr: Record<Disposition, number>;
  validFrom: number;
}
export type ReturnEvent =
  | { type: 'RETURN_REQUESTED'; ret: ReturnRequest; sample?: boolean }
  | { type: 'RETURN_DECIDED'; returnId: string; decision: 'authorised' | 'refused'; rma?: string; reason?: string; at?: number; sample?: boolean }
  | { type: 'RETURN_PICKED_UP'; returnId: string; at: number; sample?: boolean }
  | { type: 'RETURN_RECEIVED'; returnId: string; at: number; sample?: boolean }
  | { type: 'RETURN_INSPECTED'; returnId: string; at: number; results: { sku: string; qty: number; condition: Condition }[]; sample?: boolean }
  | { type: 'RETURN_DISPOSED'; returnId: string; at: number; lines: { sku: string; qty: number; disposition: Disposition }[]; sample?: boolean }
  | { type: 'RETURN_RATE_SET'; rate: ReturnRate; sample?: boolean };

/** Security-pack family of each ReturnEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const RETURN_EVENT_FAMILY: Record<ReturnEvent['type'], FamilyId> = {
  RETURN_REQUESTED: 'orders',
  RETURN_DECIDED: 'orders',
  RETURN_PICKED_UP: 'orders',
  RETURN_RECEIVED: 'orders',
  RETURN_INSPECTED: 'orders',
  RETURN_DISPOSED: 'orders',
  RETURN_RATE_SET: 'orders',
};

export type Step = 'authorise' | 'pick up' | 'receive' | 'inspect' | 'dispose';
export const STEPS: Step[] = ['authorise', 'pick up', 'receive', 'inspect', 'dispose'];
export const STEP_LABEL: Record<Step, string> = { authorise: 'Authorise', 'pick up': 'Pick up', receive: 'Receive', inspect: 'Inspect', dispose: 'Dispose of' };
/** days allowed for each step from the one before; the trip back depends on distance */
export const RETURN_SLA_DAYS = { authorise: 2, 'pick up': 3, inspect: 2, dispose: 3 } as const;
export const transitDays = (from: string, to: string) => Math.ceil(distanceKm(from, to) / 450) + 1;
/** assumptions for the internal cost estimate, in rupees */
export const RETURN_COST = { perKm: 28, minTrip: 4500, inspectPerUnit: 150, perUnit: { restock: 60, repair: 900, scrap: 120 } as Record<Disposition, number> };

export type ReturnStatus = 'requested' | 'refused' | 'authorised' | 'picked up' | 'received' | 'inspected' | 'disposed';
export interface StepState {
  step: Step;
  due: number | null;
  at: number | null;
  late: boolean;
  overdue: boolean;
}
export interface ReturnState extends ReturnRequest {
  status: ReturnStatus;
  rma?: string;
  refusedWhy?: string;
  decidedBy?: string;
  steps: StepState[];
  results?: { sku: string; qty: number; condition: Condition }[];
  disposed?: { sku: string; qty: number; disposition: Disposition }[];
  units: number;
  /** the step to do next, or null when done or refused */
  next: Step | null;
  sample: boolean;
  by: string;
}
export interface ReturnsState {
  returns: ReturnState[];
  rates: ReturnRate[];
  hasSample: boolean;
}
/** The queues the Returns list can be filtered to (#1892): open still has a next step, in the
 *  same meaning the header count uses; overdue is an open return with a step overdue, as the
 *  header sub-line counts; finished has no next step (disposed or refused). Filtering changes
 *  only what is shown; it never authorises, collects, inspects or disposes of a return. */
export type ReturnQueue = 'open' | 'overdue' | 'finished' | 'all';
export function filterReturns<T extends { next: Step | null; steps: readonly Pick<StepState, 'overdue'>[] }>(returns: readonly T[], queue: ReturnQueue): T[] {
  if (queue === 'all') return [...returns];
  if (queue === 'finished') return returns.filter((r) => !r.next);
  if (queue === 'overdue') return returns.filter((r) => r.next && r.steps.some((s) => s.overdue));
  return returns.filter((r) => r.next);
}

export function requestErrors(r: ReturnRequest, ship: ShipmentState | undefined, existing: ReturnState[]): string[] {
  const out: string[] = [];
  if (!ship) return ['No such shipment.'];
  if (!ship.actualDelivery) out.push('Only a delivered shipment can have a return.');
  if (r.clientId !== ship.plan.clientId) out.push('The return must be for the shipment\'s own client.');
  if (!r.lines.length || r.lines.some((l) => !(l.qty > 0) || !Number.isInteger(l.qty))) out.push('Give each line a whole quantity above 0.');
  const shipped = new Map<string, number>();
  for (const l of ship.plan.lines ?? [{ sku: 'PCS', qty: ship.plan.pieces }]) shipped.set(l.sku, (shipped.get(l.sku) ?? 0) + l.qty);
  const before = new Map<string, number>();
  for (const x of existing) if (x.shipmentId === ship.id && x.status !== 'refused' && x.id !== r.id) for (const l of x.lines) before.set(l.sku, (before.get(l.sku) ?? 0) + l.qty);
  for (const l of r.lines) {
    const left = (shipped.get(l.sku) ?? 0) - (before.get(l.sku) ?? 0);
    if (!shipped.has(l.sku)) out.push(`${l.sku} was not on this shipment.`);
    else if (l.qty > left) out.push(`At most ${left} of ${l.sku} can still come back on this shipment.`);
  }
  if (!LOC[r.from] || !LOC[r.to]) out.push('Choose where the goods are collected and the return site.');
  else if (r.from === r.to) out.push('The return site must differ from where the goods are collected.');
  return out;
}
/** The return site to suggest: the nearest DC or plant in the same country as the pickup, otherwise the nearest place there that is not a customer's. */
export function suggestSite(from: string): string | null {
  const f = LOC[from];
  if (!f) return null;
  const same = Object.values(LOC).filter((l) => l.country === f.country && l.id !== from && l.kind !== 'customer');
  const near = (xs: typeof same) => xs.sort((a, b) => distanceKm(from, a.id) - distanceKm(from, b.id))[0]?.id ?? null;
  return near(same.filter((l) => l.kind === 'dc' || l.kind === 'plant')) ?? near(same);
}
const sumQty = (xs: { qty: number }[]) => xs.reduce((a, l) => a + l.qty, 0);

export function projectGoodsReturns(events: KernelEvent[], now: number): ReturnsState {
  const byId = new Map<string, ReturnState>();
  const rates: ReturnRate[] = [];
  let hasSample = false;
  const at: Record<string, Partial<Record<Step, number>>> = {};
  for (const ev of events) {
    if (!ev.type.startsWith('RETURN_')) continue;
    const e = ev as Extract<KernelEvent, ReturnEvent>;
    if (e.sample) hasSample = true;
    if (e.type === 'RETURN_RATE_SET') {
      if (e.rate.perReturnInr >= 0 && Object.values(e.rate.perUnitInr).every((v) => v >= 0)) rates.push(e.rate);
      continue;
    }
    if (e.type === 'RETURN_REQUESTED') {
      if (byId.has(e.ret.id) || !e.ret.lines.length) continue;
      byId.set(e.ret.id, { ...e.ret, status: 'requested', steps: [], units: sumQty(e.ret.lines), next: 'authorise', sample: !!e.sample, by: ev.actor });
      at[e.ret.id] = {};
      continue;
    }
    const r = byId.get(e.returnId);
    if (!r) continue;
    const a = at[r.id];
    // each step only after the one before it, once
    if (e.type === 'RETURN_DECIDED' && r.status === 'requested') {
      a.authorise = e.at ?? ev.occurredAt;
      r.decidedBy = ev.actor;
      if (e.decision === 'refused') Object.assign(r, { status: 'refused', refusedWhy: e.reason });
      else Object.assign(r, { status: 'authorised', rma: e.rma });
    } else if (e.type === 'RETURN_PICKED_UP' && r.status === 'authorised' && e.at >= (a.authorise ?? 0)) {
      a['pick up'] = e.at;
      r.status = 'picked up';
    } else if (e.type === 'RETURN_RECEIVED' && r.status === 'picked up' && e.at >= a['pick up']!) {
      a.receive = e.at;
      r.status = 'received';
    } else if (e.type === 'RETURN_INSPECTED' && r.status === 'received' && e.at >= a.receive! && sumQty(e.results) === r.units) {
      a.inspect = e.at;
      r.results = e.results;
      r.status = 'inspected';
    } else if (e.type === 'RETURN_DISPOSED' && r.status === 'inspected' && e.at >= a.inspect! && sumQty(e.lines) === r.units) {
      a.dispose = e.at;
      r.disposed = e.lines;
      r.status = 'disposed';
    }
  }
  for (const r of byId.values()) {
    const a = at[r.id];
    let prev: number | null = r.requestedAt;
    let open = r.status !== 'refused';
    for (const s of STEPS) {
      if (r.status === 'refused' && s !== 'authorise') break;
      const days = s === 'receive' ? transitDays(r.from, r.to) : RETURN_SLA_DAYS[s];
      const done = a[s] ?? null;
      const due = prev != null ? prev + days * D : null;
      r.steps.push({ step: s, due, at: done, late: done != null && due != null && done > due, overdue: done == null && open && due != null && now > due });
      if (done == null && open) {
        r.next = s;
        open = false;
      }
      prev = done;
    }
    if (r.status === 'refused' || r.status === 'disposed') r.next = null;
  }
  return { returns: [...byId.values()].sort((x, y) => y.requestedAt - x.requestedAt), rates: rates.sort((x, y) => x.validFrom - y.validFrom), hasSample };
}

/** The return's internal cost, estimated from RETURN_COST; the handling part is known per disposition only once disposed. */
export function costEstimate(r: ReturnRequest & { disposed?: ReturnState['disposed'] }): { tripInr: number; handlingInr: number; km: number } {
  const km = distanceKm(r.from, r.to);
  const units = sumQty(r.lines);
  const handling = units * RETURN_COST.inspectPerUnit + (r.disposed ? r.disposed.reduce((a, l) => a + l.qty * RETURN_COST.perUnit[l.disposition], 0) : 0);
  return { tripInr: Math.round(Math.max(RETURN_COST.minTrip, km * RETURN_COST.perKm)), handlingInr: Math.round(handling), km: Math.round(km) };
}
/** The client's return rate in force when the return was disposed of. */
export function rateFor(rates: ReturnRate[], clientId: string, at: number): ReturnRate | null {
  return rates.filter((r) => r.clientId === clientId && r.validFrom <= at).sort((a, b) => b.validFrom - a.validFrom)[0] ?? null;
}
/** What the client is charged for a disposed return, on the quantities recorded and the agreed fees. Null before it is disposed of or without a rate. */
export function chargeFor(r: ReturnState, rates: ReturnRate[]): { inr: number; how: string } | null {
  if (r.status !== 'disposed' || !r.disposed) return null;
  const done = r.steps.find((s) => s.step === 'dispose')!.at!;
  const rate = rateFor(rates, r.clientId, done);
  if (!rate) return null;
  const parts = [`return fee ₹${rate.perReturnInr.toLocaleString('en-IN')}`];
  let inr = rate.perReturnInr;
  const by = new Map<Disposition, number>();
  for (const l of r.disposed) by.set(l.disposition, (by.get(l.disposition) ?? 0) + l.qty);
  for (const [d, q] of by) {
    inr += q * rate.perUnitInr[d];
    parts.push(`${q} ${DISPOSITION_LABEL[d].toLowerCase()} at ₹${rate.perUnitInr[d].toLocaleString('en-IN')}`);
  }
  return { inr: Math.round(inr * 100) / 100, how: `Return${r.rma ? ` ${r.rma}` : ''}: ${parts.join(', ')}` };
}
export const returnLineId = (returnId: string) => `ret:${returnId}`;
/** Invoice lines for a client's returns disposed of in [from, to), not already on an invoice. */
export function invoiceLines(st: ReturnsState, clientId: string, from: number, to: number, billed: Map<string, string>, refOf: (shipmentId: string) => string): InvoiceLineOut[] {
  const out: InvoiceLineOut[] = [];
  for (const r of st.returns) {
    if (r.clientId !== clientId || billed.has(returnLineId(r.id))) continue;
    const c = chargeFor(r, st.rates);
    const done = r.steps.find((s) => s.step === 'dispose')?.at;
    if (!c || done == null || done < from || done >= to) continue;
    out.push({ shipmentId: returnLineId(r.id), ref: `${refOf(r.shipmentId)} return`, deliveredAt: done, amountInr: c.inr, how: c.how });
  }
  return out.sort((a, b) => a.deliveredAt - b.deliveredAt);
}

// ---------- measures ----------
export interface RateRow {
  key: string;
  label: string;
  n: number;
  k: number;
  rate: number;
  lo: number;
  hi: number;
}
const row = (key: string, label: string, k: number, n: number): RateRow => {
  const [lo, hi] = wilson(k, n);
  return { key, label, n, k, rate: n ? k / n : NaN, lo, hi };
};
/**
 * Return rates for shipments delivered in [from, to): by client and by lane (origin → destination), the share of
 * shipments with at least one return that was not refused; by item, the share of delivered units returned.
 */
export function returnRates(ships: Iterable<ShipmentState>, st: ReturnsState, from: number, to: number, client?: string) {
  const back = new Map<string, Map<string, number>>();
  for (const r of st.returns) {
    if (r.status === 'refused') continue;
    const m = back.get(r.shipmentId) ?? back.set(r.shipmentId, new Map()).get(r.shipmentId)!;
    for (const l of r.lines) m.set(l.sku, (m.get(l.sku) ?? 0) + l.qty);
  }
  const clients = new Map<string, [number, number]>();
  const lanes = new Map<string, [number, number]>();
  const items = new Map<string, [number, number, string]>();
  let all: [number, number] = [0, 0];
  for (const s of ships) {
    if (!s.actualDelivery || s.actualDelivery < from || s.actualDelivery >= to || (client && s.plan.clientId !== client)) continue;
    const b = back.get(s.id);
    const hit = b ? 1 : 0;
    all = [all[0] + hit, all[1] + 1];
    const c = clients.get(s.plan.clientId) ?? [0, 0];
    clients.set(s.plan.clientId, [c[0] + hit, c[1] + 1]);
    const lk = `${s.plan.origin}|${s.plan.destination}`;
    const l = lanes.get(lk) ?? [0, 0];
    lanes.set(lk, [l[0] + hit, l[1] + 1]);
    for (const x of s.plan.lines ?? [{ sku: 'PCS', description: 'Pieces', qty: s.plan.pieces }]) {
      const it = items.get(x.sku) ?? [0, 0, x.description];
      items.set(x.sku, [it[0] + Math.min(x.qty, b?.get(x.sku) ?? 0), it[1] + x.qty, it[2]]);
    }
  }
  const name = (id: string) => LOC[id]?.name ?? id;
  return {
    all: row('all', 'All', all[0], all[1]),
    byClient: [...clients].map(([c, [k, n]]) => row(c, c, k, n)).sort((a, b) => b.rate - a.rate),
    byLane: [...lanes].map(([key, [k, n]]) => row(key, `${name(key.split('|')[0])} to ${name(key.split('|')[1])}`, k, n)).sort((a, b) => b.k - a.k || b.n - a.n),
    byItem: [...items].map(([sku, [k, n, d]]) => row(sku, `${d} (${sku})`, k, n)).filter((x) => x.n > 0).sort((a, b) => b.rate - a.rate),
  };
}
/** How returns closed in [from, to) did against their steps: the share disposed of with no late step, and the median days from request to disposal with its range. */
export function returnSla(st: ReturnsState, from: number, to: number, client?: string) {
  const done = st.returns.filter((r) => r.status === 'disposed' && (!client || r.clientId === client)).filter((r) => {
    const t = r.steps.find((s) => s.step === 'dispose')!.at!;
    return t >= from && t < to;
  });
  const onTime = done.filter((r) => !r.steps.some((s) => s.late)).length;
  const days = done.map((r) => (r.steps.find((s) => s.step === 'dispose')!.at! - r.requestedAt) / D).sort((a, b) => a - b);
  const [lo, hi] = wilson(onTime, done.length);
  const mid = days.length ? (days.length % 2 ? days[(days.length - 1) / 2] : (days[days.length / 2 - 1] + days[days.length / 2]) / 2) : null;
  const lateBy = new Map<Step, number>();
  for (const r of done) for (const s of r.steps) if (s.late) lateBy.set(s.step, (lateBy.get(s.step) ?? 0) + 1);
  return { closed: done.length, onTime, rate: done.length ? onTime / done.length : NaN, lo, hi, medianDays: mid, daysRange: medianRange(days), lateBy };
}

// ---------- sample returns for the sandbox ----------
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
const REASONS: ReturnReason[] = ['damaged', 'wrong item', 'faulty', 'not needed', 'faulty', 'damaged'];
/**
 * Made-up returns for practice: about one delivered shipment in twelve (more for some clients) gets a return a few
 * days after delivery, and each moves through its steps by its age, some late. A return rate for each client.
 * Sandbox only; the caller gates it and every event says `sample`.
 */
export function sampleReturns(ships: Iterable<ShipmentState>, now: number, seed = 31): { e: ReturnEvent; at: number }[] {
  const r = rng(seed);
  const all = [...ships].filter((s) => s.actualDelivery && s.actualDelivery > now - 80 * D).sort((a, b) => (a.id < b.id ? -1 : 1));
  const clients = [...new Set(all.map((s) => s.plan.clientId))].sort();
  const out: { e: ReturnEvent; at: number }[] = clients.map((c, i) => ({ e: { type: 'RETURN_RATE_SET', rate: { clientId: c, perReturnInr: 1500 + 500 * (i % 3), perUnitInr: { restock: 90 + 20 * i, repair: 1200, scrap: 200 }, validFrom: now - 400 * D }, sample: true }, at: now - 400 * D }));
  const share = new Map(clients.map((c, i) => [c, 0.05 + 0.04 * (i % 3)]));
  for (const s of all) {
    if (r() >= share.get(s.plan.clientId)!) continue;
    const to = suggestSite(s.plan.destination);
    if (!to) continue;
    const pool = s.plan.lines?.length ? s.plan.lines : [{ sku: 'PCS', description: 'Pieces', qty: s.plan.pieces }];
    const pick = pool[Math.floor(r() * pool.length)];
    const qty = Math.max(1, Math.min(pick.qty, Math.round(pick.qty * (0.02 + r() * 0.15))));
    const id = `RT${s.id.slice(-6)}${Math.floor(r() * 1e4).toString(36).toUpperCase()}`;
    const requestedAt = Math.round(s.actualDelivery! + (1 + r() * 12) * D);
    if (requestedAt > now) continue;
    const reason = REASONS[Math.floor(r() * REASONS.length)];
    out.push({ e: { type: 'RETURN_REQUESTED', ret: { id, shipmentId: s.id, clientId: s.plan.clientId, reason, lines: [{ sku: pick.sku, description: pick.description, qty }], from: s.plan.destination, to, requestedAt }, sample: true }, at: requestedAt });
    // each step takes about its allowance, a quarter run late
    const step = (allow: number) => (r() < 0.25 ? allow * (1.2 + r()) : allow * (0.3 + r() * 0.6)) * D;
    let t = requestedAt + step(RETURN_SLA_DAYS.authorise);
    if (t > now) continue;
    if (r() < 0.06) {
      out.push({ e: { type: 'RETURN_DECIDED', returnId: id, decision: 'refused', reason: 'Outside the return window', at: Math.round(t), sample: true }, at: t });
      continue;
    }
    out.push({ e: { type: 'RETURN_DECIDED', returnId: id, decision: 'authorised', rma: `RMA-${id.slice(2)}`, at: Math.round(t), sample: true }, at: t });
    const next: [Step, number][] = [
      ['pick up', RETURN_SLA_DAYS['pick up']],
      ['receive', transitDays(s.plan.destination, to)],
      ['inspect', RETURN_SLA_DAYS.inspect],
      ['dispose', RETURN_SLA_DAYS.dispose],
    ];
    for (const [st, allow] of next) {
      t += step(allow);
      if (t > now) break;
      const at = Math.round(t);
      if (st === 'pick up') out.push({ e: { type: 'RETURN_PICKED_UP', returnId: id, at, sample: true }, at });
      else if (st === 'receive') out.push({ e: { type: 'RETURN_RECEIVED', returnId: id, at, sample: true }, at });
      else {
        const condition: Condition = reason === 'not needed' || reason === 'wrong item' ? 'resaleable' : r() < 0.5 ? 'repairable' : r() < 0.6 ? 'beyond repair' : 'resaleable';
        if (st === 'inspect') out.push({ e: { type: 'RETURN_INSPECTED', returnId: id, at, results: [{ sku: pick.sku, qty, condition }], sample: true }, at });
        else out.push({ e: { type: 'RETURN_DISPOSED', returnId: id, at, lines: [{ sku: pick.sku, qty, disposition: dispositionFor(condition) }], sample: true }, at });
      }
    }
  }
  return out.sort((a, b) => a.at - b.at);
}
export const dispositionFor = (c: Condition): Disposition => (c === 'resaleable' ? 'restock' : c === 'repairable' ? 'repair' : 'scrap');
