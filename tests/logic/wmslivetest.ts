// The live warehouse (#516, slice 6): several sites, corrections, a refusal told before anything is written, and what
// each scan of the handheld scanner means.
import { ok, done } from './_ok';
import { atDock, bookWmsSlot, nextPick, palletAt, palletDaysBySku, pickListFromOrder, projectWms, sampleWms, skuRatesFrom, stockOf, suggestLocation, wmsKey, wmsMonthlyBill, wmsRefusal, type WmsEvent, type WmsLine } from '../../src/kernel/wms';
import { expectedAt, locationLabel, newReceive, noticeId, readScan, receiptLines, scanPick, scanPutaway, scanReceive, toPickAt, typedPickId, uncount } from '../../src/kernel/wmsscan';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5, H = 3600_000;
const now = Date.UTC(2026, 11, 22, 12);
let clock = now - 30 * D;
const log: KernelEvent[] = [];
const st = () => projectWms(log);
/** Writes as the screen does: the rules are asked first, then the event goes in under its key. */
const write = (e: WmsEvent, at = (clock += 60_000)): string | null => {
  clock = at;
  const why = wmsRefusal(log, e, at, 'u1');
  if (why) return why;
  const id = `${e.type}:${wmsKey(st(), e, at)}`;
  if (!log.some((x) => x.id === id)) log.push({ ...e, id, aggregateId: '_wms', shipmentId: '_wms', occurredAt: at, recordedAt: at, source: 'manual', actor: 'u1' } as unknown as KernelEvent);
  return null;
};
const customer = (customerId: string, site: string): WmsEvent => ({ type: 'WMS_CUSTOMER_SET', customerId, name: `${customerId} Ltd`, site, storagePalletDayInr: 20, inboundPalletInr: 100 });
const notice = (c: string, ref: string, lines: WmsLine[]): WmsEvent => ({ type: 'WMS_ASN_SET', asnId: noticeId(c, ref), customerId: c, ref, expectedAt: clock + D, lines });

// two sites whose locations carry the same names
ok('sites, docks and customers are set', [
  write({ type: 'WMS_SITE_SET', site: 'S1', aisles: 1, bays: 2, levels: 2 }),
  write({ type: 'WMS_SITE_SET', site: 'S2', aisles: 1, bays: 1, levels: 2 }),
  write({ type: 'WMS_DOCK_SETUP_SET', site: 'S1', docks: 1, slotMin: 60, openFrom: 8, openTo: 18, freeH: 2, yardSpots: 2 }),
  write(customer('AAA', 'S1')),
  write(customer('BBB', 'S2')),
].every((x) => x === null));
write(notice('AAA', 'PO 1', [{ sku: 'X', pallets: 2, units: 20 }]));
write(notice('BBB', 'PO 1', [{ sku: 'X', pallets: 1, units: 10 }]));
const a1 = noticeId('AAA', 'PO 1'), b1 = noticeId('BBB', 'PO 1');
ok('the same reference from two customers is two notices', a1 !== b1 && st().asns.size === 2);
ok('the same reference again, however typed, corrects the notice', noticeId('AAA', ' po 1 ') === a1 && write(notice('AAA', 'PO 1', [{ sku: 'X', pallets: 3, units: 30 }])) === null && st().asns.get(a1)!.lines[0].pallets === 3 && st().asns.size === 2);

