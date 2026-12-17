// Network design (#181): the on-time curve, the search against brute force on many small networks (with and
// without carbon and service limits), the carbon price path on a larger case, a case where closing a facility
// beats today's layout, and the problem built from a simulated log.
import { ok, done } from './_ok';
import { assign, bruteForce, buildProblem, currentLayout, onTimeOf, search, type DFlow, type DRoute, type Problem } from '../../src/kernel/netdesign';
import { rng } from '../../src/kernel/ids';
import { project } from '../../src/kernel/projector';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { OTHER_DEFINITIONS } from '../../src/kernel/metrics';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

// ---- on time: a straight-line curve through the 10th, 50th and 90th percentiles
const r0 = { p10: 10, p50: 12, p90: 16 };
ok('on time is 10%, 50% and 90% at the three percentiles', Math.abs(onTimeOf(r0, 10) - 0.1) < 1e-9 && Math.abs(onTimeOf(r0, 12) - 0.5) < 1e-9 && Math.abs(onTimeOf(r0, 16) - 0.9) < 1e-9);
ok('between them it is a straight line', Math.abs(onTimeOf(r0, 14) - 0.7) < 1e-9);
ok('it runs from 0 to 1 and never falls', onTimeOf(r0, 0) === 0 && onTimeOf(r0, 100) === 1 && [8, 9, 10, 11, 13, 15, 17, 19, 21].every((t, i, a) => i === 0 || onTimeOf(r0, t) >= onTimeOf(r0, a[i - 1])));

// ---- a hand-made network where closing a facility is cheaper
const route = (id: string, uses: string[], cost: number, co2: number, p50: number): DRoute => ({
  id,
  label: id,
  uses,
  legs: [],
  costInr: cost,
  co2Kg: co2,
  p10: p50 * 0.9,
  p50,
  p90: p50 * 1.2,
});
const flow = (id: string, perYear: number, routes: DRoute[], current = routes[0].id): DFlow => ({
  id,
  label: id,
  perYear,
  perYearLo: perYear * 0.8,
  perYearHi: perYear * 1.2,
  targetDays: routes.find((r) => r.id === current)!.p90,
  current,
  routes,
});
const hand: Problem = {
  facilities: [
    { id: 'P1', name: 'Port one', kind: 'port', fixedInr: 1_000_000 },
    { id: 'P2', name: 'Port two', kind: 'port', fixedInr: 1_000_000 },
  ],
  flows: [flow('A', 100, [route('a1', ['P1'], 50_000, 100, 10), route('a2', ['P2'], 52_000, 100, 10)]), flow('B', 100, [route('b1', ['P2'], 50_000, 100, 10), route('b2', ['P1'], 51_000, 100, 10)])],
  limits: { minOnTime: 0.85, co2Cap: null },
};
const hs = search(hand);
ok('today both ports are open and each flow takes its own', hs.current.open.join() === 'P1,P2' && hs.current.costInr === 2_000_000 + 100 * 50_000 * 2);
ok('the search closes the second port and moves flow B: cheaper by ₹9 lakh a year', hs.better && hs.best[0].open.join() === 'P1' && hs.best[0].choice.B === 'b2' && hs.best[0].costInr === hs.current.costInr - 1_000_000 + 100 * 1_000);
ok('the moved flows are named', hs.best[0].moved.join() === 'B');
ok('the cost range follows the yearly volume range', hs.best[0].costLo < hs.best[0].costInr && hs.best[0].costHi > hs.best[0].costInr);
ok(
  'the best layouts are listed cheapest first and differ',
  hs.best.length >= 2 && hs.best.every((l, i) => i === 0 || l.costInr >= hs.best[i - 1].costInr) && new Set(hs.best.map((l) => l.key + JSON.stringify(l.choice))).size === hs.best.length,
);
const slow: Problem = {
  ...hand,
  flows: [flow('A', 100, [route('a1', ['P1'], 50_000, 100, 10), route('a2', ['P2'], 52_000, 100, 14)]), flow('B', 100, [route('b1', ['P2'], 50_000, 100, 10), route('b2', ['P1'], 51_000, 100, 14)])],
};
ok('routes slower than the service limit are not taken, so both ports stay', search(slow).best[0].open.join() === 'P1,P2');
const dirty: Problem = {
  ...hand,
  flows: [flow('A', 100, [route('a1', ['P1'], 50_000, 100, 10), route('a2', ['P2'], 52_000, 400, 10)]), flow('B', 100, [route('b1', ['P2'], 50_000, 100, 10), route('b2', ['P1'], 51_000, 400, 10)])],
  limits: { minOnTime: 0.85, co2Cap: 20_000 * 1.05 },
};
ok('moves that break the carbon limit are not taken', search(dirty).best[0].open.join() === 'P1,P2' && search(dirty).best[0].co2Kg <= 21_000);
ok('a layout with no route for a flow is not feasible, and says why', !assign(hand, new Set(['P9'])).feasible && /No route/.test(assign(hand, new Set(['P9'])).why ?? ''));
ok(
  'when today is already best, the search says so',
  !search({
    ...hand,
    facilities: hand.facilities.map((f) => ({ ...f, fixedInr: 0 })),
  }).better,
);

