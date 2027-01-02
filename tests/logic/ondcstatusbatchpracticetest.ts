import { ok, done } from './_ok';
import { sources } from '../../src/kernel/sources';
import { ONDC_PRACTICE_BATCH_LIMIT, previewOndcStatusBatch, sampleOndcStatusBatch } from '../../src/kernel/ondcstatusbatchpractice';
import type { ShipmentState } from '../../src/kernel/types';

const reader = await sources.practiceOndcStatus.load();
const now = Date.UTC(2026, 11, 16, 7), sample = reader.ondcStatusPracticeSample('sandbox').text;
const ship = { id: 'S1', plan: { sim: { seed: 1, profile: 'practice' } }, events: [], legs: [{ seq: 1, mode: 'road', partyId: 'DLV', milestones: [{ code: 'PICKED_UP', locationId: 'INNSA', act: null }, { code: 'DELIVERED', locationId: 'INMUN', act: null }] }] } as unknown as ShipmentState;
const ships = new Map([[ship.id, ship]]);
const link = { transactionId: 'sim-transaction', bppId: 'sim-bpp.example', orderId: 'sim-order', fulfillmentId: 'sim-fulfillment', shipmentId: 'S1', partyId: 'DLV', places: [{ gps: '19.07,72.88', locationId: 'INNSA' }, { gps: '22.83,69.72', locationId: 'INMUN' }] };
const delivered = JSON.parse(sample);
delivered.message.order.fulfillments[0].state.descriptor.code = 'Order-delivered';
delivered.message.order.fulfillments[0].end = { location: { gps: '22.83,69.72' }, time: { timestamp: '2026-12-16T06:30:00Z' } };
const bad = sample.replace('sim-order', 'other-order');
const before = JSON.stringify(ship);
const result = await previewOndcStatusBatch('sandbox', [sample, sample, JSON.stringify(delivered), bad], [link], ships, now);
ok('exact repeated callbacks produce one candidate and an explicit duplicate count', result.simulated && result.candidates.length === 2 && result.duplicates === 1);
ok('a distinct delivery remains a separate simulated candidate', result.candidates.some((e) => e.code === 'PICKED_UP') && result.candidates.some((e) => e.code === 'DELIVERED') && result.candidates.every((e) => e.source === 'sim'));
ok('refusals retain their one-based callback number and reason', result.refused.some((r) => r.callback === 4 && !!r.field && !!r.reason));
ok('preview does not mutate the supplied shipment or post any event', JSON.stringify(ship) === before && ship.events.length === 0);
const example = await sampleOndcStatusBatch('sandbox');
ok('the made-up browser example shows a duplicate, a conflict and a refused callback', example.candidates.length === 2 && example.duplicates === 1 && example.refused.some((r) => r.callback === 4) && example.conflicts.length === 1 && example.conflicts[0].alternatives.length === 2);
const noLive = await previewOndcStatusBatch('sandbox', [sample], [link], new Map([['S1', { ...ship, plan: { ...ship.plan, sim: undefined } }]]), now);
ok('a non-simulated shipment is refused', noLive.candidates.length === 0 && noLive.refused.length > 0);
const invalidClock = await previewOndcStatusBatch('sandbox', [sample], [link], ships, NaN);
ok('an invalid reference clock is refused by the underlying practice reader', invalidClock.candidates.length === 0 && invalidClock.refused.some((r) => r.field === 'clock'));
const max = await previewOndcStatusBatch('sandbox', Array(ONDC_PRACTICE_BATCH_LIMIT).fill(sample), [link], ships, now);
ok('the batch limit is inclusive and duplicates remain bounded', max.candidates.length === 1 && max.duplicates === ONDC_PRACTICE_BATCH_LIMIT - 1);
let denied = 0;
try { await previewOndcStatusBatch('live', [sample], [link], ships, now); } catch { denied++; }
try { await sampleOndcStatusBatch('live'); } catch { denied++; }
try { await previewOndcStatusBatch('sandbox', Array(ONDC_PRACTICE_BATCH_LIMIT + 1).fill(sample), [link], ships, now); } catch { denied++; }
ok('live workspace and oversized batches are refused', denied === 3);
done();
