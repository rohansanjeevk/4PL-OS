// The practice books and the scoring for the comparison of Python models with the in-page ones (#1174). Simulated
// sandbox data only. Python never scores itself: it is given no held-back answer, and what it returns is scored here
// with the app's own measures, beside the in-page engine on the same rows.
import { creationEvent, dueEvents, makePlan } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { buildRisk, RISK_INPUTS, riskJob, type RiskTable } from '../../src/kernel/mlrisk';
import { volumeSeries, type VolumeKind } from '../../src/kernel/mlvolume';
import { fitRisk, splitByTime } from '../../src/kernel/work/mlforest';
import { fitVolume, GAP, H, MAX_TESTS, MIN_FIT } from '../../src/kernel/work/mlets';
import { change, RISK_FOUND, riskRows, VOLUME_MISS, volumeRows } from '../../src/kernel/metrics';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

export const ML_VERSION = 1;
export const ML_NOW = Date.UTC(2026, 11, 22, 14);
/** Two kinds of book, twelve of each. The first six steady ones are those the ML bench was measured on (#936). */
export const KINDS = {
  steady: { label: 'six months at an even pace', recentDays: 0 },
  busier: { label: 'the last two months busier than the four before', recentDays: 60 },
} as const;
export type BookKind = keyof typeof KINDS;
export const BOOKS_EACH = 12;
/** the first three are those the volume question was measured on (#938) */
const VOLUME_BOOKS = [1, 2, 3, 4, 5, 6];
const LEAD_D = 7;
const SEED = 1;

const ship = (i: number, seed: number, days: number): ShipmentState => {
  const { id, plan, createdAt } = makePlan(i, seed, ML_NOW, days);
  const c = creationEvent(id, plan, createdAt);
  return project([c, ...dueEvents(project([c], ML_NOW).get(id)!, new Set(), ML_NOW)], ML_NOW).get(id)!;
};
const many = (n: number, seed: number, days: number) => Array.from({ length: n }, (_, i) => ship(i, seed, days));

export interface RiskBook {
  book: number;
  kind: BookKind;
  t: RiskTable;
  ships: Map<string, ShipmentState>;
}
/** 400 shipments over six months, and 200 more: created today and open in a steady book, over the last two months in a busier one. */
export function riskBook(kind: BookKind, n: number): RiskBook {
  const ships = [...many(400, n * 7919, 180), ...many(200, n * 104729, KINDS[kind].recentDays)];
  const t = buildRisk({ ships, now: ML_NOW, leadD: LEAD_D, project: (e: KernelEvent[], at: number) => [...project(e, ML_NOW, at).values()][0] });
  return { book: kind === 'steady' ? n : 100 + n, kind, t, ships: new Map(ships.map((s) => [s.id, s])) };
}
export const riskBooks = (each = BOOKS_EACH): RiskBook[] => (Object.keys(KINDS) as BookKind[]).flatMap((k) => Array.from({ length: each }, (_, i) => riskBook(k, i + 1)));
/** What Python gets for one book: the page's own split, and no answer for a held-back shipment. */
export function riskInput({ book, t }: RiskBook) {
  const { train, test } = splitByTime(t.rows.map((r) => r.at), t.rows.map((r) => r.knownAt));
  const inner = splitByTime(train.map((i) => t.rows[i].at), train.map((i) => t.rows[i].knownAt));
  const held = new Set(test);
  return {
    book,
    inputs: RISK_INPUTS.map((i) => i.id),
    seed: SEED,
    x: t.rows.map((r) => r.x),
    y: t.rows.map((r, i) => (held.has(i) ? null : r.late ? 1 : 0)),
    train,
    test,
    innerTrain: inner.train.map((i) => train[i]),
    innerTest: inner.test.map((i) => train[i]),
  };
}
export interface VolumeBookSeries {
  key: string;
  y: number[];
  /** a forecast is made after this many weeks, seeing only those weeks: the dates fitVolume tests on */
  origins: number[];
}
export function volumeBooks(): VolumeBookSeries[] {
  return VOLUME_BOOKS.flatMap((book) => {
    const ships = many(600, book * 7919, 180);
    return (['lane', 'client', 'site'] as VolumeKind[]).flatMap((kind) =>
      volumeSeries(ships, kind, ML_NOW).filter((s) => !s.short).map((s) => {
        const last = s.y.length - GAP - H;
        const first = Math.max(MIN_FIT, last - MAX_TESTS + 1);
        return { key: `${book}|${kind}|${s.key}`, y: s.y, origins: Array.from({ length: last - first + 1 }, (_, i) => first + i) };
      }),
    );
  });
}
export interface MlInput {
  version: number;
  workspace: 'sandbox';
  simulated: true;
  gap: number;
  ahead: number;
  risk: ReturnType<typeof riskInput>[];
  volume: VolumeBookSeries[];
}
export const mlInput = (risk: RiskBook[], volume: VolumeBookSeries[]): MlInput => ({ version: ML_VERSION, workspace: 'sandbox', simulated: true, gap: GAP, ahead: H, risk: risk.map(riskInput), volume });

