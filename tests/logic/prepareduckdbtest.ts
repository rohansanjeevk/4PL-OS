// The prepare-duckdb script (#980, #312): scripts/prepare-duckdb.mjs gzips the DuckDB engine into
// vendor/duckdb/ after install. This runs a copy of the script in temporary folders, first with no
// @duckdb/duckdb-wasm installed, then with a fake one, so the real vendor/ is never touched.
import { ok, done } from './_ok';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';

const source = join(import.meta.dirname, '..', '..', 'scripts', 'prepare-duckdb.mjs');
const stage = () => {
  const root = mkdtempSync(join(tmpdir(), 'prepare-duckdb-'));
  mkdirSync(join(root, 'scripts'));
  const script = join(root, 'scripts', 'prepare-duckdb.mjs');
  copyFileSync(source, script);
  return { root, script };
};

// Not installed: skips, exits 0, writes nothing.
{
  const { root, script } = stage();
  const r = spawnSync('node', [script], { encoding: 'utf8' });
  ok('no package installed is a clean skip', r.status === 0 && r.stdout.includes('not installed; skipped'), r.stdout + r.stderr);
  ok('the skip writes no vendor folder', !existsSync(join(root, 'vendor')));
}

// Installed (a fake package): engine gzipped, worker copied.
const { root, script } = stage();
const dist = join(root, 'node_modules', '@duckdb', 'duckdb-wasm', 'dist');
mkdirSync(dist, { recursive: true });
writeFileSync(join(root, 'node_modules', '@duckdb', 'duckdb-wasm', 'package.json'), JSON.stringify({ name: '@duckdb/duckdb-wasm', version: '0.0.0' }));
const engine = Buffer.from('fake duckdb engine bytes '.repeat(64));
writeFileSync(join(dist, 'duckdb-eh.wasm'), engine);
writeFileSync(join(dist, 'duckdb-browser-eh.worker.js'), '// fake worker\n');
const run = () => spawnSync('node', [script], { encoding: 'utf8' });
const first = run();
const gz = join(root, 'vendor', 'duckdb', 'duckdb-eh.gz.wasm');
ok('an installed package is prepared', first.status === 0 && first.stdout.includes('MB engine in vendor/duckdb'), first.stdout + first.stderr);
ok('the gzipped engine round-trips to the original bytes', existsSync(gz) && gunzipSync(readFileSync(gz)).equals(engine));
ok('the worker script is copied beside it', readFileSync(join(root, 'vendor', 'duckdb', 'duckdb-browser-eh.worker.js'), 'utf8') === '// fake worker\n');

// A newer gzip is left alone even if the engine bytes changed; a newer engine is re-gzipped.
const newer = Buffer.from('newer fake engine bytes '.repeat(64));
writeFileSync(join(dist, 'duckdb-eh.wasm'), newer);
const past = new Date(Date.now() - 60_000);
utimesSync(join(dist, 'duckdb-eh.wasm'), past, past);
run();
ok('a gzip newer than the engine is kept', gunzipSync(readFileSync(gz)).equals(engine));
const future = new Date(Date.now() + 60_000);
utimesSync(join(dist, 'duckdb-eh.wasm'), future, future);
run();
ok('an engine newer than the gzip is re-gzipped', gunzipSync(readFileSync(gz)).equals(newer));

done();
