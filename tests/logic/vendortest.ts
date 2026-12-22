// The vendored files (#314, #315, #930): the document readers and search by meaning load these by name from
// the artifact folder, never from a CDN. The manifest is the contract: a duplicated destination would
// overwrite a file, a path outside vendor/ would break the relative bundle, and each group ships its licence.
import { ok, done } from './_ok';
import { VENDOR } from '../../scripts/vendor.mjs';

const destinations = VENDOR.map(([to]) => to);
const sources = VENDOR.map(([, from]) => from);
const relative = (path: string) =>
  !path.startsWith('/') && !path.includes('\\') && !path.split('/').includes('..') && !path.split('/').includes('');

ok('the manifest is not empty', VENDOR.length > 0);
ok('no destination is copied twice', new Set(destinations).size === destinations.length);
ok(
  'every destination is a relative path under vendor/',
  destinations.every((to) => to.startsWith('vendor/') && relative(to)),
  destinations.filter((to) => !to.startsWith('vendor/') || !relative(to)).join(),
);
ok(
  'every source is relative and stays in its package or the repository',
  sources.every(relative),
  sources.filter((from) => !relative(from)).join(),
);
ok(
  'every pinned hash is a full lowercase SHA-256',
  VENDOR.every((entry) => entry.length === 2 || /^[0-9a-f]{64}$/.test(entry[2])),
);

for (const group of ['pdfjs', 'tesseract', 'onnx', 'minilm']) {
  ok(
    `${group} ships its licence or notice`,
    destinations.some((to) => to.startsWith(`vendor/${group}/`) && /(LICENSE|NOTICE)\.txt$/.test(to)),
  );
}

const required = [
  'vendor/pdfjs/pdf.min.mjs',
  'vendor/pdfjs/pdf.worker.min.mjs',
  'vendor/tesseract/tesseract.min.js',
  'vendor/tesseract/worker-start.js',
  'vendor/tesseract/tesseract-core-simd-lstm.wasm',
  'vendor/tesseract/eng.traineddata.gz.wasm',
  'vendor/onnx/ort.wasm.min.js',
  'vendor/onnx/ort-wasm-simd-threaded.wasm',
  'vendor/minilm/all-MiniLM-L6-v2-int8.onnx.wasm',
  'vendor/minilm/vocab.txt',
];
ok(
  'the files the readers and meaning search load by name are present',
  required.every((to) => destinations.includes(to)),
  required.filter((to) => !destinations.includes(to)).join(),
);
ok(
  'the model and vocabulary bytes stay pinned',
  VENDOR.filter(([to]) => to.startsWith('vendor/minilm/') && !to.endsWith('NOTICE.txt')).every(
    (entry) => entry.length === 3,
  ),
);

done();