// the scanner: receive
ok('a scan is a label, a typed location or a code', JSON.stringify([readScan(locationLabel('S1', 'A01-01-1')), readScan('a01-01-1'), readScan(' X '), readScan('')]) === JSON.stringify([{ kind: 'location', site: 'S1', location: 'A01-01-1' }, { kind: 'location', location: 'A01-01-1' }, { kind: 'code', code: 'X' }, { kind: 'nothing' }]));
let r = scanReceive(st(), 'S1', newReceive(), 'nope');
ok('an unknown notice opens nothing', !r.ok && !r.state.asnId);
r = scanReceive(st(), 'S1', newReceive(), 'po 1');
ok('a notice opens at its own site only', r.ok && r.state.asnId === a1 && scanReceive(st(), 'S2', newReceive(), 'PO 1').state.asnId === b1);
const say: string[] = [];
for (const c of ['x', 'X', 'NEW-ITEM', 'NEW-ITEM', 'A01-01-1']) {
  r = scanReceive(st(), 'S1', r.state, c);
  say.push(r.say);
}
ok('each scan counts one pallet, however the code is cased', r.state.counted.X === 2 && /2 of 3/.test(say[1]), JSON.stringify(say));
ok('an item not on the notice is counted as extra and said', r.state.counted['NEW-ITEM'] === 2 && /not on the notice/.test(say[2]));
ok('a location is not a pallet', !r.ok && /location/i.test(r.say));
r.state = uncount(r.state, 'NEW-ITEM');
const asnA = st().asns.get(a1)!;
ok('units nobody gave are asked for, never guessed', receiptLines(asnA, r.state).missing.join() === 'NEW-ITEM' && receiptLines(asnA, r.state).lines.length === 1);
const counted = receiptLines(asnA, r.state, { 'NEW-ITEM': 7 });
ok('the receipt holds what was counted: two of three, and the extra', counted.missing.length === 0 && JSON.stringify(counted.lines) === JSON.stringify([{ sku: 'NEW-ITEM', pallets: 1, units: 7 }, { sku: 'X', pallets: 2, units: 20 }]), JSON.stringify(counted.lines));
ok('a receipt is written once', write({ type: 'WMS_RECEIVED', asnId: a1, at: clock, lines: counted.lines }) === null && /already received/.test(write({ type: 'WMS_RECEIVED', asnId: a1, at: clock, lines: counted.lines }) ?? ''));
ok('a received notice is no longer expected, and says so when scanned', !expectedAt(st(), 'S1').length && /already received/.test(scanReceive(st(), 'S1', newReceive(), 'PO 1').say));
write({ type: 'WMS_RECEIVED', asnId: b1, at: clock, lines: [{ sku: 'X', pallets: 1, units: 10 }] });

// put away
ok('a location before a pallet is refused', !scanPutaway(st(), 'S1', {}, 'A01-01-1', clock).ok);
const putAway = (site: string, sku: string, location: string) => {
  const p = scanPutaway(st(), site, {}, sku, clock);
  const q = scanPutaway(st(), site, p.state, location, clock);
  return q.event ? write(q.event) : q.say;
};
ok('scan the pallet, then its location', putAway('S1', 'x', locationLabel('S1', 'A01-01-1')) === null && palletAt(st(), 'S1', 'A01-01-1')?.customerId === 'AAA');
ok('the same location at another site is another place', putAway('S2', 'X', 'A01-01-1') === null && palletAt(st(), 'S2', 'A01-01-1')?.customerId === 'BBB' && palletAt(st(), 'S1', 'A01-01-1')?.customerId === 'AAA' && st().pallets.size === 2);
ok('another site’s label, a full location and one that is not there are refused', /another site/.test(putAway('S1', 'X', locationLabel('S2', 'A01-01-2')) ?? '') && /already holds/.test(putAway('S1', 'X', 'A01-01-1') ?? '') && /no location/.test(putAway('S1', 'X', 'A09-01-1') ?? ''));
ok('a suggestion is empty at the customer’s own site', suggestLocation(st(), 'BBB') === 'A01-01-2');
putAway('S1', 'X', 'A01-02-1');
putAway('S1', 'NEW-ITEM', 'A01-02-2');
ok('everything received is stored', atDock(st()).length === 0 && stockOf(st(), 'AAA').length === 3);
ok('a layout cannot drop a location that holds a pallet', /holds a pallet/.test(write({ type: 'WMS_SITE_SET', site: 'S1', aisles: 1, bays: 1, levels: 2 }) ?? '') && write({ type: 'WMS_SITE_SET', site: 'S1', aisles: 2, bays: 2, levels: 2 }) === null);
ok('a customer with stock stays at its site', /cannot be moved/.test(write(customer('AAA', 'S2')) ?? ''));

