// The shapes marks take beside their colour (#1537): each about its own middle, about as large as the circle it stands for.
import { ok, done } from './_ok';
import { DOT_SHAPE, markCorners, markPath, triangleSdf } from '../../src/ui/markshape';
import { PARTICLE } from '../../src/kernel/processflow';
import { particleShape } from '../../src/ui/viz/particles';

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

// the triangle for the drawn map: inside it, on its edge and outside it, read back as MapLibre reads it
const SOLID = 0.75 * 255;
const at = (im: ReturnType<typeof triangleSdf>, x: number, y: number) => im.data[(Math.floor(im.height / 2 + y) * im.width + Math.floor(im.width / 2 + x)) * 4 + 3];
const tri = triangleSdf(18);
const wide = (im: typeof tri, y: number) => Array.from({ length: im.width }, (_, i) => at(im, i - im.width / 2, y)).filter((a) => a >= SOLID).length;
ok('the map triangle is solid in its middle and clear at its corners', at(tri, 0, 0) > SOLID && at(tri, -tri.width / 2, -tri.height / 2) === 0);
ok('it is wider at its foot than near its top', wide(tri, 7) > 2 * wide(tri, -9) && wide(tri, -9) > 0, `${wide(tri, 7)} and ${wide(tri, -9)}`);
ok('nothing solid reaches the edge of its picture', wide(tri, -tri.height / 2) === 0 && wide(tri, tri.height / 2 - 1) === 0);
const hollow = triangleSdf(24, 2);
ok('the ring is an outline: clear in its middle, solid on its foot', at(hollow, 0, 0) < SOLID && at(hollow, 0, 12) >= SOLID - 32 && wide(hollow, 11.5) > 30, String(wide(hollow, 11.5)));
ok('a dot changes shape by its own classes, and a circle needs none', DOT_SHAPE.circle === '' && DOT_SHAPE.triangle.includes('clip-path') && DOT_SHAPE.diamond.includes('clip-path') && DOT_SHAPE.triangle !== DOT_SHAPE.diamond);
ok('process-flow overdue particles are triangles, waiting and ordinary particles circles', particleShape(PARTICLE.overdue) === 'triangle' && particleShape(PARTICLE.waiting) === 'circle' && particleShape(PARTICLE.item) === 'circle' && particleShape(PARTICLE.stream) === 'circle');
done();
