// The publish-plan command line (#951, #361): scripts/publish-plan.mjs walks a folder, prints one publish
// call per batch with sizes, and names stale live files to remove. publishPlan itself is covered in
// bundlelimittest; this runs the script as the artifact session does, against a temporary folder.
import { ok, done } from './_ok';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const script = join(import.meta.dirname, '..', '..', 'scripts', 'publish-plan.mjs');
const dir = mkdtempSync(join(tmpdir(), 'publish-plan-'));
mkdirSync(join(dir, 'vendor'));
writeFileSync(join(dir, 'index.html'), 'x'.repeat(100));
writeFileSync(join(dir, 'main.1a2b3c4d.js'), 'y'.repeat(200));
writeFileSync(join(dir, 'vendor', 'ort.wasm'), 'z'.repeat(300));
const current = join(dir, 'current.json');
writeFileSync(current, JSON.stringify(['index.html', 'main.00000000.js', 'vendor/ort.wasm']));

type Plan = { calls: { as: string; path: string }[][]; sizes: number[]; remove: string[] };
const plan = JSON.parse(execFileSync('node', [script, dir, '--current', current], { encoding: 'utf8' })) as Plan;
const names = plan.calls.flat().map((f) => f.as);
ok('every file in the folder is planned exactly once, nested paths with forward slashes',
  names.length === 4 && new Set(names).size === 4 && names.includes('vendor/ort.wasm') && names.includes('current.json'), names.join());
ok('each planned file carries its path on disk', plan.calls.flat().every((f) => f.path.endsWith(f.as.split('/').join('/'))));
ok('the batch sizes add up to the folder size', plan.sizes.reduce((a, b) => a + b, 0) === 100 + 200 + 300 + JSON.stringify(['index.html', 'main.00000000.js', 'vendor/ort.wasm']).length);
ok('index.html is in the last call', plan.calls[plan.calls.length - 1].some((f) => f.as === 'index.html'));
ok('stale live files are named for removal, kept ones are not', plan.remove.join() === 'main.00000000.js', plan.remove.join());

const bare = JSON.parse(execFileSync('node', [script, dir], { encoding: 'utf8' })) as Plan;
ok('without --current nothing is removed', bare.remove.length === 0);

const run = (...args: string[]) => spawnSync('node', [script, ...args], { encoding: 'utf8' });
const help = run('--help');
ok('--help prints the usage and exits 0 without reading a folder', help.status === 0 && help.stdout.includes('Usage: node scripts/publish-plan.mjs [folder] [--current paths.json]'), help.stderr);
const shortHelp = run('-h');
ok('-h prints the usage and exits 0', shortHelp.status === 0 && shortHelp.stdout.includes('Usage:'), shortHelp.stderr);
const typo = run(dir, '--currnet', current);
ok('a --currnet typo fails instead of silently omitting stale removals', typo.status === 2 && typo.stderr.includes('unknown option --currnet'), typo.stderr);
const unknown = run(dir, '--bogus');
ok('an unknown option fails naming it', unknown.status === 2 && unknown.stderr.includes('unknown option --bogus'), unknown.stderr);
const extra = run(dir, 'extra');
ok('an extra positional argument fails naming it', extra.status === 2 && extra.stderr.includes('unexpected argument extra'), extra.stderr);
const missingCurrent = run(dir, '--current');
ok('--current without its file fails naming the problem', missingCurrent.status === 2 && missingCurrent.stderr.includes('--current needs a paths.json file'), missingCurrent.stderr);
const repeatedCurrent = run(dir, '--current', current, '--current', current);
ok('a repeated --current fails', repeatedCurrent.status === 2 && repeatedCurrent.stderr.includes('--current may be given only once'), repeatedCurrent.stderr);

const big = mkdtempSync(join(tmpdir(), 'publish-plan-big-'));
writeFileSync(join(big, 'huge.wasm'), Buffer.alloc(61 * 1024 * 1024));
let refused = '';
try {
  execFileSync('node', [script, big], { encoding: 'utf8' });
} catch (e) {
  refused = String((e as { stderr?: unknown }).stderr ?? '');
}
ok('a file larger than one publish call is refused', refused.includes('larger than one publish call'), refused);

done();
