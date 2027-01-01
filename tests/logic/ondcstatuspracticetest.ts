import { ok, done } from './_ok';
import { sources } from '../../src/kernel/sources';
const practiceOndcStatus = await sources.practiceOndcStatus.load(); // on demand, so the first screen does not carry it (#2123)
import type { ShipmentState } from '../../src/kernel/types';
const now = Date.UTC(2026, 11, 16, 7), sample = practiceOndcStatus.ondcStatusPracticeSample('sandbox'), data = JSON.parse(sample.text);
const ship = { id: 'S1', plan: { sim: { seed: 1, profile: 'practice' } }, events: [], legs: [{ seq: 1, mode: 'road', partyId: 'DLV', milestones: [{ code: 'PICKED_UP', locationId: 'INNSA', act: null }, { code: 'DELIVERED', locationId: 'INMUN', act: null }] }] } as unknown as ShipmentState;
const ships = new Map([[ship.id, ship]]), link = { transactionId: 'sim-transaction', bppId: 'sim-bpp.example', orderId: 'sim-order', fulfillmentId: 'sim-fulfillment', shipmentId: 'S1', partyId: 'DLV', places: [{ gps: '19.07,72.88', locationId: 'INNSA' }, { gps: '22.83,69.72', locationId: 'INMUN' }] };
const read = (b = data, ls = [link], ss = ships) => practiceOndcStatus.readOndcStatusPractice('sandbox', JSON.stringify(b), ls, ss, now);
const clone = () => JSON.parse(JSON.stringify(data));
const result = read(), e = result.events[0];
ok('pickup maps to a simulated sandbox milestone', e?.type === 'MILESTONE' && e.code === 'PICKED_UP' && e.locationId === 'INNSA' && e.at === Date.UTC(2026, 11, 16, 6) && e.source === 'sim' && !e.ws);
ok('repeated status gets deterministic ID', !!e && read().events[0]?.id === e.id);
let b = clone(); b.message.order.fulfillments[0].state.descriptor.code = 'Order-delivered'; b.message.order.fulfillments[0].end = { location: { gps: '22.83,69.72' }, time: { timestamp: '2026-12-16T06:30:00Z' } }; const delivered = read(b).events[0]; ok('delivered maps using the explicit end place and time', delivered?.type === 'MILESTONE' && delivered.code === 'DELIVERED' && delivered.locationId === 'INMUN' && delivered.at === Date.UTC(2026, 11, 16, 6, 30));
b = clone(); delete b.message.order.fulfillments[0].start.time.timestamp; ok('context time is never substituted for missing event time', !read(b).events.length && !!read(b).refused.length);
b = clone(); b.message.order.fulfillments[0].start.time.timestamp = '2026-02-30T06:00:00Z'; ok('invalid calendar date refused', !read(b).events.length);
b = clone(); b.message.order.id = 'other'; ok('unknown order refused', !read(b).events.length);
b = clone(); b.message.order.fulfillments[0].start.location.gps = '0,0'; ok('unmapped location refused', !read(b).events.length);
b = clone(); b.message.order.fulfillments[0].state.descriptor.code = 'Out-for-delivery'; ok('unsupported status refused', !read(b).events.length);
ok('wrong carrier refused', !read(data, [{ ...link, partyId: 'TCI' }]).events.length);
ok('ambiguous mapping refused', !read(data, [link, link]).events.length);
ok('live shipment refused', !read(data, [link], new Map([['S1', { ...ship, plan: { ...ship.plan, sim: undefined } }]])).events.length);
b = clone(); b.message.order.fulfillments.push(b.message.order.fulfillments[0]); ok('duplicate fulfillment refused', !read(b).events.length && !!read(b).refused.length);
for (const t of [NaN, Infinity, -Infinity]) { const r = practiceOndcStatus.readOndcStatusPractice('sandbox', sample.text, [link], ships, t); ok(`invalid reference time ${String(t)} is refused`, !r.events.length && r.refused.some(x => x.field === 'clock')); }
b = clone(); b.context.timestamp = '2026-12-16T07:00:01Z'; ok('future context timestamp refused', !read(b).events.length && !!read(b).refused.length);
b = clone(); b.message.order.fulfillments[0].start.time.timestamp = '2026-12-16T07:00:01Z'; ok('future event timestamp refused', !read(b).events.length && !!read(b).refused.length);
let denied = 0; try { practiceOndcStatus.ondcStatusPracticeSample('live'); } catch { denied++; } try { practiceOndcStatus.readOndcStatusPractice('live', sample.text, [link], ships, now); } catch { denied++; } ok('live workspace refused', denied === 2);
done();
