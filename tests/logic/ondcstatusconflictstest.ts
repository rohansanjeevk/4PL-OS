import { ok, done } from './_ok';
import { findOndcStatusConflicts } from '../../src/kernel/ondcstatusconflicts';
import { sources } from '../../src/kernel/sources';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

type Milestone = Extract<KernelEvent, { type: 'MILESTONE' }>;
const ship = { id: 'practice', plan: { sim: { seed: 1, profile: 'practice' } }, events: [] } as unknown as ShipmentState;
const ships = new Map([[ship.id, ship]]);
const candidate = { id: 'a', aggregateId: 'practice', shipmentId: 'practice', type: 'MILESTONE', classifier: 'ACT', code: 'PICKED_UP', legSeq: 1, at: 100, locationId: 'A', occurredAt: 100, recordedAt: 120, source: 'sim', actor: 'sim' } as Milestone;
const alternate = { ...candidate, id: 'b', at: 101, occurredAt: 101 };
const result = findOndcStatusConflicts('sandbox', [candidate, { ...candidate, id: 'repeat' }, alternate], ships);
ok('a different time for the same milestone is flagged with both distinct alternatives', result.length === 1 && result[0].alternatives.length === 2 && result[0].alternatives[0].id === 'a' && result[0].alternatives[1].id === 'b');
ok('a different location also conflicts', findOndcStatusConflicts('sandbox', [candidate, { ...candidate, id: 'c', locationId: 'B' }], ships).length === 1);
ok('identical values, another leg or another milestone do not conflict', findOndcStatusConflicts('sandbox', [candidate, { ...candidate, id: 'repeat' }, { ...candidate, id: 'leg', legSeq: 2 }, { ...candidate, id: 'delivery', code: 'DELIVERED' }], ships).length === 0);
ok('no candidate is changed or posted', candidate.at === 100 && alternate.at === 101 && ship.events.length === 0);
function refuses(f: () => unknown) { try { f(); return false; } catch { return true; } }
ok('live workspace, real shipment, non-simulated candidate and invalid time are refused', refuses(() => findOndcStatusConflicts('live', [candidate], ships)) && refuses(() => findOndcStatusConflicts('sandbox', [candidate], new Map([[ship.id, { ...ship, plan: {} } as ShipmentState]]))) && refuses(() => findOndcStatusConflicts('sandbox', [{ ...candidate, source: 'manual' }], ships)) && refuses(() => findOndcStatusConflicts('sandbox', [{ ...candidate, at: NaN }], ships)));
const reader = await sources.practiceOndcStatus.load();
const raw = reader.ondcStatusPracticeSample('sandbox').text;
const other = raw.replace('2026-12-16T06:00:00Z', '2026-12-16T06:01:00Z');
const realFixture = { id: 'practice', plan: { sim: { seed: 1, profile: 'practice' } }, events: [], legs: [{ seq: 1, mode: 'road', partyId: 'DLV', milestones: [{ code: 'PICKED_UP', locationId: 'INNSA', act: null }] }] } as unknown as ShipmentState;
const fixtureShips = new Map([[realFixture.id, realFixture]]);
const link = { transactionId: 'sim-transaction', bppId: 'sim-bpp.example', orderId: 'sim-order', fulfillmentId: 'sim-fulfillment', shipmentId: 'practice', partyId: 'DLV', places: [{ gps: '19.07,72.88', locationId: 'INNSA' }] };
const now = Date.UTC(2026, 11, 16, 7);
const events = [raw, other].flatMap((text) => reader.readOndcStatusPractice('sandbox', text, [link], fixtureShips, now).events).filter((e): e is Milestone => e.type === 'MILESTONE');
ok('two actual practice reader results for different times are flagged together', events.length === 2 && findOndcStatusConflicts('sandbox', events, fixtureShips)[0]?.alternatives.length === 2);
const liveTainted = { ...ship, events: [{ ws: 'live' }] } as unknown as ShipmentState;
ok('a practice shipment containing a live event is refused', refuses(() => findOndcStatusConflicts('sandbox', [candidate], new Map([[ship.id, liveTainted]]))));
done();
