// The practice shipper (#494, part 2): sample data for practising as a shipper in the sandbox. One company that buys
// freight for itself, its three plants standing where a 4PL's clients would (its "business units"), and its own panel
// of carriers. All of it is fictional and simulated.
//
//   where it is used   the simulator (`makePlan` with `practiceShipperPlanning`), when the sandbox practises as a
//                      shipper; the reference lists (ref.ts `applyReference`) offer the three plants then, instead of
//                      the four sample clients. Both stay resolvable either way, so switching back breaks no name
//   gate (rule 6)      `practiceShipperPlanning` returns nothing unless the workspace can simulate, so a live
//                      workspace never gets these plans
//   what it hides      (part 3) `practiceScope`: while practising as a shipper the sandbox's events are scoped to the
//                      practice company, so shipments, orders and loads made for the 4PL sample clients are left out
//                      of every projection. Nothing is deleted (rule 1): switching back to a 4PL shows them again
//   carriers           a panel taken from the carriers the OS ships with, so rate cards and scorecards still work
//
// Nothing here imports values from ref.ts: ref.ts reads the plants from this file.
import type { Client } from './ref';
import type { TeamKind } from './teamkind';
import type { KernelEvent } from './types';
import { hash } from './ids';

export const PRACTICE_COMPANY = { name: 'Halden Pumps and Motors', short: 'Halden', refPrefix: 'HAL' } as const;

/** The three plants, as business units. Ids start BU- so they never read as a place id. */
export const PRACTICE_PLANTS: Client[] = [
  { id: 'BU-PNQ', name: 'Halden Pune plant', short: 'Pune plant', sla: 'standard' },
  { id: 'BU-CHN', name: 'Halden Sriperumbudur plant', short: 'Sriperumbudur plant', sla: 'standard' },
  { id: 'BU-MSR', name: 'Halden Manesar plant', short: 'Manesar plant', sla: 'standard' },
];
export const PRACTICE_PLANT_IDS = PRACTICE_PLANTS.map((p) => p.id);

/** The company's own carriers: two ocean lines, two airlines, its road hauliers in India, Europe and the US, and its
 *  contract warehouse. A subset of the carriers on record (ref.ts PARTIES). */
export const PRACTICE_CARRIERS: readonly string[] = ['MAEU', 'HLCU', 'EK', 'LH', 'DLV', 'TCI', 'EUR', 'USR', 'W3PL'];

/** Items each plant ships, for simulated shipment lines. */
export const PRACTICE_SKUS: Record<string, [string, string][]> = {
  'BU-PNQ': [['HAL-CP-15', 'Centrifugal pump 15 kW'], ['HAL-CP-30', 'Centrifugal pump 30 kW'], ['HAL-SP-KIT', 'Pump spares kit']],
  'BU-CHN': [['HAL-MT-11', 'Induction motor 11 kW'], ['HAL-MT-22', 'Induction motor 22 kW'], ['HAL-VFD-22', 'Variable speed drive 22 kW']],
  'BU-MSR': [['HAL-SUB-5', 'Submersible pump 5 kW'], ['HAL-SUB-7', 'Submersible pump 7.5 kW'], ['HAL-PNL-01', 'Pump control panel']],
};

/** Which plant ships on each sample lane: west and import lanes from Pune, south from Sriperumbudur, north from Manesar. */
const PLANT_BY_LANE: Record<string, string> = {
  IMP_OCEAN_CN: 'BU-PNQ',
  EXP_OCEAN_EU: 'BU-PNQ',
  EXP_AIR_EU: 'BU-CHN',
  EXP_AIR_US: 'BU-CHN',
  IMP_OCEAN_AE: 'BU-MSR',
  IMP_OCEAN_SG: 'BU-CHN',
  DOM_FTL_N: 'BU-MSR',
  DOM_FTL_S: 'BU-CHN',
  DC_FLOW: 'BU-PNQ',
};
/** The plant for a simulated shipment on a lane; a lane not in the table goes to a plant picked from the seed. */
export const plantFor = (laneId: string, seed: number): string => PLANT_BY_LANE[laneId] ?? PRACTICE_PLANT_IDS[parseInt(hash(`plant:${seed}`).slice(0, 6), 36) % PRACTICE_PLANT_IDS.length];

/** How the simulator plans for the practice shipper: its plants, its carriers, its reference prefix. */
export interface ShipperPlanning {
  clientFor: (laneId: string, seed: number) => string;
  parties: readonly string[];
  refPrefix: string;
}
/**
 * The simulator's settings when practising as a shipper, or nothing: only a workspace that can simulate (the sandbox)
 * and only when it practises as a shipper. A live shipper team plans its own shipments; nothing here reaches it.
 */
export function practiceShipperPlanning(o: { canSimulate: boolean; kind: TeamKind }): ShipperPlanning | undefined {
  if (!o.canSimulate || o.kind !== 'shipper') return undefined;
  return { clientFor: plantFor, parties: PRACTICE_CARRIERS, refPrefix: PRACTICE_COMPANY.refPrefix };
}

/** The client a record belongs to, from the event that starts it: a shipment, an order or a load. */
function clientOfStart(e: KernelEvent): string | undefined {
  if (e.type === 'SHIPMENT_CREATED') return e.plan.clientId;
  if (e.type === 'ORDER_CREATED') return e.order.clientId;
  if (e.type === 'LOAD_PLANNED') return e.load.clientId;
  return undefined;
}
const PLANT_SET = new Set(PRACTICE_PLANT_IDS);
/**
 * The sandbox's events as the practice shipper sees them (#494, part 3): the events of every shipment, order or load
 * started for someone other than its plants are left out, so the 4PL sample clients' records do not show while
 * practising as a shipper. Everything else (reference data, world events, settings) stays. A view, not a deletion:
 * the log keeps every event, and the same list comes back unchanged in a live workspace or when practising as a 4PL.
 */
export function practiceScope(events: KernelEvent[], o: { canSimulate: boolean; kind: TeamKind }): KernelEvent[] {
  if (!o.canSimulate || o.kind !== 'shipper') return events;
  const other = new Set<string>();
  for (const e of events) {
    const c = clientOfStart(e);
    if (c && !PLANT_SET.has(c)) other.add(e.shipmentId);
  }
  return other.size ? events.filter((e) => !other.has(e.shipmentId)) : events;
}

/** The line the sandbox shows while practising as a shipper. */
export const practiceShipperNote = `Practising as a shipper on simulated data: ${PRACTICE_COMPANY.name} (fictional), with its ${PRACTICE_PLANTS.map((p) => p.short).join(', ').replace(/, ([^,]*)$/, ' and $1')} as business units and its own carriers. Shipments and sample orders made now are theirs; any made while practising as a 4PL are hidden here and come back when you practise as a 4PL again. 4PL screens such as client billing, margin, quotes and client updates are hidden.`;
