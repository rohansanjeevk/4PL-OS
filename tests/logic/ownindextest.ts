// Own market index (#405): prices from tender bids, accepted load tenders and approved invoices, grouped by lane,
// unit and ISO week; a thin cell is marked and never used; the three series stay apart; no sandbox price enters
// the live index; the index is offered to the market benchmark under its own name.
import { ok, done } from './_ok';
import { collectPrices, ownIndex, ownIndexFromLog, isoWeek, unitOf, latestUsable, asIndexEntries, compareWithCards, OWN_INDEX_SOURCE, isThin } from '../../src/kernel/ownindex';
import { conv } from '../../src/kernel/audit';

const D = 864e5;
const mon = Date.UTC(2026, 11, 14); // Monday 14 Dec 2026, ISO week 51
ok('ISO week: a Monday starts its week', isoWeek(mon).key === '2026-W51' && isoWeek(mon).start === mon);
ok('ISO week: Sunday belongs to the week before Monday', isoWeek(mon + 6 * D + 3600e3).key === '2026-W51' && isoWeek(mon + 7 * D).key === '2026-W52');
ok('ISO week: 1 Jan 2027 (a Friday) is in 2026-W53', isoWeek(Date.UTC(2027, 0, 1)).key === '2026-W53');

ok('units: containers by size, air by kg, road by truck type', unitOf('ocean', '20GP') === '20ft container' && unitOf('ocean', '40HC') === '40ft container' && unitOf('ocean', '40GP') === '40ft container' && unitOf('air', 'Loose') === 'kg' && unitOf('road', '32 ft MXL (15 t)') === 'trip: 32 ft MXL (15 t)' && unitOf('road', '*') === 'trip: any truck type');
ok('units: LCL, warehouse and a per-kg road bid have no unit', unitOf('ocean', 'LCL') === null && unitOf('warehouse', '*') === null && unitOf('road', '*', 'kg') === null && unitOf('ocean', '40HC', 'kg') === null);

// ---- fixtures ----
const lane = { key: 'road|INDEL|INBOM', mode: 'road', from: 'INDEL', to: 'INBOM', volume: 10, units: 1, basis: 'trip', equipment: '32 ft MXL (15 t)' };
const oLane = { key: 'ocean|INNSA|NLRTM', mode: 'ocean', from: 'INNSA', to: 'NLRTM', volume: 4, units: 1, basis: 'container', equipment: '40HC' };
const bid = (party: string, lk: string, rate: number, at: number, ccy = 'INR') => ({ id: `b:${party}:${lk}:${at}`, rfqId: 'R1', partyId: party, laneKey: lk, ccy, rate, capacity: 5, validTo: at + 30 * D, via: 'manual', by: 'u', at, revisions: 0 });
const rfq = { id: 'R1', title: 't', lanes: [lane, oLane], dueAt: 0, lateCostPerDayInr: 0, maxShare: 0.7, openedBy: 'u', openedAt: 0, status: 'open', bids: [bid('VRL', lane.key, 60000, mon + D), bid('TCI', lane.key, 64000, mon + 2 * D), bid('GATI', lane.key, 70000, mon + 3 * D), bid('MSK', oLane.key, 2000, mon + D, 'USD'), bid('MSK', oLane.key, 2100, mon + 2 * D, 'USD'), bid('MSK', oLane.key, 2200, mon + 3 * D, 'USD')] } as any;
const tender = (party: string, rate: number, status: string, at: number) => ({ id: `t:${party}:${at}`, loadId: 'L1', legSeq: 1, partyId: party, rank: 1, rate, ccy: 'INR', rateInr: rate, expiresAt: at + 1e9, sentAt: at, sentBy: 'u', status, respondedAt: at + 1000 });
const load = { id: 'L1', ref: 'L1', clientId: 'C', orderIds: [], laneId: 'x', equipment: { mode: 'road', type: '32 ft MXL (15 t)', count: 2, utilVol: 0, utilWt: 0, label: '' }, startAt: 0, simulated: true, autopilot: false, createdAt: 0, createdBy: 'u', status: 'Booked', weightKg: 20000, volumeCbm: 100, plannedDelivery: 0, requiredAt: 0, costInr: 0, shipmentId: 'S2', legs: [{ seq: 1, mode: 'road', from: 'INDEL', to: 'INBOM', tenders: [tender('VRL', 130000, 'accepted', mon + D), tender('TCI', 1, 'rejected', mon + D), tender('GATI', 999999, 'withdrawn', mon + D)] }] } as any;
const ship = (id: string, from: string, to: string, mode: string, weightKg: number, equipment?: string) => [id, { id, plan: { ref: id, origin: from, destination: to, weightKg, legs: [{ seq: 1, from, to, mode, details: equipment ? { equipment } : {} }] } }] as const;
const ships = new Map<string, any>([ship('S1', 'INNSA', 'NLRTM', 'ocean', 10000, '40HC'), ship('S2', 'INDEL', 'INBOM', 'road', 20000), ship('S3', 'INBOM', 'DEFRA', 'air', 500)]);
const line = (n: number, code: string, amount: number, sid?: string) => ({ n, code, description: code, ref: sid ?? '', amount, status: 'ok', shipmentId: sid, legSeq: sid ? 1 : undefined, expected: amount, variance: 0, why: '' });
const inv = (id: string, party: string, ccy: string, status: string, date: number, matches: any[], approvedAmount?: number) => ({ id, partyId: party, number: id, date, ccy, lines: matches, total: matches.reduce((a, m) => a + m.amount, 0), matches, status, approvedAmount, holds: [], overbilled: 0, overbilledInr: 0, receivedAt: date, receivedBy: 'u', source: 'x', usesCardsBy: [] }) as any;
const invoices = [
  inv('I1', 'VRL', 'INR', 'Approved', mon + 2 * D, [line(1, 'BASE', 140000, 'S2'), line(2, 'FUEL', 9000, 'S2'), line(3, 'LOADING', 2000, 'S2')]),
  inv('I2', 'MSK', 'USD', 'Exported', mon + 2 * D, [line(1, 'BASE', 2400, 'S1'), line(2, 'THC', 300, 'S1')], 2430), // approved for 90% of what was billed
  inv('I3', 'LH', 'USD', 'Approved', mon + 2 * D, [line(1, 'BASE', 1500, 'S3')]),
  inv('I4', 'TCI', 'INR', 'Review', mon + 2 * D, [line(1, 'BASE', 1, 'S2')]),
  inv('I5', 'TCI', 'INR', 'Disputed', mon + 2 * D, [line(1, 'BASE', 1, 'S2')]),
  inv('I6', 'TCI', 'INR', 'Approved', mon + 2 * D, [line(1, 'BASE', 5000)]), // matched to no shipment
];
const P = collectPrices({ rfqs: [rfq], loads: [load], invoices, shipments: ships });
const of = (s: string) => P.filter((p) => p.series === s);

