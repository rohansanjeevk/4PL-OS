// Synthetic project44 granular event practice only; no connection or writes.
import { buildIndex } from './intake';
import { evtId } from './ids';
import { exactPlace, matchMilestone } from '../../server/carriers/match';
import type { KernelEvent, MilestoneCode, ShipmentState } from './types';
import type { Workspace } from './work';

const codes: Record<string, MilestoneCode> = { PICKED_UP: 'PICKED_UP', DEPARTURE_FROM_STOP: 'DEPARTED', ARRIVAL_AT_STOP: 'ARRIVED', DELIVERY: 'DELIVERED' };
const norm = (s: string) => s.toUpperCase().replace(/[\s-]/g, '');
const text = (v: unknown): v is string => typeof v === 'string' && !!v.trim();
const object = (v: unknown): Record<string, any> => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, any> : {};
// Reject normalized impossible calendar dates as well as times without a zone.
function eventTime(v: unknown): number | undefined {
  if (typeof v !== 'string') return;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|[+-]\d{2}:\d{2})$/.exec(v);
  if (!m) return;
  const [y, month, day, hour, minute, second] = m.slice(1, 7).map(Number);
  if (y < 1000 || month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return;
  const date = new Date(Date.UTC(y, month - 1, day, hour, minute, second));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return;
  const at = Date.parse(v);
  return Number.isFinite(at) ? at : undefined;
}
function sandbox(ws: Workspace) { if (ws !== 'sandbox') throw new Error('project44 practice is available only in the sandbox.'); }

/** Synthetic granular event with explicit route context; replace the reference only with a practice reference. */
export function project44PracticeSample(ws: Workspace) {
  sandbox(ws);
  return { simulated: true as const, text: JSON.stringify({ eventId: 'sample-notification', eventType: 'shipments.v1.event.added', dataType: 'EventChange', context: { shipment: { identifiers: [{ type: 'BILL_OF_LADING', value: 'SAMPLE-REF' }], routeInfo: { stops: [{ id: 'sample-stop', location: { identifiers: [{ type: 'LOCODE', value: 'INNSA' }] } }] } } }, data: { eventNotification: { event: { id: 'sample-event', type: 'DEPARTURE_FROM_STOP', stopId: 'sample-stop', dateTimes: [{ type: 'ACTUAL', selected: true, dateTime: '2026-12-16T06:00:00Z' }] } } } }) };
}

/** Strict, read-only review candidate. A provider callback is not itself authority to post to a shipment. */
export function readProject44Practice(ws: Workspace, raw: string, ships: Map<string, ShipmentState>, now: number) {
  sandbox(ws);
  const reject = (reason: string) => ({ simulated: true as const, status: 'rejected' as const, reason, events: [] as KernelEvent[] });
  if (new TextEncoder().encode(raw).length > 1_000_000) return reject('Payload exceeds the practice size limit.');
  let p: Record<string, any>; try { p = object(JSON.parse(raw)); } catch { return reject('Invalid JSON.'); }
  if (p.eventType !== 'shipments.v1.event.added' || p.dataType !== 'EventChange') return reject('Only added granular shipment events are supported.');
  const shipment = object(object(p.context).shipment), ev = object(object(object(p.data).eventNotification).event);
  if (!text(p.eventId) || !text(ev.id)) return reject('Notification and event identifiers are required.');
  const code = text(ev.type) && Object.hasOwn(codes, ev.type) ? codes[ev.type] : undefined;
  if (!code) return reject('Unsupported event type.');
  const refs = Array.isArray(shipment.identifiers) ? shipment.identifiers.filter((x: any) => x?.type === 'BILL_OF_LADING' && text(x.value)).map((x: any) => norm(x.value)) : [];
  if (!refs.length || refs.some((r: string) => !r)) return reject('No bill of lading reference.');
  const hits = [...ships.values()].filter(s => [...buildIndex([s]).keys()].some(k => refs.includes(k.slice(k.indexOf(':') + 1))));
  if (hits.length !== 1 || !hits[0].plan.sim || hits[0].events.some(e => e.ws === 'live')) return reject('Reference does not uniquely match a simulated shipment.');
  const matchedRefs = [...buildIndex([hits[0]]).keys()].map(k => k.slice(k.indexOf(':') + 1));
  if (refs.some((ref: string) => !matchedRefs.includes(ref))) return reject('A supplied bill of lading does not match the shipment.');
  const selected = Array.isArray(ev.dateTimes) ? ev.dateTimes.filter((d: any) => d?.selected === true) : [];
  if (selected.length !== 1 || !['ACTUAL', 'ESTIMATE'].includes(selected[0].type) || eventTime(selected[0].dateTime) == null) return reject('One selected actual or estimate with an explicit time zone is required.');
  const at = eventTime(selected[0].dateTime)!, classifier = selected[0].type === 'ACTUAL' ? 'ACT' as const : 'EST' as const;
  if (!Number.isFinite(at) || !Number.isFinite(now)) return reject('Invalid event or review time.');
  const stops = object(shipment.routeInfo).stops;
  const stop = Array.isArray(stops) && text(ev.stopId) ? stops.filter((s: any) => s?.id === ev.stopId) : [];
  const ids = stop.length === 1 ? object(stop[0].location).identifiers : [];
  const places = Array.isArray(ids) ? [...new Set(ids.filter((i: any) => ['LOCODE', 'PORT_UN_LOCODE'].includes(i?.type) && text(i.value)).map((i: any) => exactPlace(i.value)).filter(Boolean))] : [];
  if (places.length !== 1 || typeof places[0] !== 'string') return reject('Event stop needs one known location code.');
  const place = places[0], s = hits[0];
  const matches = s.legs.map(l => ({ l, m: matchMilestone(l, { code, classifier, at, place }, now) })).filter(x => x.m.kind === 'new');
  if (matches.length !== 1) return reject('Event does not match exactly one unrecorded planned milestone.');
  const event: KernelEvent = { id: evtId('p44practice', s.id, ev.id), aggregateId: s.id, shipmentId: s.id, type: 'MILESTONE', classifier, code, legSeq: matches[0].l.seq, at, locationId: place, occurredAt: at, recordedAt: now, source: 'sim', actor: 'sim', note: 'Simulated project44 practice event' };
  return { simulated: true as const, status: 'ok' as const, events: [event] };
}
