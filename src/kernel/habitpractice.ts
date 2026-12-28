// Made-up histories of decisions (#1413), for the example on the page and for the test that habits are found and not
// invented. They are events in the shape the ops room writes, read by the real reader (habits.ts). Nothing here is ever
// written to a log: the page shows the example beside its label and forgets it.
import type { KernelEvent, ShipmentState } from './types';
import type { LeverKind } from './mitigate';
import type { Plan } from './ops';
import { rng } from './ids';

const D = 864e5;
export interface Planted {
  kind: LeverKind;
  clientId: string;
  /** decisions of this kind */
  n: number;
  /** how often the person pays for the move */
  take: number;
  /** how often the OS puts the move in its plan; 0 when never */
  put: number;
  /** share delivered on time when paid for, and when left out */
  goodTake?: number;
  goodLeave?: number;
  /** all in one afternoon */
  oneDay?: boolean;
}
export interface History {
  events: KernelEvent[];
  ships: Map<string, ShipmentState>;
}
/** One person's decisions over the last `span` days, one plan for each. The same seed gives the same history. */
export function planHistory(who: string, planted: readonly Planted[], now: number, seed: number, span = 150): History {
  const r = rng(seed);
  const events: KernelEvent[] = [];
  const ships = new Map<string, ShipmentState>();
  const base = { shipmentId: '_ops', source: 'sim' as const, actor: who };
  planted.forEach((x, g) => {
    for (let i = 0; i < x.n; i++) {
      const at = x.oneDay ? now - 9 * D + i * 6e5 : now - Math.floor(r() * span * D) - 36e5;
      const id = `${who}-${seed}-${g}-${i}`;
      const took = r() < x.take;
      const cand = { id: `s${id}:${x.kind}:1`, kind: x.kind, sid: `s${id}`, ref: `EX-${seed % 100}${g}${i}`, clientId: x.clientId, legSeq: 1, costInr: 8000, where: '', co2Kg: 0, uses: [], pBase: 0.5, pPlan: 0.3, savedH: 6, avoidedInr: 9000, by: 'twin' as const, reason: '' };
      const plan = { id, ref: `OPS-${g}${i}`, createdAt: at - 6e5, by: who, candidates: [cand], actions: r() < x.put ? [cand] : [], perShip: [] } as unknown as Plan;
      events.push({ ...base, id: `p${id}`, aggregateId: id, type: 'OPS_PLAN', plan, occurredAt: at - 6e5, recordedAt: at - 6e5 } as KernelEvent);
      events.push({ ...base, id: `d${id}`, aggregateId: id, type: 'OPS_PLAN_DECIDED', planId: id, approved: took ? [cand.id] : [], auto: false, occurredAt: at, recordedAt: at } as KernelEvent);
      const good = r() < (took ? (x.goodTake ?? 0.7) : (x.goodLeave ?? 0.7));
      ships.set(cand.sid, { id: cand.sid, plan: { ref: cand.ref, clientId: x.clientId }, plannedEta: at + 5 * D, actualDelivery: at + 5 * D + (good ? 0 : 10 * D) } as unknown as ShipmentState);
    }
  });
  events.sort((a, b) => a.recordedAt - b.recordedAt);
  return { events, ships };
}

export interface PricePlanted {
  partyId: string;
  n: number;
  /** percent above the agreed rate, which is 100,000 in these histories */
  above: number;
  /** how often the person asks for a better price, and how often they award it as bid; the rest is passed over */
  counter: number;
  award: number;
}
export const PRACTICE_AGREED = 100_000;
/** One person's spot offers over the last `span` days: a bid above the agreed rate beside a cheaper one. */
export function priceHistory(who: string, planted: readonly PricePlanted[], now: number, seed: number, span = 150): KernelEvent[] {
  const r = rng(seed);
  const out: KernelEvent[] = [];
  planted.forEach((x, g) => {
    for (let i = 0; i < x.n; i++) {
      const at = now - Math.floor(r() * span * D) - 36e5;
      const id = `o${who}${seed}-${g}-${i}`;
      const e = (type: string, t: number, body: object) => out.push({ id: `${type}${id}${out.length}`, aggregateId: id, shipmentId: '_spot', source: 'sim', actor: who, occurredAt: t, recordedAt: t, type, ...body } as unknown as KernelEvent);
      const bid = (partyId: string, rate: number) => ({ id: `b${id}${partyId}`, offerId: id, partyId, rate, ccy: 'INR', rateInr: rate, via: 'manual' });
      e('SPOT_OFFERED', at - 6e6, { offer: { id, loadId: `L${id}`, legSeq: 1, partyIds: [x.partyId, 'other'], closesAt: at + D } });
      const dear = bid(x.partyId, Math.round(PRACTICE_AGREED * (1 + x.above / 100)));
      e('SPOT_BID', at - 5e6, { bid: dear });
      e('SPOT_BID', at - 4e6, { bid: bid('other', PRACTICE_AGREED - 1000) });
      const roll = r();
      if (roll < x.counter) e('AGENT_NEGOTIATION_OPENED', at, { terms: { id: `n${id}`, subject: { kind: 'spot', offerId: id, partyId: x.partyId } }, move: {} });
      const won = roll >= x.counter && roll < x.counter + x.award ? dear : bid('other', PRACTICE_AGREED - 1000);
      e('SPOT_AWARDED', at + 1000, { offerId: id, bidId: won.id, partyId: won.partyId, rateInr: won.rateInr });
    }
  });
  return out.sort((a, b) => a.recordedAt - b.recordedAt);
}

export interface AnswerPlanted {
  duty: string;
  action: string;
  clientId: string;
  n: number;
  /** how often the person refuses */
  refuse: number;
}
/** One person's answers to agents' proposals, each about a shipment of the client. */
export function answerHistory(who: string, planted: readonly AnswerPlanted[], now: number, seed: number, span = 150): History {
  const r = rng(seed);
  const events: KernelEvent[] = [];
  const ships = new Map<string, ShipmentState>();
  planted.forEach((x, g) => {
    for (let i = 0; i < x.n; i++) {
      const at = now - Math.floor(r() * span * D) - 36e5;
      const id = `a${who}${seed}-${g}-${i}`;
      ships.set(`s${id}`, { id: `s${id}`, plan: { ref: `S${id}`, clientId: x.clientId } } as unknown as ShipmentState);
      const p = { id, duty: x.duty, action: x.action, target: { kind: 'intake', id, ref: `P-${g}${i}`, shipmentId: `s${id}` }, key: id, title: 'Practice', reason: '', evidence: [], moneyInr: 0, contacts: 'none', simulated: true };
      const base = { aggregateId: id, shipmentId: '_agents', source: 'sim' };
      events.push({ ...base, id: `p${id}`, type: 'AGENT_PROPOSED', actor: `desk:${x.duty}`, duty: x.duty, shadow: false, proposals: [p], withdrawn: [], occurredAt: at - 6e5, recordedAt: at - 6e5 } as unknown as KernelEvent);
      events.push({ ...base, id: `d${id}`, type: 'AGENT_DECIDED', actor: who, proposalId: id, duty: x.duty, decision: r() < x.refuse ? 'refused' : 'approved', occurredAt: at, recordedAt: at } as unknown as KernelEvent);
    }
  });
  events.sort((a, b) => a.recordedAt - b.recordedAt);
  return { events, ships };
}
