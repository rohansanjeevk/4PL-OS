// Freight spend breakdown and market benchmark (#206): spend adds up to approved invoices, leakage lists
// charges with no contract basis, and the benchmark shows the entered index with its date.
import { ok, done } from './_ok';
import { spendLines, groupSpend, approvedTotalInr, projectIndex, benchmark, UNMATCHED } from '../../src/kernel/spend';
import { conv } from '../../src/kernel/audit';

const D = 864e5;
const now = Date.UTC(2026, 11, 17);
const ship = (id: string, from: string, to: string, mode: string) => [id, { id, plan: { ref: id, origin: from, destination: to, mode, legs: [{ seq: 1, from, to, mode }] } }] as const;
const ships = new Map<string, any>([ship('S1', 'INNSA', 'NLRTM', 'ocean'), ship('S2', 'INDEL', 'INBOM', 'road')]);
const line = (n: number, code: string, amount: number, status: string, sid?: string, expected?: number) => ({ n, code, description: code, ref: sid ?? '', amount, status, shipmentId: sid, legSeq: sid ? 1 : undefined, expected, variance: amount - (expected ?? amount), why: '' });
const inv = (id: string, party: string, ccy: string, status: string, date: number, matches: any[], approvedAmount?: number) => ({ id, partyId: party, number: id, date, ccy, lines: matches, total: matches.reduce((a, m) => a + m.amount, 0), matches, status, approvedAmount, holds: [], overbilled: 0, overbilledInr: 0, receivedAt: date, receivedBy: 'u', source: 'x', usesCardsBy: [] }) as any;
const invoices = [
  inv('I1', 'MSK', 'USD', 'Approved', now - 40 * D, [line(1, 'BASE', 1000, 'ok', 'S1', 1000), line(2, 'FUEL', 95, 'ok', 'S1', 95), line(3, 'OTHER', 60, 'unexpected', 'S1', 0)]),
  inv('I2', 'VRL', 'INR', 'Exported', now - 5 * D, [line(1, 'BASE', 40000, 'accepted', 'S2', 36000), line(2, 'DETENTION', 5000, 'accepted', 'S2', 0), line(3, 'BASE', 10000, 'pass')], 50000),
  inv('I3', 'VRL', 'INR', 'Review', now - 3 * D, [line(1, 'BASE', 99999, 'ok', 'S2', 99999)]),
  inv('I4', 'VRL', 'INR', 'Disputed', now - 3 * D, [line(1, 'BASE', 7777, 'over', 'S2', 5000)]),
];
const L = spendLines(invoices, ships);
const sum = (xs: { inr: number }[]) => xs.reduce((a, x) => a + x.inr, 0);
ok('only approved and exported invoices count', L.every((l) => l.invoiceId === 'I1' || l.invoiceId === 'I2'));
ok('spend adds up to the approved amounts, in INR', Math.abs(sum(L) - approvedTotalInr(invoices)) < 0.01 && Math.abs(sum(L) - (conv(1155, 'USD', 'INR') + 50000)) < 0.01, `${sum(L)} vs ${approvedTotalInr(invoices)}`);
ok('an invoice approved for less is scaled down over its lines', Math.abs(sum(L.filter((l) => l.invoiceId === 'I2')) - 50000) < 0.01);
for (const d of ['carrier', 'lane', 'mode', 'charge', 'month'] as const) ok(`every breakdown (${d}) adds up to the same total`, Math.abs(sum(groupSpend(L, d)) - sum(L)) < 0.01);
ok('lane and mode come from the matched shipment; an unmatched line is not matched', L.find((l) => l.code === 'FUEL')!.lane === 'INNSA→NLRTM' && L.find((l) => l.invoiceId === 'I2' && l.code === 'BASE' && !l.sid)!.lane === UNMATCHED);
const leaks = L.filter((l) => l.leak);
ok('a charge with no contract basis is leakage in full', leaks.some((l) => l.code === 'OTHER' && l.leak === 'no contract basis' && l.leakInr === l.inr) && leaks.some((l) => l.code === 'DETENTION' && l.leak === 'no contract basis'));
const over = L.find((l) => l.invoiceId === 'I2' && l.code === 'BASE' && l.sid)!;
ok('an accepted line above the contract leaks only the part above it', over.leak === 'over contract' && Math.abs(over.leakInr - 4000 * (50000 / 55000)) < 0.01);
ok('a line within its contract is not leakage', !L.find((l) => l.code === 'FUEL')!.leak);
ok('leakage is part of spend, never more than it', groupSpend(L, 'carrier').every((g) => g.leakInr <= g.inr + 1e-9));

// the benchmark
let t = 1;
const E = (x: any) => ({ id: 'e' + t, aggregateId: '_s', shipmentId: '_s', occurredAt: t, recordedAt: t++, source: 'manual', actor: 'ana', ...x }) as any;
const entry = { ref: 'x1', source: 'Weekly container index', indexLane: 'India–N. Europe', from: 'INNSA', to: 'NLRTM', value: 2000, ccy: 'USD', unit: '40ft container', asOf: now - 7 * D };
const idx = projectIndex([E({ type: 'MARKET_INDEX_ENTERED', entry }), E({ type: 'MARKET_INDEX_ENTERED', entry: { ...entry, ref: 'bad', value: 0 } }), E({ type: 'MARKET_INDEX_ENTERED', entry: { ...entry, ref: 'x2', source: ' ' } })]);
ok('an entered index keeps its source, date and who typed it; empty or zero figures are refused', idx.length === 1 && idx[0].by === 'ana' && idx[0].asOf === entry.asOf);
ok('removing an entry takes it off', projectIndex([E({ type: 'MARKET_INDEX_ENTERED', entry }), E({ type: 'MARKET_INDEX_REMOVED', ref: 'x1' })]).length === 0);
const card = (party: string, base: Record<string, number>, ccy = 'USD') => ({ id: party, partyId: party, from: 'INNSA', to: 'NLRTM', mode: 'ocean', basis: 'container', ccy, base, validFrom: now - 100 * D, validTo: now + 100 * D }) as any;
const b = benchmark(idx, [card('MSK', { '40HC': 2200, '20GP': 1500 }), card('HLC', { '40GP': 1800 }), card('ONE', { '20GP': 1200 }), { ...card('X', { '40HC': 1 }), to: 'DEHAM' }]);
ok('each contract on the lane is set against the index, cheapest first', b[0].contracts.length === 2 && b[0].contracts[0].carrier === 'HLC' && Math.abs(b[0].contracts[0].diffPct + 0.1) < 1e-9 && Math.abs(b[0].contracts[1].diffPct - 0.1) < 1e-9);
ok('a card in another currency is converted to the index currency', Math.abs(benchmark(idx, [card('E', { '40HC': conv(2000, 'USD', 'EUR') }, 'EUR')])[0].contracts[0].diffPct) < 1e-9);
done();
