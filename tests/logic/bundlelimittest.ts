// The artifact folder's size limits (#357, #361): one publish call takes at most 64 MiB, so the folder goes up in parts
// (publishPlan), and check:bundle fails a folder over our own folder budget, naming the largest files.
import { ok, done } from './_ok';
import { readFileSync } from 'node:fs';
import { BATCH_BYTES, FIRST_SCREEN_BUDGET, FOLDER_BUDGET, PUBLISH_CALL_BYTES, firstScreenOverLimit, folderOverLimit, isHashed, publishPlan } from '../../scripts/bundle-limit.mjs';

const MiB = 1024 * 1024;
ok('one call takes 64 MiB; a planned call holds at most 60 MiB', PUBLISH_CALL_BYTES === 64 * MiB && BATCH_BYTES === 60 * MiB);
ok('the folder budget is 150 MiB, below the 167 MB tested', FOLDER_BUDGET === 150 * MiB && FOLDER_BUDGET < 167_000_000);

const under = folderOverLimit([{ name: 'index.html', size: 2 * MiB }, { name: 'x.1a2b3c4d.wasm', size: 70 * MiB }]);
ok('a folder over one call but under the budget passes', !under.over && under.total === 72 * MiB && under.headroom === 78 * MiB);
ok('exactly the budget is allowed, one byte more is over', !folderOverLimit([{ name: 'a', size: FOLDER_BUDGET }]).over && folderOverLimit([{ name: 'a', size: FOLDER_BUDGET + 1 }]).over);
const files8 = Array.from({ length: 8 }, (_, i) => ({ name: `f${i}.wasm`, size: (i + 5) * MiB }));
ok('the largest files are named, biggest first, five by default', folderOverLimit(files8, 10 * MiB).largest.map((f) => f.name).join() === 'f7.wasm,f6.wasm,f5.wasm,f4.wasm,f3.wasm');
ok('the input is not reordered', files8[0].name === 'f0.wasm');

// the first screen's budget (#1044): what index.html loads before anything is drawn
ok('the first-screen budget is 1,820 KB', FIRST_SCREEN_BUDGET === 1820 * 1024);
const fs1 = firstScreenOverLimit([{ name: 'index.html', size: 2000 }, { name: 'main.1a2b3c4d.js', size: FIRST_SCREEN_BUDGET - 2000 }]);
ok('exactly the first-screen budget passes', !fs1.over && fs1.headroom === 0 && fs1.largest[0].name === 'main.1a2b3c4d.js');
const fs2 = firstScreenOverLimit([{ name: 'index.html', size: 2001 }, { name: 'main.1a2b3c4d.js', size: FIRST_SCREEN_BUDGET - 2000 }, { name: 'a.css', size: 10 }]);
ok('one byte over the first-screen budget fails and names the largest files', fs2.over && fs2.headroom === -11 && fs2.largest.map((f) => f.name).join() === 'main.1a2b3c4d.js,index.html,a.css');
ok('a smaller limit can be passed', firstScreenOverLimit([{ name: 'x', size: 11 }], 10).over);

ok('hashed names are told apart', isHashed('Ask.dfe0d1a9.js') && isHashed('truck.drc.8f8cd346.wasm') && !isHashed('vendor/onnx/ort.wasm.min.js') && !isHashed('index.html'));

const folder = [
  { name: 'index.html', size: 1000 },
  { name: 'main.1a2b3c4d.js', size: 2 * MiB },
  { name: 'duckdb.aaaaaaaa.wasm', size: 31 * MiB },
  { name: 'highs.bbbbbbbb.wasm', size: 4 * MiB },
  { name: 'big.cccccccc.wasm', size: 30 * MiB },
  { name: 'vendor/minilm/model.onnx.wasm', size: 22 * MiB },
  { name: 'vendor/onnx/ort.wasm', size: 12 * MiB },
];
const plan = publishPlan(folder, ['index.html', 'main.00000000.js', 'vendor/onnx/ort.wasm']);
const size = (b: { size: number }[]) => b.reduce((a, f) => a + f.size, 0);
ok('every call is within 60 MiB', plan.batches.every((b) => size(b) <= BATCH_BYTES), plan.batches.map((b) => size(b) / MiB).join());
ok('every file is in exactly one call', plan.batches.flat().length === folder.length && new Set(plan.batches.flat().map((f) => f.name)).size === folder.length);
const last = plan.batches[plan.batches.length - 1];
ok('index.html is in the last call', last.some((f) => f.name === 'index.html') && !plan.batches.slice(0, -1).flat().some((f) => f.name === 'index.html'));
ok('the unhashed files go with it when they fit', last.some((f) => f.name === 'vendor/onnx/ort.wasm') && last.some((f) => f.name === 'vendor/minilm/model.onnx.wasm'));
ok('earlier calls hold only hashed files here', plan.batches.slice(0, -1).flat().every((f) => isHashed(f.name)));
ok('stale files are listed to remove, and kept ones are not', plan.remove.join() === 'main.00000000.js');
ok('a file larger than a call is reported', !publishPlan([{ name: 'x.wasm', size: 61 * MiB }]).fits);

const crowded = Array.from({ length: 300 }, (_, i) => ({ name: `s${i}.0000${String(i).padStart(4, '0')}.js`, size: 1000 }));
ok('at most 256 files a call', publishPlan(crowded).batches.every((b) => b.length <= 256));
const heavyLast = publishPlan([{ name: 'index.html', size: 10 }, { name: 'vendor/a.wasm', size: 40 * MiB }, { name: 'vendor/b.wasm', size: 40 * MiB }]);
ok('unhashed files that do not fit with index.html move to an earlier call', heavyLast.batches.length === 2 && heavyLast.batches.every((b) => size(b) <= BATCH_BYTES));

const script = readFileSync('scripts/check-bundle.mjs', 'utf8');
ok('check:bundle applies the budget to every file in the folder', /folderOverLimit\(files\.map/.test(script) && /problems\.push/.test(script.slice(script.indexOf('folder.over'))));
ok('check:bundle prints the headroom and the number of calls', /folder budget/.test(script) && /publish calls/.test(script));

done();
