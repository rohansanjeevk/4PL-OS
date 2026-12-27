// Invented FOIS-style movement profile, NOT a FOIS or ULIP specification.
// Rail is not a shipment leg mode in this kernel; retain reported movements without relabelling a leg.
import { evtId } from './ids';
import type { FamilyId } from './eventfamily';
import type { KernelEvent, ShipmentState } from './types';
import type { Workspace } from './work';
export type RailPracticeEvent = { type: 'PRACTICE_RAIL_MOVEMENT'; rake: string; station: string; movement: 'arrival' | 'departure'; at: number; simulated: true };
export const PRACTICE_RAIL_EVENT_FAMILY: Record<RailPracticeEvent['type'], FamilyId> = { PRACTICE_RAIL_MOVEMENT: 'shipments' };
export interface PracticeRailRecord { simulated: true; eventId: string; rake: string; station: string; movement: 'arrival' | 'departure'; at: string }
export interface PracticeRailLink { rake: string; shipmentId: string; stations: readonly string[] }
function sandbox(ws: Workspace) { if (ws !== 'sandbox') throw new Error('Rail practice is available only in the sandbox.'); }
export function railPracticeSamples(ws: Workspace): PracticeRailRecord[] {
  sandbox(ws);
  return [
    { simulated: true, eventId: 'sample-rail-1', rake: 'SIM-RAKE-01', station: 'SIM-STATION-01', movement: 'arrival', at: '2026-12-16T06:00:00Z' },
    { simulated: true, eventId: 'sample-rail-2', rake: 'SIM-RAKE-01', station: 'SIM-STATION-01', movement: 'departure', at: '2026-12-16T06:30:00Z' },
  ];
}
export function readRailPractice(ws: Workspace, records: readonly PracticeRailRecord[], links: readonly PracticeRailLink[], ships: Map<string, ShipmentState>, now: number) {
  sandbox(ws);
  const out: { simulated: true; events: KernelEvent[]; review: { eventId: string; reason: string }[]; known: number } = { simulated: true, events: [], review: [], known: 0 }, seen = new Set<string>();
  for (const r of records) {
    const id = typeof r?.eventId === 'string' ? r.eventId : '';
    const no = (reason: string) => out.review.push({ eventId: id, reason });
    if (!r || r.simulated !== true || !id.trim() || id.length > 100 || typeof r.rake !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(r.rake) || typeof r.station !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(r.station) || !['arrival', 'departure'].includes(r.movement) || typeof r.at !== 'string') { no('Invalid or non-synthetic rail movement'); continue; }
    const at = Date.parse(r.at);
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(r.at) || !Number.isFinite(at) || new Date(at).toISOString().replace('.000Z', 'Z') !== r.at || !Number.isFinite(now) || at > now) { no('A valid non-future UTC time is required'); continue; }
    const hits = links.filter(l => l.rake === r.rake), link = hits.length === 1 ? hits[0] : undefined, ship = link && ships.get(link.shipmentId);
    if (!link || !ship?.plan.sim || !ship.events.length || ship.events.some(e => e.ws === 'live')) { no('Rake does not uniquely match a simulated shipment'); continue; }
    if (!Array.isArray(link.stations) || link.stations.filter(s => s === r.station).length !== 1) { no('Station is not uniquely listed for this practice rake'); continue; }
    const eventId = evtId('practice-rail', JSON.stringify([ship.id, r.rake, r.station, r.movement, at]));
    if (seen.has(eventId) || ship.events.some(e => e.id === eventId)) { out.known++; continue; }
    seen.add(eventId);
    out.events.push({ id: eventId, aggregateId: ship.id, shipmentId: ship.id, type: 'PRACTICE_RAIL_MOVEMENT', rake: r.rake, station: r.station, movement: r.movement, at, simulated: true, occurredAt: at, recordedAt: now, source: 'sim', actor: 'sim' });
  }
  return out;
}
/** Project sandbox events only, in the order of reported time; no station or time is inferred. */
export function projectPracticeRail(events: readonly KernelEvent[]) {
  return events.filter((e): e is Extract<KernelEvent, { type: 'PRACTICE_RAIL_MOVEMENT' }> => e.type === 'PRACTICE_RAIL_MOVEMENT' && e.ws !== 'live' && e.simulated === true && e.source === 'sim').sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
}
