// Arrival ranges with a stated coverage (#245): split conformal ranges from the OS's own replayed errors,
// by mode and how far ahead, with held-out coverage checked rather than assumed.
import { ok, done } from './_ok';
import { adaptive, calibrate, checkCoverage, cq, bandFor, rangeFor, calibrationErrors, bucketOf, MIN_CAL, type CalErr } from '../../src/kernel/conformal';

const H = 3600_000;
let seed = 9;
const r = () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const normal = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
// errors: ocean far ahead spread 30 h, ocean near 6 h, air 4 h; a slight late bias on ocean
const errs: CalErr[] = [];
let i = 0;
for (let s = 0; s < 600; s++) {
  const mode = s % 3 === 0 ? 'air' : 'ocean';
  const bucket = mode === 'air' ? 'd1' : s % 2 ? 'far' : 'd1';
  const sd = mode === 'air' ? 4 : bucket === 'far' ? 30 : 6;
  errs.push({ sid: 's' + s, mode, bucket, errH: (mode === 'ocean' ? 5 : 0) + sd * normal(), deliveredAt: i++ });
}
ok('the conformal quantile carries the finite-sample correction', cq([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.9) === 10 && cq([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.5) === 6);
const c = calibrate(errs);
const far = c.bands.get('ocean|far')!, near = c.bands.get('ocean|d1')!;
ok('a prediction further ahead gets a wider range', far.hiH - far.loH > 3 * (near.hiH - near.loH), `${far.loH}..${far.hiH} vs ${near.loH}..${near.hiH}`);
ok('a late bias shifts the range later', (far.loH + far.hiH) / 2 > 0);
ok('a bucket with too few errors falls back to the mode, then to nothing', bandFor(c, 'ocean', 100)!.from === 'mode' && bandFor(c, 'road', 10) === null && MIN_CAL === 20);
const chk = checkCoverage(errs);
ok('held-out coverage is near the 80% asked for, with its range', !!chk.overall && Math.abs(chk.overall.rate - 0.8) < 0.08 && chk.overall.lo < chk.overall.rate && chk.overall.hi > chk.overall.rate, JSON.stringify(chk.overall));
ok('coverage is reported per mode', chk.byMode.map((m) => m.mode).sort().join() === 'air,ocean');
ok('coverage is checked on the most recent deliveries only', chk.overall!.n <= Math.ceil(errs.length / 3) + 1);
const now = 1000 * H;
const ship = (predictedEta: number, mode = 'ocean', delivered?: number) => ({ id: 'x', createdAt: 0, predictedEta, actualDelivery: delivered, legs: [{ mode, milestones: [] }], modes: [mode], plan: { legs: [{ mode }] } }) as any;
const rg = rangeFor(ship(now + 10 * H), c, now)!;
ok('a shipment in transit gets its predicted delivery with the range around it', rg.lo === now + 10 * H + near.loH * H && rg.hi === now + 10 * H + near.hiH * H);
ok('a delivered shipment gets no range', rangeFor(ship(now, 'ocean', now), c, now) === null);
ok('buckets by hours ahead', bucketOf(5) === 'd1' && bucketOf(30) === 'd3' && bucketOf(100) === 'd7' && bucketOf(500) === 'far');
// replay: errors taken from the log as it stood, at points through each journey
const s0 = { id: 'a', createdAt: 0, actualDelivery: 100 * H, events: [], legs: [{ mode: 'road' }], modes: ['road'], plan: { legs: [{ mode: 'road' }] } } as any;
const ce = calibrationErrors([s0], (_e, asOf) => ({ ...s0, actualDelivery: undefined, predictedEta: 90 * H }) as any);
ok('each delivered shipment gives an error at four points of its journey', ce.length === 4 && ce.every((e) => e.errH === 10));
// drift: errors spread wider and later as time goes on
const drift: CalErr[] = [];
for (let s = 0; s < 1500; s++) {
  const t = s / 1500;
  drift.push({ sid: 'd' + s, mode: 'ocean', bucket: 'd3', errH: 10 * t + (4 + 16 * t) * normal(), deliveredAt: s });
}
const split = checkCoverage(drift).overall!;
const ad = adaptive(drift);
ok('under drift the static split ranges fall short of 80%', split.rate < 0.75, String(split.rate));
ok('adaptive conformal keeps its own record near 80% under the same drift', Math.abs(ad.overall!.rate - 0.8) < 0.04, String(ad.overall!.rate));
ok('each prediction is judged against a range built only from earlier deliveries', ad.overall!.n === drift.length - 20);
ok('the ranges for now come from the recent window', ad.cal.bands.get('ocean|d3')!.n <= 400 && ad.cal.bands.get('ocean|d3')!.hiH > c.bands.get('ocean|d1')!.hiH);
ok('on steady errors adaptive and split agree', Math.abs(adaptive(errs).overall!.rate - 0.8) < 0.05);
done();
