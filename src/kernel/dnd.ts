// Demurrage and detention: the clocks on every container, what they have cost, and what they will cost.
//
// Demurrage is charged while a container sits in the terminal after discharge: from discharge to gate-out,
// less the free days in the carrier's terms. Detention is charged while it is out of the terminal: from
// gate-out to the empty box coming back, less its own free days. Both are counted the way freight audit
// counts them (whole days, rounded up), so the clock here and the audited invoice agree.
import type { KernelEvent, ShipmentState } from './types';
import type { RuleHit } from './rules';
import type { Ccy } from './orders';
import { conv, DEFAULT_DEMURRAGE, gateOut } from './audit';
import { LOC } from './ref';

const D = 864e5,
  H = 36e5;

export type DndEvent = { type: 'CONTAINER_RETURNED'; legSeq: number; at: number };
export interface Terms {
  demurrage: { freeDays: number; perDay: number; ccy: Ccy };
  detention?: { freeDays: number; perDay: number; ccy: Ccy };
  /** where the terms came from, for the screen to say */
  source: 'rate card' | 'default';
}
export const DEFAULT_TERMS: Terms = { demurrage: DEFAULT_DEMURRAGE, source: 'default' };

/** Empty returns people have recorded, by shipment and leg. */
export function projectReturns(events: KernelEvent[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const e of events) if (e.type === 'CONTAINER_RETURNED') m.set(`${e.shipmentId}:${e.legSeq}`, e.at);
  return m;
}
/** A stand-in for the empty return on simulated shipments: some hours after delivery, fixed per shipment. */
export function simulatedReturn(s: ShipmentState): number | undefined {
  if (!s.plan.sim || !s.actualDelivery) return undefined;
  let h = 0;
  for (let i = 0; i < s.id.length; i++) h = (h * 31 + s.id.charCodeAt(i)) >>> 0;
  return s.actualDelivery + (8 + (h % 110)) * H;
}

export interface Clock {
  start: number; // when it began (discharge, or gate-out)
  end?: number; // when it stopped; absent = still running
  freeDays: number;
  freeUntil: number;
  days: number; // whole days so far, rounded up, as the carrier counts
  chargeableDays: number;
  perDayInr: number; // for all the shipment's containers together
  costInr: number;
  running: boolean;
}
export type Phase = 'not discharged' | 'in terminal' | 'out, not returned' | 'returned' | 'collected';
export interface Box {
  shipmentId: string;
  ref: string;
  clientId: string;
  legSeq: number;
  port: string;
  carrier: string;
  units: number;
  phase: Phase;
  terms: Terms;
  demurrage: Clock | null;
  detention: Clock | null;
  /** the empty return came from the simulator, not from a person */
  returnSimulated: boolean;
  accruedInr: number;
  /** what the running clocks add over the next seven days if nothing moves */
  next7Inr: number;
  /** what one more day costs right now (0 while still inside free time) */
  perDayNowInr: number;
  /** days until a running clock starts charging; negative once it has; null when nothing is running */
  daysToCharge: number | null;
  /** what demurrage will come to if the box leaves when currently expected */
  forecastDemurrageInr: number | null;
  expectedGateOut?: number;
}
const count = (from: number, to: number) => Math.max(0, Math.ceil((to - from) / D));
function clock(start: number, end: number | undefined, now: number, t: { freeDays: number; perDay: number; ccy: Ccy }, units: number): Clock {
  const upTo = end ?? Math.max(now, start);
  const days = count(start, upTo);
  const chargeableDays = Math.max(0, days - t.freeDays);
  const perDayInr = conv(t.perDay, t.ccy, 'INR') * units;
  return { start, end, freeDays: t.freeDays, freeUntil: start + t.freeDays * D, days, chargeableDays, perDayInr, costInr: chargeableDays * perDayInr, running: end == null };
}
const costAt = (c: Clock, at: number) => Math.max(0, count(c.start, at) - c.freeDays) * c.perDayInr;

/**
 * The clocks for every ocean container leg. `termsFor` supplies the carrier's terms for a leg,
 * `unitsFor` the number of containers, `returns` the empty returns people recorded.
 */
