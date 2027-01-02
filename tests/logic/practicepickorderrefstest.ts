import { ok, done } from './_ok';
import { practicePickContention, PRACTICE_PICK_CONTENTION_DEFINITION } from '../../src/kernel/metrics';
import type { WmsState } from '../../src/kernel/wms';
const pallet = (location: string, customerId = 'C', asnId = 'A') => ({ site: 'WH', location, customerId, sku: 'SKU', asnId, units: 10, at: 10 });
const pick = (pickId: string, orderRef: string, pallets: number, picked: unknown[] = [], customerId = 'C', status = 'open') => ({ pickId, customerId, orderRef, simulated: true, status, lines: [{ sku: 'SKU', pallets, units: pallets * 10 }], picked });
const st = { customers: new Map([['C', { id: 'C', site: 'WH', simulated: true }], ['D', { id: 'D', site: 'WH', simulated: true }]]), asns: new Map([['A', { customerId: 'C', simulated: true }], ['B', { customerId: 'D', simulated: true }]]), pallets: new Map([['stored', pallet('stored')], ['other', pallet('other', 'D', 'B')]]), picks: new Map([
  ['P2', pick('P2', 'ORDER-B', 2)],
  ['P1', pick('P1', 'ORDER-A', 2, [pallet('picked')])],
  ['DONE', pick('DONE', 'ORDER-DONE', 1, [], 'C', 'dispatched')],
  ['OTHER', pick('OTHER', 'ORDER-OTHER', 2, [], 'D')],
]) } as unknown as WmsState;
const before = JSON.stringify({ pallets: [...st.pallets], picks: [...st.picks] });
const row = practicePickContention(st, 'sandbox', '4pl', true)!.find((x) => x.customerId === 'C' && x.sku === 'SKU')!;
ok('only same-customer active lists with remaining demand are named, alphabetically not by priority', row.orders.map((x) => x.orderRef).join('|') === 'ORDER-A|ORDER-B' && row.orders.map((x) => x.pickId).join('|') === 'P1|P2');
ok('the order reference list does not change the stock comparison or data', row.remainingPallets === 3 && row.storedPallets === 1 && JSON.stringify({ pallets: [...st.pallets], picks: [...st.picks] }) === before);
ok('the metrics definition states that named orders have remaining demand and no priority', PRACTICE_PICK_CONTENTION_DEFINITION.includes('remaining demand') && PRACTICE_PICK_CONTENTION_DEFINITION.includes('not a reservation or a pick priority'));
ok('live and shipper contexts cannot expose the practice order references', practicePickContention(st, 'live', '4pl', true) === null && practicePickContention(st, 'sandbox', 'shipper', true) === null);
const duplicateRefs = { ...st, picks: new Map([['P1', pick('P1', 'SAME', 2)], ['P2', pick('P2', 'SAME', 2)]]) } as unknown as WmsState;
const duplicates = practicePickContention(duplicateRefs, 'sandbox', '4pl', true)![0].orders;
ok('identical order references retain distinct pick-list identifiers', duplicates.length === 2 && new Set(duplicates.map((x) => x.pickId)).size === 2 && duplicates.every((x) => x.orderRef === 'SAME'));
done();
