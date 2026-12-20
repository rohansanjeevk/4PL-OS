// Connector framework (#550): a simulated ERP syncs orders and items into the sandbox through the
// framework, the sync log shows refused records with reasons, and a repeat sync adds nothing. Also:
// connections and mappings as events, the pause switch, a test run that writes nothing, unmapped fields
// refusing records (never guessed), the simulated TMS statuses, retries, and admin-only connections.
import { ok, done } from './_ok';
import {
  MAPPED_READS,
  cleanConnection,
  connectionErrors,
  newConnection,
  planSync,
  projectConnectors,
  runSync,
  simulatedErp,
  simulatedTms,
  syncEvent,
  type Connection,
  type ConnectorProvider,
} from '../../src/kernel/connectors';
import { sources, SOURCE_MAP } from '../../src/kernel/sources';
import { roleFor, allows } from '../../src/kernel/roles';
import { projectOrders } from '../../src/kernel/orders';
import { projectProducts } from '../../src/kernel/product';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5;
const now = Date.UTC(2026, 11, 20, 10, 0, 0);
const providers = sources.connectors;
const erpConn = newConnection(simulatedErp, new Map());
const base = (e: Record<string, unknown>, at: number) => ({ aggregateId: '_connector:x', shipmentId: '_connector', occurredAt: at, recordedAt: at, source: 'manual', actor: 'admin-1', ...e }) as unknown as KernelEvent;
const connEvent = (c: Connection, at: number) => base({ id: `c${at}`, type: 'CONNECTOR_CONNECTION_SET', connection: c }, at);

// ---- the seam ----
ok('the simulated ERP and TMS are registered behind sources.connectors', providers.length === 2 && providers.every((p) => p.simulated) && providers.map((p) => p.kind).join() === 'erp,tms');
ok('the ERP declares order, item and invoice reads and invoice writes', simulatedErp.reads.join() === 'orders,items,invoices' && simulatedErp.writes.join() === 'invoices');
ok('the TMS declares shipment and status reads and booking, milestone and POD writes', simulatedTms.reads.join() === 'shipments,statuses' && simulatedTms.writes.join() === 'bookings,milestones,pod');
ok('orders, items and statuses are mapped today; shipments and invoices are not', MAPPED_READS.join() === 'orders,items,statuses');
ok('the source map names the connector seam', SOURCE_MAP.some((r) => r.area.includes('connectors') && r.seam.includes('sources.connectors') && r.kind === 'simulated'));
ok('changing a connection needs an admin', roleFor('CONNECTOR_CONNECTION_SET') === 'admin' && !allows('contributor', 'CONNECTOR_CONNECTION_SET') && allows('admin', 'CONNECTOR_CONNECTION_SET'));

// ---- connection checks: a credential reference is a name, never a secret ----
ok('a fresh simulated connection is valid', connectionErrors(erpConn, providers).length === 0);
ok('an unregistered provider is refused', connectionErrors({ ...erpConn, providerId: 'sap-live' }, providers).some((e) => e.includes('not registered')));
ok('a secret-looking credential reference is refused', connectionErrors({ ...erpConn, credentialRef: 'sk-live-9f8e7d6c5b4a3f2e1d0c9b8a7f6e5d4c3b2a1908' }, providers).length > 0);
ok('a credential name is accepted', connectionErrors({ ...erpConn, credentialRef: 'erp-prod-key' }, providers).length === 0);
ok(
  'one external field mapped twice is refused',
  connectionErrors({ ...erpConn, mapping: { orders: { ref: 'salesOrder', client: 'salesOrder' } } }, providers).some((e) => e.includes('mapped to both')),
);
ok('cleanConnection drops unknown fields', !('secret' in cleanConnection({ ...erpConn, secret: 'x' } as unknown as Connection)));

