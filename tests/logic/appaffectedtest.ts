// scripts/app-affected.sh decides whether a pull request needs the browser and Backend tests (#879). It may say no only
// for documentation and unit tests; everything else, and anything unclear, must run them.
import { execFileSync } from 'node:child_process';
import { ok, done } from './_ok';

const needed = (...files: string[]) => execFileSync('sh', ['scripts/app-affected.sh'], { input: files.join('\n'), encoding: 'utf8' }).trim();

ok('notes only: not needed', needed('docs/changes/1-x.md', 'docs/status.d/1-x.md') === 'false');
ok('unit tests, notes and the README: not needed', needed('tests/logic/sometest.ts', 'docs/changes/1-x.md', 'README.md') === 'false');
for (const f of [
  'src/kernel/types.ts',
  'src/kernel/lessons/admin.ts',
  'src/notes.md',
  'tests/browser/fit.spec.ts',
  'tests/backend/rls.test.ts',
  'scripts/vendor.mjs',
  'scripts/app-affected.sh',
  'server/worker/run.ts',
  'supabase/migrations/1.sql',
  'supabase/README.md',
  '.github/workflows/ci.yml',
  'docs/tool.ts',
  'package.json',
  'index.html',
])
  ok(`${f} among notes: needed`, needed('docs/changes/1-x.md', f) === 'true' && needed(f, 'docs/changes/1-x.md') === 'true');
ok('no files: needed', needed() === 'true');
done();
