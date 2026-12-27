// Carton labels and piece counts (#390, kernel/cartons.ts): a label per package from the order lines, or per piece on
// the booking; codes that read back; the count against the pieces expected, with repeats counted once and other
// shipments' labels set apart; a short count raising an exception that a later full count clears.
import { ok, done } from './_ok';
import { makePlan, creationEvent } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { parseLabel, labelCode, countScan, projectCounts, cartonHits, latestCounts } from '../../src/kernel/cartons';
import { labelsFor } from '../../src/kernel/cartonlabels';
import { piecesOf } from '../../src/kernel/loading';
import { evidenceFor } from '../../src/kernel/claims';
import type { KernelEvent } from '../../src/kernel/types';

const now = Date.UTC(2026, 11, 19, 6);
const p = makePlan(3, 90, now - 2 * 864e5);
const ships = project([creationEvent(p.id, p.plan, now - 2 * 864e5)], now);
const s = ships.get(p.id)!;

// codes
const code = labelCode(s.id, 'ord_1', 3, 12);
ok('a code reads back', JSON.stringify(parseLabel(code)) === JSON.stringify({ shipmentId: s.id, orderId: 'ord_1', n: 3, of: 12 }), code);
ok('a booking-level code has no order', parseLabel(labelCode(s.id, null, 1, 4))?.orderId === null);
ok('a foreign code is not ours', parseLabel('https://example.com/x') === null);
ok('piece above its total is refused', parseLabel(`4PL1/${s.id}/-/5/4`) === null);
ok('piece 0 is refused', parseLabel(`4PL1/${s.id}/-/0/4`) === null);

// labels from orders: one per package as the load planner splits them, numbered within each order
const orders = [
  { id: 'ord_a', ref: 'PO-A', destination: s.plan.destination, lines: [{ sku: 'KES-WM-7', description: 'Washing machines', qty: 10, weightKg: 600, volumeCbm: 4 }] },
  { id: 'ord_b', ref: 'PO-B', destination: s.plan.destination, lines: [{ sku: 'AUR-INJ-10', description: 'Vials', qty: 200, weightKg: 80, volumeCbm: 0.6 }, { sku: 'NWA-JKT-L', description: 'Jackets', qty: 300, weightKg: 150, volumeCbm: 1.2 }] },
];
const fromOrders = labelsFor(s, orders);
const expectA = piecesOf([orders[0]]).reduce((a, g) => a + g.n, 0);
const expectB = piecesOf([orders[1]]).reduce((a, g) => a + g.n, 0);
ok('labels from orders', fromOrders.source === 'orders' && fromOrders.labels.length === expectA + expectB, `${fromOrders.labels.length} vs ${expectA + expectB}`);
ok('numbered within each order', fromOrders.labels.filter((l) => l.orderId === 'ord_b').every((l, i) => l.n === i + 1 && l.of === expectB));
ok('every code distinct', new Set(fromOrders.labels.map((l) => l.code)).size === fromOrders.labels.length);
ok('PO on each label', fromOrders.labels.every((l) => l.po === (l.orderId === 'ord_a' ? 'PO-A' : 'PO-B')));

// labels from the booking
const fromBooking = labelsFor(s, []);
ok('labels from the booking pieces', s.plan.pieces ? fromBooking.source === 'booking' && fromBooking.labels.length === s.plan.pieces : fromBooking.source === 'none');
const none = labelsFor({ ...s, plan: { ...s.plan, pieces: 0 } }, []);
ok('no pieces, no labels', none.source === 'none' && none.labels.length === 0);
const huge = labelsFor({ ...s, plan: { ...s.plan, pieces: 50_000 } }, []);
ok('a huge count is capped', huge.capped && huge.labels.length === 2000 && huge.labels[0].of === 50_000);

