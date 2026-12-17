// What changed this week (#201): a seeded slip is found at the top with its range; pure noise gives no
// findings; the false discovery control; ratios now tested on per-shipment values; internal measures held back.
import { ok, done } from './_ok';
import { scan, bh, headline, WEEK_D, BASE_D } from '../../src/kernel/changes';
import { change, MEASURE } from '../../src/kernel/metrics';

const D = 864e5;
const now = Date.UTC(2026, 11, 17);
let seed = 7;
const r = () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const LANES = [['CNSHA', 'INNSA'], ['DEHAM', 'INMUN'], ['SGSIN', 'INMAA']];
const CARRIERS = ['MAEU', 'MSCU', 'HLCU'];
const CLIENTS = ['KES', 'AUR', 'VEL'];
let id = 0;
/** One delivered shipment; `slip` makes it late more often and later. */
const row = (daysAgo: number, lane: number, carrier: number, client: number, slip = false): any => {
  const late = r() < (slip ? 0.7 : 0.1);
  const delayH = late ? 24 + r() * (slip ? 96 : 24) : -12 + r() * 20;
  const kg = 2000 + r() * 8000;
  return {
    id: `s${id++}`,
    s: { plan: { clientId: CLIENTS[client], origin: LANES[lane][0], destination: LANES[lane][1] } },
    onTime: !late,
    delayH,
    costInr: kg * (8 + r() * 2),
    revenueInr: null,
    kg,
    co2Kg: kg * 0.05,
    tkm: kg * 8,
    exceptions: late ? 1 + Math.floor(r() * 2) : r() < 0.1 ? 1 : 0,
    mode: 'ocean',
    carrier: CARRIERS[carrier],
    deliveredAt: now - daysAgo * D - Math.floor(r() * D),
  };
};
const book = (slip: (lane: number, carrier: number, daysAgo: number) => boolean) => {
  const out: any[] = [];
  for (let d = 0; d < WEEK_D + BASE_D; d++) for (let l = 0; l < 3; l++) for (let c = 0; c < 3; c++) for (let i = 0; i < 2; i++) out.push(row(d, l, c, (l + c + i) % 3, slip(l, c, d)));
  return out;
};

// ---- a seeded slip: Hapag on Shanghai → Nhava Sheva, last 7 days only ----
const slipped = book((l, c, d) => l === 0 && c === 2 && d < WEEK_D);
const f = scan(slipped, now);
const top = f[0];
ok('a carrier slipping on one lane is found on that lane', f.some((x) => x.measure === 'onTime' && x.verdict === 'worse' && x.dim === 'carrierLane' && x.key === 'HLCU@CNSHA>INNSA'), f.slice(0, 5).map((x) => `${x.measure} ${x.dim} ${x.key}`).join('; '));
ok('the slip ranks at the top, as a decline', top.verdict === 'worse' && /HLCU|CNSHA|INNSA/.test(top.key), `${top.measure} ${top.dim} ${top.key}`);
const ot = f.find((x) => x.measure === 'onTime' && x.key === 'HLCU@CNSHA>INNSA')!;
ok('a finding gives this week and before with their ranges and counts', ot.now.value < ot.before.value && ot.now.lo! <= ot.now.value && ot.now.hi! >= ot.now.value && ot.now.n === 7 * 2 && ot.before.n === 28 * 2 && /on Shanghai|on CNSHA|on .+ → /.test(ot.label), ot.label);
ok('and says what it means in shipments', /more late deliveries this week/.test(ot.effect) && ot.sids.length === 8);
ok('carriers and lanes the slip did not touch are not blamed', !f.some((x) => x.verdict === 'worse' && !/HLCU|CNSHA|INNSA/.test(x.key) && x.dim !== null && x.dim !== 'mode' && x.dim !== 'client'), f.filter((x) => x.verdict === 'worse').map((x) => x.key).join(', '));

// ---- noise alone ----
seed = 99;
const quiet = scan(book(() => false), now);
ok('the same book with no slip gives no findings', quiet.length === 0, quiet.map((x) => `${x.measure} ${x.dim} ${x.key} p=${x.p.toFixed(4)}`).join('; '));

// ---- false discovery control ----
ok('Benjamini-Hochberg keeps the small p-values that clear their rank', JSON.stringify(bh([0.001, 0.2, 0.01, 0.04, 0.5])) === JSON.stringify([true, false, true, true, false]));
ok('and keeps nothing when nothing clears', bh([0.06, 0.3, 0.9]).every((x) => !x) && bh([]).length === 0);

// ---- ratios tested on per-shipment values ----
const a = Array.from({ length: 30 }, () => ({ exceptions: 2, costInr: 100, kg: 10, tkm: 80, co2Kg: 4, onTime: true, delayH: 0 })) as any[];
const b = Array.from({ length: 30 }, () => ({ exceptions: 0, costInr: 100, kg: 10, tkm: 80, co2Kg: 4, onTime: true, delayH: 0 })) as any[];
ok('exceptions per shipment is now tested, not left untested', change(MEASURE.exceptions, a, b).verdict === 'worse');
const one = [{ ...b[0], exceptions: 1 }, ...b.slice(0, 8)];
ok('one exception against a run of none is too few to call, not a real change', change(MEASURE.exceptions, one, b).verdict === 'few');
ok('a ratio with no per-shipment value is still untested', change({ ...MEASURE.exceptions, testOn: undefined }, a, b).verdict === 'untested' && change(MEASURE.cost, a, b).verdict === 'untested');
const vb = b.map((x, i) => ({ ...x, costInr: 90 + i }));
const c2 = a.map((x, i) => ({ ...x, costInr: 190 + i }));
ok('cost per kg is tested on each shipment’s cost per kg', change(MEASURE.costPerKg, c2, vb).verdict === 'worse' && change(MEASURE.costPerKg, vb, vb).verdict === 'unclear');

// ---- internal measures ----
const costly = book((l, c, d) => false).map((x: any) => (x.deliveredAt >= now - WEEK_D * D && x.carrier === 'MSCU' ? { ...x, costInr: x.costInr * 1.6 } : x));
ok('cost changes are found only when internal measures are allowed', scan(costly, now, { internal: true }).some((x) => x.measure === 'costPerKg' && x.key === 'MSCU' && x.internal && /internal/.test(x.effect)) && !scan(costly, now).some((x) => x.measure === 'costPerKg'));

// ---- headline grouping ----
const h = headline(f);
ok('findings group into declines, improvements, other changes and those explained by a narrower one', h.worse.length >= 1 && h.worse.every((x) => x.verdict === 'worse' && !x.explainedBy) && h.worse.length + h.better.length + h.other.length + h.explained.length === f.length);
ok('the whole book getting later is folded under the carrier and lane that caused it', f.filter((x) => x.dim === null && x.verdict === 'worse').every((x) => x.explainedBy && /on /.test(x.explainedBy)) && f.some((x) => x.dim === null && x.explainedBy), f.filter((x) => x.dim === null).map((x) => `${x.measure}:${x.explainedBy}`).join(', '));
done();
