import { ok, done } from './_ok';
import { warehouseExpectedWithoutReceipt } from '../../src/kernel/metrics';
import { practiceExpectedWithoutReceipt } from '../../src/kernel/wmsage';
import { projectWms, sampleWms, type WmsAsn, type WmsEvent } from '../../src/kernel/wms';
import type { KernelEvent } from '../../src/kernel/types';

const now = 2_000_000;
const asn = (id: string, extra: Partial<WmsAsn> = {}): WmsAsn => ({ asnId: id, customerId: 'a', ref: id, expectedAt: now - 1, lines: [], from: 'warehouse', putAway: {}, status: 'expected', simulated: true, ...extra });
const all = [asn('one'), asn('equal', { expectedAt: now }), asn('future', { expectedAt: now + 1 }), asn('invalid', { expectedAt: NaN }), asn('missing', { expectedAt: 0 }), asn('other', { customerId: 'b' }), asn('real', { simulated: false }), asn('received', { status: 'received' }), asn('stored', { status: 'stored' }), asn('recorded', { received: { at: now, lines: [], by: 'person' } })];
ok('only past simulated expected notices with no receipt for this customer are counted', warehouseExpectedWithoutReceipt(all, 'a', now).map((n) => n.asnId).join() === 'one');
ok('invalid workspace clock gives no results', warehouseExpectedWithoutReceipt(all, 'a', NaN).length === 0);
let id = 0;
const wrap = (e: WmsEvent) => ({ ...e, id: `e${id++}`, aggregateId: '_wms', shipmentId: '_wms', occurredAt: now, recordedAt: now, source: 'manual', actor: 'person' }) as unknown as KernelEvent;
const st = projectWms(sampleWms({ canSimulate: true, now }).map(wrap));
const customer = st.customers.get('wc-lumen')!;
st.asns.set('one', asn('one', { customerId: customer.id }));
ok('practice customer can see its own record', practiceExpectedWithoutReceipt(st, customer.id, now, true)?.some((n) => n.asnId === 'one') === true);
ok('live workspace, unknown and real customer cannot open practice view', practiceExpectedWithoutReceipt(st, customer.id, now, false) === null && practiceExpectedWithoutReceipt(st, 'missing', now, true) === null && practiceExpectedWithoutReceipt({ ...st, customers: new Map(st.customers).set(customer.id, { ...customer, simulated: false }) }, customer.id, now, true) === null);
done();