// ---- projection: connections, pause, removal, sync log ----
const paused = { ...erpConn, paused: true };
let state = projectConnectors([connEvent(erpConn, now), connEvent(paused, now + 1000)], providers);
ok('the latest connection write wins, pause included', state.connections.get(erpConn.id)?.paused === true);
state = projectConnectors([connEvent(erpConn, now), connEvent({ ...erpConn, removed: true }, now + 1000)], providers);
ok('a removed connection leaves the projection', state.connections.size === 0);
state = projectConnectors([connEvent({ ...erpConn, providerId: 'nope' }, now)], providers);
ok('an invalid connection in the log is ignored, not projected', state.connections.size === 0);

// ---- done when: the simulated ERP syncs orders and items, refusals are logged, a repeat adds nothing ----
const first = await runSync({ connection: erpConn, provider: simulatedErp, existing: [], now, by: 'admin-1', trigger: 'manual' });
const log1: KernelEvent[] = [...first.events, syncEvent(first, erpConn, simulatedErp)];
ok('first sync writes 3 orders and 3 items', first.sync.counts.written === 6 && first.events.filter((e) => e.type === 'ORDER_CREATED').length === 3 && first.events.filter((e) => e.type === 'PRODUCT_SET').length === 3, JSON.stringify(first.sync.counts));
ok('first sync reads 5 orders, 4 items and 1 invoice', first.sync.counts.read === 10, String(first.sync.counts.read));
ok('the sync is marked simulated', first.sync.simulated && first.events.every((e) => e.source === 'sim'));
const refused = first.sync.refused;
ok('the unknown client order is refused with its reason', refused.some((r) => r.externalId === 'SO-1003' && r.reasons.some((x) => x.includes('Globex GmbH') && x.includes('not on file'))));
ok('the zero-quantity order is refused with its reason', refused.some((r) => r.externalId === 'SO-1004' && r.reasons.some((x) => x.includes('quantity'))));
ok('the half-measured item is refused with its reason', refused.some((r) => r.externalId === 'ERP-BAD-1' && r.reasons.some((x) => x.includes('length, width and height'))));
ok('the invoice read is refused as not mapped yet, never guessed', refused.some((r) => r.read === 'invoices' && r.reasons.some((x) => x.includes('not mapped into the OS yet'))));
ok('refused records wrote no events', !first.events.some((e) => JSON.stringify(e).includes('SO-1003') || JSON.stringify(e).includes('ERP-BAD-1')));

const orders = projectOrders(log1, new Map(), now).orders;
ok('synced orders project like any other order', orders.size === 3 && [...orders.values()].map((o) => o.ref).sort().join() === 'SO-1001,SO-1002,SO-1005');
const so1001 = [...orders.values()].find((o) => o.ref === 'SO-1001')!;
ok('order lines group by reference with totals', so1001.lines.length === 2 && so1001.weightKg === 12120 && so1001.clientId === 'KES' && so1001.origin === 'PNQ' && so1001.destination === 'INNSA');
const items = projectProducts(log1 as { type: string }[]).items;
ok('synced items land in the product master', items.size === 3 && items.get('ERP-TV-55')?.pack === 'carton' && items.get('ERP-PH-1')?.category === 'pharma');

const second = await runSync({ connection: erpConn, provider: simulatedErp, existing: log1, now: now + 3600_000, by: 'admin-1', trigger: 'manual' });
ok('a repeat sync writes nothing', second.events.length === 0 && second.sync.counts.written === 0, JSON.stringify(second.sync.counts));
ok('a repeat sync counts the same records unchanged', second.sync.counts.unchanged === 6);
ok('a repeat sync still lists the refused records', second.sync.counts.refused === first.sync.counts.refused);
const log2 = [...log1, ...second.events, syncEvent(second, erpConn, simulatedErp)];
ok('the log gains only the sync record itself', log2.length === log1.length + 1);
state = projectConnectors([connEvent(erpConn, now - D), ...log2], providers);
ok('the sync log projects newest first with the last sync per connection', state.syncs.length === 2 && state.lastSync.get(erpConn.id)?.counts.written === 0 && state.syncs[1].counts.written === 6);

