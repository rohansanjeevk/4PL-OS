// Practice prices for the ML bench's rate forecast (#941), sandbox only: one small tender a week on a road lane, three
// carriers bidding, closed after the week. Simulated, marked as such in the tender's title and its bids. The same week
// always gives the same prices and ids, so adding them twice adds nothing.
import { evtId, hash, rng } from './ids';
import { WEEK, weekStart } from './allocation';
import { bidId, laneKey, type Bid, type Rfq } from './rfq';
import { LOC } from './ref';
import type { KernelEvent } from './types';

export const PRACTICE_WEEKS = 28;
const TRUCK = '32 ft MXL (15 t)';
const CARRIERS = ['TCI', 'VRL', 'DLV'];
const D = 864e5;
export interface PracticeLane {
  from: string;
  to: string;
  /** rupees a trip at the start, and the change a week */
  base: number;
  weekly: number;
}
export const PRACTICE_LANES: PracticeLane[] = [
  { from: 'BHW', to: 'GGN', base: 58_000, weekly: 420 }, // rising
  { from: 'BHW', to: 'BLR', base: 46_000, weekly: 0 }, // level, only noise
];
export const PRACTICE_UNIT = `trip: ${TRUCK}`;

/** `key` keeps one learner's case apart from another's. */
export function practicePrices(now: number, lanes: PracticeLane[] = PRACTICE_LANES, key = 'bench'): KernelEvent[] {
  const thisWeek = weekStart(now);
  const out: KernelEvent[] = [];
  for (const lane of lanes)
    for (let i = 0; i < PRACTICE_WEEKS; i++) {
      const monday = thisWeek - (PRACTICE_WEEKS - i) * WEEK;
      const lk = laneKey('road', lane.from, lane.to);
      const id = `RFQP${hash(`mlprices:${key}:${lk}:${monday}`).slice(0, 8).toUpperCase()}`;
      const r = rng(Number.parseInt(hash(`mlprices:${lk}:${monday}`).slice(0, 8), 36) >>> 0);
      const ev = (at: number, part: string, body: object) => out.push({ id: evtId('sim', 'mlprices', id, part), aggregateId: `_rfq:${id}`, shipmentId: '_rfq', occurredAt: at, recordedAt: at, source: 'sim', actor: 'sim', ...body } as unknown as KernelEvent);
      const rfq: Rfq = {
        id,
        title: `Practice weekly tender: ${LOC[lane.from]?.name ?? lane.from} to ${LOC[lane.to]?.name ?? lane.to} (simulated)`,
        lanes: [{ key: lk, mode: 'road', from: lane.from, to: lane.to, volume: 4, units: 1, basis: 'trip', equipment: TRUCK }],
        dueAt: monday + 3 * D,
        lateCostPerDayInr: 5000,
        maxShare: 0.7,
        note: 'Simulated prices for practising on the ML bench.',
      };
      ev(monday + 10 * 3600_000, 'open', { type: 'RFQ_OPENED', rfq });
      const level = (lane.base + lane.weekly * i) * (1 + (r() - 0.5) * 0.03);
      CARRIERS.forEach((partyId, c) => {
        const at = monday + D + c * 3600_000;
        const bid: Bid = { id: bidId(id, partyId, lk, at), rfqId: id, partyId, laneKey: lk, ccy: 'INR', rate: Math.round((level * (1 + (c - 1) * 0.02 + (r() - 0.5) * 0.02)) / 100) * 100, capacity: 4, validTo: monday + WEEK, via: 'sample' };
        ev(at, `bid:${partyId}`, { type: 'RFQ_BID', bid });
      });
      ev(monday + 4 * D, 'close', { type: 'RFQ_CANCELLED', rfqId: id, reason: 'Practice tender closed at the end of its week (simulated)' });
    }
  return out;
}
