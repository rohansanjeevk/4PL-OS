// What must stay out of the first screen (#1392). These files are large, only screens that load on demand need them, and
// each was once downloaded at the start because something the kernel loads imported it for one small helper. This walks
// the imports from src/main.tsx, leaving out import() and type-only ones, and fails naming the way in. The fix is to
// import the helper from its own file (docs/ARCHITECTURE.md), not to take a file off this list.
import { ok, done } from './_ok';
import { existsSync } from 'node:fs';
import { build } from 'esbuild';

const KEEP_OUT = ['metrics', 'aitasks', 'contract', 'docread', 'trips', 'process', 'loading'].map((f) => `src/kernel/${f}.ts`);

const { metafile } = await build({
  entryPoints: ['src/main.tsx'],
  bundle: true,
  write: false,
  metafile: true,
  format: 'esm',
  splitting: true,
  outdir: 'unused',
  packages: 'external',
  alias: { '@': './src' },
  loader: { '.css': 'empty', '.png': 'empty', '.svg': 'empty', '.jpg': 'empty', '.webp': 'empty', '.wasm': 'empty', '.glb': 'empty' },
  logLevel: 'silent',
});
const from = new Map<string, string>([['src/main.tsx', '']]);
for (const f of from.keys()) for (const i of metafile.inputs[f]?.imports ?? []) if (i.kind === 'import-statement' && !i.external && !from.has(i.path)) from.set(i.path, f);
const way = (f: string): string => (from.get(f) ? `${way(from.get(f)!)} → ${f}` : f);

ok('the walk reaches the kernel and the first screens', from.has('src/kernel/kernel.tsx') && from.has('src/ui/Overview.tsx') && from.size > 100, String(from.size));
ok('the screens that load on demand are not in it', !from.has('src/ui/Analytics.tsx'));
for (const f of KEEP_OUT) {
  ok(`${f} exists`, existsSync(f));
  ok(`${f} is not loaded with the first screen`, !from.has(f), from.has(f) ? way(f) : '');
}

done();
