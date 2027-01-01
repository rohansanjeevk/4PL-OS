// Demurrage and detention: the clocks on every container, what they have cost, and what they will cost.
//
// Demurrage is charged while a container sits in the terminal after discharge: from discharge to gate-out,
// less the free days in the carrier's terms. Detention is charged while it is out of the terminal: from
// gate-out to the empty box coming back, less its own free days. Both are counted the way freight audit
// counts them (whole days, rounded up), so the clock here and the audited invoice agree.
import type { KernelEvent, ShipmentState } from './types';
import type { RuleHit } from './rules';
import { measure, describe, type Rate, type Terms } from './freetime';
export type { Terms } from './freetime';
import { conv, DEFAULT_DEMURRAGE, gateOut } from './audit';
import { LOC } from './ref';
import type { FamilyId } from './eventfamily';

const D = 864e5,
  H = 36e5;

export type DndEvent = { type: 'CONTAINER_RETURNED'; legSeq: number; at: number }
  | { type: 'CONTAINER_EMPTY_RELEASED'; legSeq: number; at: number };

/** Security-pack family of each DndEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const DND_EVENT_FAMILY: Record<DndEvent['type'], FamilyId> = {
  CONTAINER_RETURNED: 'shipments',
  CONTAINER_EMPTY_RELEASED: 'shipments',
};

export const DEFAULT_TERMS: Terms & { demurrage: typeof DEFAULT_DEMURRAGE } = { demurrage: DEFAULT_DEMURRAGE, source: 'default' };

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
  rate: Rate;
  units: number;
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
  exporting?: boolean;
  received?: number;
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
function clock(start: number, end: number | undefined, now: number, rate: Rate, units: number): Clock {
  const { days, freeUntil, chargeableDays, amount, nextRate } = measure(start, end ?? now, rate);
  const perDayInr = conv(nextRate, rate.ccy, 'INR') * units;
  return { start, end, rate, units, freeDays: rate.freeDays, freeUntil, days, chargeableDays, perDayInr,
    costInr: conv(amount * units, rate.ccy, 'INR'), running: end == null };
}
const costAt = (c: Clock, at: number) => conv(measure(c.start, at, c.rate).amount * c.units, c.rate.ccy, 'INR');

/**
 * The clocks for every ocean container leg. `termsFor` supplies the carrier's terms for a leg,
 * `unitsFor` the number of containers, `returns` the empty returns people recorded.
 */
