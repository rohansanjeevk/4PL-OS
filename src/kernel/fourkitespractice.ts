// Synthetic FourKites tracking callback practice only; no connection or writes.
import { buildIndex } from './intake';
import { evtId } from './ids';
import { exactPlace, matchMilestone } from '../../server/carriers/match';
import type { KernelEvent, ShipmentState } from './types';
import type { Workspace } from './work';

const norm = (s: string) => s.toUpperCase().replace(/[\s-]/g, '');
const text = (v: unknown): v is string => typeof v === 'string' && !!v.trim();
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
function sandbox(ws: Workspace) { if (ws !== 'sandbox') throw new Error('FourKites practice is available only in the sandbox.'); }

/** A fictional tracking callback, not a real provider message. */
export function fourKitesPracticeSample(ws: Workspace) {
  sandbox(ws);
  return { simulated: true as const, text: JSON.stringify({ MessageType: 'TRACKING_UPDATE', FourKitesLoadId: 1234, LoadNumber: 'SAMPLE-REF', Status: 'Delivered', StopName: 'INNSA', Timestamp: '2026-12-16T06:00:00Z' }) };
}

/** Strict, read-only review candidate; no actual callback is accepted or stored here. */
export function readFourKitesPractice(ws: Workspace, raw: string, ships: Map<string, ShipmentState>, now: number) {
  sandbox(ws);
  const reject = (reason: string) => ({ simulated: true as const, status: 'rejected' as const, reason, events: [] as KernelEvent[] });
  if (new TextEncoder().encode(raw).length > 1_000_000) return reject('Payload exceeds the practice size limit.');
  let p: any; try { p = JSON.parse(raw); } catch { return reject('Invalid JSON.'); }
  if (!p || Array.isArray(p) || typeof p !== 'object' || p.MessageType !== 'TRACKING_UPDATE') return reject('Only tracking update callbacks are supported.');
  if (p.Status !== 'Delivered') return reject('Unsupported tracking status.');
  if (!text(p.LoadNumber)) return reject('Load number is required.');
  const ref = norm(p.LoadNumber);
  if (!ref) return reject('Load number is required.');
  const hits = [...ships.values()].filter(s => [...buildIndex([s]).keys()].some(k => k.slice(k.indexOf(':') + 1) === ref));
  if (hits.length !== 1 || !hits[0].plan.sim || hits[0].events.some(e => e.ws === 'live')) return reject('Load number does not uniquely match a simulated shipment.');
  const at = eventTime(p.Timestamp);
  if (at == null) return reject('A valid timestamp with an explicit time zone is required.');
  if (!Number.isFinite(at) || !Number.isFinite(now)) return reject('Invalid event or review time.');
  const place = text(p.StopName) ? exactPlace(p.StopName) : undefined;
  if (!place) return reject('A known stop name or location code is required.');
  const s = hits[0], code = 'DELIVERED' as const, classifier = 'ACT' as const;
  const matches = s.legs.map(l => ({ l, m: matchMilestone(l, { code, classifier, at, place }, now) })).filter(x => x.m.kind === 'new');
  if (matches.length !== 1) return reject('Event does not match exactly one unrecorded planned delivery.');
  const event: KernelEvent = { id: evtId('fourkitespractice', s.id, code, matches[0].l.seq, at, place), aggregateId: s.id, shipmentId: s.id, type: 'MILESTONE', classifier, code, legSeq: matches[0].l.seq, at, locationId: place, occurredAt: at, recordedAt: now, source: 'sim', actor: 'sim', note: 'Simulated FourKites practice event' };
  return { simulated: true as const, status: 'ok' as const, events: [event] };
}
