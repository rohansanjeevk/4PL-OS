// Light warehouse (#516), first slice: receiving against notices, putaway, stock per customer and storage billing,
// with each customer seeing only its own.
import { ok, done } from './_ok';
import { asnDifferences, atDock, bookWmsSlot, carrierLinkFor, carrierLinkUrl, customerView, fifoPallets, liveSlotFor, nextPick, palletDays, pickListFromOrder, pickShortfall, practicePickOrder, projectWms, sampleWms, siteLocations, stockOf, suggestLocation, wmsBill, wmsSlotId, yardView, type WmsEvent } from '../../src/kernel/wms';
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
ok('every warehouse event has a security-pack family', ['WMS_SITE_SET', 'WMS_CUSTOMER_SET', 'WMS_ASN_SET', 'WMS_RECEIVED', 'WMS_PUTAWAY', 'WMS_PICK_LIST_SET', 'WMS_PICKED', 'WMS_DISPATCHED', 'WMS_DOCK_SETUP_SET', 'WMS_CARRIER_LINK_SET', 'WMS_SLOT_BOOKED', 'WMS_SLOT_CANCELLED', 'WMS_TRUCK_GATE'].every((t) => !!(EVENT_FAMILY as Record<string, string>)[t]));
ok('picking and dispatch are contributor work; rates stay admin', roleFor('WMS_PICK_LIST_SET') === 'contributor' && roleFor('WMS_PICKED') === 'contributor' && roleFor('WMS_DISPATCHED') === 'contributor');
// written in one millisecond and read back in any order (as the practice loader can), the warehouse is the same
const shuffled = [...sample].reverse();
const st2 = projectWms(shuffled);
ok('events written in the same millisecond apply in the order the rules need', st2.refused.length === 0 && st2.pallets.size === st.pallets.size, JSON.stringify(st2.refused.slice(0, 3)));

// outbound: pick lists from order lines, oldest first, dispatch, storage stops then
const lumenPick = st.picks.get('pick-practice-wc-lumen-1')!;
ok('the practice warehouse opens with one order dispatched and one pick list open', lumenPick.status === 'dispatched' && lumenPick.dispatched?.shipmentRef === 'PRACTICE-SHP-LUMEN-1' && st.picks.get('pick-practice-wc-kiran-1')?.status === 'open');
ok('the dispatched pallets were the oldest put away', lumenPick.picked.map((x) => x.location).join() === 'A01-01-1,A01-01-2' && !st.pallets.has('A01-01-1'));
const lumenBill = wmsBill(sample, 'wc-lumen', from, to);
ok('handling out is charged per pallet dispatched at the handling rate', lumenBill.lines[2].what === 'outbound' && lumenBill.lines[2].qty === 2 && lumenBill.lines[2].amountInr === 2 * 150, JSON.stringify(lumenBill.lines));
// hand-checked: the two dispatched lamp pallets were stored from 20 days ago, picked 6 days ago, dispatched 5 days
// ago, so they count pallet-days up to the dispatch day and not after it
const beforeDispatch = palletDays(sample, 'wc-lumen', now - 6 * D - 12 * 3600_000, now - 5 * D - 12 * 3600_000);
const afterDispatch = palletDays(sample, 'wc-lumen', now - 4 * D - 12 * 3600_000, now - 3 * D - 12 * 3600_000);
ok('storage counts a picked pallet until dispatch, then stops', beforeDispatch - afterDispatch === 2, `${beforeDispatch} vs ${afterDispatch}`);

const order = practicePickOrder(st, 'wc-kiran');
const pickEvent = pickListFromOrder(order, 'wc-kiran', st, true);
ok('a pick list from order lines rounds units up to whole pallets, with the order id in its own', pickEvent.type === 'WMS_PICK_LIST_SET' && pickEvent.pickId === `pick-${order.id}` && pickEvent.lines[0].pallets === 2 && pickEvent.lines[0].units === order.lines[0].qty, JSON.stringify(pickEvent));
let badOrder = false;
try { pickListFromOrder({ id: 'x', ref: 'X', lines: [{ sku: 'RICE-25KG', description: '', qty: 0, weightKg: 0, volumeCbm: 0 } as never] }, 'wc-kiran', st); } catch { badOrder = true; }
ok('an order line with no quantity is refused, never invented', badOrder);
const shortList = pickListFromOrder({ id: 'big', ref: 'BIG', lines: [{ sku: 'RICE-25KG', description: '', qty: 4000, weightKg: 0, volumeCbm: 0 }, { sku: 'NOT-STORED', description: '', qty: 10, weightKg: 0, volumeCbm: 0 }] }, 'wc-kiran', st, true);
const withShort = projectWms([...sample, wrap(shortList)]);
ok('a pick list stock cannot fill shows its shortfall by item', pickShortfall(withShort, withShort.picks.get('pick-big')!).length === 2, JSON.stringify(pickShortfall(withShort, withShort.picks.get('pick-big')!)));

