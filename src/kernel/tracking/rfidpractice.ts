// Invented LDB-style gate sightings, NOT the ULIP or Logistics Data Bank specification.
// Sandbox review candidates only; no provider connection or writes.
import { evtId } from '../ids';
import type { KernelEvent, ShipmentState } from '../types';
import type { Workspace } from '../work';
import { matchMilestone } from '../../../server/carriers/match';
export interface PracticeRfidSighting { simulated: true; eventId: string; container: string; facility: 'port' | 'cfs' | 'icd'; gate: 'in' | 'out'; at: string; place: string }
function sandbox(ws: Workspace) { if (ws !== 'sandbox') throw new Error('RFID practice is available only in the sandbox.'); }
export function rfidPracticeSamples(ws: Workspace): PracticeRfidSighting[] {
  sandbox(ws);
  return [{ simulated: true, eventId: 'sample-rfid-1', container: 'SIMU1234567', facility: 'port', gate: 'in', at: '2026-12-16T06:00:00Z', place: 'INNSA' }];
}
export function readRfidPractice(ws: Workspace, records: readonly PracticeRfidSighting[], ships: Iterable<ShipmentState>, now: number) {
  sandbox(ws);
  const out: { simulated: true; events: KernelEvent[]; review: { eventId: string; reason: string }[]; known: number } = { simulated: true, events: [], review: [], known: 0 };
  const candidates = [...ships].filter(s => !!s.plan.sim && s.events.length > 0 && s.events.every(e => e.ws !== 'live')).flatMap(shipment => shipment.legs.filter(leg => leg.mode === 'ocean' && typeof leg.details.container === 'string').map(leg => ({ shipment, leg })));
  const claims = new Map<string, { eventId: string; recordId: string }>(), conflicted = new Set<string>(), seen = new Set<string>();
  for (const r of records) {
    const id = typeof r?.eventId === 'string' ? r.eventId : '';
    const no = (reason: string) => out.review.push({ eventId: id, reason });
    if (!r || r.simulated !== true || !id.trim() || id.length > 100 || typeof r.container !== 'string' || !/^[A-Z]{4}\d{7}$/.test(r.container) || !['port', 'cfs', 'icd'].includes(r.facility) || !['in', 'out'].includes(r.gate) || typeof r.at !== 'string' || typeof r.place !== 'string' || !r.place.trim()) { no('Invalid or non-synthetic gate sighting'); continue; }
    const at = Date.parse(r.at);
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(r.at) || !Number.isFinite(at) || new Date(at).toISOString().replace('.000Z', 'Z') !== r.at || !Number.isFinite(now) || at > now) { no('A valid non-future UTC time is required'); continue; }
    const containerHits = candidates.filter(x => x.leg.details.container === r.container);
    const shipmentIds = new Set(containerHits.map(x => x.shipment.id));
    if (shipmentIds.size !== 1) { no('Container does not uniquely identify a simulated shipment'); continue; }
    const code = r.gate === 'in' ? 'ARRIVED' as const : 'DEPARTED' as const;
    const matching = containerHits.map(x => ({ ...x, match: matchMilestone(x.leg, { code, classifier: 'ACT', at, place: r.place }, now) }));
    const fresh = matching.filter(x => x.match.kind === 'new');
    if (fresh.length !== 1) { if (!fresh.length && matching.some(x => x.match.kind === 'known')) out.known++; else no('Gate does not match exactly one planned container milestone'); continue; }
    const { shipment, leg, match } = fresh[0]; if (match.kind !== 'new') continue;
    const eventId = evtId('practice-rfid', JSON.stringify([shipment.id, leg.seq, r.container, code, at, match.locationId]));
    if (seen.has(eventId)) { out.known++; continue; }
    const claim = JSON.stringify([shipment.id, leg.seq, code, match.locationId]);
    if (conflicted.has(claim)) { no('Conflicting reports for the same milestone'); continue; }
    const previous = claims.get(claim);
    if (previous) { out.events = out.events.filter(e => e.id !== previous.eventId); seen.delete(previous.eventId); claims.delete(claim); conflicted.add(claim); out.review.push({ eventId: previous.recordId, reason: 'Conflicting reports for the same milestone' }); no('Conflicting reports for the same milestone'); continue; }
    seen.add(eventId); claims.set(claim, { eventId, recordId: id });
    out.events.push({ id: eventId, aggregateId: shipment.id, shipmentId: shipment.id, type: 'MILESTONE', classifier: 'ACT', code, legSeq: leg.seq, at, locationId: match.locationId, occurredAt: at, recordedAt: now, source: 'sim', actor: 'sim', note: `Simulated ${r.facility} container gate ${r.gate}; invented practice profile` });
  }
  return out;
}
