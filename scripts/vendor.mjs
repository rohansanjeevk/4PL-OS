// Copies the document readers' files (#314) out of node_modules into <folder>/vendor/, so the page loads them
// from its own folder and never from a CDN: PDF.js and its worker, and Tesseract.js with its worker, its WASM core
// and the English language data. src/kernel/docscan.ts loads them by these paths, only when a document is read.
// Search by meaning (#315) adds ONNX Runtime Web's WebAssembly build and the int8 all-MiniLM-L6-v2 model with its
// vocabulary, which src/kernel/meaningload.ts loads only when a person asks for it. The model's bytes are checked
// against the SHA-256 of the file published on Hugging Face (Xenova/all-MiniLM-L6-v2, onnx/model_int8.onnx).
//   node scripts/vendor.mjs <folder>     (artifact after pnpm build:artifact; public before vite)
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** [served path under the folder, source under node_modules (or in the repository when it starts scripts/), SHA-256 it must have] */
export const VENDOR = [
  ['vendor/pdfjs/pdf.min.mjs', 'pdfjs-dist/build/pdf.min.mjs'],
  ['vendor/pdfjs/pdf.worker.min.mjs', 'pdfjs-dist/build/pdf.worker.min.mjs'],
  ['vendor/pdfjs/LICENSE.txt', 'pdfjs-dist/LICENSE'],
  ['vendor/tesseract/tesseract.min.js', 'tesseract.js/dist/tesseract.min.js'],
  ['vendor/tesseract/worker.min.js', 'tesseract.js/dist/worker.min.js'],
  // starts worker.min.js and sends its request for the model to the .wasm name below (#326)
  ['vendor/tesseract/worker-start.js', 'scripts/vendor/tesseract-worker.js'],
  // the LSTM engine only, SIMD build only: a small loader and its binary WebAssembly, which the loader fetches from its own
  // folder by this name (#336; the .wasm.js builds carry it as base64, a third larger). The non-SIMD core is left out to
  // keep the folder under the 64 MiB publish limit (#355): without SIMD, docscan.ts asks for the details by hand
  ['vendor/tesseract/tesseract-core-simd-lstm.js', 'tesseract.js-core/tesseract-core-simd-lstm.js'],
  ['vendor/tesseract/tesseract-core-simd-lstm.wasm', 'tesseract.js-core/tesseract-core-simd-lstm.wasm'],
  // tessdata "best_int" English, the model the LSTM engine reads (2.9 MB gzipped)
  // named .wasm: the artifact service refuses .gz files (#326); docscan.ts fetches it and hands Tesseract the bytes
  ['vendor/tesseract/eng.traineddata.gz.wasm', '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'],
  ['vendor/tesseract/LICENSE.txt', 'tesseract.js/LICENSE.md'],
  // ONNX Runtime Web: the WebAssembly-only build (sets window.ort), its loader and the SIMD WebAssembly (14.2 MiB)
  ['vendor/onnx/ort.wasm.min.js', 'onnxruntime-web/dist/ort.wasm.min.js'],
  ['vendor/onnx/ort-wasm-simd-threaded.mjs', 'onnxruntime-web/dist/ort-wasm-simd-threaded.mjs'],
  ['vendor/onnx/ort-wasm-simd-threaded.wasm', 'onnxruntime-web/dist/ort-wasm-simd-threaded.wasm'],
  ['vendor/onnx/LICENSE.txt', 'scripts/licences/onnxruntime-web.txt'], // the package carries no licence file
  // the looks' typefaces (#1506, src/assets/lookfonts): Anek Latin, Alegreya Sans, Rozha One, Archivo, SIL Open Font License 1.1
  ['vendor/lookfonts/LICENSE.txt', 'scripts/licences/lookfonts.txt'],
  // all-MiniLM-L6-v2, int8 (21.9 MiB), the same bytes as Hugging Face's Xenova/all-MiniLM-L6-v2 onnx/model_int8.onnx;
  // named .wasm because the artifact service refuses file types it does not know (#326); meaningload.ts fetches the bytes
  ['vendor/minilm/all-MiniLM-L6-v2-int8.onnx.wasm', '@clay-design-system/embeddings/model/all-MiniLM-L6-v2-q8.onnx', 'afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1'],
  ['vendor/minilm/vocab.txt', '@clay-design-system/embeddings/model/vocab.txt', '07eced375cec144d27c900241f3e339478dec958f92fddbc551f295c992038a3'],
  ['vendor/minilm/NOTICE.txt', '@clay-design-system/embeddings/model/NOTICE'],
];

export function copyVendor(folder, root = process.cwd()) {
  let bytes = 0;
  for (const [to, from, sha] of VENDOR) {
    const src = from.startsWith('scripts/') ? join(root, from) : join(root, 'node_modules', from);
    if (!existsSync(src)) throw new Error(`${from} not found: run pnpm install`);
    if (sha && createHash('sha256').update(readFileSync(src)).digest('hex') !== sha) throw new Error(`${from} is not the published file (SHA-256 differs)`);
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
  console.log(`${VENDOR.length} vendored files (document readers, search by meaning) copied to ${folder}/vendor (${(bytes / 1048576).toFixed(1)} MB)`);
}
