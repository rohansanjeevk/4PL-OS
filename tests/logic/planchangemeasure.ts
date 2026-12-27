// How soon the one plan answers, and what planning again around one change costs (#1475), on the same practice books as
// oneplanmeasure.ts (#1386). Prints; asserts nothing. Everything is simulated.
//   pnpm check planchangemeasure              books 1 to 6, 200 orders each (about nine minutes)
//   PLANCHANGE='n=48,seeds=8,from=1' …        smaller, or other books; `stay` is what a move must save, `secs` the time for a change
//
// Each book: the plan for all orders but the newest, with every better answer timed; then three changes to it, each planned again
// around the change and, for the new order, from nothing as well:
//   new        the newest order arrives
//   no         a carrier turns down the soonest load with more than one order, and it is taken back
//   date       an order is ready two days later
import { buildPanel } from '../../src/kernel/panel';
import { fitSteps } from '../../src/kernel/twin';
import { scorecards, type TenderState } from '../../src/kernel/orders';
import { buildBook, ruleBreaks, solveBook, type OnePlan, type PlanInput } from '../../src/kernel/oneplan';
import { changeJob, CHANGE_SECONDS, movesOf, planChange, STAY_INR } from '../../src/kernel/planchange';
import { hiddenAccept, practiceBook, practiceLanes, practiceStores } from '../../src/kernel/oneplanpractice';
import { applyLanes } from '../../src/kernel/lanes';
import { applyReference, PARTIES } from '../../src/kernel/ref';
import { laneKeyOf } from '../../src/kernel/allocation';
import { D, rng } from '../../src/kernel/ids';

const opt = Object.fromEntries((process.env.PLANCHANGE ?? '').split(',').filter(Boolean).map((x) => x.split('='))) as Record<string, string>;
const N = Number(opt.n ?? 200), SEEDS = Number(opt.seeds ?? 6), FROM = Number(opt.from ?? 1), SECS = Number(opt.plan ?? 40);
const CHANGE = Number(opt.secs ?? CHANGE_SECONDS), STAYS = (opt.stay ?? String(STAY_INR)).split('+').map(Number);
const pct = (a: number, b: number) => +(100 * (1 - a / b)).toFixed(2);
for (let s = FROM; s < FROM + SEEDS; s++) {
  const now = Date.UTC(2026, 6, 6, 4) + s * 11 * D;
  const stores = practiceStores(now);
  applyReference({ clients: [], parties: [], locations: stores.locations, lanes: [] }, true);
  applyLanes([...practiceLanes(), ...stores.lanes], true);
  const panel = await buildPanel(now, 60, 30);
  const model = fitSteps(panel.ships, now);
  const r0 = rng(s);
  const past = PARTIES.flatMap((p) => Array.from({ length: 25 }, () => ({ partyId: p.id, status: r0() < hiddenAccept(p.id) ? 'accepted' : 'rejected' }) as TenderState));
  const bk = practiceBook(N + 1, now, s, { stockoutInr: 4000 });
  const x: PlanInput = { orders: bk.orders.slice(0, N), now, cards: scorecards(panel.ships, past), lateness: bk.lateness, model, allocations: bk.allocations, runsOutAt: bk.runsOutAt };
  /** a plan from nothing, with when each better one was there */
  const whole = async (q: PlanInput) => {
    const t0 = performance.now();
    const built = buildBook(q);
    const at: [number, number, number][] = [];
    const plan = await solveBook(built, { seconds: SECS, onStep: (p: OnePlan) => void at.push([(performance.now() - t0) / 1000, p.figures.totalInr, p.gap ?? 1]) });
    return { built, plan, at };
  };
  const a = await whole(x);
  const T = a.plan.today.figures.totalInr;
  const saved = a.at.map(([t, c]) => [t, pct(c, T)] as const);
  const final = pct(a.plan.figures.totalInr, T);
  const when = (share: number) => +(saved.find(([, v]) => v >= share * final)?.[0] ?? a.plan.seconds).toFixed(1);
  const by = (t: number) => saved.filter(([q]) => q <= t).pop()?.[1] ?? 0;
  console.log(JSON.stringify({ seed: s, kind: 'plan', firstS: +saved[0]?.[0].toFixed(1), firstPct: saved[0]?.[1], at5: by(5), at10: by(10), at20: by(20), finalPct: final, gap: +(100 * a.plan.gap!).toFixed(2), half: when(0.5), most: when(0.9), secs: +a.plan.seconds.toFixed(1), answers: saved.length, broken: ruleBreaks(a.built.book, a.plan.loads).length }));

  const later = now + 20 * 60e3;
  const loads = a.plan.loads,
    b = a.built.book;
  const target = [...loads].filter((l) => l.orderIds.length > 1).sort((p, q) => b.choices[p.choice].start - b.choices[q.choice].start)[0] ?? loads[0];
  const c = b.choices[target.choice],
    leg = b.routes[c.route].legs.findIndex((l) => l.mode === b.routes[c.route].mode);
  const g = b.routes[c.route].legs[leg];
  const mover = bk.orders[Math.floor(N / 2)];
  const changes: [string, PlanInput, { book: typeof b; loads: typeof loads }][] = [
    ['new', { ...x, now: later, orders: bk.orders }, { book: b, loads }],
    // approved, turned down and taken back: its orders are open again and in no load
    ['no', { ...x, now: later, refused: Object.fromEntries(target.orderIds.map((id) => [id, [`${c.parties[leg]}|${laneKeyOf(g.mode, g.from, g.to)}`]])) }, { book: b, loads: loads.filter((l) => l !== target) }],
    ['date', { ...x, now: later, orders: x.orders.map((o) => (o.id === mover.id ? { ...o, readyAt: Math.max(o.readyAt, now) + 2 * D } : o)) }, { book: b, loads }],
  ];
  for (const [kind, q, prev] of changes) {
    const full = kind === 'new' ? await whole(q) : null;
    for (const stay of STAYS) {
      const t0 = performance.now();
      const job = changeJob(prev, q, stay);
      const built = (performance.now() - t0) / 1000;
      const at: number[] = [];
      const r = await planChange(job, { seconds: CHANGE, onStep: () => void at.push((performance.now() - t0) / 1000) });
      const secs = (performance.now() - t0) / 1000;
      const from = full && movesOf({ built: full.built, was: job.was }, full.plan.loads);
      console.log(JSON.stringify({ seed: s, kind, stay, buildS: +built.toFixed(2), firstS: +(at[0] ?? secs).toFixed(2), secs: +secs.toFixed(2), touched: job.touched.length, moved: r.moves.moved.length, loads: r.moves.loads, of: r.moves.of, saved: pct(r.plan.figures.totalInr, r.plan.today.figures.totalInr), ...(full ? { savedAll: pct(full.plan.figures.totalInr, full.plan.today.figures.totalInr), movedAll: from!.moved.length, loadsAll: from!.loads } : {}), un: r.plan.figures.unplaced.length, broken: ruleBreaks(job.built.book, r.plan.loads).length, late: +(r.plan.figures.lateOrders - r.plan.today.figures.lateOrders).toFixed(2), note: r.plan.note }));
    }
  }
}

