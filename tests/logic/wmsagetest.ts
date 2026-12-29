// #1675: practice stock age uses only the customer's pallets currently in locations.
import { ok, done } from './_ok';
import { warehouseStoredAge } from '../../src/kernel/metrics';
import { practiceStockAge } from '../../src/kernel/wmsage';
import { nextPick, projectWms, sampleWms, stockOf, type WmsEvent } from '../../src/kernel/wms';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5, now = Date.UTC(2026, 11, 29, 12);
const pallet = (sku: string, days: number, customerId = 'practice-a') => ({ sku, customerId, at: now - days * D });
const rows = warehouseStoredAge([
  ...[0, 30, 31, 60, 61, 90, 91].map((d) => pallet('ITEM-A', d)),
  { ...pallet('ITEM-A', 0), at: NaN }, { ...pallet('ITEM-A', 0), at: now + 1 },
  { ...pallet('ITEM-A', 0), at: undefined as unknown as number },
  pallet('ITEM-B', 5), pallet('OTHER-CUSTOMER', 5, 'practice-b'),
], 'practice-a', now);
ok('whole-day bands include both edges without mixing customers', rows.length === 2 && rows[0].sku === 'ITEM-A' && rows[0].bands.join() === '2,2,2,1' && rows[1].sku === 'ITEM-B' && rows[1].bands.join() === '1,0,0,0');
ok('missing, invalid and future dates are counted separately, never aged', rows[0].unknown === 3 && warehouseStoredAge([pallet('ITEM-A', 0)], 'practice-a', NaN)[0].unknown === 1);
ok('an empty customer has no invented stock', warehouseStoredAge([pallet('ITEM-A', 0)], 'nobody', now).length === 0);

let n = 0;
const wrap = (e: WmsEvent): KernelEvent => ({ ...e, id: `practice-${n++}`, aggregateId: '_wms', shipmentId: '_wms', occurredAt: now, recordedAt: now, source: 'manual', actor: 'u1' }) as unknown as KernelEvent;
const events = sampleWms({ canSimulate: true, now }).map(wrap);
const st = projectWms(events);
const sum = (r: ReturnType<typeof practiceStockAge>) => r?.reduce((n, x) => n + x.unknown + x.bands.reduce((a, b) => a + b, 0), 0);
const lumen = practiceStockAge(st, 'wc-lumen', now, true);
ok('the practice projection counts exactly the customer’s stored pallets', sum(lumen) === stockOf(st, 'wc-lumen').length && sum(lumen)! > 0 && !JSON.stringify(lumen).includes('RICE-25KG'));
ok('live work and non-practice customers cannot use the practice view', practiceStockAge(st, 'wc-lumen', now, false) === null && practiceStockAge(st, 'not-a-customer', now, true) === null && (() => { const c = st.customers.get('wc-lumen')!; const s = { ...st, customers: new Map(st.customers).set(c.id, { ...c, simulated: false }) }; return practiceStockAge(s, c.id, now, true) === null; })());
const pk = st.picks.get('pick-practice-wc-kiran-1')!;
const next = nextPick(st, pk.pickId);
if (!next) throw Error('Expected a synthetic pick');
const after = projectWms([...events, wrap({ type: 'WMS_PICKED', pickId: pk.pickId, sku: next.sku, location: next.location, at: now })]);
ok('picking a pallet removes it from stock age without changing the other customer', sum(practiceStockAge(after, 'wc-kiran', now, true)) === sum(practiceStockAge(st, 'wc-kiran', now, true))! - 1 && JSON.stringify(practiceStockAge(after, 'wc-lumen', now, true)) === JSON.stringify(lumen));
ok('already dispatched pallets are not counted in location stock', [...st.picks.values()].some((p) => p.status === 'dispatched' && p.picked.length > 0) && sum(lumen) === st.pallets.size - stockOf(st, 'wc-kiran').length);
done();