ok('bids: every current bid, per unit of the lane basis, in INR', of('bid').length === 6 && of('bid').some((p) => p.unit === '40ft container' && Math.abs(p.inr - conv(2000, 'USD', 'INR')) < 1e-6));
ok('load tenders: only accepted ones, divided by the trucks on the load', of('quote').length === 1 && of('quote')[0].inr === 65000 && of('quote')[0].unit === 'trip: 32 ft MXL (15 t)');
const pi = of('invoice');
ok('invoices: only approved or exported, only base freight, only lines matched to a leg', pi.length === 3 && !pi.some((p) => p.carrier === 'TCI'), JSON.stringify(pi.map((p) => p.ref)));
ok('invoices: a road leg is divided by the load\'s trucks', Math.abs(pi.find((p) => p.mode === 'road')!.inr - 70000) < 1e-6);
ok('invoices: approved for less scales the base line down, like freight spend', Math.abs(pi.find((p) => p.mode === 'ocean')!.inr - conv(2400 * (2430 / 2700), 'USD', 'INR')) < 1e-6);
ok('invoices: air is per kg of the shipment\'s weight', Math.abs(pi.find((p) => p.mode === 'air')!.inr - conv(1500, 'USD', 'INR') / 500) < 1e-6 && pi.find((p) => p.mode === 'air')!.unit === 'kg');

const cells = ownIndex(P);
const cell = (series: string, lk: string, unit?: string) => cells.find((c) => c.series === series && c.lane === lk && (!unit || c.unit === unit));
const rb = cell('bid', lane.key)!;
ok('grouping: one cell per series, lane, unit and week', !!rb && rb.n === 3 && rb.carriers === 3 && rb.week === '2026-W51' && rb.median === 64000);
ok('a small cell shows the lowest to highest as its range', rb.rangeKind === 'spread' && rb.lo === 60000 && rb.hi === 70000);
ok('thin rule: 3 prices from 3 carriers is usable', !rb.thin);
const ob = cell('bid', oLane.key)!;
ok('thin rule: 3 prices from one carrier is too few prices', ob.n === 3 && ob.carriers === 1 && ob.thin);
ok('thin rule: under 3 prices is too few prices', isThin(2, 2) && !isThin(3, 2) && isThin(10, 1));
ok('series stay apart: bid, tender and invoice on the same lane and week are separate cells', !!cell('quote', lane.key) && !!cell('invoice', lane.key) && cell('invoice', lane.key)!.n === 1 && rb.n === 3);
const many = Array.from({ length: 9 }, (_, i) => ({ series: 'invoice' as const, mode: 'road' as const, from: 'A', to: 'B', unit: 'trip: x', carrier: `C${i % 3}`, at: mon + i * 3600e3, inr: 1000 + i * 100, ref: `r${i}` }));
const big = ownIndex(many)[0];
ok('from 6 prices the range is the median\'s', big.rangeKind === 'median' && big.median === 1400 && big.lo <= 1400 && big.hi >= 1400 && big.lo >= 1000 && big.hi <= 1800);
ok('the period leaves out prices outside it', ownIndex(P, { from: mon + 2.5 * D, to: mon + 7 * D }).every((c) => c.n <= 1 || c.series === 'bid') && ownIndex(P, { from: mon + 8 * D, to: mon + 9 * D }).length === 0);
ok('weeks are kept apart', ownIndex([...many, { ...many[0], at: mon + 7 * D, ref: 'next' }]).length === 2);