export function boxes(
  shipments: Iterable<ShipmentState>,
  termsFor: (s: ShipmentState, legSeq: number) => Terms | undefined,
  unitsFor: (s: ShipmentState) => number,
  returns: Map<string, number>,
  now: number,
  allowSimulatedReturn: boolean,
): Box[] {
  const out: Box[] = [];
  for (const s of shipments)
    for (const leg of s.legs) {
      if (leg.mode !== 'ocean') continue;
      const selected = termsFor(s, leg.seq);
      if (!selected) continue;
      const units = Math.max(1, unitsFor(s));
      // one scan of the milestones for the three codes read here, instead of a find per code per
      // clock (#1472): the idle tick rebuilds every box, and most are long delivered
      let received: number | undefined;
      let loaded: (typeof leg.milestones)[number] | undefined;
      let discharged: number | undefined;
      let seen = 0; // first milestone of each code wins, as the finds this replaced read it
      for (const m of leg.milestones) {
        if (m.code === 'RECEIVED' && !(seen & 1)) { seen |= 1; received = m.act; }
        else if (m.code === 'LOADED' && !(seen & 2)) { seen |= 2; loaded = m; }
        else if (m.code === 'DISCHARGED' && !(seen & 4)) { seen |= 4; discharged = m.act; }
        if (seen === 7) break;
      }
      const onward = s.legs.find((l) => l.seq === leg.seq + 1)?.mode === 'road';
      const recorded = returns.get(`${s.id}:${leg.seq}`);
      const sim = recorded == null && allowSimulatedReturn ? simulatedReturn(s) : undefined;
      const back = recorded ?? (sim != null && sim <= now ? sim : undefined);
      for (const exporting of selected.origin ? [true, false] : [false]) {
        const terms: Terms = exporting ? { ...selected, demurrage: selected.origin?.demurrage, detention: selected.origin?.detention } : selected;
        const disc = exporting ? received : discharged;
        const out_ = exporting ? loaded?.act : selected.name ? selected.gate : gateOut(s, leg.seq);
        const dem = disc != null && terms.demurrage ? clock(disc, out_, now, terms.demurrage, units) : null;
        const detStart = exporting ? selected.origin?.release : onward ? out_ : undefined;
        const det = detStart != null && terms.detention ? clock(detStart, exporting ? received : back, now, terms.detention, units) : null;
        const phase: Phase = disc == null ? 'not discharged' : out_ == null ? 'in terminal' : exporting || !onward ? 'collected' : back != null ? 'returned' : 'out, not returned';
        const accruedInr = (dem?.costInr ?? 0) + (det?.costInr ?? 0);
        const expectedGateOut = out_ != null ? undefined : exporting ? loaded?.est ?? loaded?.plannedAt : gateOut(s, leg.seq, true);
        let next7Inr = 0;
        let perDayNowInr = 0;
        let daysToCharge: number | null = null;
        for (const c of [dem, det]) {
          if (!c || !c.running) continue;
          next7Inr += costAt(c, now + 7 * D) - c.costInr;
          perDayNowInr += costAt(c, now + D) - c.costInr;
          const days = (c.freeUntil - now) / D;
          if (daysToCharge == null || days < daysToCharge) daysToCharge = days;
        }
        out.push({
          shipmentId: s.id,
          ref: s.plan.ref,
          clientId: s.plan.clientId,
          legSeq: leg.seq,
          exporting, received,
          port: exporting ? leg.from : leg.to,
          carrier: leg.partyId,
          units,
          phase,
          terms,
          demurrage: dem,
          detention: det,
          returnSimulated: !exporting && recorded == null && back != null,
          accruedInr,
          next7Inr,
          perDayNowInr,
          daysToCharge,
          forecastDemurrageInr: dem && dem.running ? costAt(dem, Math.max(now, expectedGateOut ?? now)) : null,
          expectedGateOut,
        });
      }
    }
  // what can still be avoided first: the most expensive running clocks, then those closest to charging
  return out.sort((a, b) => b.next7Inr - a.next7Inr || (a.daysToCharge ?? 1e9) - (b.daysToCharge ?? 1e9) || b.accruedInr - a.accruedInr);
}

export const WARN_DAYS = 2;

// ---------- queues on the desk ----------

/** The queues the running demurrage/detention list can be filtered to (#1890), in the same
 *  daysToCharge meanings the header stats use: charging once free time has run out, soon while
 *  it ends within WARN_DAYS, free beyond that. A box with no running clock is in none of them.
 *  Filtering changes only what is shown; it never records a return or a charge. */
export type DndQueue = 'charging' | 'soon' | 'free' | 'all';
export function filterDndBoxes<T extends Pick<Box, 'daysToCharge'>>(list: readonly T[], queue: DndQueue): T[] {
  if (queue === 'all') return [...list];
  return list.filter((b) => b.daysToCharge != null && (queue === 'charging' ? b.daysToCharge <= 0 : queue === 'soon' ? b.daysToCharge > 0 && b.daysToCharge <= WARN_DAYS : b.daysToCharge > WARN_DAYS));
}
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
        detail: `${b.terms.name ?? b.terms.source}. ${describe(c.rate)}. ${c.chargeableDays} charged days for ${b.units} containers, ${money(c.costInr)} so far. Next 24 hours if nothing moves: ${money(b.perDayNowInr)}.`,
      },
    });
  }
  return out;
}
