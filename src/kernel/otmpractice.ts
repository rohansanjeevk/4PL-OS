// Narrow, synthetic Oracle Transportation Management transmission reader; no network or writes.
import { buildIndex } from './intake';
import { evtId } from './ids';
import { exactPlace, matchMilestone } from '../../server/carriers/match';
import type { KernelEvent, MilestoneCode, ShipmentState } from './types';
import type { Workspace } from './work';

const codes: Record<string, MilestoneCode> = { AF: 'PICKED_UP', X1: 'ARRIVED', D1: 'DELIVERED' };
const norm = (s: string) => s.toUpperCase().replace(/[\s-]/g, '');
const one = (parent: Element | undefined, name: string) => { const matches = parent ? Array.from(parent.children).filter(e => e.localName === name && e.namespaceURI === parent.namespaceURI) : []; return matches.length === 1 ? matches[0] : undefined; };
const value = (parent: Element | undefined, ...path: string[]) => { let e = parent; for (const name of path) e = one(e, name); return e && e.children.length === 0 ? (e.textContent ?? '').trim() : ''; };
const xid = (el: Element | undefined, field: string) => value(el, field, 'Gid', 'Xid');
function sandbox(ws: Workspace) { if (ws !== 'sandbox') throw new Error('Oracle OTM practice is available only in the sandbox.'); }
function eventTime(date: string, offset: string): number | undefined {
  if (!/^\d{14}$/.test(date) || !/^[+-]\d{2}:\d{2}$/.test(offset)) return;
  const y = +date.slice(0, 4), m = +date.slice(4, 6), d = +date.slice(6, 8), h = +date.slice(8, 10), min = +date.slice(10, 12), sec = +date.slice(12, 14);
  const z = new Date(Date.UTC(y, m - 1, d, h, min, sec));
  if (y < 1000 || m < 1 || m > 12 || h > 23 || min > 59 || sec > 59 || z.getUTCFullYear() !== y || z.getUTCMonth() !== m - 1 || z.getUTCDate() !== d || +offset.slice(1, 3) > 23 || +offset.slice(4, 6) > 59) return;
  const at = Date.parse(`${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}T${date.slice(8, 10)}:${date.slice(10, 12)}:${date.slice(12, 14)}${offset}`);
  return Number.isFinite(at) ? at : undefined;
}
export function otmPracticeSample(ws: Workspace) {
  sandbox(ws);
  return { simulated: true as const, text: `<?xml version="1.0"?><Transmission xmlns="http://xmlns.oracle.com/apps/otm/transmission/v6.4"><TransmissionBody><GLogXMLElement><PlannedShipment><Shipment><ShipmentHeader><ShipmentGid><Gid><Xid>SAMPLE-REF</Xid></Gid></ShipmentGid></ShipmentHeader></Shipment></PlannedShipment></GLogXMLElement><GLogXMLElement><ShipmentStatus><ShipmentGid><Gid><Xid>SAMPLE-REF</Xid></Gid></ShipmentGid><StatusCodeGid><Gid><Xid>D1</Xid></Gid></StatusCodeGid><EventDt><GLogDate>20261216060000</GLogDate><TZOffset>+00:00</TZOffset></EventDt><SSStop><SSLocation><LocationName>INNSA</LocationName></SSLocation></SSStop></ShipmentStatus></GLogXMLElement></TransmissionBody></Transmission>` };
}
export function readOtmPractice(ws: Workspace, xml: string, ships: Map<string, ShipmentState>, now: number) {
  sandbox(ws);
  const result: { simulated: true; shipments: { reference: string; shipmentId: string; simulated: true }[]; events: KernelEvent[]; refused: { index: number; reason: string }[]; error?: string } = { simulated: true, shipments: [], events: [], refused: [] };
  const fail = (error: string) => ({ ...result, error });
  if (xml.length > 1_000_000 || /<!DOCTYPE|<!ENTITY/i.test(xml)) return fail('XML is too large or contains a DTD or entity declaration.');
  if (typeof DOMParser === 'undefined') return fail('XML parser unavailable.');
  const doc = new DOMParser().parseFromString(xml, 'application/xml'), root = doc.documentElement;
  if (doc.querySelector('parsererror') || root.localName !== 'Transmission' || !['', 'http://xmlns.oracle.com/apps/otm', 'http://xmlns.oracle.com/apps/otm/transmission/v6.4'].includes(root.namespaceURI ?? '')) return fail('Invalid or unsupported OTM transmission.');
  const body = one(root, 'TransmissionBody'), records = body ? Array.from(body.children) : [];
  if (!records.length || records.length > 500 || records.some(e => e.localName !== 'GLogXMLElement' || e.namespaceURI !== root.namespaceURI)) return fail('Transmission needs between 1 and 500 transaction wrappers.');
  const match = (ref: string) => {
    if (!ref || !norm(ref)) return undefined;
    const hits = [...ships.values()].filter(s => [...buildIndex([s]).keys()].some(k => k.slice(k.indexOf(':') + 1) === norm(ref)));
    return hits.length === 1 && hits[0].plan.sim && !hits[0].events.some(e => e.ws === 'live') ? hits[0] : undefined;
  };
  records.forEach((wrapper, index) => {
    const refuse = (reason: string) => result.refused.push({ index: index + 1, reason });
    const entries = Array.from(wrapper.children).filter(c => c.localName !== 'TransactionHeader');
    if (entries.length !== 1) return refuse('Exactly one supported transaction is required.');
    const entry = entries[0];
    if (entry.namespaceURI !== root.namespaceURI) return refuse('Unsupported transaction namespace.');
    if (entry.localName === 'PlannedShipment' || entry.localName === 'ActualShipment') {
      const ref = xid(one(one(entry, 'Shipment'), 'ShipmentHeader'), 'ShipmentGid'), ship = match(ref);
      if (!ship) return refuse('Shipment reference does not uniquely match a simulated shipment.');
      result.shipments.push({ reference: ref, shipmentId: ship.id, simulated: true }); return;
    }
    if (entry.localName !== 'ShipmentStatus') return refuse('Unsupported transaction type.');
    const ref = xid(entry, 'ShipmentGid'), ship = match(ref);
    if (!ship) return refuse('Status reference does not uniquely match a simulated shipment.');
    const rawCode = xid(entry, 'StatusCodeGid'), code = Object.hasOwn(codes, rawCode) ? codes[rawCode] : undefined;
    if (!code) return refuse('Unsupported status code.');
    const at = eventTime(value(entry, 'EventDt', 'GLogDate'), value(entry, 'EventDt', 'TZOffset'));
    if (at == null || !Number.isFinite(now)) return refuse('A valid event time and explicit UTC offset are required.');
    const place = exactPlace(value(entry, 'SSStop', 'SSLocation', 'LocationName'));
    if (!place) return refuse('A known event stop is required.');
    const matches = ship.legs.map(l => ({ l, m: matchMilestone(l, { code, classifier: 'ACT', at, place }, now) })).filter(x => x.m.kind === 'new');
    if (matches.length !== 1) return refuse('Status does not match exactly one unrecorded planned milestone.');
    const event: KernelEvent = { id: evtId('otmpractice', ship.id, matches[0].l.seq, code, at, place), aggregateId: ship.id, shipmentId: ship.id, type: 'MILESTONE', classifier: 'ACT', code, legSeq: matches[0].l.seq, at, locationId: place, occurredAt: at, recordedAt: now, source: 'sim', actor: 'sim', note: 'Simulated Oracle OTM practice status' };
    result.events.push(event);
  });
  return result;
}
