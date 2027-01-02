// Recall trace (#2339): exact recorded SKU + lot confirmed; same SKU with no readable
// lot cannot be ruled out and is never inferred into either answer.
import { ok, done } from './_ok';
import { recallTrace, recallTraceCsv, recordedLots } from '../../src/kernel/recalltrace';
import { linesOf, recordedLotId } from '../../src/kernel/stock';
import type { OrderState } from '../../src/kernel/orders';
import type { ShipmentState } from '../../src/kernel/types';

const order = (id: string, status: OrderState['status'], lines: OrderState['lines'], extra: Partial<OrderState> = {}): OrderState =>
  ({ id, ref: `PO-${id}`, clientId: 'client-a', origin: 'BOM', destination: 'DEL', status, lines, ...extra }) as OrderState;
const line = (qty: number, lotId?: string, sku = 'SKU-1'): OrderState['lines'][number] => ({ sku, description: 'Goods', qty, weightKg: qty, volumeCbm: qty / 100, ...(lotId ? { lotId } : {}) });
const shipment = (id: string, lines: NonNullable<ShipmentState['plan']['lines']>, delivered = false): ShipmentState =>
  ({
    id,
    actualDelivery: delivered ? 1 : undefined,
    legs: [{ milestones: delivered ? [{ act: 1 }] : [] }],
    plan: { ref: `SH-${id}`, clientId: 'client-b', origin: 'MAA', destination: 'BLR', lines },
  }) as unknown as ShipmentState;

const orders = [
  order('waiting', 'Open', [line(10, 'LOT-7')]),
  order('moving', 'In transit', [line(20, ' LOT-7 ')], { shipmentId: 'linked', destination: 'HYD' }),
  order('done', 'Delivered', [line(30, 'LOT-7')], { clientId: 'client-c' }),
  order('cancelled', 'Cancelled', [line(40, 'LOT-7')]),
  order('unknown', 'Booked', [line(50)]),
  order('unreadable', 'Open', [line(60, 'bad|lot')]),
  order('other', 'Open', [line(70, 'LOT-8')]),
  order('other-sku', 'Open', [line(80, 'LOT-7', 'SKU-2')]),
  order('bad-qty', 'Open', [{ ...line(0, 'LOT-7'), qty: Number.NaN }]),
];
const shipments = [
  shipment('linked', [{ sku: 'SKU-1', description: 'Goods', qty: 999, needBy: 1, lotId: 'LOT-7' }]),
  shipment('own', [{ sku: 'SKU-1', description: 'Goods', qty: 5, needBy: 1, lotId: 'LOT-7', site: 'PNQ' }], true),
  shipment('own-unknown', [{ sku: 'SKU-1', description: 'Goods', qty: 6, needBy: 1 }]),
];
const trace = recallTrace(orders, shipments, ' SKU-1 ', ' LOT-7 ');

ok('exact recorded SKU and lot are confirmed, trimmed only', trace.queryValid && trace.confirmedQty === 105 && trace.confirmed.length === 5);
ok('waiting, in transit, delivered and cancelled quantities stay apart', trace.byState.waiting === 10 && trace.byState['in transit'] === 20 && trace.byState.delivered === 35 && trace.byState.cancelled === 40);
ok('a shipment counted through its orders is never counted twice', !trace.confirmed.some((r) => r.qty === 999));
ok('no lot recorded cannot be ruled out, never cleared', trace.cannotRuleOutQty === 116 && trace.cannotRuleOut.every((r) => r.lotId === null && r.finding === 'cannot rule out'));
ok('another recorded lot is counted apart, not confirmed or unknown', trace.otherLotLines === 1 && trace.otherLotQty === 70);
ok('an unreadable quantity is named apart, not guessed', trace.unreadableLines === 1);
ok('clients and destinations count confirmed rows only', trace.clients === 3 && trace.destinations === 3);
ok('an unreadable lot query traces nothing', !recallTrace(orders, shipments, 'SKU-1', 'bad|lot').queryValid && recallTrace(orders, shipments, 'SKU-1', '').confirmed.length === 0);
ok('recorded lots list only lots actually on record', recordedLots(orders, shipments).map((r) => `${r.sku}/${r.lotId}/${r.qty}`).join() === 'SKU-1/LOT-7/65,SKU-1/LOT-8/70,SKU-2/LOT-7/80');
ok('a recorded lot is trimmed, a missing or unreadable one stays unknown', recordedLotId(' LOT-7 ') === 'LOT-7' && recordedLotId('') === undefined && recordedLotId('bad|lot') === undefined);
ok('order lines carry their recorded lot onto a shipment, and no lot stays absent', linesOf(shipment('x', []), new Map([['x', [orders[0], orders[4]]]])).map((l) => l.lotId ?? 'none').join() === 'LOT-7,none');

const csv = recallTraceCsv(trace, true);
ok('the internal export carries confirmed and cannot-rule-out lines, labelled internal and simulated', csv.startsWith('# Internal recall trace (simulated)') && csv.includes('confirmed,SKU-1,LOT-7,PO-waiting') && csv.includes('cannot rule out,SKU-1,not recorded,PO-unknown') && csv.includes('Not for clients'));

done();
