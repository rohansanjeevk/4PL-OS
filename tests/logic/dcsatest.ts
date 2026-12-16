// Carrier tracking (server/carriers, issue #95): DCSA Track & Trace events become milestones only where they
// match a planned milestone exactly; nothing is guessed, and an actual already recorded is never overwritten.
import { ok, done } from './_ok';
import { makePlan, creationEvent } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { milestoneOf, toMilestones, trackingRef, type DcsaEvent } from '../../server/carriers/dcsa';
import { carrierClients } from '../../server/carriers/carriers';
import { trackShipments } from '../../server/carriers/track';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const now = Date.UTC(2026, 11, 16, 6);
// a shipment with an ocean leg, as planned (nothing reported yet)
let s: ShipmentState | undefined;
for (let i = 0; i < 200 && !s; i++) {
  const p = makePlan(i, 9, now);
  if (!p.plan.legs.some((l) => l.mode === 'ocean')) continue;
  const ship = project([{ ...creationEvent(p.id, p.plan, p.createdAt), ws: 'live' } as KernelEvent], now).get(p.id)!;
  const leg = ship.legs.find((l) => l.mode === 'ocean')!;
  if (leg.milestones.some((m) => m.code === 'LOADED') && leg.milestones.some((m) => m.code === 'ARRIVED') && leg.milestones.every((m) => m.act == null)) s = ship;
}
ok('found an ocean shipment for the fixture', !!s);
const ship = s!;
const leg = ship.legs.find((l) => l.mode === 'ocean')!;
const loaded = leg.milestones.find((m) => m.code === 'LOADED')!;
const arrived = leg.milestones.find((m) => m.code === 'ARRIVED')!;
const iso = (t: number) => new Date(t).toISOString();
const eq = (code: string, at: number, place: string, extra: Partial<DcsaEvent> = {}): DcsaEvent => ({ eventType: 'EQUIPMENT', eventClassifierCode: 'ACT', equipmentEventTypeCode: code, eventDateTime: iso(at), emptyIndicatorCode: 'LADEN', eventLocation: { UNLocationCode: place }, ...extra });
const tr = (code: string, at: number, place: string, cls = 'ACT'): DcsaEvent => ({ eventType: 'TRANSPORT', eventClassifierCode: cls, transportEventTypeCode: code, eventDateTime: iso(at), transportCall: { UNLocationCode: place, modeOfTransport: 'VESSEL' } });

// the code map comes from STD_CODE in ref.ts
ok('LOAD is loaded, DEPA departed, ARRI arrived, DISC discharged, GTIN received, GTOT available', milestoneOf(eq('LOAD', now, 'X')) === 'LOADED' && milestoneOf(tr('DEPA', now, 'X')) === 'DEPARTED' && milestoneOf(tr('ARRI', now, 'X')) === 'ARRIVED' && milestoneOf(eq('DISC', now, 'X')) === 'DISCHARGED' && milestoneOf(eq('GTIN', now, 'X')) === 'RECEIVED' && milestoneOf(eq('GTOT', now, 'X')) === 'AVAILABLE');
ok('stuffing and shipment events map to nothing', milestoneOf(eq('STUF', now, 'X')) === null && milestoneOf({ eventType: 'SHIPMENT' }) === null);

