// Runs one of the headless checks in tests/logic (or all of them) against the kernel source.
// Files that import ./_ok assert (they are also the unit tests, `pnpm test`); the rest print findings.
//   node scripts/check.mjs            -> list the checks
//   node scripts/check.mjs co2test    -> run one
//   node scripts/check.mjs all        -> run every *test.ts
import { build } from 'esbuild';
import { readdirSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, 'tests', 'logic');
const names = readdirSync(dir).filter((f) => f.endsWith('.ts')).map((f) => f.slice(0, -3));
const want = process.argv[2];
if (!want) {
  console.log('Checks:', names.join(', '));
  process.exit(0);
}
const run = want === 'all' ? names.filter((n) => n.endsWith('test')) : [want];
const out = join(root, 'node_modules', '.cache', 'checks');
mkdirSync(out, { recursive: true });
let failed = 0;
for (const n of run) {
  if (!names.includes(n)) {
    console.error(`No check called ${n}`);
    process.exit(1);
  }
  // ES modules, so a check may use top-level await (as Vitest allows); require() is provided for bundled CommonJS
  const outfile = join(out, `${n}.mjs`);
  await build({ entryPoints: [join(dir, `${n}.ts`)], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'error', tsconfig: join(root, 'tsconfig.app.json'), banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" } });
  console.log(`\n=== ${n} ===`);
  const r = spawnSync(process.execPath, [outfile], { stdio: 'inherit' });
  if (r.status !== 0) failed++;
}
process.exit(failed ? 1 : 0);
