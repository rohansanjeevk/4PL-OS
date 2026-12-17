// Rankings among peers (#207): percentiles with ranges among like-for-like peers; a carrier that leads on one
// lane and trails on another shows both; few-shipment cases get wide ranges, not hidden.
import { ok, done } from './_ok';
import { rank, carrierAcrossLanes, RANKABLE, MIN_PEERS } from '../../src/kernel/peers';

let seed = 3;
const r = () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
let id = 0;
const rows: any[] = [];
const add = (from: string, to: string, carrier: string, p: number, n: number, mode = 'road', client = 'KES') => {
  for (let i = 0; i < n; i++) {
    const on = r() < p;
    rows.push({ id: `x${id++}`, s: { plan: { clientId: client, origin: from, destination: to } }, onTime: on, delayH: on ? -1 : 20, costInr: 1000, kg: 100, co2Kg: 1, tkm: 10, exceptions: on ? 0 : 1, mode, carrier, deliveredAt: 0 });
  }
};
// four road lanes inside India; carrier A leads on the first and trails on the second
add('BHW', 'GGN', 'A', 0.97, 80); add('BHW', 'GGN', 'B', 0.6, 80); add('BHW', 'GGN', 'C', 0.8, 80);
add('GGN', 'BLR', 'A', 0.55, 80); add('GGN', 'BLR', 'B', 0.95, 80); add('GGN', 'BLR', 'C', 0.9, 80, 'road', 'AUR');
add('BLR', 'PNQ', 'C', 0.85, 60); add('PNQ', 'CHN', 'D', 0.7, 60, 'road', 'AUR');
add('PNQ', 'CHN', 'E', 0.75, 4, 'road', 'VEL'); // a carrier with 4 shipments
// two air lanes out of India: too few to share a trade, so ranked among air lanes
add('BHW', 'NWK', 'F', 0.9, 40, 'air'); add('GGN', 'DUS', 'F', 0.8, 40, 'air'); add('BLR', 'DUS', 'G', 0.7, 40, 'air');

ok('rankable measures have a better direction and are not totals', RANKABLE.includes('onTime') && RANKABLE.includes('delay') && !RANKABLE.includes('shipments') && !RANKABLE.includes('cost'));
const lanes = rank(rows, 'lane', 'onTime');
ok('lanes of the same mode and trade are peers', lanes.filter((x) => x.groupLabel === 'road lanes, IN → IN').length === 4);
ok('when fewer than 3 lanes share a trade, peers are the lanes of the same mode', lanes.filter((x) => x.groupLabel === 'air lanes').length === 3);
const across = carrierAcrossLanes(rows, 'A', 'onTime');
const lead = across.find((x) => x.groupLabel === 'BHW>GGN')!, trail = across.find((x) => x.groupLabel === 'GGN>BLR')!;
ok('a carrier that leads on one lane and trails on another shows both', lead.pct === 100 && trail.pct === 0, JSON.stringify(across.map((x) => [x.groupLabel, x.pct])));
ok('each ranking carries a range around its percentile', across.every((x) => x.lo <= x.pct + 1e-9 && x.hi >= x.pct - 1e-9));
ok('a clear leader has a narrow range at the top', lead.lo >= 50, `${lead.lo}-${lead.hi}`);
const carriers = rank(rows, 'carrier', 'onTime');
const e = carriers.find((x) => x.key === 'E')!;
ok('a carrier with 4 shipments is shown, not hidden', !!e && e.n === 4);
ok('and its range is wider than a carrier with many', e.hi - e.lo > carriers.find((x) => x.key === 'C')!.hi - carriers.find((x) => x.key === 'C')!.lo, JSON.stringify(carriers.map((x) => [x.key, x.n, x.lo, x.hi])));
ok('carriers are ranked among carriers of the same mode', carriers.filter((x) => x.group === 'road').map((x) => x.key).sort().join() === 'A,B,C,D,E' && carriers.every((x) => x.peers === 4));
ok('a group needs at least 3 peers with a value', MIN_PEERS === 3 && !carriers.some((x) => x.group === 'air'));
const delay = rank(rows, 'lane', 'delay');
ok('lower is better for delay: the best is at 100', delay.filter((x) => x.pct === 100).every((x) => x.value === Math.min(...delay.filter((y) => y.group === x.group).map((y) => y.value))));
const clients = rank(rows, 'client', 'onTime');
ok('clients are ranked among all clients', clients.length === 3 && clients.every((x) => x.peers === 2));
ok('the same data gives the same ranges', JSON.stringify(rank(rows, 'carrier', 'onTime')) === JSON.stringify(carriers));
ok('a measure with no better direction ranks nothing', rank(rows, 'lane', 'shipments').length === 0);
// all on time from two shipments is not a certain 100%
const tiny: any[] = [];
const push = (carrier: string, on: boolean[]) => on.forEach((o) => tiny.push({ id: `t${id++}`, s: { plan: { clientId: 'KES', origin: 'BHW', destination: 'GGN' } }, onTime: o, delayH: 0, costInr: 1, kg: 1, co2Kg: 0, tkm: 1, exceptions: 0, mode: 'road', carrier, deliveredAt: 0 }));
push('P', [true, true]); push('Q', [true, false, true]); push('R', [false, false]); push('S', Array(60).fill(true).map((_, i) => i % 10 !== 0));
const t2 = rank(tiny, 'carrier', 'onTime');
const p2 = t2.find((x) => x.key === 'P')!;
ok('two of two on time gets a wide range, not a point', p2.hi - p2.lo >= 30, `${p2.lo}-${p2.hi}`);
done();