// ---- many small random networks: the search finds what brute force finds
function randomProblem(seed: number): Problem {
  const r = rng(seed);
  const nf = 3 + Math.floor(r() * 4); // 3..6 facilities
  const facilities = Array.from({ length: nf }, (_, i) => ({
    id: `F${i}`,
    name: `F${i}`,
    kind: (['port', 'airport', 'dc'] as const)[i % 3],
    fixedInr: Math.round(200_000 + r() * 3_000_000),
  }));
  const flows: DFlow[] = Array.from({ length: 2 + Math.floor(r() * 4) }, (_, j) => {
    const routes = Array.from({ length: 2 + Math.floor(r() * 4) }, (_, k) => {
      const uses = facilities.filter(() => r() < 0.35).map((f) => f.id);
      if (!uses.length) uses.push(facilities[Math.floor(r() * nf)].id);
      return route(`f${j}r${k}`, uses, Math.round(20_000 + r() * 60_000), Math.round(50 + r() * 500), 5 + r() * 20);
    });
    const f = flow(`f${j}`, Math.round(20 + r() * 200), routes);
    return { ...f, targetDays: f.targetDays * (0.9 + r() * 0.5) };
  });
  const p: Problem = {
    facilities,
    flows,
    limits: { minOnTime: r() < 0.5 ? 0 : 0.8, co2Cap: null },
  };
  if (r() < 0.6) p.limits.co2Cap = currentLayout(p).co2Kg * (0.85 + r() * 0.3);
  return p;
}
let agree = 0,
  both = 0,
  noneBoth = 0,
  worse = 0,
  better = 0;
const N = 150;
for (let i = 0; i < N; i++) {
  const p = randomProblem(1000 + i);
  const bf = bruteForce(p);
  const s = search(p);
  if (!bf) {
    if (!s.best.length) noneBoth++;
    continue;
  }
  both++;
  if (s.best[0] && Math.abs(s.best[0].costInr - bf.costInr) < 1) agree++;
  if (s.best[0] && s.best[0].costInr > bf.costInr + 1) worse++;
  if (s.best[0] && s.best[0].costInr < bf.costInr - 1) better++;
}
console.log(`     ${N} random networks: ${both} with a feasible layout, the search matched brute force on ${agree}; ${noneBoth} with none on both sides`);
ok('on every small network with a feasible layout, the search finds the brute-force optimum', both > 60 && agree === both, `${agree}/${both}, ${worse} worse`);
ok('the search never claims a layout cheaper than the optimum', better === 0);
ok('where no layout is feasible, the search finds none either', noneBoth === N - both);
ok(
  'every layout the search returns keeps to the limits',
  Array.from({ length: 40 }, (_, i) => randomProblem(5000 + i)).every((p) =>
    search(p).best.every(
      (l) =>
        l.feasible &&
        (p.limits.co2Cap == null || l.co2Kg <= p.limits.co2Cap + 1e-6) &&
        p.flows.every(
          (f) =>
            onTimeOf(
              f.routes.find((r) => r.id === l.choice[f.id])!,
              f.targetDays,
            ) >=
            p.limits.minOnTime - 1e-9,
        ),
    ),
  ),
);

