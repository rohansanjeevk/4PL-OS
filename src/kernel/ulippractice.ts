// Invented ULIP-style consignment status reader for offline sandbox review; not a ULIP
// specification, and no network, consent, booking or event writes (#2161, part of #564).
import { evtId } from './ids';
import { exactPlace, matchMilestone } from '../../server/carriers/match';
import type { KernelEvent, ShipmentState } from './types';
import type { Workspace } from './work';

export interface UlipPracticeLink { consignmentRef: string; shipmentId: string; partyId: string }
const obj = (v: unknown): Record<string, unknown> | undefined => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : undefined;
const str = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= 200;
function sandbox(ws: Workspace) { if (ws !== 'sandbox') throw new Error('ULIP practice is available only in the sandbox.'); }
function timestamp(v: unknown, now: number) {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(v)) return;
  const t = Date.parse(v);
  if (!Number.isFinite(t) || t < 946684800000 || t > now || new Date(t).toISOString().slice(0, 19) !== v.slice(0, 19)) return;
  return t;
}
export function ulipPracticeSample(ws: Workspace) {
  sandbox(ws);
  return { simulated: true as const, text: JSON.stringify({ source: 'ULIP-PRACTICE', simulated: true, consignments: [{ ref: 'SIM-CONSIGNMENT-1', status: 'PICKED_UP', place: 'INNSA', at: '2026-12-16T06:00:00Z' }] }) };
}
export function readUlipPractice(ws: Workspace, raw: string, links: readonly UlipPracticeLink[], ships: Map<string, ShipmentState>, now: number) {
  sandbox(ws);
  const out: { simulated: true; events: KernelEvent[]; refused: { field: string; reason: string }[] } = { simulated: true, events: [], refused: [] };
  const no = (field: string, reason: string) => out.refused.push({ field, reason });
  if (!Number.isFinite(now)) { no('clock', 'A valid reference time is required.'); return out; }
  if (new TextEncoder().encode(raw).length > 1_000_000) { no('payload', 'Payload is too large.'); return out; }
  let p: Record<string, unknown> | undefined; try { p = obj(JSON.parse(raw)); } catch { no('payload', 'Invalid JSON.'); return out; }
  if (!p || p.source !== 'ULIP-PRACTICE' || p.simulated !== true) { no('source', 'Expected a simulated ULIP practice payload.'); return out; }
  const rows = p.consignments;
  if (!Array.isArray(rows) || !rows.length || rows.length > 200) { no('consignments', 'Expected 1 to 200 consignment records.'); return out; }
  const refs = rows.map((x) => obj(x)?.ref);
  rows.forEach((value, index) => {
    const row = obj(value), field = `consignments[${index}]`;
    if (!str(row?.ref) || refs.filter((x) => x === row.ref).length !== 1) { no(field, 'Consignment reference is missing or duplicated.'); return; }
    const matching = links.filter((l) => l.consignmentRef === row.ref);
    const link = matching.length === 1 ? matching[0] : undefined, ship = link && ships.get(link.shipmentId);
    if (!link || !ship?.plan.sim || ship.events.some((e) => e.ws === 'live')) { no(field, 'Consignment must uniquely match a simulated shipment.'); return; }
    const status = row.status;
    if (status !== 'PICKED_UP' && status !== 'DELIVERED') { no(field, 'Unsupported consignment status.'); return; }
    const at = timestamp(row.at, now);
    if (at == null) { no(field, 'The status needs its own valid UTC timestamp.'); return; }
    const place = str(row.place) ? exactPlace(row.place) : undefined;
    if (!place) { no(field, 'The reported place must be one known location code.'); return; }
    const matches = ship.legs.filter((l) => l.mode === 'road' && l.partyId === link.partyId)
      .map((l) => ({ l, m: matchMilestone(l, { code: status, classifier: 'ACT', at, place }, now) }))
      .filter((x) => x.m.kind === 'new');
    if (matches.length !== 1) { no(field, 'Status does not match exactly one unrecorded planned carrier milestone.'); return; }
    out.events.push({ id: evtId('ulippractice', JSON.stringify([ship.id, row.ref, matches[0].l.seq, status, at, place])), aggregateId: ship.id, shipmentId: ship.id, type: 'MILESTONE', classifier: 'ACT', code: status, legSeq: matches[0].l.seq, at, locationId: place, occurredAt: at, recordedAt: now, source: 'sim', actor: 'sim', note: 'Simulated ULIP-style consignment status (invented shape)' });
  });
  return out;
}
