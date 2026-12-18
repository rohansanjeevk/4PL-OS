// Copies the document readers' files (#314) out of node_modules into <folder>/vendor/, so the page loads them
// from its own folder and never from a CDN: PDF.js and its worker, and Tesseract.js with its worker, its WASM core
// and the English language data. src/kernel/docscan.ts loads them by these paths, only when a document is read.
//   node scripts/vendor.mjs <folder>     (artifact after pnpm build:artifact; public before vite)
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** [served path under the folder, source under node_modules] */
export const VENDOR = [
  ['vendor/pdfjs/pdf.min.mjs', 'pdfjs-dist/build/pdf.min.mjs'],
  ['vendor/pdfjs/pdf.worker.min.mjs', 'pdfjs-dist/build/pdf.worker.min.mjs'],
  ['vendor/pdfjs/LICENSE.txt', 'pdfjs-dist/LICENSE'],
  ['vendor/tesseract/tesseract.min.js', 'tesseract.js/dist/tesseract.min.js'],
  ['vendor/tesseract/worker.min.js', 'tesseract.js/dist/worker.min.js'],
  // starts worker.min.js and sends its request for the model to the .wasm name below (#326)
  ['vendor/tesseract/worker-start.js', 'scripts/vendor/tesseract-worker.js'],
  // the LSTM engine only, with and without SIMD (docscan.ts picks one); the WASM is inside each .wasm.js
  ['vendor/tesseract/tesseract-core-simd-lstm.wasm.js', 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js'],
  ['vendor/tesseract/tesseract-core-lstm.wasm.js', 'tesseract.js-core/tesseract-core-lstm.wasm.js'],
  // tessdata "best_int" English, the model the LSTM engine reads (2.9 MB gzipped)
  // named .wasm: the artifact service refuses .gz files (#326); docscan.ts fetches it and hands Tesseract the bytes
  ['vendor/tesseract/eng.traineddata.gz.wasm', '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'],
  ['vendor/tesseract/LICENSE.txt', 'tesseract.js/LICENSE.md'],
];

export function copyVendor(folder, root = process.cwd()) {
  let bytes = 0;
  for (const [to, from] of VENDOR) {
    const src = from.startsWith('scripts/') ? join(root, from) : join(root, 'node_modules', from);
    if (!existsSync(src)) throw new Error(`${from} not found: run pnpm install`);
    const dest = join(folder, to);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(src, dest);
    bytes += statSync(dest).size;
  }
  return bytes;
}

// run as a script (not when a test imports VENDOR, which may bundle this file with others)
if (/vendor\.mjs$/.test(process.argv[1] ?? '') && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const folder = process.argv[2];
  if (!folder) {
    console.error('usage: node scripts/vendor.mjs <folder>');
    process.exit(1);
  }
  const bytes = copyVendor(folder);
  console.log(`${VENDOR.length} document reader files copied to ${folder}/vendor (${(bytes / 1048576).toFixed(1)} MB)`);
}
