// Prints how to publish the artifact folder in parts (#361): one publish call per batch, in order, then the stale
// files to remove. The publish calls themselves are made by the artifact session (CLAUDE.md "Publishing").
//   node scripts/publish-plan.mjs [folder] [--current paths.json]
// paths.json: the live artifact's file paths, as a JSON array (from list_files), so the plan can name what to remove.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { publishPlan } from './bundle-limit.mjs';

const usage = 'Usage: node scripts/publish-plan.mjs [folder] [--current paths.json]';
let folder;
let currentPath;
try {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--help' || arg === '-h') {
      console.log(`${usage}\nPrints the publish calls for a folder (default: artifact), then stale live files to remove when --current names their paths.`);
      process.exit(0);
    } else if (arg === '--current') {
      if (currentPath !== undefined) throw new Error('--current may be given only once');
      currentPath = args[++i];
      if (!currentPath || currentPath.startsWith('-')) throw new Error('--current needs a paths.json file');
    } else if (arg.startsWith('-')) {
      throw new Error(`unknown option ${arg}`);
    } else if (folder !== undefined) {
      throw new Error(`unexpected argument ${arg}`);
    } else {
      folder = arg;
    }
  }
} catch (e) {
  console.error(`${e instanceof Error ? e.message : e}\n${usage}`);
  process.exit(2);
}
const current = currentPath ? JSON.parse(readFileSync(currentPath, 'utf8')) : [];
const dir = resolve(folder ?? 'artifact');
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
