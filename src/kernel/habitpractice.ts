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