export interface MlResults {
  version: number;
  workspace: 'sandbox';
  simulated: true;
  seconds: number;
  risk: { book: number; estimator: string; onnx: string; scores: number[] }[];
  volumeModel: string;
  /** per series, per origin, the forecast weeks after the gap */
  volume: { key: string; made: number[][] }[];
}
/** What is wrong with the results, or nothing. */
export function mlProblems(r: MlResults, input: MlInput): string[] {
  const out: string[] = [];
  if (r?.version !== ML_VERSION || r.workspace !== 'sandbox' || r.simulated !== true) return ['not results from simulated sandbox data'];
  for (const b of input.risk) {
    const g = r.risk.find((x) => x.book === b.book);
    if (!g) out.push(`book ${b.book} has no scores`);
    else if (g.scores.length !== b.test.length || !g.scores.every((s) => Number.isFinite(s) && s >= 0 && s <= 1)) out.push(`book ${b.book}: one score from 0 to 1 for each held-back shipment is needed`);
    else if (!/^risk-\d+\.onnx$/.test(g.onnx)) out.push(`book ${b.book}: unexpected model file name`);
  }
  const vol = new Map(r.volume.map((v) => [v.key, v.made]));
  for (const s of input.volume) {
    const made = vol.get(s.key);
    if (!made || made.length !== s.origins.length || !made.every((f) => f.length === input.ahead && f.every((v) => Number.isFinite(v) && v >= 0))) out.push(`${s.key}: ${input.ahead} weeks, none below zero, are needed from each past date`);
  }
  return out;
}

type Rows = ReturnType<typeof riskRows>;
/** The fifth ranked riskiest, ranked as judgeRisk ranks them. */
export function topFifth(b: RiskBook, test: number[], score: (row: number, k: number) => number): { ids: string[]; rows: Rows } {
  const ranked = test.map((row, k) => ({ r: b.t.rows[row], s: score(row, k) })).sort((p, q) => q.s - p.s || (p.r.sid < q.r.sid ? -1 : 1)).slice(0, Math.round(test.length * 0.2));
  return { ids: ranked.map((x) => x.r.sid), rows: riskRows(ranked.map((x) => ({ s: b.ships.get(x.r.sid)!, late: x.r.late }))) };
}
const lateIn = (r: Rows) => r.filter((x) => !x.onTime).length;

export async function compareRisk(books: RiskBook[], python: (book: number) => number[]) {
  const all = { simple: [] as Rows, page: [] as Rows, python: [] as Rows };
  const perBook: { book: number; n: number; simple: number; page: number; python: number }[] = [];
  for (const b of books) {
    const fit = await fitRisk(riskJob(b.t, SEED));
    const test = fit.test.map((p) => p.row);
    const py = python(b.book);
    const top = { simple: topFifth(b, test, (row) => b.t.rows[row].simple).rows, page: topFifth(b, test, (_, k) => fit.test[k].score).rows, python: topFifth(b, test, (_, k) => py[k]).rows };
    for (const k of ['simple', 'page', 'python'] as const) all[k].push(...top[k]);
    perBook.push({ book: b.book, n: top.page.length, simple: lateIn(top.simple), page: lateIn(top.page), python: lateIn(top.python) });
  }
  return { n: all.page.length, simple: lateIn(all.simple), page: lateIn(all.page), python: lateIn(all.python), pythonVsPage: change(RISK_FOUND, all.python, all.page), pythonVsSimple: change(RISK_FOUND, all.python, all.simple), pageVsSimple: change(RISK_FOUND, all.page, all.simple), perBook };
}
/** Each past forecast's average miss over the weeks it covers. */
export const missesOf = (s: VolumeBookSeries, made: number[][]) => made.map((f, i) => f.reduce((a, v, h) => a + Math.abs(s.y[s.origins[i] + GAP + h] - v), 0) / f.length);

export async function compareVolume(series: VolumeBookSeries[], python: (key: string) => number[][]) {
  const all = { simple: [] as number[], page: [] as number[], python: [] as number[] };
  let closer = 0, further = 0;
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  for (const s of series) {
    const fit = await fitVolume(s.y);
    const way = (id: string) => fit.methods.find((m) => m.method === id)?.past.map((p) => p.map((w) => w.mid));
    const avg = missesOf(s, way('average')!);
    const page = way('ets');
    const ets = page ? missesOf(s, page) : avg; // where no form fits, the page uses the average
    const py = missesOf(s, python(s.key));
    all.simple.push(...avg);
    all.page.push(...ets);
    all.python.push(...py);
    const d = mean(py) - mean(ets);
    if (d < -1e-9) closer++;
    else if (d > 1e-9) further++;
  }
  const cmp = (a: number[], b: number[]) => change(VOLUME_MISS, volumeRows(a), volumeRows(b));
  return { series: series.length, made: all.page.length, simple: mean(all.simple), page: mean(all.page), python: mean(all.python), pythonVsPage: cmp(all.python, all.page), pythonVsSimple: cmp(all.python, all.simple), closer, further };
}