// pick, from a real order that asks for more than there is
const order = { id: 'o1', ref: 'SO-1', lines: [{ sku: 'X', description: '', qty: 45, weightKg: 0, volumeCbm: 0 }] };
ok('a list from an order asks for whole pallets', write(pickListFromOrder(order, 'AAA', st())) === null && st().picks.get('pick-o1')!.lines[0].pallets === 5 && toPickAt(st(), 'S1').length === 1 && !toPickAt(st(), 'S2').length);
ok('the wrong location is answered with the right one', /A01-01-1/.test(scanPick(st(), 'pick-o1', 'A01-02-1', clock).say) && !scanPick(st(), 'pick-o1', 'A01-02-1', clock).event);
ok('another site’s label with the right name is refused', !scanPick(st(), 'pick-o1', locationLabel('S2', 'A01-01-1'), clock).event);
for (const l of ['A01-01-1', 'A01-02-1']) {
  const p = scanPick(st(), 'pick-o1', l, clock + 1000);
  ok(`picking ${l}, oldest first`, p.ok && write(p.event!) === null);
}
ok('nothing is left, and the short list cannot leave', !nextPick(st(), 'pick-o1') && /every pallet/.test(write({ type: 'WMS_DISPATCHED', pickId: 'pick-o1', shipmentRef: 'S-1', at: clock }) ?? ''));
const list = (pallets: number): WmsEvent => ({ type: 'WMS_PICK_LIST_SET', pickId: 'pick-o1', customerId: 'AAA', orderRef: 'SO-1', lines: [{ sku: 'X', pallets, units: 20 }] });
ok('a list is not cut below what is picked, and can be cut to it', /already picked/.test(write(list(1)) ?? '') && write(list(2)) === null && st().picks.get('pick-o1')!.status === 'picked');
const outAt = clock + 3 * D;
ok('then it leaves', write({ type: 'WMS_DISPATCHED', pickId: 'pick-o1', shipmentRef: 'S-1', at: outAt }, outAt) === null && /cannot change/.test(write(list(3)) ?? ''));
ok('a location used again is a new putaway, not a repeat', (() => {
  write(notice('AAA', 'PO 2', [{ sku: 'X', pallets: 1, units: 10 }]));
  write({ type: 'WMS_RECEIVED', asnId: noticeId('AAA', 'PO 2'), at: clock, lines: [{ sku: 'X', pallets: 1, units: 10 }] });
  return putAway('S1', 'X', 'A01-01-1') === null && palletAt(st(), 'S1', 'A01-01-1')?.asnId === noticeId('AAA', 'PO 2');
})());
ok('a typed order reference is one list per customer', typedPickId('AAA', 'SO 9') === typedPickId('AAA', 'so 9 ') && typedPickId('AAA', 'SO 9') !== typedPickId('BBB', 'SO 9'));

// dock slots: cancelled, then the same slot booked again
write(notice('AAA', 'PO 3', [{ sku: 'X', pallets: 1, units: 10 }]));
const book = () => bookWmsSlot(st(), { customerId: 'AAA', kind: 'receiving', refId: noticeId('AAA', 'PO 3'), carrier: 'Any Haulage', from: clock + D });
const first = book();
const slotId = first.type === 'WMS_SLOT_BOOKED' ? first.slotId : '';
write(first);
write({ type: 'WMS_SLOT_CANCELLED', slotId, reason: 'carrier late' });
ok('a cancelled slot can be booked again, and cancelled again', write(first) === null && st().slots.get(slotId)?.status === 'booked' && write({ type: 'WMS_SLOT_CANCELLED', slotId, reason: 'again' }) === null && st().slots.get(slotId)?.status === 'cancelled');
ok('nothing the screen wrote was refused on reading back', st().refused.length === 0, JSON.stringify(st().refused));
ok('nothing in the live log says it is practice', !JSON.stringify(log).includes('simulated') && !/practice/i.test(JSON.stringify(log)));

