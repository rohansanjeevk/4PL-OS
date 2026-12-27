// Makes the by-hand graphics check (#1415) as one file that opens in any browser, on any machine:
//   node scripts/graphics-check.mjs [file]      → test-results/graphics-check.html
// What to look for is on the page. It is not part of the app or the artifact.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { build } from 'esbuild';

const out = process.argv[2] ?? 'test-results/graphics-check.html';
const { outputFiles } = await build({ entryPoints: ['tests/graphics/check.ts'], bundle: true, minify: true, format: 'esm', write: false, alias: { '@': './src' }, logLevel: 'error' });
const script = outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, readFileSync('tests/graphics/check.html', 'utf8').replace('/*SCRIPT*/', () => script));
console.log(`${out}: ${Math.round(Buffer.byteLength(script) / 1024)} KB of script`);
