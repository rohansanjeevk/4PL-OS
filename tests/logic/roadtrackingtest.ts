import { ok, done } from './_ok';
import { sources } from '../../src/kernel/sources';
const practiceRoadTracking = await sources.practiceRoadTracking.load(); // on demand, so the first screen does not carry it (#2123)
import { makePlan, creationEvent } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { inWorkspace } from '../../src/kernel/work';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';
import type { PracticeRoadEvent } from '../../src/kernel/tracking/practice';

const now = Date.UTC(2026, 11, 16, 8);
let shipment: ShipmentState | undefined;
for (let i = 0; i < 500; i++) {
  const p = makePlan(i, 77, now - 5 * 864e5);
  if (!p.plan.legs.some(l => l.mode === 'road' && l.milestones.some(m => m.code === 'ARRIVED'))) continue;
  shipment = project([creationEvent(p.id, p.plan, p.createdAt)], now).get(p.id);
  break;
}
if (!shipment) throw new Error('No practice road fixture');
const leg = shipment.legs.find(l => l.mode === 'road' && l.milestones.some(m => m.code === 'ARRIVED'))!;
const arrived = leg.milestones.find(m => m.code === 'ARRIVED')!;
const sample = practiceRoadTracking.roadTrackingSamples('sandbox');
const s: PracticeRoadEvent = { ...sample[1], vehicle: String(leg.details.vehicle), lr: String(leg.details.lr), place: arrived.locationId };
const read = (rs: PracticeRoadEvent[], ss = [shipment!]) => practiceRoadTracking.readPracticeRoadTracking('sandbox', rs, ss, now);
const good = read([s]);
const event = good.events[0] as Extract<KernelEvent, { type: 'MILESTONE' }>;
ok('source has no connected provider', sources.practiceRoadTracking.enabled === false);
ok('sample arrival becomes a simulated milestone on the exact road leg', good.events.length === 1 && event.code === 'ARRIVED' && event.shipmentId === shipment.id && event.legSeq === leg.seq && event.locationId === arrived.locationId && event.source === 'sim' && inWorkspace(event, 'sandbox') && !inWorkspace(event, 'live'));
ok('the same event gets a deterministic id and deduplicates in a batch', read([s]).events[0].id === event.id && read([s, s]).events.length === 1 && read([s, s]).known === 1);
const projected = project([...shipment.events, event], now).get(shipment.id);
ok('returned event projects onto the planned milestone', projected?.legs.find(l => l.seq === leg.seq)?.milestones.find(m => m.code === 'ARRIVED')?.act === event.at);
const already = read([s], [projected!]);
const conflicting = read([s, { ...s, eventId: 'another', at: '2026-12-16T07:30:00Z' }]);
ok('conflicting reports for one milestone are held for review', conflicting.events.length === 0 && conflicting.review.length === 2);
ok('a recorded actual is never overwritten', already.events.length === 0 && already.known === 1);
const toll = read([{ ...sample[0], vehicle: s.vehicle, lr: s.lr, place: arrived.locationId }]);
ok('toll crossing is kept for review rather than invented as an arrival', toll.events.length === 0 && toll.review.length === 1);
ok('no driver consent means no SIM event', read([{ ...s, driverConsent: false }]).events.length === 0);
ok('unknown vehicle and unknown place are not guessed', read([{ ...s, vehicle: 'UNKNOWN' }, { ...s, place: 'UNKNOWN' }]).review.length === 2);
const liveShip = { ...shipment, events: shipment.events.map(e => ({ ...e, ws: 'live' as const })) };
ok('live shipment data cannot be used in the sandbox adapter', read([s], [liveShip]).events.length === 0);
ok('ambiguous vehicle and LR are not matched', read([s], [shipment, shipment]).events.length === 0);
ok('invalid and future actual times are not used', read([{ ...s, at: '2026-02-30T07:00:00Z' }, { ...s, at: '2027-01-01T00:00:00Z' }]).review.length === 2);
ok('unsupported feed/status combinations and non-synthetic messages are refused', read([{ ...s, feed: 'fastag' }, { ...s, simulated: false } as unknown as PracticeRoadEvent]).review.length === 2);
let denied = 0;
try { practiceRoadTracking.roadTrackingSamples('live'); } catch { denied++; }
try { practiceRoadTracking.readPracticeRoadTracking('live', [s], [shipment], now); } catch { denied++; }
ok('live workspace cannot use practice samples or reader', denied === 2);
done();
