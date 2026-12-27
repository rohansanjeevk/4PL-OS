// Bundles the scheduled worker (server/worker, with the kernel files it uses and the Anthropic SDK) and the
// alert-link function (server/notify) into one ES module each for the Supabase Edge Function: Deno cannot resolve the repo's extensionless imports itself.
// Fails if React or the UI slipped into the bundle.
import { build } from 'esbuild';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// seven functions: the scheduled worker, the page behind alert links (approve or reject a plan), proof of
// delivery from the driver's phone, cargo sensor readings, the analytics feed for BI tools, team invitations, and a client's item custody download
for (const [name, entry, file] of [
  ['worker', join(root, 'server', 'worker', 'edge.ts'), 'worker.mjs'],
  ['act', join(root, 'server', 'notify', 'edge.ts'), 'act.mjs'],
  ['pod', join(root, 'server', 'pod', 'edge.ts'), 'pod.mjs'],
  ['sensors', join(root, 'server', 'sensors', 'edge.ts'), 'sensors.mjs'],
  ['feed', join(root, 'server', 'feed', 'edge.ts'), 'feed.mjs'],
  ['team', join(root, 'server', 'team', 'edge.ts'), 'team.mjs'], // inviting people to a team (#377)
  ['custody', join(root, 'server', 'custody', 'edge.ts'), 'custody.mjs'], // a client's item custody download (#427)
  ['errors', join(root, 'server', 'errors', 'edge.ts'), 'errors.mjs'], // errors inside the page, for the uptime record (#488)
  ['pyjobs', join(root, 'server', 'pyjobs', 'edge.ts'), 'pyjobs.mjs'], // the nightly Python jobs' results, sandbox only (#448)
]) {
  const outfile = join(root, 'supabase', 'functions', name, file);
  const r = await build({
    entryPoints: [entry],
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    target: 'es2022',
    mainFields: ['module', 'main'],
    conditions: ['worker', 'import'],
    alias: { '@': join(root, 'src') },
    outfile,
    metafile: true,
    logLevel: 'warning',
  });
  const inputs = Object.keys(r.metafile.inputs);
  const bad = inputs.filter((f) => /node_modules\/(react|react-dom)\/|src\/ui\/|\.tsx$/.test(f));
  if (bad.length) {
    console.error(`The ${name} bundle must not contain UI code:`, bad.slice(0, 10));
    process.exit(1);
  }
  const size = Object.values(r.metafile.outputs)[0].bytes;
  console.log(`${file}: ${(size / 1024).toFixed(0)} KB from ${inputs.length} files (${inputs.filter((f) => f.startsWith('src/kernel')).length} kernel files)`);
}
