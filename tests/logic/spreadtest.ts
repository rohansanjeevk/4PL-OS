// The spread charts' arithmetic (#1077): dots carry the measure's own value for one shipment, days add up to the period,
// dots never overlap when they fit, far outliers are pinned and not dropped, and picks narrow each other.
import { ok, done } from './_ok';
import { DIMENSION, MEASURE, pivot, type Row } from '../../src/kernel/metrics';
import { addDays, byDay, dayStart, domain, dotMeasure, dots, picked, logTicks, rank, scaleFor, shade, swarm, ticks } from '../../src/ui/charts/spread';

const T0 = new Date(2026, 9, 14, 9).getTime(); // a Wednesday; the range crosses clock changes in Europe and the US
const lanes = ['A>B', 'C>D', 'E>F'];
const rows = Array.from({ length: 90 }, (_, i) => {
  const [origin, destination] = lanes[i % 3 === 0 ? 0 : i % 7 === 0 ? 2 : 1].split('>');
  const delayH = ((i * 37) % 50) - 20 + (i % 3 === 0 ? 30 : 0);
  return { id: `s${i}`, s: { plan: { ref: `S${i}`, origin, destination } }, deliveredAt: addDays(T0, i % 30) + (i % 11) * 36e5, delayH, onTime: delayH <= 24, costInr: i % 5 ? 1000 * (i + 1) : null, kg: 100, co2Kg: 5, tkm: 10, exceptions: 0 };
}) as unknown as Row[];

ok('rates and counts show hours against plan', dotMeasure(MEASURE.onTime).id === 'delay' && dotMeasure(MEASURE.shipments).id === 'delay' && dotMeasure(MEASURE.costPerKg).id === 'costPerKg');
ok('a dot is the measure on one shipment', dots(rows, MEASURE.costPerKg).every((d) => d.v === d.row.costInr! / d.row.kg));
ok('a shipment without a rate has no dot', dots(rows, MEASURE.costPerKg).length === rows.filter((r) => r.costInr != null).length);

const from = T0, to = addDays(T0, 30);
const days = byDay(rows, MEASURE.onTime, from, to);
ok('days hold every shipment once', days.reduce((a, d) => a + d.cell.n, 0) === rows.length);
ok('days are local midnights in weekday rows', days.every((d) => d.t === dayStart(d.t) && (new Date(d.t).getDay() + 6) % 7 === d.dow));
ok('a new column starts each Monday', days.every((d, i) => !i || d.week === days[i - 1].week + (d.dow === 0 ? 1 : 0)));
ok('a day with nothing delivered has no figure', byDay([], MEASURE.onTime, from, to).every((d) => d.cell.value === null));

const [lo, hi] = domain([...Array.from({ length: 50 }, (_, i) => i), 5000]);
ok('one far value does not set the scale', hi < 200 && lo <= 0, `${lo} to ${hi}`);
ok('without far values the scale holds them all', domain([1, 2, 3, 4])[1] >= 4 && domain([1, 2, 3, 4])[0] <= 1);
ok('equal values still get a scale', domain([5, 5, 5])[0] < 5 && domain([5, 5, 5])[1] > 5);
ok('ticks are round and inside', ticks(-30, 70, 5, true).join() === '-24,0,24,48' && ticks(0, 97, 5).every((t) => t % 20 === 0), ticks(-30, 70, 5, true).join());
ok('a tiny scale still gives few ticks', ticks(0, 0.013, 5).length <= 8 && ticks(0, 0.013, 5).length >= 3);

const wide = [...Array.from({ length: 60 }, (_, i) => 1 + i / 4), 350, 360, 370, 380, 390, 450, 460, 480];
const sc = scaleFor(wide);
ok('amounts many times the usual get a scale in tens, none left out', sc.log && !sc.over && !sc.under && sc.at(1) > 0 && sc.at(480) < 1);
ok('a scale turns back into its values', Math.abs(sc.inv(sc.at(37)) - 37) < 1e-6 && Math.abs(scaleFor([-5, 0, 9]).inv(scaleFor([-5, 0, 9]).at(3)) - 3) < 1e-9);
ok('amounts under 1 fit a scale in tens', scaleFor([0.02, 0.03, 0.04, 0.05, 0.05, 0.06, 0.07, 0.9, 1.5, 2]).at(0.02) >= 0 && scaleFor(wide.map((v) => v / 100)).under === 0);
const pins = scaleFor([...Array.from({ length: 50 }, (_, i) => i - 25), 5000]);
ok('hours keep an even scale and count what lies past it', !pins.log && pins.over === 1 && pins.under === 0);
ok('ticks in tens', logTicks(0.8, 600, 4).join() === '1,10,100' && logTicks(3, 60, 6).join() === '5,10,20,50', logTicks(3, 60, 6).join());

ok('stronger is worse', shade(1, [0, 1], 'high') === 0 && shade(0, [0, 1], 'high') === 4 && shade(1, [0, 1], 'low') === 4 && shade(9, [0, 1], undefined) === 4);

const gap = (xs: number[], s: { ys: number[]; r: number }) => {
  let m = Infinity;
  for (let i = 0; i < xs.length; i++) for (let j = 0; j < i; j++) m = Math.min(m, Math.hypot(xs[i] - xs[j], s.ys[i] - s.ys[j]));
  return m;
};
const xs = Array.from({ length: 300 }, (_, i) => 400 + 180 * Math.sin(i * 1.7) * Math.cos(i * 0.3));
const s = swarm(xs, 100);
ok('no two dots overlap', !s.tight && gap(xs, s) >= 2 * s.r, `${gap(xs, s).toFixed(2)} at r ${s.r}`);
ok('the swarm fits its height', s.ys.every((y) => Math.abs(y) + s.r <= 100));
const many = Array.from({ length: 10000 }, (_, i) => (i * 7919) % 800);
const t = Date.now();
const big = swarm(many, 100);
ok('10,000 dots fit and are quick', big.ys.every((y) => Math.abs(y) <= 100) && Date.now() - t < 1500, `${Date.now() - t} ms`);
ok('a pile too deep says so', swarm(new Array(3000).fill(5), 40).tight);
ok('no dots is not an error', swarm([], 50).ys.length === 0);

const { groups } = pivot(rows, DIMENSION.lane, [MEASURE.onTime]);
const ranked = rank(groups, MEASURE.onTime);
ok('worst lane first', ranked[0].key === 'A>B' && ranked[0].cells.onTime.value! <= ranked[1].cells.onTime.value!);
const ds = dots(rows, MEASURE.delay);
const lane = picked(ds, { group: 'A>B' }, DIMENSION.lane);
ok('a lane picks its own', lane.length === groups.find((g) => g.key === 'A>B')!.rows.length);
const both = picked(ds, { group: 'A>B', day: dayStart(T0) }, DIMENSION.lane);
ok('picks narrow each other', both.length > 0 && both.length < lane.length && both.every((d) => dayStart(d.row.deliveredAt) === dayStart(T0)));
ok('a stretch open at one end takes the far ones', picked(ds, { range: [24, Infinity] }, DIMENSION.lane).length === ds.filter((d) => d.v >= 24).length);
done();
