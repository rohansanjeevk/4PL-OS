// Light warehouse (#516), first slice: receiving against notices, putaway, stock per customer and storage billing,
// with each customer seeing only its own.
import { ok, done } from './_ok';
import { asnDifferences, atDock, customerView, palletDays, projectWms, sampleWms, siteLocations, stockOf, suggestLocation, wmsBill, type WmsEvent } from '../../src/kernel/wms';
import { roleFor } from '../../src/kernel/roles';
import { EVENT_FAMILY } from '../../src/kernel/securitypack';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5;
const now = Date.UTC(2026, 11, 22, 12);
let n = 0;
const wrap = (e: WmsEvent, at = now) => ({ ...e, id: `w${n++}`, aggregateId: '_wms', shipmentId: '_wms', occurredAt: at, recordedAt: at, source: 'manual', actor: 'u1' }) as unknown as KernelEvent;
const sample = sampleWms({ canSimulate: true, now }).map((e) => wrap(e));
let refused = false;
try { sampleWms({ canSimulate: false, now }); } catch { refused = true; }
ok('practice data only in the sandbox', refused);

const st = projectWms(sample);
ok('one site of 60 locations and two practice customers', st.sites.get('PRACTICE-WH-BHW')?.locations.length === 60 && st.customers.size === 2 && [...st.customers.values()].every((c) => c.simulated && /practice/.test(c.name)));
ok('locations read aisle, bay and level', siteLocations(1, 2, 2).join() === 'A01-01-1,A01-01-2,A01-02-1,A01-02-2');
ok('every sample event is accepted', st.refused.length === 0, JSON.stringify(st.refused));
ok('each customer has a notice still expected', ['wc-lumen', 'wc-kiran'].every((c) => [...st.asns.values()].some((a) => a.customerId === c && a.status === 'expected')));
const short = st.asns.get('asn-wc-lumen-2')!;
ok('a short receipt is shown against its notice, not fixed up', asnDifferences(short).length === 1 && asnDifferences(short)[0].expected === 3 && asnDifferences(short)[0].received === 2);
ok('two pallets per customer wait at the dock', ['wc-lumen', 'wc-kiran'].every((c) => atDock(st, c).reduce((a, x) => a + x.pallets, 0) === 2), JSON.stringify(atDock(st)));
const lumen = stockOf(st, 'wc-lumen');
const kiran = stockOf(st, 'wc-kiran');
ok('stock per customer per location, no location shared', lumen.length > 0 && kiran.length > 0 && new Set([...lumen, ...kiran].map((p) => p.location)).size === lumen.length + kiran.length);
ok('putaway is suggested next to the customer’s own pallets', suggestLocation(st, 'wc-kiran')?.startsWith('A02') === true && !st.pallets.has(suggestLocation(st, 'wc-kiran')!));

// putting away the dock pallets, and the rules a putaway must keep
const dock = atDock(st, 'wc-lumen')[0];
const loc1 = suggestLocation(st, 'wc-lumen')!;
const put = (asnId: string, sku: string, location: string, at = now) => wrap({ type: 'WMS_PUTAWAY', asnId, sku, location, at }, at);
const after = projectWms([...sample, put(dock.asnId, dock.sku, loc1)]);
ok('a dock pallet is put away to the suggested location', after.pallets.get(loc1)?.customerId === 'wc-lumen' && atDock(after, 'wc-lumen').reduce((a, x) => a + x.pallets, 0) === 1);
const taken = stockOf(st, 'wc-kiran')[0].location;
const bad = projectWms([...sample, put(dock.asnId, dock.sku, taken), put(dock.asnId, dock.sku, 'Z99-99-9'), put('asn-wc-lumen-3', 'SOFA-3S', loc1), put(dock.asnId, 'NOT-HERE', loc1)]);
ok('a full location, an unknown location, an unreceived notice and an item not received are refused, with reasons', bad.refused.length === 4 && /already holds/.test(bad.refused[0].reason) && /no location/.test(bad.refused[1].reason) && /not been received/.test(bad.refused[2].reason) && /already put away/.test(bad.refused[3].reason), JSON.stringify(bad.refused));
const overPut = projectWms([...sample, put(dock.asnId, dock.sku, loc1), put(dock.asnId, dock.sku, 'A01-09-1'), put(dock.asnId, dock.sku, 'A01-09-2')]);
ok('no more pallets are put away than were received', overPut.refused.length === 1 && atDock(overPut, 'wc-lumen').length === 0);
ok('a receipt in the future is refused', projectWms([...sample, wrap({ type: 'WMS_RECEIVED', asnId: 'asn-wc-kiran-3', at: now + D, lines: [{ sku: 'DAL-30KG', pallets: 4, units: 160 }] })]).refused.length === 1);

// storage billing
const from = now - 30 * D, to = now;
const pd = palletDays(sample, 'wc-kiran', from, to);
const bill = wmsBill(sample, 'wc-kiran', from, to);
ok('pallet-days count the pallets in locations at each day’s end', pd > 0 && bill.lines[0].qty === pd && bill.lines[0].unit === 'pallet-days');
ok('the bill is pallet-days × the storage rate plus pallets received × the handling rate', bill.lines[0].amountInr === pd * 32 && bill.lines[1].qty === 6 + 5 && bill.lines[1].amountInr === 11 * 120 && bill.totalInr === pd * 32 + 11 * 120, JSON.stringify(bill.lines));
ok('a bill is a draft and says it is simulated', bill.draft && bill.simulated);
// hand-checked: 6 rice pallets received 15 days ago, put away 10 to 60 minutes later, are in locations at the end of each of 15 days
const rice = palletDays(sample, 'wc-kiran', now - 16 * D, now - 4 * D - 1);
ok('six pallets stored for 12 full days are 72 pallet-days', rice === 6 * 12, String(rice));
ok('a customer with nothing stored in a period pays nothing for storage', wmsBill(sample, 'wc-lumen', now - 60 * D, now - 40 * D).totalInr === 0);

// each customer sees only its own
const view = customerView(sample, 'wc-lumen', from, to);
const text = JSON.stringify(view);
ok('a customer sees its own stock, notices and bill', view.stock.length === lumen.length && view.notices.length === 3 && view.bill.customerId === 'wc-lumen');
ok('and nothing of the other customer', !text.includes('wc-kiran') && !text.includes('Kiran') && !text.includes('RICE-25KG'));
ok('setting a customer’s rates is admin only; receiving is not', roleFor('WMS_CUSTOMER_SET') === 'admin' && roleFor('WMS_RECEIVED') === 'contributor' && roleFor('WMS_PUTAWAY') === 'contributor');
ok('every warehouse event has a security-pack family', ['WMS_SITE_SET', 'WMS_CUSTOMER_SET', 'WMS_ASN_SET', 'WMS_RECEIVED', 'WMS_PUTAWAY'].every((t) => !!(EVENT_FAMILY as Record<string, string>)[t]));
// written in one millisecond and read back in any order (as the practice loader can), the warehouse is the same
const shuffled = [...sample].reverse();
const st2 = projectWms(shuffled);
ok('events written in the same millisecond apply in the order the rules need', st2.refused.length === 0 && st2.pallets.size === st.pallets.size, JSON.stringify(st2.refused.slice(0, 3)));
done();
