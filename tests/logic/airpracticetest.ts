import { ok, done } from './_ok';
import { makePlan, creationEvent } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { sources } from '../../src/kernel/sources';
const practiceAir = await sources.practiceAir.load(); // on demand, so the first screen does not carry it (#2123)
import type { MilestoneCode, ShipmentState } from '../../src/kernel/types';

const now = Date.UTC(2026, 11, 16, 9), codes: MilestoneCode[] = ['BOOKED', 'RECEIVED', 'DEPARTED', 'ARRIVED', 'DELIVERED'];
let ship: ShipmentState | undefined;
for (let i = 0; i < 400; i++) {
  const p = makePlan(i, 77, now - 5 * 864e5), leg = p.plan.legs.find(l => l.mode === 'air');
  if (!leg) continue;
  p.plan.refs.MAWB = 'SIM-AWB-01';
  leg.milestones = codes.map(code => ({ code, locationId: leg.from, plannedAt: now - 3600000 }));
  ship = project([creationEvent(p.id, p.plan, p.createdAt)], now).get(p.id); break;
}
if (!ship) throw new Error('no synthetic air shipment');
const s = ship, air = s.legs.find(l => l.mode === 'air')!, ships = new Map([[s.id, s]]);
const samples = practiceAir.airPracticeSamples('sandbox');
const first: any = { ...samples[0], station: air.from }, second: any = { ...samples[1], eventLocation: air.from };
const read = (p: unknown, ss = ships) => practiceAir.readAirPractice('sandbox', JSON.stringify(p), ss, now);
for (const [status, code] of [['BOOKED', 'BOOKED'], ['RCS', 'RECEIVED'], ['DEP', 'DEPARTED'], ['ARR', 'ARRIVED'], ['DLV', 'DELIVERED']]) {
  const r = read({ ...first, status });
  ok(`${status} maps to ${code}`, r.status === 'ok' && r.events[0]?.type === 'MILESTONE' && r.events[0].code === code && r.events[0].source === 'sim' && !r.events[0].ws);
}
const a = read(first), b = read({ ...second, eventCode: 'DEP', eventTime: first.at });
ok('both invented formats produce the same deterministic candidate', a.status === 'ok' && b.status === 'ok' && a.events[0].id === b.events[0].id);
ok('unknown code is refused with a reason', read({ ...first, status: 'UNKNOWN' }).status === 'rejected');
ok('unknown waybill is refused', read({ ...first, awb: 'SIM-UNKNOWN' }).status === 'rejected');
ok('ambiguous waybill is refused', read(first, new Map([[s.id, s], ['duplicate', { ...s, id: 'duplicate' }]])).status === 'rejected');
ok('missing station is refused', read({ ...first, station: '' }).status === 'rejected');
ok('unknown station is refused', read({ ...first, station: 'SIM-NOWHERE' }).status === 'rejected');
ok('impossible date is refused', read({ ...first, at: '2026-02-31T06:00:00Z' }).status === 'rejected');
ok('missing time is refused', read({ ...first, at: '' }).status === 'rejected');
ok('future actual is refused', read({ ...first, at: '2026-12-17T06:00:00Z' }).status === 'rejected');
ok('estimated time is not reported as actual', read({ ...second, eventTimeType: 'ESTIMATED' }).status === 'rejected');
ok('non-simulated shipment is refused', read(first, new Map([[s.id, { ...s, plan: { ...s.plan, sim: undefined } }]])).status === 'rejected');
ok('live-tagged shipment is refused', read(first, new Map([[s.id, { ...s, events: s.events.map(e => ({ ...e, ws: 'live' as const })) }]])).status === 'rejected');
const malformed = practiceAir.readAirPractice('sandbox', '{', ships, now);
ok('malformed JSON has a reason', malformed.status === 'rejected' && !!malformed.reason);
let denied = 0; try { practiceAir.airPracticeSamples('live'); } catch { denied++; } try { practiceAir.readAirPractice('live', '{}', ships, now); } catch { denied++; }
ok('live workspace is blocked', denied === 2);
done();
