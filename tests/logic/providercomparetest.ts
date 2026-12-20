// Compare providers side by side (#500): three providers ranked lane by lane with ranges, a provider with too few
// shipments marked and left out of the ranking, reported figures beside measured ones and never mixed, no margin.
import { ok, done } from './_ok';
import { COMPARE_MEASURES, THIN_N, compareProviders } from '../../src/kernel/providercompare';
import { MEASURE, type Row } from '../../src/kernel/metrics';
import type { ReportedScore } from '../../src/kernel/sheets';

let seed = 11;
const r = () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
let id = 0;
const rows: Row[] = [];
const add = (from: string, to: string, carrier: string, p: number, n: number, mode = 'road', cost = 1000) => {
  for (let i = 0; i < n; i++) {
    const on = r() < p;
    rows.push({ id: `x${id++}`, s: { plan: { clientId: 'KES', origin: from, destination: to } }, onTime: on, delayH: on ? -1 : 20, costInr: cost, revenueInr: 2000, kg: 100, co2Kg: 1, tkm: 10, exceptions: on ? 0 : 1, mode, carrier, deliveredAt: 0 } as unknown as Row);
  }
};
// lane 1: three providers with enough shipments, and a fourth with too few
add('BHW', 'GGN', 'A', 0.97, 60, 'road', 900);
add('BHW', 'GGN', 'B', 0.6, 60, 'road', 1000);
add('BHW', 'GGN', 'C', 0.8, 60, 'road', 1100);
add('BHW', 'GGN', 'T', 1, THIN_N - 1, 'road', 500);
// lane 2: two providers, too few to rank; lane 3: one provider, not compared
add('GGN', 'BLR', 'A', 0.5, 30);
add('GGN', 'BLR', 'B', 0.9, 30);
add('BLR', 'PNQ', 'C', 0.9, 30);
// the same lane by air is a separate comparison
add('BHW', 'GGN', 'D', 0.9, 20, 'air');
add('BHW', 'GGN', 'E', 0.8, 20, 'air');

const reported = new Map<string, ReportedScore[]>([['A', [{ id: 'rs:A:1', partyId: 'A', from: 0, to: 1, onTimePct: 99, invoicePct: 98, shipments: 400, source: 'A scorecard.xlsx' }]]]);
const lanes = compareProviders(rows, reported);
const l1 = lanes.find((l) => l.from === 'BHW' && l.to === 'GGN' && l.mode === 'road')!;
const l2 = lanes.find((l) => l.from === 'GGN' && l.to === 'BLR')!;

ok('lanes with two or more providers are compared; a lane with one is not', !!l1 && !!l2 && !lanes.some((l) => l.from === 'BLR'));
ok('the same lane by another mode is its own comparison', lanes.some((l) => l.from === 'BHW' && l.mode === 'air') && l1.rows.every((x) => x.carrier !== 'D'));
ok('three providers are ranked on the lane, best on time first', l1.ranked === 3 && l1.rows[0].carrier === 'A' && l1.rows[0].cells.onTime.pct === 100 && l1.rows[2].carrier === 'B');
const a = l1.rows.find((x) => x.carrier === 'A')!;
ok('each figure carries its range and the shipments behind it', (['onTime', 'delay'] as const).every((m) => a.cells[m].lo != null && a.cells[m].hi != null) && a.cells.onTime.n === 60);
ok('each rank carries its range', COMPARE_MEASURES.every((m) => a.cells[m].pct == null || (a.cells[m].pctLo! <= a.cells[m].pct! + 1e-9 && a.cells[m].pctHi! >= a.cells[m].pct! - 1e-9)));
ok('figures are the measures from metrics, not a second definition', a.cells.onTime.value === MEASURE.onTime.calc(rows.filter((x) => x.carrier === 'A' && x.s.plan.origin === 'BHW' && x.mode === 'road')).value);
const t = l1.rows.find((x) => x.carrier === 'T')!;
ok('a provider with too few shipments is marked, shown last and not ranked', t.thin && l1.rows[l1.rows.length - 1].carrier === 'T' && COMPARE_MEASURES.every((m) => t.cells[m].pct == null) && t.cells.onTime.value != null);
ok('and its perfect record does not push the others down', a.cells.onTime.pct === 100);
ok('a lane with fewer than 3 rankable providers ranks none', l2.ranked === 0 && l2.rows.every((x) => x.cells.onTime.pct == null));
ok('reported figures sit beside the measured ones and are not mixed in', a.reported?.onTimePct === 99 && a.cells.onTime.value !== 99 && a.cells.onTime.value! < 100 && !l1.rows.find((x) => x.carrier === 'B')!.reported);
ok('margin and revenue are never a measure here', !(COMPARE_MEASURES as readonly string[]).some((m) => /margin|revenue/i.test(m)));
ok('cost per kg is the team\'s own internal figure, so the screen labels it', MEASURE.costPerKg.internal === true);

done();
