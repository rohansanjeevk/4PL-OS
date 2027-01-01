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
const s0 = { id: 'a', createdAt: 0, plannedEta: 80 * H, actualDelivery: 100 * H, events: [], legs: [{ mode: 'road' }], modes: ['road'], plan: { legs: [{ mode: 'road' }] } } as any;
const seen: number[] = [];
const ce = calibrationErrors([s0], (_e, asOf) => { seen.push(asOf); return { ...s0, actualDelivery: undefined, predictedEta: 90 * H } as any; });
ok('each delivered shipment gives an error at four points of its journey', ce.length === 4 && ce.every((e) => e.errH === 10));
// #1735: the replay moments are fractions of the planned journey, so a late (or early)
// actual delivery cannot move them — nobody knew the actual then
ok('replay moments anchor on the planned delivery, not the actual (#1735)', seen.join() === [16, 32, 48, 64].map((h) => h * H).join(), seen.join());
const seenLate: number[] = [];
calibrationErrors([{ ...s0, actualDelivery: 400 * H }], (_e, asOf) => { seenLate.push(asOf); return { ...s0, actualDelivery: undefined, predictedEta: 90 * H } as any; });
ok('a much later actual delivery leaves the replay moments where they were', seenLate.join() === seen.join());
ok('no usable planned delivery, no calibration errors', calibrationErrors([{ ...s0, plannedEta: NaN }], () => s0).length === 0 && calibrationErrors([{ ...s0, plannedEta: 0 }], () => s0).length === 0);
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
// the adaptive walk keeps its window sorted as it slides now (#1472), instead of filtering and
// sorting the pool for every error. Against the sorting walk written out here — repeated errors,
// deliveries sharing a time, buckets too few to stand alone, a window that slides — every band,
// level and tally must match exactly
ok('the sorted-window walk matches the sorting walk figure for figure', (() => {
  const sortingWalk = (all: CalErr[], coverage: number, gamma: number, window: number) => {
    const target = 1 - coverage;
    const seq = [...all].sort((a, b) => a.deliveredAt - b.deliveredAt);
    const seen = new Map<string, CalErr[]>();
    const alpha = new Map<string, number>();
    const tally = new Map<string, { n: number; inside: number }>();
    const bandAt = (pool: CalErr[], bucket: string, a: number) => {
      const same = pool.filter((e) => e.bucket === bucket);
      const use = same.length >= MIN_CAL ? same : pool.length >= MIN_CAL ? pool : null;
      if (!use) return null;
      const q = Math.min(0.999, Math.max(0.5, 1 - a / 2));
      const s = use.map((e) => e.errH).sort((x, y) => x - y);
      return { loH: -cq(s.map((x) => -x).sort((x, y) => x - y), q), hiH: cq(s, q), n: use.length, from: use === same ? 'bucket' : 'mode' };
    };
    let i = 0;
    while (i < seq.length) {
      let j = i;
      while (j < seq.length && seq[j].deliveredAt === seq[i].deliveredAt) j++;
      for (const e of seq.slice(i, j)) {
        const a = alpha.get(e.mode) ?? target;
        const b = bandAt((seen.get(e.mode) ?? []).slice(-window), e.bucket, a);
        if (!b) continue;
        const inside = e.errH >= b.loH && e.errH <= b.hiH;
        for (const k of [e.mode, '*']) {
          const g = tally.get(k) ?? { n: 0, inside: 0 };
          g.n++;
          if (inside) g.inside++;
          tally.set(k, g);
        }
        alpha.set(e.mode, Math.min(0.9, Math.max(0.001, a + gamma * (target - (inside ? 0 : 1)))));
      }
      for (const e of seq.slice(i, j)) (seen.get(e.mode) ?? seen.set(e.mode, []).get(e.mode)!).push(e);
      i = j;
    }
    const bands = new Map<string, unknown>();
    const level = new Map<string, number>();
    for (const [mode, list] of seen) {
      const a = alpha.get(mode) ?? target;
      level.set(mode, 1 - a);
      for (const bk of ['d1', 'd3', 'd7', 'far', '*']) {
        const b = bk === '*' ? bandAt(list.slice(-window), '__none__', a) : bandAt(list.slice(-window), bk, a);
        if (b && (bk === '*' || b.from === 'bucket')) bands.set(`${mode}|${bk}`, bk === '*' ? { ...b, from: 'mode' } : b);
      }
    }
    return JSON.stringify({ tally: [...tally], level: [...level], bands: [...bands] });
  };
  const modes = ['road', 'ocean', 'air'];
  const buckets = ['d1', 'd3', 'd7', 'far'];
  const mixed: CalErr[] = [];
  for (let s = 0; s < 900; s++)
    mixed.push({ sid: 'm' + s, mode: modes[s % 3], bucket: buckets[Math.floor(r() * 4)], errH: Math.round(normal() * 6) * 2, deliveredAt: Math.floor(s / 3) }); // repeats, shared times
  for (const [coverage, gamma, window] of [[0.8, 0.02, 400], [0.7, 0.05, 37], [0.95, 0.001, 21], [0.8, 0.02, 100000]] as const) {
    const fast = adaptive(mixed, coverage, gamma, window);
    const fastJson = JSON.stringify({
      tally: [...fast.byMode.map((m) => [m.mode, { n: m.n, inside: m.inside }]), ...(fast.overall ? [['*', { n: fast.overall.n, inside: fast.overall.inside }]] : [])].sort(),
      level: [...fast.level],
      bands: [...fast.cal.bands],
    });
    const slow = JSON.parse(sortingWalk(mixed, coverage, gamma, window)) as { tally: [string, unknown][]; level: unknown; bands: unknown };
    const slowJson = JSON.stringify({ tally: [...slow.tally].sort(), level: slow.level, bands: slow.bands });
    if (fastJson !== slowJson) return false;
  }
  return true;
})());
done();
