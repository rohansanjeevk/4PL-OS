// Runs the nightly test program (#519): bundles tests/program/nightly.ts as check.mjs bundles a check, and runs it.
//   node scripts/test-program.mjs           (pnpm test:program)
// Settings are environment variables; see the top of tests/program/nightly.ts.
import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'node_modules', '.cache', 'checks');
mkdirSync(out, { recursive: true });
const outfile = join(out, 'test-program.mjs');
await build({
  entryPoints: [join(root, 'tests', 'program', 'nightly.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile,
  logLevel: 'error',
  tsconfig: join(root, 'tsconfig.app.json'),
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
});
const r = spawnSync(process.execPath, [outfile], { stdio: 'inherit', cwd: root });
process.exit(r.status ?? 1);
