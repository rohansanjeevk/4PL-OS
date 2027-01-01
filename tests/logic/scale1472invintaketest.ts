// #1472: inventory and the intake index at 10,000 simulated shipments (seed 1472, 180 days,
// 105,332 events). The next-slowest ranking after #1721 put inventory first of the untouched
// pipelines (~119 ms), then carrier errors (~105), analytics compute (~92) and intake
// buildIndex (~89); this slice takes inventory and the index. Profiled apart offline:
// inventory's largest cost was receivedOf building a map (and two line keys per received
// line) for each of ~10,000 delivered shipments to answer for its two order lines, then
// the position key string built per line, then grouping every move after collecting it;
// buildIndex paid a regex normalise and nine reference-key lookups per shipment. Inventory
// now matches a delivered shipment's lines against its latest receipt directly (the map
// path stays for many lines, and for a '|' in a PO or SKU, where line keys can collide),
// caches each site/SKU position key, groups moves as they are found and reads the weekly
// dispatch buckets in the same scan as the totals; buildIndex reads the nine reference
// fields directly in their old order and normalises without the regex when a reference is
// already upper-case with nothing to strip. Hashes were captured from the old code on this
// seeded log (2,000 shipments) and checked identical at 10,000 offline; the planted cases
// below pin the receipt matching and the index overwrites the fast paths must keep.
import { ok, done } from './_ok';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { papersFor } from '../../src/kernel/practicepapers';
import { project } from '../../src/kernel/projector';
import { projectInventory, sampleStock, suggest, runOut, shortBy } from '../../src/kernel/inventory';
import { buildIndex, REF_KEYS } from '../../src/kernel/intake';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5;
const now = Date.UTC(2026, 11, 28, 12);
const events: KernelEvent[] = [];
for (let i = 0; i < 2000; i++) {
  const { id, plan, createdAt } = makePlan(i, 1472, now, 180);
  const created = creationEvent(id, plan, createdAt);
  const fake = project([created], now).get(id)!;
  const due = dueEvents(fake, new Set(), now);
  events.push(created, ...due, ...papersFor(id, plan, due, createdAt, now));
}
const ships = project(events, now);
const list = [...ships.values()];
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
};
const invHash = (ev: KernelEvent[]) => hash(JSON.stringify(projectInventory(ev, list, now)));
ok('seeded inventory unchanged', invHash(events) === '34ac1c26', invHash(events));
const stockEv = [...events, ...(sampleStock(list, now) as unknown as KernelEvent[])];
ok('seeded inventory with sample stock unchanged', invHash(stockEv) === 'a8c88151', invHash(stockEv));
ok('seeded suggestions unchanged', hash(JSON.stringify(suggest(projectInventory(stockEv, list, now), now))) === 'ae3cb5c2', hash(JSON.stringify(suggest(projectInventory(stockEv, list, now), now))));
const idx = buildIndex(list);
ok('seeded buildIndex unchanged', idx.size === 10330 && hash([...idx.entries()].sort().map(([k, v]) => k + '=' + v).join('\n')) === 'c7578365', `${idx.size} ${hash([...idx.entries()].sort().map(([k, v]) => k + '=' + v).join('\n'))}`);
ok('seeded buildIndex order unchanged', hash([...idx.keys()].join('\n')) === '663e051a', hash([...idx.keys()].join('\n')));

