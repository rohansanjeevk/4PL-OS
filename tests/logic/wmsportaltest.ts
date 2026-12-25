// A warehouse customer in the client portal (#516, slice 4): what the client-safe copy says is what the warehouse's own
// log says about that customer, and a request stays a request until the warehouse answers it.
import { readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import { PORTAL_WAREHOUSE_TYPES } from '../../src/kernel/portal';
import { customerView, pickListFromRequest, projectWms, requestStatus, wmsMonthlyBill, wmsRefusal, type WmsEvent } from '../../src/kernel/wms';
import { noticeFor, noticeId } from '../../src/kernel/wmsscan';
import { roleFor } from '../../src/kernel/roles';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5;
const now = Date.UTC(2026, 11, 22, 12);
let t = now - 40 * D, n = 0;
const wrap = (e: WmsEvent, source = 'manual') => ({ ...e, id: `e${n++}`, aggregateId: '_wms', shipmentId: '_wms', occurredAt: (t += 60_000), recordedAt: t, source, actor: 'u1', ws: 'live' }) as unknown as KernelEvent;
const customer = (customerId: string): WmsEvent => ({ type: 'WMS_CUSTOMER_SET', customerId, name: `${customerId} Ltd`, site: 'S1', storagePalletDayInr: 20, inboundPalletInr: 100, monthlyMinimumInr: 100 });
const team: KernelEvent[] = [
  wrap({ type: 'WMS_SITE_SET', site: 'S1', aisles: 1, bays: 3, levels: 2 }),
  wrap({ type: 'WMS_DOCK_SETUP_SET', site: 'S1', docks: 1, slotMin: 60, openFrom: 0, openTo: 24, freeH: 2, yardSpots: 2 }),
  wrap(customer('AAA')),
  wrap(customer('BBB')),
];
const add = (e: WmsEvent, source?: string) => {
  const why = wmsRefusal(team, e, t + 60_000);
  if (!why) team.push(wrap(e, source));
  return why;
};
for (const c of ['AAA', 'BBB']) {
  add({ type: 'WMS_ASN_SET', asnId: `asn-${c}`, customerId: c, ref: 'PO 1', expectedAt: t, lines: [{ sku: 'X', pallets: 3, units: 30 }] }, 'portal');
  add({ type: 'WMS_RECEIVED', asnId: `asn-${c}`, at: t, lines: [{ sku: 'X', pallets: 2, units: 20 }], note: 'one crushed' });
}
add({ type: 'WMS_PUTAWAY', asnId: 'asn-AAA', sku: 'X', location: 'A01-01-1', at: t });
add({ type: 'WMS_PUTAWAY', asnId: 'asn-BBB', sku: 'X', location: 'A01-01-2', at: t });
add({ type: 'WMS_PUTAWAY', asnId: 'asn-AAA', sku: 'X', location: 'A01-02-1', at: t });
add({ type: 'WMS_ASN_SET', asnId: 'asn-AAA-2', customerId: 'AAA', ref: 'PO 2', expectedAt: t + D, lines: [{ sku: 'X', pallets: 1, units: 10 }] });
const slotAt = Math.ceil(t / 3600_000) * 3600_000;
add({ type: 'WMS_SLOT_BOOKED', slotId: 's1', site: 'S1', customerId: 'AAA', kind: 'receiving', refId: 'asn-AAA-2', carrier: 'Any Haulage', dock: 1, start: slotAt, bookedBy: 'warehouse' });

// requests
const ask = (requestId: string, units: number): WmsEvent => ({ type: 'WMS_DISPATCH_REQUESTED', requestId, customerId: 'AAA', orderRef: `SO ${requestId}`, wantedAt: t + D, lines: [{ sku: 'X', units }] });
ok('a request is recorded and moves nothing', add(ask('dr_1', 15), 'portal') === null && projectWms(team).pallets.size === 3 && requestStatus(projectWms(team), projectWms(team).requests.get('dr_1')!) === 'asked');
ok('the same request again, one with no units and one for an unknown customer are refused', !!add(ask('dr_1', 15)) && !!add(ask('dr_x', 0)) && !!add({ ...ask('dr_y', 1), customerId: 'ZZZ' } as WmsEvent));
add(ask('dr_2', 5), 'portal');
ok('declining needs a reason', /reason/.test(add({ type: 'WMS_DISPATCH_DECLINED', requestId: 'dr_2', reason: ' ' }) ?? ''));
ok('a declined request cannot become a pick list', add({ type: 'WMS_DISPATCH_DECLINED', requestId: 'dr_2', reason: 'On hold for inspection' }) === null && /declined/.test(add(pickListFromRequest(projectWms(team), projectWms(team).requests.get('dr_2')!)) ?? ''));
const list = pickListFromRequest(projectWms(team), projectWms(team).requests.get('dr_1')!);
ok('a pick list from a request asks for whole pallets', list.type === 'WMS_PICK_LIST_SET' && list.pickId === 'pick-dr_1' && list.lines[0].pallets === 2 && list.lines[0].units === 15 && add(list) === null);
ok('a request with a pick list can no longer be declined', !!add({ type: 'WMS_DISPATCH_DECLINED', requestId: 'dr_1', reason: 'late' }));
add({ type: 'WMS_PICKED', pickId: 'pick-dr_1', sku: 'X', location: 'A01-01-1', at: t });
add({ type: 'WMS_PICKED', pickId: 'pick-dr_1', sku: 'X', location: 'A01-02-1', at: t });
add({ type: 'WMS_DISPATCHED', pickId: 'pick-dr_1', shipmentRef: 'S-9', at: t });
ok('the request follows its list out', requestStatus(projectWms(team), projectWms(team).requests.get('dr_1')!) === 'dispatched');
ok('answering a request is contributor work', roleFor('WMS_DISPATCH_DECLINED') === 'contributor' && roleFor('WMS_PICK_LIST_SET') === 'contributor');

// the copy: what supabase/migrations/20261224150000_warehouse_portal.sql gives AAA. No site, docks, notes, trucks or others
const mine = new Set(['asn-AAA', 'asn-AAA-2', 'pick-dr_1', 's1', 'dr_1', 'dr_2']);
const copy = (who: string) =>
  team.filter((e) => {
    const x = e as unknown as Record<string, string>;
    if (e.type === 'WMS_SITE_SET' || e.type === 'WMS_DOCK_SETUP_SET') return false;
    return x.customerId ? x.customerId === who : mine.has(x.asnId ?? x.pickId ?? x.slotId ?? x.requestId) === (who === 'AAA');
  }).map((e) => {
    const { note: _n, actor: _a, truckRef: _t, ...rest } = e as unknown as Record<string, unknown>;
    return rest as unknown as KernelEvent;
  });
const c = copy('AAA');
ok('nothing in the copy is refused for want of the site or its docks', projectWms(c, Infinity, 'customer copy').refused.length === 0 && projectWms(c).refused.length > 0, JSON.stringify(projectWms(c, Infinity, 'customer copy').refused));
const from = now - 60 * D;
ok('the portal shows what the warehouse’s own view of the customer shows', JSON.stringify(customerView(c, 'AAA', from, now, 'customer copy')) === JSON.stringify(customerView(team, 'AAA', from, now)));
ok('and the same monthly bill', JSON.stringify(wmsMonthlyBill(c, 'AAA', now, 'customer copy')) === JSON.stringify(wmsMonthlyBill(team, 'AAA', now)));
const view = customerView(c, 'AAA', from, now, 'customer copy');
ok('a notice says who sent it and what was short', view.notices[0].from === 'customer' && view.notices[0].differences[0].received === 2 && view.notices[1].from === 'warehouse');
ok('a declined request carries its reason', view.requests.find((r) => r.id === 'dr_2')?.reason === 'On hold for inspection');
ok('nothing of the other customer', !JSON.stringify(view).includes('BBB'));

const sql = readFileSync(new URL('../../supabase/migrations/20261224150000_warehouse_portal.sql', import.meta.url), 'utf8');
const safe = sql.slice(sql.indexOf('create function public.client_safe_warehouse'), sql.indexOf('create or replace function public.copy_client_events'));
const copied = [...safe.matchAll(/'type' = '(WMS_[A-Z_]+)'/g)].map((m) => m[1]);
ok('the database copies exactly the warehouse types the portal reads', copied.sort().join() === [...PORTAL_WAREHOUSE_TYPES].sort().join() && c.every((e) => (PORTAL_WAREHOUSE_TYPES as readonly string[]).includes(e.type)), copied.join());

// one reference is one notice, whoever sent it first
const st = projectWms(team);
ok('the warehouse finds the notice a customer sent under the database’s own id', noticeFor(st, 'AAA', ' po 2') === 'asn-AAA-2' && noticeFor(st, 'AAA', 'PO 3') === noticeId('AAA', 'PO 3'));
done();
