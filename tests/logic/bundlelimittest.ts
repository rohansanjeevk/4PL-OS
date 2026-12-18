// The 64 MiB publish limit (#357): scripts/check-bundle.mjs fails an artifact folder whose files add up to more than
// the artifact service takes in one publish, and names the largest files.
import { ok, done } from './_ok';
import { readFileSync } from 'node:fs';
import { folderOverLimit, MAX_FOLDER_BYTES } from '../../scripts/bundle-limit.mjs';

const MiB = 1024 * 1024;
ok('the limit is 64 MiB, 67,108,864 bytes', MAX_FOLDER_BYTES === 67_108_864);

const under = folderOverLimit([
  { name: 'index.html', size: 2 * MiB },
  { name: 'vendor/onnx/ort-wasm-simd-threaded.wasm', size: 14 * MiB },
  { name: 'vendor/minilm/all-MiniLM-L6-v2-int8.onnx.wasm', size: 22 * MiB },
]);
ok('a folder under the limit passes, with its total and headroom', !under.over && under.total === 38 * MiB && under.headroom === 26 * MiB);

const exact = folderOverLimit([{ name: 'a.wasm', size: 32 * MiB }, { name: 'b.wasm', size: 32 * MiB }]);
ok('exactly 64 MiB is allowed', !exact.over && exact.headroom === 0);
ok('one byte more is over', folderOverLimit([{ name: 'a.wasm', size: 32 * MiB }, { name: 'b.wasm', size: 32 * MiB + 1 }]).over);

const files = Array.from({ length: 8 }, (_, i) => ({ name: `f${i}.wasm`, size: (i + 5) * MiB }));
const over = folderOverLimit(files);
ok('a folder over the limit fails, with how far over', over.over && over.total === 68 * MiB && over.headroom === -4 * MiB);
ok('the largest files are named, biggest first, five by default', over.largest.map((f) => f.name).join() === 'f7.wasm,f6.wasm,f5.wasm,f4.wasm,f3.wasm');
ok('the input is not reordered', files[0].name === 'f0.wasm');
ok('a smaller limit and count can be given', folderOverLimit(files, 10 * MiB, 2).over && folderOverLimit(files, 10 * MiB, 2).largest.length === 2);
ok('an empty folder is 0 bytes and under', !folderOverLimit([]).over && folderOverLimit([]).total === 0);

const script = readFileSync('scripts/check-bundle.mjs', 'utf8');
ok('check:bundle applies the limit to every file in the folder', /folderOverLimit\(files\.map/.test(script) && /problems\.push/.test(script.slice(script.indexOf('folder.over'))));
ok('check:bundle prints the headroom when it passes', /under the 64 MiB limit/.test(script));

done();
