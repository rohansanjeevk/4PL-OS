// Invented ULIP-style duplicate-reference demonstration, sandbox only and read-only.
import { sources } from './sources';
import type { ShipmentState } from './types';
import type { Workspace } from './work';

export async function sampleUlipDuplicate(ws: Workspace) {
  if (ws !== 'sandbox') throw new Error('ULIP practice is available only in the sandbox.');
  const reader = await sources.practiceUlip.load();
  const sample = JSON.parse(reader.ulipPracticeSample(ws).text);
  const first = sample.consignments[0];
  sample.consignments.push({ ...first, status: 'DELIVERED', at: '2026-12-16T06:10:00Z' });
  const ship = { id: 'practice-shipment', plan: { sim: { seed: 1, profile: 'practice' } }, events: [], legs: [{ seq: 1, mode: 'road', partyId: 'DLV', milestones: [{ code: 'PICKED_UP', locationId: 'INNSA', act: null }, { code: 'DELIVERED', locationId: 'INNSA', act: null }] }] } as unknown as ShipmentState;
  const links = [{ consignmentRef: 'SIM-CONSIGNMENT-1', shipmentId: ship.id, partyId: 'DLV' }];
  return reader.readUlipPractice(ws, JSON.stringify(sample), links, new Map([[ship.id, ship]]), Date.UTC(2026, 11, 16, 15));
}
