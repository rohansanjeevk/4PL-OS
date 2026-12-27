// The shapes marks take beside their colour (#1537): each about its own middle, about as large as the circle it stands for.
import { ok, done } from './_ok';
import { markCorners, markPath } from '../../src/ui/markshape';

const area = (p: [number, number][]) => Math.abs(p.reduce((a, [x, y], i) => a + x * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * y, 0) / 2);
for (const [shape, n] of [['triangle', 3], ['diamond', 4]] as const) {
  const p = markCorners(shape, 5)!;
  ok(`a ${shape} has ${n} corners about its middle`, p.length === n && Math.abs(p.reduce((a, q) => a + q[0], 0)) < 1e-9 && Math.abs(p.reduce((a, q) => a + q[1], 0)) < 1e-9);
  const share = area(p) / (Math.PI * 25);
  ok(`a ${shape} looks about as large as its circle`, share > 0.75 && share < 1.35, share.toFixed(2));
  ok(`a ${shape} is a closed path`, new RegExp(`^M[^LMZ]+(L[^LMZ]+){${n - 1}}Z$`).test(markPath(shape, 5)), markPath(shape, 5));
}
ok('the triangle points up', markCorners('triangle', 5)!.filter(([, y]) => y < 0).length === 1);
ok('a circle has no corners', markCorners('circle', 5) === null);
done();
