// Prepares DuckDB for the workbench (#312): its engine file (about 36 MB) is over the 32 MiB a published artifact
// file may be, so it ships gzipped (about 8 MB) and the browser unpacks it with DecompressionStream. Writes
// vendor/duckdb/ (not committed): duckdb-eh.gz.wasm and the engine's worker script. Runs after pnpm install.
import { createGzip, constants } from 'node:zlib';
import { createReadStream, createWriteStream, copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';

const require = createRequire(import.meta.url);
let dist;
try {
  dist = dirname(require.resolve('@duckdb/duckdb-wasm/dist/duckdb-eh.wasm'));
} catch {
  console.log('prepare-duckdb: @duckdb/duckdb-wasm not installed; skipped');
  process.exit(0);
}
const out = join(dirname(new URL(import.meta.url).pathname), '..', 'vendor', 'duckdb');
mkdirSync(out, { recursive: true });
const src = join(dist, 'duckdb-eh.wasm');
const gz = join(out, 'duckdb-eh.gz.wasm');
if (!existsSync(gz) || statSync(gz).mtimeMs < statSync(src).mtimeMs) {
  await pipeline(createReadStream(src), createGzip({ level: constants.Z_BEST_COMPRESSION }), createWriteStream(gz));
}
copyFileSync(join(dist, 'duckdb-browser-eh.worker.js'), join(out, 'duckdb-browser-eh.worker.js'));
console.log(`prepare-duckdb: ${Math.round(statSync(gz).size / 1048576)} MB engine in vendor/duckdb`);
