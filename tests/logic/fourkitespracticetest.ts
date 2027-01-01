import { ok, done } from './_ok';
import { makePlan, creationEvent } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { sources } from '../../src/kernel/sources';
const practiceFourKites = await sources.practiceFourKites.load(); // on demand, so the first screen does not carry it (#2123)
import type { ShipmentState } from '../../src/kernel/types';
const now = Date.UTC(2026, 11, 16, 7);
let ship: ShipmentState | undefined;
for (let i = 0; i < 400; i++) {
  const p = makePlan(i, 77, now - 5 * 864e5); p.plan.ref = "SAMPLE-REF";
  const s = project([creationEvent(p.id, p.plan, p.createdAt)], now).get(p.id);
  if (s?.legs.some(l => l.milestones.some(m => m.code === 'DELIVERED'))) { ship = s; break; }
}
if (!ship) throw new Error('no synthetic shipment');
const s = ship, leg = s.legs.find(l => l.milestones.some(m => m.code === 'DELIVERED'))!, milestone = leg.milestones.find(m => m.code === 'DELIVERED')!;
const ships = new Map([[s.id, s]]), sample = practiceFourKites.fourKitesPracticeSample('sandbox');
const body = JSON.parse(sample.text); body.LoadNumber = s.plan.ref; body.StopName = milestone.locationId;
const read = (b = body, ss = ships) => practiceFourKites.readFourKitesPractice('sandbox', JSON.stringify(b), ss, now);
const clone = () => JSON.parse(JSON.stringify(body));
const result = read();
ok('synthetic callback yields a simulated milestone', result.status === 'ok' && result.events.length === 1 && result.events[0].shipmentId === s.id && result.events[0].source === 'sim' && !result.events[0].ws, JSON.stringify(result));
ok('same fact has the same id on replay', result.status === 'ok' && read().events[0]?.id === result.events[0]?.id);
let b = clone(); b.LoadNumber = 'UNKNOWN'; ok('unknown reference is refused', read(b).status === 'rejected');
const duplicate = { ...s, id: 'duplicate' }; ok('ambiguous reference is refused', read(body, new Map([[s.id, s], [duplicate.id, duplicate]])).status === 'rejected');
b = clone(); b.Timestamp = '2026-12-16T06:00:00'; ok('time without zone is refused', read(b).status === 'rejected');
b = clone(); b.Timestamp = '2026-02-31T06:00:00Z'; ok('invalid calendar date is refused', read(b).status === 'rejected');
b = clone(); b.StopName = null; ok('missing stop is refused', read(b).status === 'rejected');
b = clone(); b.Status = 'Delayed'; ok('unmapped status is refused', read(b).status === 'rejected');
b = clone(); b.MessageType = 'LOCATION_UPDATE'; ok('other callbacks are refused', read(b).status === 'rejected');
const malformed = practiceFourKites.readFourKitesPractice('sandbox', '{', ships, now); ok('malformed payload carries a reason', malformed.status === 'rejected' && !!malformed.reason);
let denied = 0; try { practiceFourKites.fourKitesPracticeSample('live'); } catch { denied++; } try { practiceFourKites.readFourKitesPractice('live', sample.text, ships, now); } catch { denied++; } ok('live workspace is refused', denied === 2);
done();