const kiranPick = 'pick-practice-wc-kiran-1';
const oldest = fifoPallets(st, 'wc-kiran', 'RICE-25KG')[0];
const newer = fifoPallets(st, 'wc-kiran', 'RICE-25KG')[1];
ok('the next pick is the oldest pallet of the item', nextPick(st, kiranPick)?.location === oldest.location);
const pickEv = (location: string, sku = 'RICE-25KG', pickId = kiranPick, at = now) => wrap({ type: 'WMS_PICKED', pickId, sku, location, at }, at);
const wrongOrder = projectWms([...sample, pickEv(newer.location)]);
ok('picking a newer pallet first is refused, naming the oldest location', wrongOrder.refused.length === 1 && wrongOrder.refused[0].reason.includes(oldest.location), JSON.stringify(wrongOrder.refused));
const lumenLoc = stockOf(st, 'wc-lumen')[0].location;
const wrongCustomer = projectWms([...sample, pickEv(lumenLoc)]);
ok('picking another customer’s pallet is refused', wrongCustomer.refused.length === 1 && /another customer/.test(wrongCustomer.refused[0].reason), JSON.stringify(wrongCustomer.refused));
const earlyDispatch = projectWms([...sample, wrap({ type: 'WMS_DISPATCHED', pickId: kiranPick, shipmentRef: 'SHP-1', at: now })]);
ok('dispatch before every pallet is picked is refused', earlyDispatch.refused.length === 1 && /every pallet/.test(earlyDispatch.refused[0].reason));
const picked1 = projectWms([...sample, pickEv(oldest.location)]);
const second = nextPick(picked1, kiranPick)!;
const pickedAll = [...sample, pickEv(oldest.location), pickEv(second.location)];
const pickedState = projectWms(pickedAll);
ok('picking oldest first fills the list and frees the locations', pickedState.refused.length === 0 && pickedState.picks.get(kiranPick)?.status === 'picked' && !pickedState.pallets.has(oldest.location), JSON.stringify(pickedState.refused));
const overPick = projectWms([...pickedAll, pickEv(fifoPallets(pickedState, 'wc-kiran', 'RICE-25KG')[0].location)]);
ok('picking more pallets than the list asks for is refused', overPick.refused.length === 1 && /already picked/.test(overPick.refused[0].reason));
const dispatched = projectWms([...pickedAll, wrap({ type: 'WMS_DISPATCHED', pickId: kiranPick, shipmentRef: 'PRACTICE-SHP-KIRAN-1', at: now })]);
ok('a fully picked list dispatches against its shipment', dispatched.refused.length === 0 && dispatched.picks.get(kiranPick)?.status === 'dispatched' && dispatched.picks.get(kiranPick)?.dispatched?.shipmentRef === 'PRACTICE-SHP-KIRAN-1');
const kiranBillAfter = wmsBill([...pickedAll, wrap({ type: 'WMS_DISPATCHED', pickId: kiranPick, shipmentRef: 'PRACTICE-SHP-KIRAN-1', at: now })], 'wc-kiran', from, to + D);
ok('the dispatched pallets join the draft bill as handling out', kiranBillAfter.lines[2].qty === 2 && kiranBillAfter.lines[2].amountInr === 2 * 120, JSON.stringify(kiranBillAfter.lines));
const viewAfter = customerView(sample, 'wc-lumen', from, to);
ok('a customer sees its own pick lists and dispatch, and no other customer’s', viewAfter.pickLists.length === 1 && viewAfter.pickLists[0].shipmentRef === 'PRACTICE-SHP-LUMEN-1' && !JSON.stringify(viewAfter).includes('KIRAN'));