// ---- a case too large to try every combination: the carbon price path, checked against brute force
{
  const r = rng(77);
  const facilities = [0, 1, 2].map((i) => ({
    id: `G${i}`,
    name: `G${i}`,
    kind: 'port' as const,
    fixedInr: 500_000,
  }));
  const flows = Array.from({ length: 8 }, (_, j) =>
    flow(
      `g${j}`,
      50 + Math.round(r() * 100),
      Array.from({ length: 4 }, (_, k) => route(`g${j}r${k}`, [`G${k % 3}`], Math.round(30_000 + r() * 40_000), Math.round(100 + r() * 400), 10)),
    ),
  );
  const p: Problem = {
    facilities,
    flows,
    limits: { minOnTime: 0, co2Cap: null },
  };
  p.limits.co2Cap = currentLayout(p).co2Kg * 0.8;
  const s = search(p);
  const bf = bruteForce(p)!;
  ok('with 65,536 combinations the carbon price path keeps to the limit', !!s.best[0] && s.best[0].co2Kg <= p.limits.co2Cap! + 1e-6);
  ok('and comes within 3% of the exact optimum', !!s.best[0] && s.best[0].costInr <= bf.costInr * 1.03, `${s.best[0]?.costInr} vs ${bf.costInr}`);
}

// ---- the problem built from a simulated log
const D = 864e5,
  now = Date.UTC(2026, 11, 15, 10);
const sim: KernelEvent[] = [];
for (let i = 0; i < 220; i++) {
  const { id, plan, createdAt } = makePlan(i, 2468, now, i < 110 ? 60 : 0);
  const c = creationEvent(id, plan, createdAt);
  sim.push(c);
  let st = project([c], now).get(id)!;
  const posted = new Set<string>();
  for (let pass = 0; pass < 3; pass++) {
    const due = dueEvents(st, posted, now);
    if (!due.length) break;
    for (const e of due) posted.add(e.id);
    sim.push(...due);
    st = project(
      sim.filter((e) => e.shipmentId === id),
      now,
    ).get(id)!;
  }
}
sim.sort((a, b) => a.recordedAt - b.recordedAt);
const ships = [...project(sim, now).values()];
const built = buildProblem(ships, now, { co2Allowance: 0.05 });
const bp = built.problem;
ok('candidates are India’s ports, airports and DCs', bp.facilities.some((f) => f.kind === 'port') && bp.facilities.some((f) => f.kind === 'airport') && bp.facilities.some((f) => f.kind === 'dc'));
ok(
  'each flow has today’s route among its routes, and the target is its 90th percentile',
  bp.flows.length > 3 && bp.flows.every((f) => f.routes.some((r) => r.id === f.current) && Math.abs(f.targetDays - f.routes.find((r) => r.id === f.current)!.p90) < 1e-9),
);
ok(
  'international flows get routes through other gateways and modes',
  bp.flows.some((f) => f.routes.length >= 6 && new Set(f.routes.flatMap((r) => r.legs.map((l) => l.mode))).has('air') && new Set(f.routes.flatMap((r) => r.legs.map((l) => l.mode))).has('ocean')),
);
ok(
  'legs with history use it; a gateway never used is planned and says so',
  bp.flows.flatMap((f) => f.routes.flatMap((r) => r.legs)).some((l) => l.basis === 'history' && l.n > 0) &&
    bp.flows.flatMap((f) => f.routes.flatMap((r) => r.legs)).some((l) => l.basis === 'planned') &&
    built.notes.some((n) => /no delivered history/.test(n)),
);
ok(
  'every route has cost, CO2e and transit with 10th ≤ 50th ≤ 90th',
  bp.flows.every((f) => f.routes.every((r) => r.costInr > 0 && r.co2Kg >= 0 && r.p10 <= r.p50 && r.p50 <= r.p90)),
);
ok(
  'shipments a year carry a range',
  bp.flows.every((f) => f.perYearLo <= f.perYearHi && f.perYear > 0),
);
ok('the carbon limit is today’s yearly CO2e plus the allowance', Math.abs(bp.limits.co2Cap! - currentLayout(bp).co2Kg * 1.05) < 1e-6);
const sr = search(bp);
ok('today’s layout keeps to the limits', sr.current.feasible && Math.abs(sr.current.onTime - 0.9) < 1e-9);
ok('the search on the sample network is never worse than today', !!sr.best[0] && sr.best[0].costInr <= sr.current.costInr + 1);
const sb = bruteForce(bp);
ok('and finds the brute-force optimum there too', !!sb && Math.abs(sr.best[0].costInr - sb.costInr) < 1, `${sr.best[0].costInr} vs ${sb?.costInr}`);
ok('a window with no shipments gives no flows', buildProblem(ships, now - 400 * D).problem.flows.length === 0);

