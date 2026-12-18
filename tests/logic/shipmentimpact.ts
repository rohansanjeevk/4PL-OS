import { shipmentImpact, type Position } from '../../src/kernel/inventory';
import { ok, done } from './_ok';

const day = 86400000;
const p: Position = { description: 'Item', received: 0, dispatched: 0, inboundQty: 30, onOrder: 0, awaitingReceipt: 0, site: 'A', sku: 'X', key: 'A/X', daily: 10, weeks: 5, onHand: 25, reserved: 5, outInD: 5,
  state: 'ok', noCount: false, inbound: [
    { sid: 'one', qty: 20, at: day, ref: 'S', basis: 'eta', po: 'PO1' },
    { sid: 'two', qty: 10, at: 2 * day, ref: 'T', basis: 'eta' },
  ] };
const source = { ...p, site: 'B', key: 'B/X', onHand: 350, outInD: 34.5, inbound: [] };
const rows = shipmentImpact([p, source], 'one', 72, 0);
const result = rows[0].impact;
ok('other inbound still prevents shortage until day three', result?.after === 3);
ok('incremental shortage', result?.beforeGap === 0 && result.gap === 10);
ok('only unreserved excess is available', result?.sources[0]?.units === 45);
ok('order reference retained', rows[0].lines[0].po === 'PO1');
ok('projection unchanged', p.inbound[0].at === day);
ok('a zero delay preserves the baseline', shipmentImpact([p], 'one', 0, 0)[0].impact?.after === 5);
ok('missing counts remain unknown', shipmentImpact([{ ...p, noCount: true }], 'one', 24, 0)[0].impact === null);
ok('exclude sources without history', shipmentImpact([p, { ...source, weeks: 1 }], 'one', 72, 0)[0].impact?.sources.length === 0);
ok('unknown shipment and invalid delay', !shipmentImpact([p], 'missing', 1, 0).length && !shipmentImpact([p], 'one', -1, 0).length);
const prior = shipmentImpact([{ ...p, onHand: 5, outInD: 0 }], 'one', 72, 0)[0].impact;
ok('existing shortage shown separately', prior?.beforeGap === 10 && prior.gap === 30);
done();
