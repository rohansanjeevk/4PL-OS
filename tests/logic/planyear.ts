// One plan through a practice year (#1453): the same company, seeds and months, planned step by step and by the one plan.
// Prints; asserts nothing. Everything is simulated.
//   pnpm check planyear                        company 1, first quarter, both ways (about four minutes)
//   PLANYEAR='from=101,seeds=8,q=1+2+3+4' …    more companies, and which quarters. A quarter is 13 weeks of orders and six more
//                                              weeks for the last to arrive; it starts with no history. The time a run takes
//                                              grows much faster than its days, so a year is run as its four quarters
//   days=365,orders=322                        one unbroken run instead of a quarter
//   ways=today|plan  futures=8 (hold loads for expected orders)  expect=0  waits=0  sooner=7  world=rough  lead=2  per=40  ships=8  secs=6      the other settings
import { isMainThread, MessageChannel, parentPort, receiveMessageOnPort, Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { figuresOf, solveBook, type Built } from '../../src/kernel/oneplan';
import { plannedWorld, yearBook, yearFigures, YEAR, type Holder, type Planner, type YearFigures, type YearWay } from '../../src/kernel/planyear';
import { worthHolding, type Later, type Ready } from '../../src/kernel/planahead';
import { solveMip } from '../../src/kernel/optimise';
import { runCompany } from '../../src/kernel/company/run';
import type { Roughness, RunSettings } from '../../src/kernel/company/contract';
import { WEEK } from '../../src/kernel/allocation';

const opt = Object.fromEntries((process.env.PLANYEAR ?? '').split(',').filter(Boolean).map((x) => x.split('='))) as Record<string, string>;
const num = (k: string, d: number) => Number(opt[k] ?? d);

if (!isMainThread) {
  // the solver, in a thread of its own: it loads and runs asynchronously, and a run may not wait for a promise
  parentPort!.on('message', async ({ built, futures, loads, seconds, port, flag }) => {
    try {
      port.postMessage({ got: futures ? await worthHolding(futures as Built[], loads as Ready[], { seconds, solve: solveMip }) : await solveBook(built as Built, { seconds }) });
    } catch (e) {
      port.postMessage({ error: String((e as Error).stack ?? e) });
    }
    Atomics.store(flag, 0, 1);
    Atomics.notify(flag, 0);
  });
} else {
  const secs = num('secs', 6);
  const worker = new Worker(fileURLToPath(import.meta.url));
  const ask = <T,>(what: object): T => {
    const flag = new Int32Array(new SharedArrayBuffer(4));
    const { port1, port2 } = new MessageChannel();
    worker.postMessage({ ...what, port: port2, flag }, [port2]);
    Atomics.wait(flag, 0, 0);
    const p = receiveMessageOnPort(port1)!.message as { got: T; error?: string };
    port1.close();
    if (p.error) throw new Error(p.error);
    return p.got;
  };
  const holder: Holder = (futures, loads) => ask<Later[]>({ futures, loads, seconds: 2 });
  const onePlan: Planner = (built) => {
    const p = ask<Awaited<ReturnType<typeof solveBook>>>({ built, seconds: secs });
    return { loads: p.loads, todayInr: p.today.figures.totalInr, planInr: p.figures.totalInr, gap: p.gap, method: p.method };
  };
  const stepByStep: Planner = (built) => {
    const inr = figuresOf(built.book, built.today).totalInr;
    return { loads: built.today, todayInr: inr, planInr: inr, gap: null, method: 'step by step' };
  };
  const ways = (opt.ways === 'plan' ? ['one plan'] : opt.ways === 'today' ? ['today'] : ['today', 'one plan']) as YearWay[];
  const total = new Map<string, YearFigures>();
  for (let seed = num('from', 1); seed < num('from', 1) + num('seeds', 1); seed++)
    for (const q of (opt.q ?? '1').split('+').map(Number))
      for (const way of ways) {
        const y = { ...YEAR, perWeek: num('per', YEAR.perWeek), orderDays: num('orders', YEAR.orderDays), leadD: num('lead', YEAR.leadD), waits: opt.waits !== '0', soonerD: num('sooner', 0), firstWeek: (q - 1) * 13, futures: num('futures', 0), expect: opt.expect !== '0', margin: num('margin', YEAR.margin), expectD: num('expectD', YEAR.expectD), lateMore: num('latemore', YEAR.lateMore) };
        const s: RunSettings = { seed, start: Date.UTC(2027, 0, 4) + (q - 1) * 13 * WEEK, days: num('days', y.orderDays + 43), stepH: 6, size: { clients: 4, lanes: 8, shipmentsPerWeek: num('ships', 8) }, decider: { kind: 'rules' }, world: (opt.world ?? 'ordinary') as Roughness, approver: { hours: [9, 18], delayH: 4, minutesEach: 5, assumes: 'about five minutes a decision; not measured', errorRate: 0.05, perDay: 40 } };
        const book = yearBook(seed, s.start, y);
        const w = plannedWorld(book, y, way === 'today' ? stepByStep : onePlan, way === 'today' ? undefined : holder);
        const t0 = performance.now();
        const run = runCompany(s, undefined, { makeWorld: w.makeWorld });
        const f = yearFigures(run, book, w);
        const sum = (g: (r: (typeof w.rounds)[number]) => number) => w.rounds.reduce((a, r) => a + g(r), 0);
        const n = Math.max(1, w.rounds.length);
        console.log(JSON.stringify({ seed, q, way, world: s.world, days: s.days, ...f, broken: f.broken.length, why: [...new Set(f.broken)].slice(0, 5), rounds: w.rounds.length, held: sum((r) => r.held), open: +(sum((r) => r.open) / n).toFixed(1), eachDaySaving: +(100 * (1 - sum((r) => r.planInr) / Math.max(1, sum((r) => r.todayInr)))).toFixed(2), expFreight: Math.round(sum((r) => r.expected.freightInr)), expLate: Math.round(sum((r) => r.expected.latenessInr)), gap: +((100 * sum((r) => r.gap ?? 0)) / n).toFixed(2), unsolved: way === 'today' ? 0 : w.rounds.filter((r) => r.method !== 'solver').length, events: run.log.length, secs: Math.round((performance.now() - t0) / 1000) }));
        const k = `${seed}|${way}`;
        const was = total.get(k);
        total.set(k, was ? (Object.fromEntries(Object.entries(f).map(([a, v]) => [a, Array.isArray(v) ? [...v, ...was.broken] : v + (was[a as 'late'] as number)])) as unknown as YearFigures) : f);
      }
  await worker.terminate();
  if (ways.length === 2) {
    // each company's saving over all its quarters, and the 95% range over companies (Student's t)
    const seeds = [...new Set([...total.keys()].map((k) => k.split('|')[0]))];
    const T95 = [0, 12.71, 4.3, 3.18, 2.78, 2.57, 2.45, 2.36, 2.31, 2.26, 2.23, 2.2];
    for (const k of ['totalInr', 'freightInr', 'latenessInr', 'late', 'loads'] as const) {
      const v = seeds.map((s) => 100 * (1 - total.get(`${s}|one plan`)![k] / total.get(`${s}|today`)![k]));
      const m = v.reduce((a, x) => a + x, 0) / v.length;
      const se = v.length > 1 ? Math.sqrt(v.reduce((a, x) => a + (x - m) ** 2, 0) / (v.length - 1) / v.length) * (T95[v.length - 1] ?? 2) : NaN;
      console.log(`${k}: one plan ${m.toFixed(2)}% less${v.length > 1 ? `, 95% range ${(m - se).toFixed(2)}% to ${(m + se).toFixed(2)}% over ${v.length} companies` : ''}`);
    }
    console.log(`rules broken: ${seeds.map((s) => `${total.get(`${s}|today`)!.broken.length} and ${total.get(`${s}|one plan`)!.broken.length}`).join('; ')} (step by step, one plan)`);
  }
}