// comparisons
const usable = latestUsable(cells);
ok('only usable cells are offered for comparison', usable.every((c) => !c.thin) && !usable.some((c) => c.lane === oLane.key));
const twoWeeks = ownIndex([...many, ...many.map((p) => ({ ...p, at: p.at + 7 * D, inr: p.inr * 2, ref: p.ref + 'b' }))]);
ok('the newest usable week is the one offered', latestUsable(twoWeeks).length === 1 && latestUsable(twoWeeks)[0].week === '2026-W52');
const oc = ownIndex(Array.from({ length: 4 }, (_, i) => ({ series: 'invoice' as const, mode: 'ocean' as const, from: 'INNSA', to: 'NLRTM', unit: '40ft container', carrier: i % 2 ? 'MSK' : 'HLC', at: mon, inr: 160000 + i * 1000, ref: `o${i}` })));
const entries = asIndexEntries([...oc, ...cells], mon);
ok('offered to the benchmark as "Own index (team prices)", containers and kg only, thin cells never', entries.length >= 1 && entries.every((e) => e.source === OWN_INDEX_SOURCE && e.ccy === 'INR' && ['40ft container', '20ft container', 'kg'].includes(e.unit)) && !entries.some((e) => e.ref.includes(oLane.key) && e.ref.includes('bid')));
const card = (party: string, base: Record<string, number>) => ({ id: party, partyId: party, from: 'INNSA', to: 'NLRTM', mode: 'ocean', basis: 'container', ccy: 'INR', base, validFrom: mon - 100 * D, validTo: mon + 100 * D }) as any;
const cmp = compareWithCards(oc, [card('MSK', { '40HC': oc[0].median * 1.2 })], mon);
ok('a contracted rate is set against the own index through benchmark()', cmp.length === 1 && Math.abs(cmp[0].contracts[0].diffPct - 0.2) < 1e-9 && cmp[0].entry.source === OWN_INDEX_SOURCE);

// workspaces: nothing from the sandbox enters the live index
let t = 1;
const E = (x: any, live: boolean) => ({ id: 'e' + t, aggregateId: 'R', shipmentId: '_rfq', occurredAt: mon + t * 1000, recordedAt: mon + t++ * 1000, source: 'manual', actor: 'u', ...(live ? { ws: 'live' } : {}), ...x }) as any;
const rfqOf = (id: string) => ({ id, title: id, lanes: [lane], dueAt: mon + 9 * D, lateCostPerDayInr: 0, maxShare: 0.7 });
const evs = [
  E({ type: 'RFQ_OPENED', rfq: rfqOf('RL') }, true),
  ...['VRL', 'TCI', 'GATI'].map((p, i) => E({ type: 'RFQ_BID', bid: { ...bid(p, lane.key, 50000 + i, 0), rfqId: 'RL' } }, true)),
  E({ type: 'RFQ_OPENED', rfq: rfqOf('RS') }, false),
  ...['VRL', 'TCI', 'GATI', 'SAFE'].map((p, i) => E({ type: 'RFQ_BID', bid: { ...bid(p, lane.key, 90000 + i, 0), rfqId: 'RS' } }, false)),
  // a sandbox bid aimed at the live tender
  E({ type: 'RFQ_BID', bid: { ...bid('SAFE', lane.key, 1, 0), rfqId: 'RL' } }, false),
];
const live = ownIndexFromLog(evs, 'live', new Map(), mon + 5 * D);
const sand = ownIndexFromLog(evs, 'sandbox', new Map(), mon + 5 * D);
ok('the live index holds live prices only', live.length === 1 && live[0].n === 3 && live[0].median === 50001, JSON.stringify(live.map((c) => [c.n, c.median])));
ok('the sandbox index holds sandbox prices only', sand.length === 1 && sand[0].n === 4 && sand[0].median > 90000);
done();