// deterministic ids: planning the same sync from an empty log gives the same event ids
const again = await runSync({ connection: erpConn, provider: simulatedErp, existing: [], now: now + 2 * 3600_000, by: 'someone-else', trigger: 'schedule' });
ok('event ids are deterministic in connection, record and content', again.events.map((e) => e.id).join() === first.events.map((e) => e.id).join());

// ---- a test run writes nothing and shows what would happen ----
const testRecords = Object.fromEntries(simulatedErp.reads.map((r) => [r, simulatedErp.sample(r, now)]));
const test = planSync({ connection: erpConn, provider: simulatedErp, records: testRecords, existing: [], now, by: 'admin-1', trigger: 'test' });
ok('a test run plans the same writes and refusals', test.sync.counts.written === 6 && test.sync.counts.refused === 4 && test.sync.trigger === 'test');

// ---- mapping: unmapped required fields refuse, a wrong mapping refuses, nothing is guessed ----
const unmappedConn: Connection = { ...erpConn, mapping: { ...erpConn.mapping, orders: { ...erpConn.mapping.orders, client: '' } } };
const unmapped = planSync({ connection: unmappedConn, provider: simulatedErp, records: testRecords, existing: [], now, by: 'admin-1', trigger: 'test' });
ok('an unmapped required field refuses every order', unmapped.events.filter((e) => e.type === 'ORDER_CREATED').length === 0 && unmapped.sync.refused.filter((r) => r.read === 'orders').every((r) => r.reasons.some((x) => x.includes('client is not mapped'))));
const wrongConn: Connection = { ...erpConn, mapping: { ...erpConn.mapping, orders: { ...erpConn.mapping.orders, origin: 'shipTo', destination: 'shipFrom' } } };
const wrong = planSync({ connection: wrongConn, provider: simulatedErp, records: { orders: simulatedErp.sample('orders', now) }, existing: [], now, by: 'admin-1', trigger: 'test' });
const wrongOrder = wrong.events.find((e) => e.type === 'ORDER_CREATED') as Extract<KernelEvent, { type: 'ORDER_CREATED' }> | undefined;
ok('the mapping is what is followed, field for field', wrongOrder?.order.origin === 'INNSA' && wrongOrder?.order.destination === 'PNQ');

// ---- pause switch and retries ----
let pauseMsg = '';
try {
  await runSync({ connection: paused, provider: simulatedErp, existing: [], now, by: 'admin-1', trigger: 'manual' });
} catch (e) {
  pauseMsg = (e as Error).message;
}
ok('a paused connection refuses to sync', pauseMsg.includes('paused'));

let attempts = 0;
const flaky: ConnectorProvider = {
  ...simulatedErp,
  id: 'flaky-erp',
  fetch: async (read, ctx) => {
    attempts++;
    if (attempts <= 2) throw new Error('connection reset');
    return simulatedErp.sample(read, ctx.now);
  },
};
const flakyPlan = await runSync({ connection: { ...erpConn, providerId: 'flaky-erp' }, provider: flaky, existing: [], now, by: 'admin-1', trigger: 'manual' });
ok('a failed fetch is retried and the retries are logged', flakyPlan.sync.retries === 2 && flakyPlan.sync.counts.written === 6);
const dead: ConnectorProvider = { ...simulatedErp, id: 'dead-erp', fetch: async () => { throw new Error('host unreachable'); } };
let deadMsg = '';
try {
  await runSync({ connection: { ...erpConn, providerId: 'dead-erp' }, provider: dead, existing: [], now, by: 'admin-1', trigger: 'manual' });
} catch (e) {
  deadMsg = (e as Error).message;
}
ok('a provider that never answers fails the sync after 3 attempts', deadMsg.includes('after 3 attempts'));

