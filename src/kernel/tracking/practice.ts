// Invented practice message shapes, not ULIP or SIM-provider specifications. No network or credentials.
import { evtId } from '../ids';
import type { KernelEvent, ShipmentState } from '../types';
import type { Workspace } from '../work';
import { matchMilestone } from '../../../server/carriers/match';

export type PracticeRoadEvent = {
  simulated: true;
  feed: 'fastag' | 'sim';
  eventId: string;
  vehicle: string;
  lr: string;
  kind: 'toll_crossing' | 'trip_departed' | 'trip_arrived';
  at: string; // UTC ISO string with seconds
  place: string; // planned location id, never guessed from a toll name or GPS coordinate
  driverConsent?: boolean;
};
export type Review = { eventId: string; reason: string };
export type PracticeTrackingResult = { events: KernelEvent[]; review: Review[]; known: number };

function sandbox(ws: Workspace) {
  if (ws !== 'sandbox') throw new Error('Practice road tracking is available only in the sandbox.');
}
/** Sample records deliberately use made-up vehicle, LR and location values. */
export function roadTrackingSamples(ws: Workspace): PracticeRoadEvent[] {
  sandbox(ws);
  return [
    { simulated: true, feed: 'fastag', eventId: 'sample-toll-1', vehicle: 'SIM-TRUCK-01', lr: 'SIM-LR-01', kind: 'toll_crossing', at: '2026-12-16T06:00:00Z', place: 'SIM-TOLL-01' },
    { simulated: true, feed: 'sim', eventId: 'sample-sim-1', vehicle: 'SIM-TRUCK-01', lr: 'SIM-LR-01', kind: 'trip_arrived', at: '2026-12-16T07:00:00Z', place: 'SIM-DESTINATION', driverConsent: true },
  ];
}
/** Return simulated events and review items only; no automatic posting or live connections. */
export function readPracticeRoadTracking(ws: Workspace, records: PracticeRoadEvent[], ships: Iterable<ShipmentState>, now: number): PracticeTrackingResult {
  sandbox(ws);
  const result: PracticeTrackingResult = { events: [], review: [], known: 0 };
  const legs = [...ships].filter(s => s.events.length > 0 && s.events.every(e => e.ws !== 'live')).flatMap(s => s.legs.filter(l => l.mode === 'road').map(leg => ({ shipment: s, leg })));
  const seen = new Set<string>();
  const claims = new Map<string, { eventId: string; recordId: string }>();
  const conflicted = new Set<string>();
  for (const r of records) {
    const id = typeof r?.eventId === 'string' ? r.eventId : '';
    const review = (reason: string) => result.review.push({ eventId: id, reason });
    if (!r || r.simulated !== true || !['fastag', 'sim'].includes(r.feed) || !id || id.length > 100 || typeof r.vehicle !== 'string' || !r.vehicle.trim() || typeof r.lr !== 'string' || !r.lr.trim() || typeof r.place !== 'string' || !r.place.trim() || typeof r.at !== 'string') { review('Invalid or non-synthetic practice record'); continue; }
    if (r.feed === 'sim' && r.driverConsent !== true) { review('Driver consent is not recorded'); continue; }
    if (r.kind === 'toll_crossing' && r.feed === 'fastag') { review('A toll crossing is not a pickup, departure, arrival or delivery milestone'); continue; }
    const code = r.feed === 'sim' && r.kind === 'trip_departed' ? 'DEPARTED' : r.feed === 'sim' && r.kind === 'trip_arrived' ? 'ARRIVED' : null;
    if (!code) { review('Unsupported feed and status combination'); continue; }
    const at = Date.parse(r.at);
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(r.at) || !Number.isFinite(at) || new Date(at).toISOString().replace('.000Z', 'Z') !== r.at) { review('A valid UTC event time is required'); continue; }
    if (!Number.isFinite(now) || at > now) { review('An actual event cannot be in the future'); continue; }
    const candidates = legs.filter(({ leg }) => String(leg.details.vehicle ?? '').trim() === r.vehicle.trim() && String(leg.details.lr ?? '').trim() === r.lr.trim());
    if (candidates.length !== 1) { review('Vehicle and LR do not uniquely identify a road leg'); continue; }
    const { shipment, leg } = candidates[0];
    const match = matchMilestone(leg, { code, classifier: 'ACT', at, place: r.place }, now);
    if (match.kind === 'unmatched') { review(match.why); continue; }
    const eventId = evtId('practice-road', r.feed, shipment.id, leg.seq, code, at);
    if (match.kind === 'known' || seen.has(eventId)) { result.known++; continue; }
    const claim = `${shipment.id}|${leg.seq}|${code}|${match.locationId}`;
    if (conflicted.has(claim)) { review('Conflicting reports for the same milestone'); continue; }
    const previous = claims.get(claim);
    if (previous) {
      result.events = result.events.filter(e => e.id !== previous.eventId);
      seen.delete(previous.eventId);
      claims.delete(claim);
      conflicted.add(claim);
      result.review.push({ eventId: previous.recordId, reason: 'Conflicting reports for the same milestone' });
      review('Conflicting reports for the same milestone');
      continue;
    }
    seen.add(eventId);
    claims.set(claim, { eventId, recordId: id });
    result.events.push({ id: eventId, aggregateId: shipment.id, shipmentId: shipment.id, type: 'MILESTONE', classifier: 'ACT', code, legSeq: leg.seq, at, locationId: match.locationId, note: `Simulated SIM trip tracking (${r.kind}); practice only`, occurredAt: at, recordedAt: now, source: 'sim', actor: 'sim' });
  }
  return result;
}
