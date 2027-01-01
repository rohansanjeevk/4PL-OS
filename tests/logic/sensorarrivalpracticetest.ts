import { ok, done } from './_ok';
import { makePlan, creationEvent } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { practiceSensorLatestArrival } from '../../src/kernel/sensorarrivalpractice';
import { readingColumns, type Reading } from '../../src/kernel/sensors';
import type { KernelEvent } from '../../src/kernel/types';

const now = Date.UTC(2027, 0, 1), plan = makePlan(3, 5150, now, 40);
const initial = project([creationEvent('SV1', plan.plan, plan.createdAt)], now).get('SV1')!;
const ship = { ...initial, plan: { ...initial.plan, sim: { seed: 1, profile: 'practice' } } };
let id = 0;
const event = (deviceId: string, times: number[], recordedAt: number, provider = 'sample', extra: object = {}): KernelEvent => ({
  id: `arrival-${id++}`, type: 'SENSOR_READINGS', aggregateId: 'SV1', shipmentId: 'SV1', occurredAt: times[0], recordedAt, source: 'sensor', actor: 'sample', deviceId, provider,
  readings: readingColumns(times.map((t) => ({ deviceId, t, tempC: 4 }) as Reading))!, ...extra,
}) as KernelEvent;
const events = [event('SIM-A', [now - 100], now - 5), event('SIM-A', [now - 10], now - 2), event('SIM-A', [now - 10], now - 7),
  event('SIM-A', [now - 10], now + 1), event('SIM-A', [now - 1], now + 1), event('SIM-B', [now - 30], now),
  event('SIM-C', [now - 1], now, 'real'), event('REAL-D', [now - 1], now), event('SIM-LIVE', [now - 1], now, 'sample', { ws: 'live' })];
const s = { ...ship, events: [...ship.events, ...events] };
const rows = practiceSensorLatestArrival(s, now, true)!;
ok('earliest eligible upload containing the latest sample wins, not the most recent unrelated upload', rows[0].deviceId === 'SIM-A' && rows[0].readingAt === now - 10 && rows[0].firstUploadAt === now - 7 && rows[0].delayMs === 3);
ok('an upload exactly at the selected time is included for its own tracker', rows[1].deviceId === 'SIM-B' && rows[1].firstUploadAt === now && rows[1].delayMs === 30);
ok('future uploads, live events, real providers and non-practice devices are excluded', rows.length === 2);
const odd = practiceSensorLatestArrival({ ...ship, events: [event('SIM-X', [now - 10], now - 20)] }, now, true)![0];
ok('an upload recorded before its sample keeps the time but cannot claim a nonnegative elapsed delay', odd.firstUploadAt === now - 20 && odd.delayMs === null);
const invalid = practiceSensorLatestArrival({ ...ship, events: [event('SIM-X', [now - 10], -8.64e15 - 1)] }, now, true)![0];
ok('out-of-range dates cannot yield a displayed elapsed time', invalid.delayMs === null);
ok('outside the sandbox, on real shipments and with an invalid clock no practice history is exposed', practiceSensorLatestArrival(s, now, false) === null && practiceSensorLatestArrival({ ...s, plan: { ...s.plan, sim: undefined } }, now, true) === null && practiceSensorLatestArrival(s, NaN, true) === null);
ok('without sample readings there are no arrival observations', practiceSensorLatestArrival(ship, now, true)?.length === 0);
done();