// ---- the simulated TMS: statuses map onto a shipment, the rest is refused ----
const tmsConn = newConnection(simulatedTms, new Map());
const shipEvent = base(
  {
    id: 'ship1',
    type: 'SHIPMENT_CREATED',
    aggregateId: 'S1',
    shipmentId: 'S1',
    plan: {
      ref: 'TMS-REF-1',
      clientId: 'KES',
      origin: 'BHW',
      destination: 'GGN',
      incoterm: 'DAP',
      refs: {},
      weightKg: 1000,
      pieces: 10,
      legs: [{ seq: 1, mode: 'road', partyId: 'DLV', from: 'BHW', to: 'GGN', details: {}, milestones: [{ code: 'PICKED_UP', plannedAt: now - D, locationId: 'BHW' }, { code: 'DELIVERED', plannedAt: now + D, locationId: 'GGN' }] }],
    },
  },
  now - D,
);
const statusRecords = {
  shipments: simulatedTms.sample('shipments', now),
  statuses: [
    { shipmentRef: 'TMS-REF-1', statusCode: 'PICKED_UP', statusAt: new Date(now - 12 * 3600_000).toISOString(), place: 'BHW' },
    { shipmentRef: 'TMS-REF-1', statusCode: 'TELEPORTED', statusAt: new Date(now).toISOString(), place: 'BHW' },
    { shipmentRef: 'NOPE-1', statusCode: 'DELIVERED', statusAt: new Date(now).toISOString(), place: 'GGN' },
  ],
};
const tmsPlan = planSync({ connection: tmsConn, provider: simulatedTms, records: statusRecords, existing: [shipEvent], now, by: 'admin-1', trigger: 'manual' });
const milestone = tmsPlan.events.find((e) => e.type === 'MILESTONE') as Extract<KernelEvent, { type: 'MILESTONE' }> | undefined;
ok('a TMS status becomes a milestone on the right leg', !!milestone && milestone.code === 'PICKED_UP' && milestone.legSeq === 1 && milestone.shipmentId === 'S1' && milestone.classifier === 'ACT');
ok('an unknown milestone code is refused', tmsPlan.sync.refused.some((r) => r.reasons.some((x) => x.includes('TELEPORTED'))));
ok('a status for a shipment not in the OS is refused', tmsPlan.sync.refused.some((r) => r.externalId === 'NOPE-1'));
ok('TMS shipments are refused as not mapped yet', tmsPlan.sync.refused.some((r) => r.read === 'shipments'));
const tmsAgain = planSync({ connection: tmsConn, provider: simulatedTms, records: statusRecords, existing: [shipEvent, ...tmsPlan.events], now: now + 3600_000, by: 'admin-1', trigger: 'manual' });
ok('a repeat TMS sync writes no second milestone', tmsAgain.events.length === 0 && tmsAgain.sync.counts.unchanged === 1);
const conflict = planSync({
  connection: tmsConn,
  provider: simulatedTms,
  records: { statuses: [{ shipmentRef: 'TMS-REF-1', statusCode: 'PICKED_UP', statusAt: new Date(now - 6 * 3600_000).toISOString(), place: 'BHW' }] },
  existing: [shipEvent, ...tmsPlan.events],
  now: now + 2 * 3600_000,
  by: 'admin-1',
  trigger: 'manual',
});
ok('a conflicting milestone time is refused, not applied', conflict.events.length === 0 && conflict.sync.refused.some((r) => r.reasons.some((x) => x.includes('conflicting time'))));

// ---- writes are declared and the simulated providers answer a push ----
ok('the simulated TMS answers a booking push with a reference', (await simulatedTms.push!('bookings', {}, { connection: tmsConn, now })).ref.startsWith('SIM-TMS-BOOKINGS-'));
ok('the simulated ERP answers an invoice push with a reference', (await simulatedErp.push!('invoices', {}, { connection: erpConn, now })).ref.startsWith('SIM-ERP-INVOICES-'));

done();