// planted receipts: the latest record replaces earlier ones (a same-time later record wins),
// duplicate lines sum, a zero sum is neither stock nor awaiting, and no record is awaiting
const ship = (id: string, lines: any[], opts: any = {}): any => ({ id, plan: { ref: id, destination: 'DC1', lines, refs: {}, legs: [] }, createdAt: now - 20 * D, plannedEta: now - D, predictedEta: now - D, legs: [], events: [], ...opts });
const line = (sku: string, qty: number, po?: string) => ({ sku, description: 'Thing ' + sku, qty, needBy: now, po });
const recv = (lines: any[], at: number) => ({ type: 'LINES_RECEIVED', lines, recordedAt: at });
const posOf = (inv: any, sku: string) => inv.positions.find((p: any) => p.site === 'DC1' && p.sku === sku);
let inv = projectInventory([], [
  ship('a', [line('A', 100, 'P1'), line('B', 50)], { actualDelivery: now - D, events: [recv([{ sku: 'A', po: 'P1', qty: 999 }], now - 2 * D), recv([{ sku: 'A', po: 'P1', qty: 40 }, { sku: 'A', po: 'P1', qty: 35 }, { sku: 'B', qty: 0 }], now - D), recv([{ sku: 'A', po: 'P1', qty: 70 }, { sku: 'B', qty: 5 }, { sku: 'B', qty: -5 }], now - D)] }),
  ship('b', [line('A', 30, 'P1')], { actualDelivery: now - D }),
  ship('c', [line('C', 10, 'a|b')], { actualDelivery: now - D, events: [recv([{ sku: 'b|C', po: 'a', qty: 7 }], now - D)] }),
], now);
ok('the latest receipt record wins and its duplicate lines sum', posOf(inv, 'A').received === 70 && posOf(inv, 'A').onHand === 70);
ok('a receipt summing to zero is neither stock nor awaiting', posOf(inv, 'B').received === 0 && posOf(inv, 'B').awaitingReceipt === 0);
ok('a delivery with no receipt record is awaiting', posOf(inv, 'A').awaitingReceipt === 30);
ok('a PO or SKU holding the line-key separator still matches as line keys did', posOf(inv, 'C').received === 7);
// many lines take the map path and still match line by line
const many = Array.from({ length: 20 }, (_, i) => line('S' + i, 10, 'P' + i));
inv = projectInventory([], [ship('m', many, { actualDelivery: now - D, events: [recv(many.map((l, i) => ({ sku: l.sku, po: l.po, qty: i + 1 })), now - D)] })], now);
ok('many order lines match their receipts', inv.positions.reduce((a: number, p: any) => a + p.received, 0) === 210 && inv.positions.every((p: any) => p.awaitingReceipt === 0));

// planted index: every reference type, normalising, and leg references overwriting plan ones
const idxShip: any = ship('s1', []);
idxShip.plan = { ref: 'ship-1', destination: 'DC1', lines: [], refs: { Container: 'msku 123-4', MBL: 'mbl1', HBL: 'hbl1', MAWB: '098-1', HAWB: 'hawb1', LR: 'lr1', 'E-way bill': 'eway1', PO: 'po-1', 'Shipment no': 'client 9', Other: 'nope' }, legs: [{ details: { ewayBill: 'eway2' } }] };
idxShip.legs = [{ details: { container: 'TCLU999', lr: 'lr2', ewayBill: 'eway3' } }, { details: {} }];
const emptyRef: any = ship('s2', []); emptyRef.plan.ref = '';
const idx2 = buildIndex([idxShip, emptyRef]);
ok('buildIndex normalises and indexes every reference type', idx2.get('container:TCLU999') === 's1' && idx2.get('mbl:MBL1') === 's1' && idx2.get('hbl:HBL1') === 's1' && idx2.get('mawb:0981') === 's1' && idx2.get('hawb:HAWB1') === 's1' && idx2.get('lr:LR2') === 's1' && idx2.get('po:PO1') === 's1' && ![...idx2.keys()].some((k) => k.includes('NOPE')));
ok('plan and leg e-way bills are all indexed, beside the client shipment number and plan ref', idx2.get('eway:EWAY1') === 's1' && idx2.get('eway:EWAY2') === 's1' && idx2.get('eway:EWAY3') === 's1' && idx2.get('shipment:CLIENT9') === 's1' && idx2.get('shipment:SHIP1') === 's1');
const later: any = ship('s3', []); later.plan.refs = { Container: 'tclu-999' };
ok('a later shipment overwrites an earlier one under the same reference', buildIndex([idxShip, later]).get('container:TCLU999') === 's3');
ok('an empty plan ref is still indexed, to the last such shipment', idx2.get('shipment:') === 's2');

// arrivals out of order read as sorted, in runOut and shortBy
const arrivals = [{ at: now + 9 * D, qty: 500 }, { at: now + 2 * D, qty: 30 }, { at: now + 5 * D, qty: 40 }];
const sorted = [...arrivals].sort((x, y) => x.at - y.at);
ok('runOut and shortBy sort arrivals that arrive unsorted', runOut(50, 10, arrivals, now) === runOut(50, 10, sorted, now) && shortBy(50, 10, arrivals, now, 14) === shortBy(50, 10, sorted, now, 14));
// every REF_KEYS field is read by buildIndex, so a new reference key cannot be missed there
for (const [t, keys] of Object.entries(REF_KEYS))
  for (const k of keys) {
    const one: any = ship('one', []);
    one.plan.refs = { [k]: 'zz 1' };
    ok(`buildIndex reads the ${k} reference`, buildIndex([one]).get(`${t}:ZZ1`) === 'one');
  }
done();
