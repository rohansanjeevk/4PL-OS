// Pooled rate benchmarks in market rates (#507): pooled figures become market figures on our lanes in their regions,
// as their own source, only above the thresholds; and a published figure does not let anyone work out one team's
// price (the store's aggregation, mirrored here only to test that property, gives the same figure whichever team
// holds which price, and moving a team's price between the quarter points changes nothing).
import { readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import { POOLED_PROVIDER, POOLED_SOURCE, pooledEntries, unitOf, weekStart } from '../../src/kernel/pooledindex';
import { isoWeek } from '../../src/kernel/ownindex';
import { projectIndex } from '../../src/kernel/spend';
import { DEFAULT_MARKET, marketSeries } from '../../src/kernel/market';
import type { PooledBenchmark } from '../../src/kernel/pool';
import type { KernelEvent } from '../../src/kernel/types';

// ---------- weeks and units ----------
let weeksOk = true;
for (const d of ['2026-01-01', '2026-06-15', '2026-12-20', '2027-01-03', '2025-12-29', '2020-12-31']) {
  const w = isoWeek(Date.parse(`${d}T12:00:00Z`));
  if (weekStart(w.key) !== w.start) weeksOk = false;
}
ok('an ISO week maps back to the Monday it starts on', weeksOk);
ok('a malformed week gives no date', Number.isNaN(weekStart('2026-50')) && Number.isNaN(weekStart('2026-W60')));
ok('a road trip unit keeps its truck', JSON.stringify(unitOf('trip: 32 ft MXL')) === JSON.stringify({ unit: 'trip', truck: '32 ft MXL' }));
ok('containers and kg are as they are; an index is not a price', unitOf('20ft container')?.unit === '20ft container' && unitOf('kg')?.unit === 'kg' && unitOf('index') === null && unitOf('pallet-day') === null);

// ---------- figures onto our lanes ----------
const PL: Record<string, { country: string; lat: number; lon: number }> = {
  BOM: { country: 'IN', lat: 19.07, lon: 72.87 }, // West and central India
  PNQ: { country: 'IN', lat: 18.52, lon: 73.85 }, // West and central India
  DEL: { country: 'IN', lat: 28.61, lon: 77.2 }, // North India
  MAA: { country: 'IN', lat: 13.08, lon: 80.27 }, // South India
};
const fig = (o: Partial<PooledBenchmark> = {}): PooledBenchmark => ({ mode: 'road', from: 'West and central India', to: 'North India', unit: 'trip: 32 ft MXL', week: '2026-W50', teams: 6, prices: 30, priceInr: 54000, lowInr: 52000, highInr: 57000, ...o });
const lanes = [
  { from: 'BOM', to: 'DEL', mode: 'road' },
  { from: 'PNQ', to: 'DEL', mode: 'road' },
  { from: 'BOM', to: 'DEL', mode: 'road' }, // the same lane on a second card
  { from: 'BOM', to: 'DEL', mode: 'air' },
  { from: 'MAA', to: 'DEL', mode: 'road' },
];
const place = (id: string) => PL[id];
const es = pooledEntries([fig(), fig({ teams: 4 }), fig({ prices: 19, week: '2026-W49' }), fig({ unit: 'pallet-day', week: '2026-W48' })], lanes, place);
ok('a figure lands on each lane of ours in its regions and mode, once', es.length === 2 && es.every((e) => e.to === 'DEL' && e.mode === 'road') && new Set(es.map((e) => e.from)).size === 2);
ok('figures below 5 teams or 20 prices, or in a unit we cannot compare, bring in nothing', es.every((e) => e.value === 54000 && e.asOf === weekStart('2026-W50')));
ok('each figure names its source, teams, prices and range', es.every((e) => e.source === POOLED_SOURCE && e.provider === POOLED_PROVIDER && e.via === 'feed' && e.indexLane.includes('6 teams, 30 prices') && e.indexLane.includes('₹52,000 to ₹57,000') && e.truck === '32 ft MXL' && e.ccy === 'INR'));
ok('refs are deterministic, so bringing the figures in twice changes nothing', JSON.stringify(pooledEntries([fig()], lanes, place).map((e) => e.ref)) === JSON.stringify(es.map((e) => e.ref)));

const ev = (type: string, body: Record<string, unknown>, at: number) => ({ id: `e${at}`, type, aggregateId: '_market:x', shipmentId: '_market', occurredAt: at, recordedAt: at, source: 'manual', actor: 'u1', ws: 'live', ...body }) as unknown as KernelEvent;
const typed = { ...es[0], ref: 'mk_typed', source: 'DAT India', provider: undefined, via: 'manual' as const, indexLane: 'BOM-DEL' };
const events = [ev('MARKET_FIGURES_IMPORTED', { entries: es, label: POOLED_SOURCE }, 1), ev('MARKET_INDEX_ENTERED', { entry: typed }, 2)];
const idx = projectIndex(events);
ok('the log keeps pooled figures like any imported figure', idx.filter((x) => x.provider === POOLED_PROVIDER).length === 2);
const series = marketSeries(idx.map((x) => ({ ...x, provider: x.provider ?? 'log' })), weekStart('2026-W51'), DEFAULT_MARKET);
const bomDel = series.filter((s) => s.from === 'BOM' && s.to === 'DEL');
ok('a pooled figure is its own series beside a typed figure on the same lane, never mixed', bomDel.length === 2 && new Set(bomDel.map((s) => s.source)).size === 2);

// ---------- no single team's price can be worked out ----------
// the store's aggregation (percentile_cont, then two significant figures), mirrored here only to test the property
const pc = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  const pos = p * (s.length - 1);
  const lo = Math.floor(pos);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (pos - lo);
};
const sig2 = (v: number) => Number(v.toPrecision(2));
const publish = (prices: number[]) => [0.5, 0.25, 0.75].map((p) => sig2(pc(prices, p))).join('|');
const sql = readFileSync(new URL('../../supabase/migrations/20261220134100_pooled_store.sql', import.meta.url), 'utf8');
ok('the mirror matches the store: middle and quarter points at two significant figures', /pool\.sig2\(percentile_cont\(0\.5\)[\s\S]*pool\.sig2\(percentile_cont\(0\.25\)[\s\S]*pool\.sig2\(percentile_cont\(0\.75\)/.test(sql));

let rng = 7;
const rand = () => ((rng = (rng * 48271) % 2147483647) / 2147483647);
let symmetric = true;
let hidden = true;
for (let trial = 0; trial < 300; trial++) {
  const n = 5 + Math.floor(rand() * 6);
  const prices = Array.from({ length: n }, () => sig2(30000 + rand() * 40000)); // rows leave a team at two significant figures
  const out = publish(prices);
  // whoever holds which price, the figure is the same: nothing ties a figure to a team
  const shuffled = [...prices].sort(() => rand() - 0.5);
  if (publish(shuffled) !== out) symmetric = false;
  // a team whose price is not a middle or quarter point can move anywhere between its neighbours unseen
  const s = [...prices].sort((a, b) => a - b);
  const q = new Set([0.5, 0.25, 0.75].flatMap((p) => [Math.floor(p * (n - 1)), Math.ceil(p * (n - 1))]));
  for (let i = 1; i < n - 1; i++) {
    if (q.has(i) || s[i - 1] === s[i + 1]) continue;
    const moved = [...s];
    moved[i] = sig2((s[i - 1] + s[i + 1]) / 2) === s[i] ? s[i - 1] : sig2((s[i - 1] + s[i + 1]) / 2);
    if (publish(moved) !== out) hidden = false;
  }
}
ok('a pooled figure is the same whichever team holds which price', symmetric);
ok('a team’s price away from the middle and quarter points can change without the figure changing', hidden);

done();