// ---- a stocking flow and a direct flow on the same pair stay apart (#253)
{
  const H = 3600e3;
  const leg = (seq: number, mode: string, from: string, to: string, start: number, days: number) => ({ seq, mode, from, to, partyId: mode === 'warehouse' ? 'W3PL' : 'DLV', details: {}, status: 'done', milestones: [{ code: 'A', plannedAt: start, act: start }, { code: 'B', plannedAt: start + days * 24 * H, act: start + days * 24 * H }] });
  const mk = (i: number, stock: boolean) => {
    const t = now - (5 + i) * D;
    const legs = stock ? [leg(1, 'warehouse', 'BHW', 'BHW', t, 4), leg(2, 'road', 'BHW', 'GGN', t + 4 * D, 3)] : [leg(1, 'road', 'BHW', 'GGN', t, 3)];
    return { id: `S${i}${stock ? 's' : 'd'}`, createdAt: t, plan: { origin: 'BHW', destination: 'GGN', weightKg: 6000 }, legs, modes: legs.map((l) => l.mode) } as unknown as ShipmentState;
  };
  const log = [...Array.from({ length: 6 }, (_, i) => mk(i, false)), ...Array.from({ length: 4 }, (_, i) => mk(10 + i, true))];
  const fl = buildProblem(log, now).problem.flows;
  const direct = fl.find((f) => f.id === 'BHW>GGN');
  const stock = fl.find((f) => f.id === 'BHW>GGN>stock');
  ok('a stocking flow and a direct flow on the same pair are two flows', fl.length === 2 && !!direct && !!stock, fl.map((f) => f.id).join());
  ok('the stocking flow is named as such and keeps its routes through other DCs', !!stock && /stock held/.test(stock.label) && stock.routes.length >= 3 && stock.routes.every((r) => r.legs.some((l) => l.mode === 'warehouse')));
  ok('the direct flow keeps its own route', !!direct && direct.routes.length === 1 && direct.routes[0].legs.every((l) => l.mode === 'road'));
  ok('each flow counts its own shipments', !!direct && !!stock && Math.abs(direct.perYear / stock.perYear - 6 / 4) < 1e-9);
}

// ---- one definition per figure
ok('design cost, on time and CO2e are defined in metrics', ['designCost', 'designOnTime', 'designCo2'].every((k) => (OTHER_DEFINITIONS[k]?.definition ?? '').length > 80) && /internal/i.test(OTHER_DEFINITIONS.designCost.definition));

done();
