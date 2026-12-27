// Runs the nightly test program (#519), or another of the free-model testing jobs: bundles the entry in
// tests/program as check.mjs bundles a check, and runs it.
//   node scripts/test-program.mjs              (pnpm test:program)     tests/program/nightly.ts
//   node scripts/test-program.mjs mining       (pnpm test:mining)      tests/program/mining.ts
//   node scripts/test-program.mjs aftermerge   (pnpm test:aftermerge)  tests/program/aftermerge.ts
//   node scripts/test-program.mjs pyjobs input|check …                tests/program/pyjobs.ts (#448)
//   node scripts/test-program.mjs pyml input|compare …               tests/program/pyml.ts (#1174)
// Settings are environment variables; see the top of tests/program/nightly.ts.
import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'node_modules', '.cache', 'checks');
mkdirSync(out, { recursive: true });
const entry = ['nightly', 'mining', 'aftermerge', 'pyjobs', 'pyml'].includes(process.argv[2]) ? process.argv[2] : 'nightly';
const outfile = join(out, `test-program-${entry}.mjs`);
await build({
  entryPoints: [join(root, 'tests', 'program', `${entry}.ts`)],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile,
  logLevel: 'error',
  tsconfig: join(root, 'tsconfig.app.json'),
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
});
const r = spawnSync(process.execPath, [outfile, ...process.argv.slice(3)], { stdio: 'inherit', cwd: root });
process.exit(r.status ?? 1);