// counting
const L = fromOrders.labels;
const all = countScan(L, L.map((l) => l.code));
ok('all scanned: none missing', all.counted === L.length && all.missing.length === 0 && all.extra.length === 0);
const short = countScan(L, L.slice(0, -1).map((l) => l.code));
ok('all but one: one missing', short.missing.length === 1 && short.missing[0].code === L[L.length - 1].code && short.counted === L.length - 1);
const rep = countScan(L, [L[0].code, L[0].code, ` ${L[1].code} `, '']);
ok('repeats count once, spaces ignored', rep.counted === 2 && rep.repeats === 1);
const other = countScan(L, [L[0].code, labelCode('shp_other', null, 1, 2), 'hello', 'hello']);
ok('another shipment set apart', other.extra.some((x) => x.why === 'belongs to another shipment'));
ok('a stranger code set apart once', other.extra.filter((x) => x.code === 'hello').length === 1 && other.extra.find((x) => x.code === 'hello')!.why === 'not a 4PL OS label');
ok('own shipment but not planned now', countScan(L, [labelCode(s.id, 'ord_a', 99, 99)]).extra[0]?.why === 'not a piece of this shipment as planned now');
ok('order of scanning does not matter', countScan(L, [...L].reverse().map((l) => l.code)).missing.length === 0);

// the record and the exception
const ev = (body: Record<string, unknown>, t: number, id: string) => ({ id, aggregateId: '_pieces:x', shipmentId: '_pieces', type: 'PIECES_COUNTED', ...body, occurredAt: t, recordedAt: t, source: 'manual', actor: 'u1' }) as unknown as KernelEvent;
const fullPickup = ev({ forShipment: s.id, at: 'pickup', expected: L.length, counted: L.length, missing: [], extra: [] }, now - 864e5, 'c1');
const shortDel = ev({ forShipment: s.id, at: 'delivery', expected: L.length, counted: L.length - 1, missing: [L[L.length - 1].code], extra: [] }, now - 36e5, 'c2');
const c1 = projectCounts([shortDel, fullPickup]);
ok('counts oldest first', c1.get(s.id)![0].at === 'pickup');
const hits = cartonHits(ships, c1);
ok('short delivery raises one exception', hits.length === 1 && hits[0].rule === 'PIECES_SHORT');
ok('short delivery is high', hits[0].hit.severity === 'high');
ok('says the pickup was full', /after all were scanned at pickup/.test(hits[0].hit.detail) && /1 piece missing at delivery/.test(hits[0].hit.title));
const fullDel = ev({ forShipment: s.id, at: 'delivery', expected: L.length, counted: L.length, missing: [], extra: [] }, now, 'c3');
ok('a later full count clears it', cartonHits(ships, projectCounts([fullPickup, shortDel, fullDel])).length === 0);
const shortPick = ev({ forShipment: s.id, at: 'pickup', expected: 4, counted: 3, missing: [labelCode(s.id, null, 4, 4)], extra: [] }, now, 'c4');
const ph = cartonHits(ships, projectCounts([shortPick]));
ok('short pickup is medium', ph[0]?.hit.severity === 'medium' && /piece 4 of 4/.test(ph[0].hit.detail));
ok('unknown shipment ignored', cartonHits(ships, projectCounts([ev({ forShipment: 'nope', at: 'pickup', expected: 2, counted: 1, missing: ['x'], extra: [] }, now, 'c5')])).length === 0);
ok('a bad hand-over is ignored', projectCounts([ev({ forShipment: s.id, at: 'lunch', expected: 2, counted: 1, missing: ['x'], extra: [] }, now, 'c6')]).size === 0);
ok('latest per hand-over', latestCounts(projectCounts([fullPickup, shortDel, fullDel]).get(s.id)).delivery?.counted === L.length);

// a claim's evidence carries the counts
const evd = evidenceFor(s, s.plan.legs[0].seq, 'shortage', [], projectCounts([fullPickup, shortDel]).get(s.id));
ok('claim evidence lists the delivery count', evd.some((e) => /Pieces scanned at delivery: .* \(1 missing\)/.test(e.what)));
ok('delay claims leave counts out', !evidenceFor(s, s.plan.legs[0].seq, 'delay', [], projectCounts([shortDel]).get(s.id)).some((e) => /Pieces scanned/.test(e.what)));

done();