// pallet-days from one reading of the log are what a reading at each day's end gives
const sample = sampleWms({ canSimulate: true, now }).map((e, i) => ({ ...e, id: `s${i}`, recordedAt: now, occurredAt: now, actor: 'u1' }) as unknown as KernelEvent);
for (const [name, evs, who, from, to] of [['practice', sample, 'wc-lumen', now - 30 * D + 5 * H, now], ['practice', sample, 'wc-kiran', now - 12 * D, now - 3 * D], ['live', log, 'AAA', now - 31 * D, now]] as const) {
  const slow = new Map<string, number>();
  for (let d = Math.floor(from / D) * D; d < to; d += D) {
    const s = projectWms(evs, Math.min(d + D, to) - 1);
    const held = [...s.pallets.values(), ...[...s.picks.values()].filter((p) => p.status !== 'dispatched').flatMap((p) => p.picked)];
    for (const p of held) if (p.customerId === who) slow.set(p.sku, (slow.get(p.sku) ?? 0) + 1);
  }
  const fast = palletDaysBySku(evs, who, from, to);
  ok(`${name} pallet-days for ${who} agree with a reading at each day’s end`, slow.size > 0 && slow.size === fast.size && [...slow].every(([k, v]) => fast.get(k) === v), JSON.stringify([[...slow], [...fast]]));
}
const min: WmsEvent = { type: 'WMS_CUSTOMER_SET', customerId: 'NEW', name: 'New Ltd', site: 'S1', storagePalletDayInr: 20, inboundPalletInr: 100, monthlyMinimumInr: 5000 };
const setUp = [{ ...log[0], id: 'x0' }, { ...min, id: 'x1', recordedAt: Date.UTC(2026, 11, 10), actor: 'u1' }, { ...min, id: 'x2', recordedAt: Date.UTC(2027, 0, 20), actor: 'u1' }] as unknown as KernelEvent[];
ok('no minimum is charged for a month that ended before the customer was set up', wmsMonthlyBill(setUp, 'NEW', Date.UTC(2026, 11, 20)).totalInr === 0 && wmsMonthlyBill(setUp, 'NEW', Date.UTC(2027, 0, 25)).totalInr === 5000);
ok('item rates are read one a line', JSON.stringify(skuRatesFrom('LAMP-200, 34\n\n RUG 140; 12.5 ')) === JSON.stringify([{ sku: 'LAMP-200', storagePalletDayInr: 34 }, { sku: 'RUG 140', storagePalletDayInr: 12.5 }]));
let told = '';
try { skuRatesFrom('LAMP-200 34 rupees'); } catch (e) { told = (e as Error).message; }
ok('a line that is not a rate is named, not skipped', told.includes('LAMP-200 34 rupees'));
// the practice warehouse has storage on both monthly bills, and one below its minimum, whatever day it is loaded
const noStorage = Array.from({ length: 62 }, (_, i) => Date.UTC(2026, 11, 15 + i, 5)).filter((t) => {
  const events = sampleWms({ canSimulate: true, now: t }).map((e, i) => ({ ...e, id: `p${i}`, aggregateId: '_wms', shipmentId: '_wms', occurredAt: t, recordedAt: t, source: 'manual', actor: 'u1' }) as unknown as KernelEvent);
  const bills = ['wc-lumen', 'wc-kiran'].map((id) => wmsMonthlyBill(events, id, t));
  return !bills.every((b) => b.lines.some((l) => l.what === 'storage' && l.qty > 0)) || !bills.some((b) => b.lines.some((l) => l.what === 'minimum'));
});
ok('both practice bills have storage, and one a minimum top-up, every day of two months', noStorage.length === 0, noStorage.map((t) => new Date(t).toISOString().slice(0, 10)).join(' '));
done();
