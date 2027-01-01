// Synthetic ONDC logistics 1.2 on_status reader; no network, booking or event writes.
import { evtId } from './ids';
import { exactPlace, matchMilestone } from '../../server/carriers/match';
import type { KernelEvent, ShipmentState } from './types';
import type { Workspace } from './work';
export interface OndcStatusLink { transactionId: string; bppId: string; orderId: string; fulfillmentId: string; shipmentId: string; partyId: string; places: { gps: string; locationId: string }[] }
const obj = (v: unknown): Record<string, unknown> | undefined => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : undefined;
const str = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= 200;
function sandbox(ws: Workspace) { if (ws !== 'sandbox') throw new Error('ONDC status practice is available only in the sandbox.'); }
function timestamp(v: unknown, now: number) {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(v)) return;
  const t = Date.parse(v);
  if (!Number.isFinite(t) || t < 946684800000 || t > now || new Date(t).toISOString().slice(0, 19) !== v.slice(0, 19)) return;
  return t;
}
const gpsOk = (v: unknown): v is string => {
  if (typeof v !== 'string' || !/^-?\d{1,3}(?:\.\d+)?,\s*-?\d{1,3}(?:\.\d+)?$/.test(v)) return false;
  const [lat, lon] = v.split(',').map(Number); return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
};
export function ondcStatusPracticeSample(ws: Workspace) {
  sandbox(ws);
  return { simulated: true as const, text: JSON.stringify({ context: { domain: 'nic2004:60232', action: 'on_status', core_version: '1.2.0', bpp_id: 'sim-bpp.example', transaction_id: 'sim-transaction', message_id: 'sim-message', timestamp: '2026-12-16T06:05:00Z' }, message: { order: { id: 'sim-order', fulfillments: [{ id: 'sim-fulfillment', state: { descriptor: { code: 'Order-picked-up' } }, start: { location: { gps: '19.07,72.88' }, time: { timestamp: '2026-12-16T06:00:00Z' } } }] } } }) };
}
export function readOndcStatusPractice(ws: Workspace, raw: string, links: readonly OndcStatusLink[], ships: Map<string, ShipmentState>, now: number) {
  sandbox(ws);
  const out: { simulated: true; events: KernelEvent[]; refused: { field: string; reason: string }[] } = { simulated: true, events: [], refused: [] };
  const no = (field: string, reason: string) => out.refused.push({ field, reason });
  if (!Number.isFinite(now)) { no('clock', 'A valid reference time is required.'); return out; }
  if (new TextEncoder().encode(raw).length > 1_000_000) { no('payload', 'Payload is too large.'); return out; }
  let p: Record<string, unknown> | undefined; try { p = obj(JSON.parse(raw)); } catch { no('payload', 'Invalid JSON.'); return out; }
  const ctx = obj(p?.context), order = obj(obj(p?.message)?.order);
  if (!ctx || ctx.action !== 'on_status' || ctx.domain !== 'nic2004:60232' || ctx.core_version !== '1.2.0' || !str(ctx.transaction_id) || !str(ctx.message_id) || !str(ctx.bpp_id) || !str(order?.id) || timestamp(ctx.timestamp, now) == null) { no('context', 'Expected a complete ONDC logistics 1.2 status context and order ID.'); return out; }
  const fs = order.fulfillments;
  if (!Array.isArray(fs) || !fs.length || fs.length > 200) { no('fulfillments', 'Expected 1 to 200 fulfillment records.'); return out; }
  const ids = fs.map(x => obj(x)?.id);
  fs.forEach((value, index) => {
    const f = obj(value), id = f?.id, field = `fulfillments[${index}]`;
    if (!str(id) || ids.filter(x => x === id).length !== 1) { no(field, 'Fulfillment ID is missing or duplicated.'); return; }
    const matching = links.filter(l => l.transactionId === ctx.transaction_id && l.bppId === ctx.bpp_id && l.orderId === order.id && l.fulfillmentId === id);
    const link = matching.length === 1 ? matching[0] : undefined, ship = link && ships.get(link.shipmentId);
    if (!link || !ship?.plan.sim || ship.events.some(e => e.ws === 'live')) { no(field, 'Order and fulfillment must uniquely match a simulated shipment.'); return; }
    const code = obj(obj(f?.state)?.descriptor)?.code;
    if (code !== 'Order-picked-up' && code !== 'Order-delivered') { no(field, 'Unsupported fulfillment status.'); return; }
    const milestone = code === 'Order-picked-up' ? 'PICKED_UP' as const : 'DELIVERED' as const;
    const stop = obj(code === 'Order-picked-up' ? f?.start : f?.end), at = timestamp(obj(stop?.time)?.timestamp, now), gps = obj(stop?.location)?.gps;
    if (at == null) { no(field, 'The event needs its own valid UTC timestamp.'); return; }
    const places = gpsOk(gps) && Array.isArray(link.places) ? link.places.filter(x => x.gps === gps) : [];
    const place = places.length === 1 ? exactPlace(places[0].locationId) : undefined;
    if (!place) { no(field, 'The reported GPS must have one explicit known location mapping.'); return; }
    const matches = ship.legs.filter(l => l.mode === 'road' && l.partyId === link.partyId).map(l => ({ l, m: matchMilestone(l, { code: milestone, classifier: 'ACT', at, place }, now) })).filter(x => x.m.kind === 'new');
    if (matches.length !== 1) { no(field, 'Status does not match exactly one unrecorded planned carrier milestone.'); return; }
    out.events.push({ id: evtId('ondcstatus', JSON.stringify([ship.id, id, matches[0].l.seq, milestone, at, place])), aggregateId: ship.id, shipmentId: ship.id, type: 'MILESTONE', classifier: 'ACT', code: milestone, legSeq: matches[0].l.seq, at, locationId: place, occurredAt: at, recordedAt: now, source: 'sim', actor: 'sim', note: 'Simulated ONDC logistics status' });
  });
  return out;
}