// docks and yard: slots on the dock rules, carriers by practice link, the warehouse's own trucks
ok('the practice warehouse opens with dock slots and a yard', st.dockSetup.get('PRACTICE-WH-BHW')?.docks === 3 && st.slots.size === 4 && yardView(st, 'PRACTICE-WH-BHW').yardSpots === 6, JSON.stringify([...st.slots.values()].map((x) => x.status)));
const yard = yardView(st, 'PRACTICE-WH-BHW');
ok('the yard shows its own trucks waiting, booked and released', yard.waiting === 1 && yard.booked === 2 && yard.released === 1 && yard.onDock === 0, JSON.stringify(yard));
const linkSlot = [...st.slots.values()].find((x) => x.bookedBy === 'carrier-link')!;
ok('a carrier booked a receiving slot by practice link', linkSlot.kind === 'receiving' && linkSlot.refId === 'asn-wc-lumen-3' && st.carrierLinks.get(linkSlot.linkId!)?.usedSlotId === linkSlot.slotId);
ok('the carrier link carries its token after the #', carrierLinkUrl('https://example.test/', 'docklink-x') === 'https://example.test/dock.html#t=docklink-x');
let liveLink = false;
try { carrierLinkFor(st, { customerId: 'wc-kiran', kind: 'dispatch', refId: 'pick-practice-wc-kiran-1', carrier: 'Real Carrier', expiresAt: now + D }); } catch { liveLink = true; }
ok('a real carrier link is refused here: it needs the server route', liveLink);
const dispatchSlot = liveSlotFor(st, 'dispatch', 'pick-practice-wc-kiran-1')!;
ok('the open pick list has a dispatch slot', dispatchSlot.dock === 2 && dispatchSlot.status === 'booked');
let dupSlot = false;
try { bookWmsSlot(st, { customerId: 'wc-kiran', kind: 'dispatch', refId: 'pick-practice-wc-kiran-1', carrier: 'Practice Freight (practice)', from: now, simulated: true }); } catch { dupSlot = true; }
ok('a second live slot for the same pick list is refused, never invented', dupSlot);
const takenSlot = projectWms([...sample, wrap({ type: 'WMS_SLOT_BOOKED', slotId: wmsSlotId('receiving', 'asn-wc-kiran-3', 1, linkSlot.start), site: 'PRACTICE-WH-BHW', customerId: 'wc-kiran', kind: 'receiving', refId: 'asn-wc-kiran-3', carrier: 'Practice Freight (practice)', dock: 1, start: linkSlot.start, bookedBy: 'warehouse', simulated: true })]);
ok('a dock already taken for that slot is refused by the dock rules', takenSlot.refused.length === 1 && /already/.test(takenSlot.refused[0].reason), JSON.stringify(takenSlot.refused));
const offGrid = projectWms([...sample, wrap({ type: 'WMS_SLOT_BOOKED', slotId: 'slot-off-grid', site: 'PRACTICE-WH-BHW', customerId: 'wc-kiran', kind: 'receiving', refId: 'asn-wc-kiran-3', carrier: 'Practice Freight (practice)', dock: 1, start: linkSlot.start + 30 * 60_000, bookedBy: 'warehouse', simulated: true })]);
ok('a booking off the slot grid is refused', offGrid.refused.length === 1 && /slot/.test(offGrid.refused[0].reason), JSON.stringify(offGrid.refused));
const wrongRef = projectWms([...sample, wrap({ type: 'WMS_SLOT_BOOKED', slotId: 'slot-wrong', site: 'PRACTICE-WH-BHW', customerId: 'wc-lumen', kind: 'dispatch', refId: 'pick-practice-wc-kiran-1', carrier: 'Practice Freight (practice)', dock: 3, start: dispatchSlot.start + D, bookedBy: 'warehouse', simulated: true })]);
ok('a slot for another customer’s pick list is refused', wrongRef.refused.length === 1, JSON.stringify(wrongRef.refused));
const waiting = yard.trucks.find((x) => x.status === 'arrived')!;
const gated = projectWms([...sample, wrap({ type: 'WMS_TRUCK_GATE', slotId: waiting.slotId, stage: 'on dock', at: now }), wrap({ type: 'WMS_TRUCK_GATE', slotId: waiting.slotId, stage: 'released', at: now })]);
ok('a waiting truck goes on dock, then released', gated.refused.length === 0 && gated.slots.get(waiting.slotId)?.status === 'released' && yardView(gated, 'PRACTICE-WH-BHW').waiting === 0, JSON.stringify(gated.refused));
const skipGate = projectWms([...sample, wrap({ type: 'WMS_TRUCK_GATE', slotId: dispatchSlot.slotId, stage: 'released', at: now })]);
ok('a truck cannot skip the gate stages', skipGate.refused.length === 1 && /arrived/.test(skipGate.refused[0].reason));
const cancelled = projectWms([...sample, wrap({ type: 'WMS_SLOT_CANCELLED', slotId: dispatchSlot.slotId, reason: 'Practice: carrier delayed' })]);
ok('a booked slot cancels with a reason and frees the pick list', cancelled.slots.get(dispatchSlot.slotId)?.status === 'cancelled' && !liveSlotFor(cancelled, 'dispatch', 'pick-practice-wc-kiran-1'));
const rebooked = bookWmsSlot(cancelled, { customerId: 'wc-kiran', kind: 'dispatch', refId: 'pick-practice-wc-kiran-1', carrier: 'Practice Freight (practice)', from: now, simulated: true });
ok('after cancelling, the first free slot books with a deterministic id', rebooked.type === 'WMS_SLOT_BOOKED' && rebooked.slotId === wmsSlotId('dispatch', 'pick-practice-wc-kiran-1', rebooked.dock, rebooked.start) && projectWms([...sample, wrap({ type: 'WMS_SLOT_CANCELLED', slotId: dispatchSlot.slotId, reason: 'Practice: carrier delayed' }), wrap(rebooked, now + 1000)]).refused.length === 0);
ok('dock slots and gate stages are contributor work', roleFor('WMS_SLOT_BOOKED') === 'contributor' && roleFor('WMS_TRUCK_GATE') === 'contributor' && roleFor('WMS_CARRIER_LINK_SET') === 'contributor');
const slotView = customerView(sample, 'wc-lumen', from, to);
ok('a customer sees its own dock slots and no other customer’s', slotView.dockSlots.length === 2 && slotView.dockSlots.every((x) => x.carrier.includes('practice')) && !JSON.stringify(slotView.dockSlots).includes('KIRAN'), JSON.stringify(slotView.dockSlots));
done();
