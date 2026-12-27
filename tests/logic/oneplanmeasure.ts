// What the one plan saves (#1386), against today's step-by-step planning, on the same practice books. Prints; asserts nothing.
//   pnpm check oneplanmeasure          books 1 to 24, 48 orders each
//   ONEPLAN='n=30,seeds=6,from=1' …    a smaller or another run
import { buildPanel } from '../../src/kernel/panel';
import { fitSteps } from '../../src/kernel/twin';
import { scorecards, type TenderState } from '../../src/kernel/orders';
import { buildBook, figuresOf, legInr, loadOn, ruleBreaks, solveBook, type PlanInput } from '../../src/kernel/oneplan';
import { hiddenAccept, practiceBook, practiceLanes, practiceStores, runPlan } from '../../src/kernel/oneplanpractice';
import { applyLanes } from '../../src/kernel/lanes';
import { applyReference } from '../../src/kernel/ref';
import { eligibleParties } from '../../src/kernel/sim';
import { D, rng } from '../../src/kernel/ids';
import { PARTIES } from '../../src/kernel/ref';

const opt = Object.fromEntries((process.env.ONEPLAN ?? '').split(',').filter(Boolean).map((x) => x.split('='))) as Record<string, string>;
const N = Number(opt.n ?? 48), SEEDS = Number(opt.seeds ?? 24), FROM = Number(opt.from ?? 1), RUNS = Number(opt.runs ?? 30), SECS = Number(opt.secs ?? 20);
const STOCK = Number(opt.stock ?? 4000), SHARE = opt.share === '1';
const rows: Record<string, number>[] = [];
for (let s = FROM; s < FROM + SEEDS; s++) {
  // each book on its own day, through a year, so no season or strike decides the answer
  const now = Date.UTC(2026, 6, 6, 4) + s * 11 * D;
  const stores = practiceStores(now);
  applyReference({ clients: [], parties: [], locations: stores.locations, lanes: [] }, true);
  applyLanes([...practiceLanes(), ...stores.lanes], true);
  const panel = await buildPanel(now, 60, 30);
  const model = fitSteps(panel.ships, now);
  // past tenders at each carrier's hidden rate, so its acceptance is learned from a record
  const r0 = rng(s);
  const past = PARTIES.flatMap((p) => Array.from({ length: 25 }, () => ({ partyId: p.id, status: r0() < hiddenAccept(p.id) ? 'accepted' : 'rejected' }) as TenderState));
  const cards = scorecards(panel.ships, past);
  const bk = practiceBook(N, now, s, { stockoutInr: STOCK, space: opt.space !== '0' });
  const x: PlanInput = { orders: bk.orders, now, cards, lateness: bk.lateness, model, allocations: bk.allocations, runsOutAt: bk.runsOutAt, share: SHARE, noLater: opt.later !== '1', ...(opt.futures ? { futures: Number(opt.futures) } : {}) };
  const t0 = Date.now();
  const built = buildBook(x);
  const tb = Date.now() - t0;
  const p = await solveBook(built, { seconds: SECS });
  const br = [...ruleBreaks(built.book, p.loads), ...ruleBreaks(built.book, built.today)];
  if (br.length) console.log('RULES', br.slice(0, 5));
  const next = (route: number, leg: number) => { const r = built.book.routes[route]; return eligibleParties(r.legs[leg].mode, r.legs[leg].from).map((q) => q.id).sort((a, b) => legInr(r, leg, a, r.mode === 'ocean' ? '40HC' : r.mode === 'air' ? 'Loose' : '32 ft MXL (15 t)') - legInr(r, leg, b, r.mode === 'ocean' ? '40HC' : r.mode === 'air' ? 'Loose' : '32 ft MXL (15 t)')); };
  const mean = (o: ReturnType<typeof runPlan>) => (k: keyof (typeof o)[number]) => o.reduce((a, q) => a + q[k], 0) / o.length;
  const A = mean(runPlan(built.book, built.today, RUNS, next)), B = mean(runPlan(built.book, p.loads, RUNS, next));
  // the same groups as today, each on its own best route, start and carrier: what choosing better saves without regrouping
  let same = 0;
  for (const l of built.today) {
    let best = Infinity;
    built.book.choices.forEach((_, i) => {
      if (!l.orderIds.every((id) => built.book.late[`${id}|${built.book.choices[i].id}`])) return;
      const q = loadOn(built.book, i, l.orderIds);
      if (q) best = Math.min(best, figuresOf({ ...built.book, orders: built.book.orders.filter((o) => l.orderIds.includes(o.id)), commitments: [] }, [q]).totalInr);
    });
    same += best;
  }
  const T = p.today.figures, F = p.figures;
  const row = { seed: s, choices: built.book.choices.length, tb, secs: +p.seconds.toFixed(1), gap: +(100 * (p.gap ?? 0)).toFixed(2), planned: +(100 * (1 - F.totalInr / T.totalInr)).toFixed(1), regroup: +(100 * (same + T.shortfallInr - F.totalInr) / T.totalInr).toFixed(1), real: +(100 * (1 - B('totalInr') / A('totalInr'))).toFixed(1), total0: Math.round(A('totalInr') / 1000), freight0: Math.round(A('freightInr') / 1000), freight1: Math.round(B('freightInr') / 1000), late0: Math.round(A('latenessInr') / 1000), late1: Math.round(B('latenessInr') / 1000), short0: A('shortfallInr') / 1000, short1: B('shortfallInr') / 1000, days0: +(A('daysLate') / N).toFixed(2), days1: +(B('daysLate') / N).toFixed(2), n0: +(A('lateOrders')).toFixed(1), n1: +(B('lateOrders')).toFixed(1), co0: Math.round(A('co2Kg') / 100) / 10, co1: Math.round(B('co2Kg') / 100) / 10, loads0: T.loads, loads1: F.loads, un: F.unplaced.length + T.unplaced.length };
  rows.push(row);
  console.log(JSON.stringify(row));
}
