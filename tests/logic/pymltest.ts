// Python models beside the in-page ones (#1174): Python is given no held-back answer, results that do not fit the
// input are refused, and the scoring calls a model better when it is and not when it is not.
import { ok, done } from './_ok';
import { compareRisk, compareVolume, missesOf, mlInput, mlProblems, riskBook, volumeBooks, type MlResults } from '../program/pymlbooks';
import { GAP } from '../../src/kernel/work/mlets';

const books = [1, 2, 3].map((n) => riskBook('steady', n));
const series = volumeBooks().filter((s) => s.key.startsWith('1|client'));
const input = mlInput(books, series);
const b = input.risk[0];
ok('no held-back shipment carries its answer', input.risk.every((r) => r.test.length > 50 && r.test.every((i) => r.y[i] === null)));
ok('every training shipment does', input.risk.every((r) => r.train.every((i) => r.y[i] === 0 || r.y[i] === 1)));
ok('tuning uses training shipments only, each once', new Set([...b.innerTrain, ...b.innerTest]).size === b.innerTrain.length + b.innerTest.length && [...b.innerTrain, ...b.innerTest].every((i) => b.train.includes(i)));
ok('a busier book is another book', riskBook('busier', 1).book !== books[0].book && riskBook('busier', 1).t.rows.length > books[0].t.rows.length);

const good: MlResults = {
  version: 1, workspace: 'sandbox', simulated: true, seconds: 1, volumeModel: 'test',
  risk: input.risk.map((r) => ({ book: r.book, estimator: 'lgbm', onnx: `risk-${r.book}.onnx`, scores: r.test.map(() => 0.5) })),
  volume: series.map((s) => ({ key: s.key, made: s.origins.map(() => [1, 1, 1, 1]) })),
};
ok('results that fit are accepted', mlProblems(good, input).length === 0, mlProblems(good, input).join());
ok('results not marked simulated are refused', mlProblems({ ...good, simulated: false as unknown as true }, input).length === 1);
ok('a missing score is refused', mlProblems({ ...good, risk: good.risk.map((r) => ({ ...r, scores: r.scores.slice(1) })) }, input).length === 3);
ok('a model file outside the folder is refused', mlProblems({ ...good, risk: good.risk.map((r) => ({ ...r, onnx: '../x.onnx' })) }, input).length === 3);
ok('a negative or missing week is refused', mlProblems({ ...good, volume: good.volume.map((v) => ({ ...v, made: v.made.map(() => [1, 1, 1, -1]) })) }, input).length === series.length && mlProblems({ ...good, volume: [] }, input).length === series.length);

// a way that knows the answer is clearly better, one that has it backwards is clearly worse
const knows = (sign: 1 | -1) => (n: number) => {
  const k = books.find((x) => x.book === n)!;
  return input.risk.find((r) => r.book === n)!.test.map((i) => (k.t.rows[i].late === (sign === 1) ? 1 : 0));
};
const right = await compareRisk(books, knows(1));
const wrong = await compareRisk(books, knows(-1));
ok('knowing the answer finds every late one it has room for', right.python === right.n && right.pythonVsPage.delta! >= 0);
ok('having it backwards is called worse than the page and the simple rule', wrong.pythonVsPage.verdict === 'worse' && wrong.pythonVsSimple.verdict === 'worse');
const s0 = series[0];
ok('a miss is counted on the weeks after the gap', missesOf(s0, s0.origins.map((t) => s0.y.slice(t + GAP, t + GAP + 4))).every((m) => m === 0));
const exact = await compareVolume(series, (k) => { const s = series.find((x) => x.key === k)!; return s.origins.map((t) => s.y.slice(t + GAP, t + GAP + 4)); });
ok('an exact volume forecast is called better, on every series', exact.python === 0 && exact.pythonVsPage.verdict === 'better' && exact.closer === series.length);
done();