export function boxes(
  shipments: Iterable<ShipmentState>,
  termsFor: (s: ShipmentState, legSeq: number) => Terms,
  unitsFor: (s: ShipmentState) => number,
  returns: Map<string, number>,
  now: number,
  allowSimulatedReturn: boolean,
): Box[] {
  const out: Box[] = [];
  for (const s of shipments)
    for (const leg of s.legs) {
      if (leg.mode !== 'ocean') continue;
      const disc = leg.milestones.find((m) => m.code === 'DISCHARGED');
      if (!disc) continue;
      const terms = termsFor(s, leg.seq);
      const units = Math.max(1, unitsFor(s));
      const out_ = gateOut(s, leg.seq);
      const onward = s.legs.find((l) => l.seq === leg.seq + 1)?.mode === 'road';
      const recorded = returns.get(`${s.id}:${leg.seq}`);
      const sim = recorded == null && allowSimulatedReturn ? simulatedReturn(s) : undefined;
      const back = recorded ?? (sim != null && sim <= now ? sim : undefined);
      const dem = disc.act != null ? clock(disc.act, out_, now, terms.demurrage, units) : null;
      // detention needs terms, and a road leg that takes the box away; a box collected by the consignee is theirs to return
      const det = out_ != null && onward && terms.detention ? clock(out_, back, now, terms.detention, units) : null;
      const phase: Phase = disc.act == null ? 'not discharged' : out_ == null ? 'in terminal' : !onward ? 'collected' : back != null ? 'returned' : 'out, not returned';
      const running = [dem, det].filter((c): c is Clock => !!c && c.running);
      const accruedInr = (dem?.costInr ?? 0) + (det?.costInr ?? 0);
      const expectedGateOut = out_ == null ? gateOut(s, leg.seq, true) : undefined;
      out.push({
        shipmentId: s.id,
        ref: s.plan.ref,
        clientId: s.plan.clientId,
        legSeq: leg.seq,
        port: leg.to,
        carrier: leg.partyId,
        units,
        phase,
        terms,
        demurrage: dem,
        detention: det,
        returnSimulated: recorded == null && back != null,
        accruedInr,
        next7Inr: running.reduce((a, c) => a + costAt(c, now + 7 * D) - c.costInr, 0),
        perDayNowInr: running.reduce((a, c) => a + (costAt(c, now + D) - c.costInr), 0),
        daysToCharge: running.length ? Math.min(...running.map((c) => (c.freeUntil - now) / D)) : null,
        forecastDemurrageInr: dem && dem.running ? costAt(dem, Math.max(now, expectedGateOut ?? now)) : null,
        expectedGateOut,
      });
    }
  // what can still be avoided first: the most expensive running clocks, then those closest to charging
  return out.sort((a, b) => b.next7Inr - a.next7Inr || (a.daysToCharge ?? 1e9) - (b.daysToCharge ?? 1e9) || b.accruedInr - a.accruedInr);
}

export const WARN_DAYS = 2;
const money = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
/** Exceptions for boxes about to leave free time, or already charging. */
export function dndHits(bs: Box[], now: number): { shipmentId: string; rule: string; hit: RuleHit }[] {
  const out: { shipmentId: string; rule: string; hit: RuleHit }[] = [];
  for (const b of bs) {
    const c = b.demurrage?.running ? b.demurrage : b.detention?.running ? b.detention : null;
    if (!c || b.daysToCharge == null || b.daysToCharge > WARN_DAYS) continue;
    const what = c === b.demurrage ? 'Demurrage' : 'Detention';
    const where = LOC[b.port]?.name ?? b.port;
    const charging = b.daysToCharge <= 0;
    out.push({
      shipmentId: b.shipmentId,
      rule: 'FREE_TIME',
      hit: {
        legSeq: b.legSeq,
        openedAt: Math.min(now, c.freeUntil - WARN_DAYS * D),
        severity: charging ? 'high' : 'medium',
        title: charging ? `${what} running at ${where}` : `Free time at ${where} ends in ${b.daysToCharge < 1 ? `${Math.max(1, Math.round(b.daysToCharge * 24))} h` : `${b.daysToCharge.toFixed(1)} d`}`,
        detail: charging
          ? `${c.chargeableDays} chargeable day${c.chargeableDays === 1 ? '' : 's'} so far on ${b.units} container${b.units === 1 ? '' : 's'}: ${money(c.costInr)}, growing by ${money(c.perDayInr)} a day until ${c === b.demurrage ? 'the box leaves the terminal' : 'the empty box is returned'}.`
          : `${c.freeDays} free days from ${c === b.demurrage ? 'discharge' : 'gate-out'}; after that ${money(c.perDayInr)} a day on ${b.units} container${b.units === 1 ? '' : 's'}. ${c === b.demurrage ? 'Move it out, or get clearance and transport lined up.' : 'Get the empty box back.'}`,
      },
    });
  }
  return out;
}
