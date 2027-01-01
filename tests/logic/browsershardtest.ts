// scripts/browser-shard.mjs deals the browser tests out to CI's machines (#879): every test runs on exactly one.
import { ok, done } from './_ok';
import { nameOf, parsePart, share, testLines } from '../../scripts/browser-shard.mjs';

const out = `Listing tests:
  academy.spec.ts:19:1 › a learner completes the First day track
  fit.spec.ts:65:3 › every screen fits at 390 px
  map.spec.ts:7:1 › maps › the list › scrolls
Total: 3 tests in 3 files
`;
const lines = testLines(out);
ok('reads each test and nothing else', lines.length === 3 && lines[1] === 'fit.spec.ts:65:3 › every screen fits at 390 px', lines.join('|'));

for (const n of [0, 1, 3, 4, 5, 274]) {
  const all = Array.from({ length: n }, (_, i) => `t${i}`);
  const parts = [1, 2, 3, 4].map((p) => share(all, p, 4));
  ok(`${n} tests: each in exactly one part`, parts.flat().sort().join() === [...all].sort().join());
  ok(`${n} tests: parts differ by one at most`, Math.max(...parts.map((p) => p.length)) - Math.min(...parts.map((p) => p.length)) <= 1);
}
ok('neighbours go to different parts', !share(['a', 'b', 'c', 'd', 'e'], 1, 4).includes('b') && share(['a', 'b', 'c', 'd', 'e'], 1, 4).join() === 'a,e');
// slow tests are spread by their time, whatever line they moved to
const many = Array.from({ length: 60 }, (_, i) => `f${i}.spec.ts:${i + 1}:1 › t${i}`);
const slow = { 'f0.spec.ts › t0': 70, 'f4.spec.ts › t4': 40, 'f8.spec.ts › t8': 40, 'gone.spec.ts › renamed': 90 };
const timed = [1, 2, 3, 4].map((p) => share(many, p, 4, slow));
const seconds = timed.map((p) => p.reduce((n, l) => n + ((slow as Record<string, number>)[nameOf(l)] ?? 4), 0));
ok('with times: each test in exactly one part', timed.flat().sort().join() === [...many].sort().join());
ok('with times: parts take about as long', Math.max(...seconds) - Math.min(...seconds) <= 4, seconds.join(' '));
ok('2/4 is a part', JSON.stringify(parsePart('2/4')) === '{"part":2,"of":4}');
for (const bad of [undefined, '', '0/4', '5/4', '2', '1/0', 'x/4', '1/4/2']) ok(`${String(bad)} is not a part`, parsePart(bad) === null);
done();