const atLoad = loaded.plannedAt + 3 * 3600_000;
const etaArr = arrived.plannedAt + 30 * 3600_000;
const r = toMilestones(ship, leg.seq, 'MAEU', 'Maersk', [
  eq('LOAD', atLoad, loaded.locationId), // matches
  tr('ARRI', etaArr, arrived.locationId, 'EST'), // an estimate: matches
  eq('LOAD', atLoad, 'SGSIN'), // a transshipment port: no planned milestone there
  eq('DISC', atLoad, loaded.locationId, { emptyIndicatorCode: 'EMPTY' }), // an empty box
  tr('ARRI', etaArr, arrived.locationId, 'PLN'), // planned times are not facts
  eq('LOAD', now + 5 * 864e5, loaded.locationId), // an actual in the future
  { eventType: 'EQUIPMENT', eventClassifierCode: 'ACT', equipmentEventTypeCode: 'LOAD', eventDateTime: 'not a date', eventLocation: { UNLocationCode: loaded.locationId } },
], now);
ok('two events match, five are left out', r.events.length === 2 && r.unmatched === 5, JSON.stringify({ n: r.events.length, un: r.unmatched }));
const [load, eta] = r.events as Extract<KernelEvent, { type: 'MILESTONE' }>[];
ok('the actual load is recorded as it happened, live, by the carrier', load.code === 'LOADED' && load.classifier === 'ACT' && load.at === atLoad && load.locationId === loaded.locationId && load.ws === 'live' && load.actor === 'carrier:MAEU' && load.source === 'system');
ok('the arrival estimate is recorded as an estimate', eta.code === 'ARRIVED' && eta.classifier === 'EST' && eta.at === etaArr);
ok('ids are deterministic, so a repeat poll writes nothing new', toMilestones(ship, leg.seq, 'MAEU', 'Maersk', [eq('LOAD', atLoad, loaded.locationId)], now + 999).events[0].id === load.id);
ok('the note says where it came from', /Maersk tracking \(DCSA LOAD\)/.test(load.note ?? ''));

// once recorded, the same actual is skipped and a different one does not overwrite it
const after = project([...ship.events, load], now).get(ship.id)!;
const again = toMilestones(after, leg.seq, 'MAEU', 'Maersk', [eq('LOAD', atLoad + 3600_000, loaded.locationId)], now);
ok('an actual already recorded is never overwritten', again.events.length === 0 && again.skipped === 1);

// what we ask for
const withBox = { ...ship, plan: { ...ship.plan, refs: { ...ship.plan.refs, Container: 'msku1234567' } }, legs: ship.legs.map((l) => ({ ...l, details: { ...l.details, container: undefined } })) };
ok('the container number is preferred and normalised', JSON.stringify(trackingRef(withBox, leg.seq)) === JSON.stringify({ kind: 'equipment', ref: 'MSKU1234567' }));
const noBox = { ...withBox, plan: { ...withBox.plan, refs: { MBL: 'MAEU123456789' } } };
ok('without a valid container, the bill of lading', JSON.stringify(trackingRef(noBox, leg.seq)) === JSON.stringify({ kind: 'document', ref: 'MAEU123456789' }));

// carriers switch on only with a key; the request carries it in the carrier's header
ok('no key, no carrier', carrierClients({}).size === 0);
const seen: { url: string; headers: Record<string, string> }[] = [];
const fake = (async (url: string, init?: RequestInit) => {
  seen.push({ url, headers: init?.headers as Record<string, string> });
  return new Response(JSON.stringify([eq('LOAD', atLoad, loaded.locationId)]), { status: 200 });
}) as typeof fetch;
const clients = carrierClients({ CARRIER_MAEU_KEY: ' k-123 ', CARRIER_CMDU_URL: 'https://x.test/events' }, fake);
ok('a key switches a carrier on; a URL alone does not', clients.size === 1 && clients.has('MAEU'));
const tracked = await trackShipments([{ ...ship, legs: ship.legs.map((l) => (l.seq === leg.seq ? { ...l, partyId: 'MAEU' } : l)) }], clients, now, { slots: 1 });
ok('a pass asks the carrier once per open ocean leg and records what matches', tracked.calls === 1 && tracked.events.length === 1 && tracked.errors.length === 0, JSON.stringify({ ...tracked, events: tracked.events.length }));
ok('the key goes in the carrier header, trimmed, and the reference in the query', seen[0]?.headers['Consumer-Key'] === 'k-123' && /equipmentReference=|transportDocumentReference=/.test(seen[0]?.url ?? ''));
const failing = carrierClients({ CARRIER_MAEU_KEY: 'k' }, (async () => new Response('no', { status: 500 })) as typeof fetch);
const many = Array.from({ length: 6 }, (_, i) => ({ ...ship, id: `${ship.id}-${i}`, legs: ship.legs.map((l) => (l.seq === leg.seq ? { ...l, partyId: 'MAEU' } : l)) }));
const bad = await trackShipments(many, failing, now, { slots: 1 });
ok('a failing carrier is left alone after three errors in a run', bad.calls === 3 && bad.errors.length === 1 && bad.events.length === 0);

done();
