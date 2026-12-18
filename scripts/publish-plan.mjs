// Prints how to publish the artifact folder in parts (#361): one publish call per batch, in order, then the stale
// files to remove. The publish calls themselves are made by the artifact session (CLAUDE.md "Publishing").
//   node scripts/publish-plan.mjs [folder] [--current paths.json]
// paths.json: the live artifact's file paths, as a JSON array (from list_files), so the plan can name what to remove.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { publishPlan } from './bundle-limit.mjs';

const args = process.argv.slice(2);
const at = args.indexOf('--current');
const current = at >= 0 ? JSON.parse(readFileSync(args.splice(at, 2)[1], 'utf8')) : [];
const dir = resolve(args[0] ?? 'artifact');
const files = readdirSync(dir, { recursive: true })
  .map(String)
  .filter((f) => statSync(join(dir, f)).isFile())
  .map((f) => ({ name: f.split('\\').join('/'), size: statSync(join(dir, f)).size }));
const plan = publishPlan(files, current);
if (!plan.fits) {
  console.error('a file is larger than one publish call takes');
  process.exit(1);
}
const out = {
  calls: plan.batches.map((b) => b.map((f) => ({ as: f.name, path: join(dir, f.name) }))),
  sizes: plan.batches.map((b) => b.reduce((a, f) => a + f.size, 0)),
  remove: plan.remove,
};
console.log(JSON.stringify(out, null, 1));
