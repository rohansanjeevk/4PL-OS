// Invented Cargo-IMP and ONE Record-style envelopes, not standards-compliant messages.
// Offline sandbox review only: no network connection, posting, credentials or provider.
import { evtId } from '../ids';
import type { KernelEvent, MilestoneCode, ShipmentState } from '../types';
import type { Workspace } from '../work';
import { matchMilestone } from '../../../server/carriers/match';

const codes: Record<string, MilestoneCode> = { BOOKED: 'BOOKED', RCS: 'RECEIVED', DEP: 'DEPARTED', ARR: 'ARRIVED', DLV: 'DELIVERED' };
type Shape = { simulated: true; format: 'cargo-imp-style'; eventId: string; awb: string; status: string; at: string; station: string } | { simulated: true; format: 'one-record-style'; eventId: string; eventFor: { awb: string }; eventCode: string; eventTime: string; eventTimeType: 'ACTUAL'; eventLocation: string };
const obj = (v: unknown): Record<string, any> => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, any> : {};
const present = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v === v.trim();
function sandbox(ws: Workspace) { if (ws !== 'sandbox') throw new Error('Air practice is available only in the sandbox.'); }
export function airPracticeSamples(ws: Workspace): Shape[] {
  sandbox(ws);
  return [
    { simulated: true, format: 'cargo-imp-style', eventId: 'sample-air-1', awb: 'SIM-AWB-01', status: 'DEP', at: '2026-12-16T06:00:00Z', station: 'INBOM' },
    { simulated: true, format: 'one-record-style', eventId: 'sample-air-2', eventFor: { awb: 'SIM-AWB-01' }, eventCode: 'ARR', eventTime: '2026-12-16T07:00:00Z', eventTimeType: 'ACTUAL', eventLocation: 'INDEL' },
  ];
}
/** The sample shapes are invented; candidates are never written automatically. */
export function readAirPractice(ws: Workspace, raw: string, ships: Map<string, ShipmentState>, now: number) {
  sandbox(ws);
  const reject = (reason: string) => ({ simulated: true as const, status: 'rejected' as const, reason, events: [] as KernelEvent[] });
  if (new TextEncoder().encode(raw).length > 1_000_000) return reject('Payload exceeds the practice size limit.');
  let p: Record<string, any>; try { p = obj(JSON.parse(raw)); } catch { return reject('Invalid JSON.'); }
  if (p.simulated !== true || !present(p.eventId) || p.eventId.length > 100) return reject('A simulated message and event identifier are required.');
  if (p.format !== 'cargo-imp-style' && p.format !== 'one-record-style') return reject('Unsupported practice message format.');
  const one = p.format === 'one-record-style';
  if (one && p.eventTimeType !== 'ACTUAL') return reject('Only an actual event time is supported.');
  const awb = one ? obj(p.eventFor).awb : p.awb, status = one ? p.eventCode : p.status;
  const time = one ? p.eventTime : p.at, place = one ? p.eventLocation : p.station;
  if (!present(awb)) return reject('An air waybill reference is required.');
  const code = present(status) && Object.hasOwn(codes, status) ? codes[status] : undefined;
  if (!code) return reject('Unsupported air status code.');
  if (!present(place)) return reject('An event station is required.');
  if (!present(time) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(time)) return reject('A valid UTC event time is required.');
  const at = Date.parse(time);
  if (!Number.isFinite(at) || new Date(at).toISOString().replace('.000Z', 'Z') !== time || !Number.isFinite(now) || at > now) return reject('A valid non-future UTC event time is required.');
  // Check all references before excluding live shipments so collisions cannot be silently ignored.
  const hits = [...ships.values()].filter(s => s.plan.refs.MAWB === awb || s.plan.refs.HAWB === awb);
  if (hits.length !== 1 || !hits[0].plan.sim || !hits[0].events.length || hits[0].events.some(e => e.ws === 'live')) return reject('Air waybill does not uniquely match a simulated shipment.');
  const ship = hits[0];
  const matches = ship.legs.filter(l => l.mode === 'air').map(leg => ({ leg, match: matchMilestone(leg, { code, classifier: 'ACT', at, place }, now) })).filter(x => x.match.kind === 'new');
  if (matches.length !== 1) return reject('Status and station do not match exactly one unrecorded air milestone.');
  const { leg, match } = matches[0];
  if (match.kind !== 'new') return reject('Air milestone cannot be matched.');
  const event: KernelEvent = { id: evtId('practice-air', ship.id, leg.seq, code, at, match.locationId), aggregateId: ship.id, shipmentId: ship.id, type: 'MILESTONE', classifier: 'ACT', code, legSeq: leg.seq, at, locationId: match.locationId, occurredAt: at, recordedAt: now, source: 'sim', actor: 'sim', note: 'Simulated air status; invented practice message' };
  return { simulated: true as const, status: 'ok' as const, events: [event] };
}
