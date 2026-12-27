// Do Python models beat the in-page ones? (#1174, part of #940) On simulated sandbox data, with no credential.
//   node scripts/test-program.mjs pyml input [jobs/out/ml-input.json]
//   python -I jobs/python/automl.py jobs/out/ml-input.json jobs/out/ml-results.json     (writes risk-<book>.onnx beside it)
//   node scripts/test-program.mjs pyml compare [ml-input.json] [ml-results.json]
// Late risk is scored from the ONNX file, run by the ONNX Runtime the app ships, not from what Python said.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type * as Ort from 'onnxruntime-web';
import type { Verdict } from '../../src/kernel/metrics';
import { compareRisk, compareVolume, mlInput, KINDS, mlProblems, riskBooks, topFifth, volumeBooks, type MlInput, type MlResults } from './pymlbooks';

/** One way beside another on the same rows: `change()` decides, these are its words here. */
const SAYS: Record<Verdict, string> = { better: 'clearly better', worse: 'clearly worse', changed: 'different', unclear: 'no clear difference', few: 'too few to say', untested: 'not tested' };
const [mode, a, b] = process.argv.slice(2);
const inFile = a ?? 'jobs/out/ml-input.json';
const outFile = b ?? 'jobs/out/ml-results.json';

if (mode === 'input') {
  const input = mlInput(riskBooks(), volumeBooks());
  mkdirSync(dirname(inFile), { recursive: true });
  writeFileSync(inFile, JSON.stringify(input));
  console.log(`${inFile}: ${input.risk.length} books of shipments, ${input.volume.length} weekly series (simulated)`);
} else if (mode === 'compare') {
  const input = JSON.parse(readFileSync(inFile, 'utf8')) as MlInput;
  const res = JSON.parse(readFileSync(outFile, 'utf8')) as MlResults;
  const risk = riskBooks();
  const volume = volumeBooks();
  if (JSON.stringify(mlInput(risk, volume)) !== JSON.stringify(input)) throw new Error('The input was made by another version of the simulator: make it again.');
  const problems = mlProblems(res, input);
  if (problems.length) throw new Error(`The results cannot be scored:\n${problems.slice(0, 20).map((p) => `  - ${p}`).join('\n')}`);

  // a name in a variable, so the bundler leaves the runtime in node_modules beside its engine
  const runtime = 'onnxruntime-web';
  const ort = (await import(runtime)) as typeof Ort;
  ort.env.wasm.wasmPaths = pathToFileURL(resolve('node_modules/onnxruntime-web/dist')).href + '/';
  ort.env.wasm.numThreads = 1;
  ort.env.logLevel = 'error';
  const scores = new Map<number, number[]>();
  let gap = 0, sameTop = 0, bytes = 0;
  for (const g of res.risk) {
    const file = readFileSync(join(dirname(outFile), g.onnx));
    bytes = Math.max(bytes, file.length);
    const session = await ort.InferenceSession.create(new Uint8Array(file), { logSeverityLevel: 3 });
    const src = input.risk.find((r) => r.book === g.book)!;
    const x = Float32Array.from(src.test.flatMap((i) => src.x[i]));
    const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', x, [src.test.length, src.inputs.length]) });
    const p = out[session.outputNames[1]].data as Float32Array; // two columns: on time, late
    const s = src.test.map((_, i) => p[i * 2 + 1]);
    scores.set(g.book, s);
    s.forEach((v, i) => (gap = Math.max(gap, Math.abs(v - g.scores[i]))));
    const bk = risk.find((r) => r.book === g.book)!;
    const top = (v: number[]) => topFifth(bk, src.test, (_, k) => v[k]).ids.sort().join();
    if (top(s) === top(g.scores)) sameTop++;
  }
  const byKind = [];
  for (const k of Object.keys(KINDS) as (keyof typeof KINDS)[]) byKind.push({ k, r: await compareRisk(risk.filter((x) => x.kind === k), (n) => scores.get(n)!) });
  const vol = new Map(res.volume.map((v) => [v.key, v.made]));
  const v = await compareVolume(volume, (k) => vol.get(k)!);
  const f2 = (x: number) => x.toFixed(2);
  console.log(
    [
      'Python models beside the in-page ones, on simulated sandbox data (not real shipments)',
      '',
      `| | Simple rule | In the page | Python | Python against the page | Python against the simple rule |`,
      `|---|---|---|---|---|---|`,
      ...byKind.map(({ k, r }) => `| Late among the ${r.n} ranked riskiest, ${KINDS[k].label} (more is better) | ${r.simple} | ${r.page} | ${r.python} | ${SAYS[r.pythonVsPage.verdict]} | ${SAYS[r.pythonVsSimple.verdict]} |`),
      `| Volume: average miss, shipments a week (less is better) | ${f2(v.simple)} | ${f2(v.page)} | ${f2(v.python)} | ${SAYS[v.pythonVsPage.verdict]} | ${SAYS[v.pythonVsSimple.verdict]} |`,
      '',
      ...byKind.map(({ k, r }) => `Late risk, ${k}: ${r.perBook.length} books; the page's model against the simple rule: ${SAYS[r.pageVsSimple.verdict]}. By book, simple/page/Python: ${r.perBook.map((x) => `${x.simple}/${x.page}/${x.python} of ${x.n}`).join(', ')}.`),
      `FLAML chose: ${res.risk.map((x) => x.estimator).join(', ')}.`,
      `ONNX in the app's runtime: largest difference from Python ${gap.toExponential(1)}; the same riskiest fifth in ${sameTop} of ${res.risk.length} books; largest file ${Math.ceil(bytes / 1024)} KB.`,
      `Volume: ${res.volumeModel}, ${v.series} series, ${v.made} past forecasts; closer than the page's model on ${v.closer} series, further on ${v.further}.`,
      `Python took ${Math.round(res.seconds)} s.`,
    ].join('\n'),
  );
  if (gap > 0.001) throw new Error('The ONNX model does not give the scores Python gave.');
} else {
  console.error('Usage: pyml input [input.json] | pyml compare [input.json] [results.json]');
  process.exit(2);
}
