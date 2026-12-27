// The kernel reads the time only from `src/kernel/clock.ts` (#1378). Fails when a direct `Date.now()` or a bare
// `new Date()` appears anywhere else in src/kernel: use `clock.now()` or `new Date(clock.now())` instead. A duration
// (how long a search took) uses `performance.now()`, which a set clock must not stop.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { ok, done } from './_ok';

const root = path.resolve(import.meta.dirname, '../../src/kernel');
const files: string[] = [];
const walk = (d: string) => {
  for (const f of readdirSync(d)) {
    const p = path.join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(ts|tsx)$/.test(f)) files.push(p);
  }
};
walk(root);

const direct = /\bDate\.now\s*\(|\bnew Date\s*\(\s*\)/;
const found: string[] = [];
for (const f of files) {
  if (path.relative(root, f) === 'clock.ts') continue;
  readFileSync(f, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      const code = line.replace(/\/\/.*$/, ''); // a comment may name it
      if (direct.test(code)) found.push(`${path.relative(root, f)}:${i + 1}`);
    });
}
ok('src/kernel reads the time only through clock.ts', found.length === 0, found.slice(0, 10).join(', '));
ok('the guard looked at the kernel', files.length > 100, String(files.length));
const clock = readFileSync(path.join(root, 'clock.ts'), 'utf8');
ok('clock.ts holds the one real-time read', direct.test(clock) || /RealDate\.now\(\)/.test(clock));
const kernel = readFileSync(path.join(root, 'kernel.tsx'), 'utf8');
const put = kernel.indexOf('const put = useCallback');
// inside a branch the check reads 'sandbox': a branch writes only to its own layer, never to live (branchtest)
const refusal = put > 0 ? kernel.slice(put).search(/liveClockRefusal\((currentBranch\(\) \? 'sandbox' : )?wsRef\.current\)/) : -1;
ok('the kernel refuses a write on live while the clock is set, before anything is written', refusal > 0 && put + refusal < kernel.indexOf('q.put(', put));
done();
