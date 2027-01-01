import { ok, done } from './_ok';
import { projectWms, sampleWms, type WmsEvent } from '../../src/kernel/wms';
import { practiceReceiptUnitDifferences } from '../../src/kernel/wmsreceiptpractice';
import type { KernelEvent } from '../../src/kernel/types';

const now = Date.UTC(2027, 0, 1);
let index = 0;
const wrap = (e: WmsEvent): KernelEvent => ({ ...e, id: `receipt-test-${index++}`, aggregateId: '_wms', shipmentId: '_wms', occurredAt: now, recordedAt: now, source: 'manual', actor: 'u' }) as KernelEvent;
const notice = (asnId: string, customerId: string, lines: { sku: string; pallets: number; units: number }[], simulated = true): WmsEvent => ({ type: 'WMS_ASN_SET', asnId, customerId, ref: asnId, expectedAt: now, lines, simulated });
const receipt = (asnId: string, lines: { sku: string; pallets: number; units: number }[]): WmsEvent => ({ type: 'WMS_RECEIVED', asnId, at: now, lines });
const A = { sku: 'A', pallets: 1, units: 6 }, B = { sku: 'B', pallets: 1, units: 3 };
const events = [...sampleWms({ canSimulate: true, now }),
  notice('unit-difference', 'wc-lumen', [A, { ...A, units: 4 }]), receipt('unit-difference', [{ ...A, pallets: 2, units: 7 }, B]),
  notice('matching', 'wc-lumen', [A]), receipt('matching', [A]),
  notice('unreceived', 'wc-lumen', [A]),
  notice('missing-item', 'wc-lumen', [A]), receipt('missing-item', [B]),
  notice('other-customer', 'wc-kiran', [A]), receipt('other-customer', [{ ...A, units: 1 }]),
  notice('not-practice', 'wc-lumen', [A], false), receipt('not-practice', [{ ...A, units: 1 }]),
  notice('overflow', 'wc-lumen', [{ ...A, units: 1e308 }, { ...A, units: 1e308 }]), receipt('overflow', [A])];
const st = projectWms(events.map(wrap));
const rows = practiceReceiptUnitDifferences(st, 'wc-lumen', true)!;
const n = rows.find((x) => x.asnId === 'unit-difference')!;
ok('a receipt with the same pallet count can still differ in units', n.differences.some((d) => d.sku === 'A' && d.expected === 10 && d.received === 7));
ok('items found only in the receipt are included without guessing', n.differences.some((d) => d.sku === 'B' && d.expected === 0 && d.received === 3));
ok('items absent from the recorded receipt have zero recorded units', rows.find((x) => x.asnId === 'missing-item')?.differences.some((d) => d.sku === 'A' && d.expected === 6 && d.received === 0) === true);
ok('duplicate notice lines are added, and matching or unreceived notices are not flagged', !rows.some((x) => x.asnId === 'matching' || x.asnId === 'unreceived'));
ok('another customer and non-practice notice are excluded', !rows.some((x) => x.asnId === 'other-customer' || x.asnId === 'not-practice'));
ok('a non-finite aggregate is explicitly unavailable', rows.find((x) => x.asnId === 'overflow')?.differences[0].expected === null);
ok('the other practice customer sees only its own differences', practiceReceiptUnitDifferences(st, 'wc-kiran', true)?.some((x) => x.asnId === 'other-customer') === true && !practiceReceiptUnitDifferences(st, 'wc-kiran', true)?.some((x) => x.asnId === 'unit-difference'));
ok('live mode, unknown customers and non-practice customers cannot use the practice comparison', practiceReceiptUnitDifferences(st, 'wc-lumen', false) === null && practiceReceiptUnitDifferences(st, 'missing', true) === null && practiceReceiptUnitDifferences({ ...st, customers: new Map(st.customers).set('wc-lumen', { ...st.customers.get('wc-lumen')!, simulated: false }) }, 'wc-lumen', true) === null);
done();
