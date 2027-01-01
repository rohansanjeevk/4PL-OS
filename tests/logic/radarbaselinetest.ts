// #1612: the radar baseline spread must give exactly the figure the old
// per-value median gave, on seeded residuals of every shape, while working
// the centre out once. The old formula is kept here as the reference.
import { ok, done } from './_ok';
import { robustSd } from '../../src/kernel/radar';

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const a = [...xs].sort((x, y) => x - y);
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};
const oldSd = (res: number[]) => Math.max(1.5, 1.4826 * median(res.map((x) => Math.abs(x - median(res)))));

let seed = 1612;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
for (const n of [0, 1, 2, 3, 4, 5, 9, 10, 101, 1000]) {
  const res = Array.from({ length: n }, () => rnd() * 120 - 20);
  ok(`robustSd matches the old formula at n=${n}`, robustSd(res) === oldSd(res), `${robustSd(res)} vs ${oldSd(res)}`);
}
ok('a flat baseline keeps the 1.5 floor', robustSd([7, 7, 7, 7]) === 1.5);
done();
