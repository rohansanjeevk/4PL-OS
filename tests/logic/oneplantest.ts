// One plan (#1386): on small books the solver finds the brute-force best; on 200 random books it breaks no hard rule and is
// never worse than today's plan; without the solver today's plan is the answer and says so.
import { ok, done } from './_ok';
import { buildBook, costOfArrival, figuresOf, latePartsOf, loadOn, mayShare, planInput, ruleBreaks, solveBook, type Book, type Choice, type PlanInput, type PlanLoad, type PlanOrder } from '../../src/kernel/oneplan';
import { practiceBook, practiceLanes, practiceStores } from '../../src/kernel/oneplanpractice';
import { runTask } from '../../src/kernel/workers';
import { scorecards } from '../../src/kernel/orders';
import { applyLanes, legMilestones } from '../../src/kernel/lanes';
import { applyReference, PARTIES } from '../../src/kernel/ref';
import { D, H, rng } from '../../src/kernel/ids';
import type { StepModel } from '../../src/kernel/twin';
import type { MilestoneCode, Mode } from '../../src/kernel/types';

const NOW = Date.UTC(2026, 11, 21, 4);

// ---------- against brute force ----------
/** a made-up book with a few orders and choices, every rule in play now and then */
function tiny(seed: number): Book {
  const r = rng(seed);
  const n = 3 + Math.floor(r() * 2);
  const clients = ['A', 'B'];
  const orders: PlanOrder[] = Array.from({ length: n }, (_, i) => {
    const clientId = clients[Math.floor(r() * 2)];
    const hz = r();
    return { id: `o${i}`, ref: `O${i}`, clientId, origin: 'X', destination: r() < 0.7 ? 'Y' : 'Z', kg: 500 + Math.round(r() * 9000), cbm: 2 + Math.round(r() * 30), readyAt: NOW + Math.floor(r() * 3) * D, requiredAt: NOW + 5 * D, pool: r() < 0.6 ? '*' : clientId, temp: r() < 0.85 ? 'ambient' : 'chilled', hazard: hz < 0.15 ? '3' : hz < 0.25 ? '8' : null, sensitive: hz > 0.85, late: [] };
  });
  const leg = (to: string) => [{ mode: 'road' as Mode, from: 'X', to, transitH: 24 }];
  const routes: Book['routes'] = [
    { id: 'Y', label: 'Y', laneId: 'Y', mode: 'road', legs: leg('Y'), stops: [{ site: 'Y', offH: 24 }], trip: false, km: 0 },
    { id: 'Z', label: 'Z', laneId: 'Z', mode: 'road', legs: leg('Z'), stops: [{ site: 'Z', offH: 24 }], trip: false, km: 0 },
    { id: 'YZ', label: 'YZ', laneId: 'Z', mode: 'road', legs: leg('Z'), stops: [{ site: 'Y', offH: 24 }, { site: 'Z', offH: 30 }], trip: true, km: 400 },
    { id: 'air', label: 'air', laneId: 'Y', mode: 'air', legs: leg('Y'), stops: [{ site: 'Y', offH: 10 }], trip: false, km: 0 },
  ];
  const choices: Choice[] = [];
  const late: Book['late'] = {};
  routes.forEach((q, route) => {
    for (const p of ['p', 'q']) {
      if (r() < 0.35) continue;
      const start = NOW + Math.floor(r() * 3) * D;
      const air = q.mode === 'air';
      const f = 0.8 + r() * 0.5;
      const c: Choice = {
        id: `${q.id}:${p}`, route, start, parties: [p],
        units: air ? [{ type: 'Loose', kg: Infinity, cbm: Infinity, inr: 3000 * f, riskInr: 0, co2Kg: 0 }] : [{ type: 'S', kg: 7000, cbm: 32, inr: 9000 * f, riskInr: 200, co2Kg: 100 }, { type: 'L', kg: 15000, cbm: 62, inr: 14000 * f, riskInr: 100, co2Kg: 210 }],
        chgInr: air ? 4 * f : 0, chgRiskInr: air ? 0.2 : 0, co2PerKg: air ? 0.2 : 0, delay: [0],
        commits: p === 'p' && r() < 0.5 ? ['c1'] : [], docks: r() < 0.5 ? ['Y|1'] : [],
      };
      choices.push(c);
      for (const o of orders) if (o.readyAt <= start && q.stops.some((s) => s.site === o.destination)) late[`${o.id}|${c.id}`] = { inr: Math.round(r() * r() * 20000), p: Math.round(r() * 10) / 10, days: r() };
    }
  });
  return {
    now: NOW, orders, routes, choices, late,
    commitments: [{ id: 'c1', partyId: 'p', laneKey: 'road|X|Y', week: 0, free: 1 + Math.floor(r() * 2), needs: 1, penaltyInr: Math.round(r() * 9000) }],
    docks: { 'Y|1': 1 + Math.floor(r() * 3) }, co2CapKg: r() < 0.4 ? 250 + r() * 400 : null, noLater: false,
    unplacedInr: Object.fromEntries(orders.map((o) => [o.id, 200_000])), futures: 1, notes: [],
  };
}
/** every way of putting each order on a choice, or on none, checked by the rules alone */
function brute(b: Book): number {
  const kind = (o: PlanOrder) => [`${o.pool === '*' ? '*' : o.clientId}|${o.temp}|${o.hazard ?? '-'}`, ...(o.hazard || o.sensitive ? [] : ['3', '8'].map((h) => `${o.pool === '*' ? '*' : o.clientId}|${o.temp}|${h}`))];
  const slots: { c: number; kind: string }[] = [];
  const kinds = [...new Set(b.orders.flatMap(kind))];
  b.choices.forEach((_, c) => kinds.forEach((k) => slots.push({ c, kind: k })));
  let best = Infinity;
  const on = new Map<string, string[]>();
  const close = () => {
    // each load on every type of unit it can use
    const loads = [...on].filter(([, ids]) => ids.length).map(([k, ids]) => {
      const c = Number(k.split('#')[0]);
      const os = ids.map((id) => b.orders.find((o) => o.id === id)!);
      return b.choices[c].units.map((u): PlanLoad => ({ choice: c, orderIds: ids, unit: u.type, count: Math.max(1, Math.ceil(os.reduce((a, o) => a + o.kg, 0) / u.kg - 1e-9), Math.ceil(os.reduce((a, o) => a + o.cbm, 0) / u.cbm - 1e-9)) }));
    });
    const pick = (i: number, acc: PlanLoad[]) => {
      if (i === loads.length) {
        const s = figuresOf(b, acc).scoreInr;
        if (s < best && !ruleBreaks(b, acc).length) best = s;
        return;
      }
      for (const l of loads[i]) pick(i + 1, [...acc, l]);
    };
    pick(0, []);
  };
  const walk = (i: number) => {
    if (i === b.orders.length) return close();
    const o = b.orders[i];
    walk(i + 1);
    for (const s of slots) {
      if (!b.late[`${o.id}|${b.choices[s.c].id}`] || !kind(o).includes(s.kind)) continue;
      const k = `${s.c}#${s.kind}`;
      const ids = on.get(k) ?? [];
      if (ids.some((id) => !mayShare(o, b.orders.find((x) => x.id === id)!))) continue;
      on.set(k, [...ids, o.id]);
      walk(i + 1);
      on.set(k, ids);
    }
  };
  walk(0);
  return best;
}
let match = 0,
  bookN = 0,
  boundOk = 0;
const bad: string[] = [];
for (let s = 1; s <= 60; s++) {
  const b = tiny(s);
  const want = brute(b);
  // from nothing, so the answer owes nothing to a good start
  const got = await solveBook({ book: b, today: [] }, { seconds: 10 });
  bookN++;
  if (Math.abs(got.figures.scoreInr - want) <= 1e-3 * want + 1 && !ruleBreaks(b, got.loads).length) match++;
  else bad.push(`${s}: ${Math.round(got.figures.scoreInr)} against ${Math.round(want)} ${ruleBreaks(b, got.loads).join(' ')}`);
  if (got.boundInr! <= want + 1) boundOk++;
}
ok('the solver finds the brute-force best on every small book', match === bookN, `${match} of ${bookN}; ${bad.slice(0, 4).join('; ')}`);
ok('its proven bound is never above the best there is', boundOk === bookN, `${boundOk} of ${bookN}`);

// ---------- random practice books ----------
const stores = practiceStores(NOW);
applyReference({ clients: [], parties: [], locations: stores.locations, lanes: [] }, true);
applyLanes([...practiceLanes(), ...stores.lanes], true);
/** a delay history where every step adds hours around a mean of its own, carriers differing */
function history(seed: number): StepModel {
  const r = rng(seed);
  const added = new Map<string, Float32Array>();
  const list = (m: number, sd: number) => Float32Array.from({ length: 40 }, () => m + sd * (r() + r() + r() - 1.2));
  for (const mode of ['ocean', 'air', 'road'] as Mode[])
    for (const code of legMilestones({ mode, from: 'X', to: 'Y', transitH: 10, customs: true }, 0, true).ms.map((m) => m.code).concat('ARRIVED' as MilestoneCode)) {
      added.set(`${mode}|${code}`, list(mode === 'ocean' ? 4 : 1, mode === 'ocean' ? 14 : 4));
      added.set(`${mode}|${code}|handover`, list(1, 3));
    }
  return { added, miss: new Map(), absorb: new Map(), fittedAt: NOW, observations: 400, spread: 1 };
}
const model = history(5);
const cards = scorecards([], []);
const made = (s: number, n: number, more: Partial<PlanInput> = {}): PlanInput => {
  const p = practiceBook(n, NOW, s, { stockoutInr: 4000 });
  return { orders: p.orders, now: NOW, cards, lateness: p.lateness, model, allocations: p.allocations, runsOutAt: p.runsOutAt, ...more };
};
const broke: string[] = [];
let worse = 0,
  later = 0,
  blockedUsed = 0,
  mixed = 0,
  capMissed = 0,
  capped = 0;
for (let s = 1; s <= 200; s++) {
  const r = rng(s * 31);
  const blocked = new Set(PARTIES.filter(() => r() < 0.12).map((p) => p.id));
  const x = made(s, 6 + Math.floor(r() * 9), {
    share: r() < 0.5,
    blocked,
    optedOut: r() < 0.3 ? ['KES'] : [],
    instructions: [
      ...(r() < 0.4 ? [{ id: 'i1', scope: 'item' as const, value: 'VEL-CLU-06', step: 'LOADED' as const, text: 'Dangerous goods class 3', from: 0 }] : []),
      ...(r() < 0.3 ? [{ id: 'i2', scope: 'client' as const, value: 'NWA', step: 'LOADED' as const, text: 'Dedicated vehicle only', from: 0 }] : []),
    ],
    docks: r() < 0.5 ? Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`GGN|${Math.floor(NOW / D) + i}`, Math.floor(r() * 3)])) : undefined,
  });
  let built = buildBook(x);
  if (r() < 0.25) {
    capped++;
    built = buildBook({ ...x, co2CapKg: figuresOf(built.book, built.today).co2Kg * (0.85 + r() * 0.3) });
  }
  const { book: b, today } = built;
  const p = await solveBook(built, { seconds: 1 });
  if (p.method === 'step by step') {
    capMissed++;
    continue;
  }
  broke.push(...ruleBreaks(b, p.loads).map((q) => `${s}: ${q}`));
  const over = b.co2CapKg != null && figuresOf(b, today).co2Kg > b.co2CapKg;
  if (!over && p.figures.scoreInr > p.today.figures.scoreInr + 1) worse++;
  if (!over && p.figures.lateOrders > p.today.figures.lateOrders + 0.01) later++;
  if (p.loads.some((l) => b.choices[l.choice].parties.some((q) => blocked.has(q)))) blockedUsed++;
  const client = new Map(b.orders.map((o) => [o.id, o.clientId]));
  for (const l of p.loads) {
    const cs = new Set(l.orderIds.map((id) => client.get(id)));
    if (cs.size > 1 && (!x.share || [...cs].some((c) => c === 'KES' && [...(x.optedOut ?? [])].length))) mixed++;
  }
}
ok('no plan breaks a hard rule on 200 random books', broke.length === 0, broke.slice(0, 4).join('; '));
ok('no blocked carrier is used, and clients share only when both may', blockedUsed === 0 && mixed === 0, `${blockedUsed}, ${mixed}`);
ok('it is never worse than today’s plan, and never expects more late orders', worse === 0 && later === 0, `${worse}, ${later}`);
ok('a carbon limit is kept, or the answer says none was found', capped > 20 && capMissed <= capped, `${capMissed} of ${capped} not found`);

// ---------- today's plan, the fallback and the rest ----------
const b1 = buildBook(made(7, 30));
ok('today’s plan carries every order once and breaks no rule', ruleBreaks(b1.book, b1.today).length === 0 && figuresOf(b1.book, b1.today).unplaced.length === 0, ruleBreaks(b1.book, b1.today).join('; '));
const none = await solveBook(b1, { solve: async () => ({ status: 'failed', x: null, cost: null, bound: -Infinity, seconds: 0, note: 'no engine' }) });
ok('without the solver today’s plan is the answer, and says so', none.method === 'step by step' && none.loads === b1.today && none.gap === null && /step-by-step plan/.test(none.note ?? ''));
const one = await solveBook(b1, { seconds: 8 });
ok('the plan states its gap, and the futures it rests on', one.gap != null && one.gap >= 0 && one.gap < 0.1 && one.futures === 60, JSON.stringify({ gap: one.gap, seconds: one.seconds }));
const viaTask = await runTask('onePlan', b1, { seconds: 8 });
ok('it runs through runTask', Math.abs(viaTask.figures.scoreInr - one.figures.scoreInr) < 0.02 * one.figures.scoreInr);
const free = await solveBook(buildBook(made(7, 30, { noLater: false })), { seconds: 8 });
ok('letting it be late more often never costs more', free.figures.totalInr <= one.figures.totalInr * 1.01, `${free.figures.totalInr} ${one.figures.totalInr}`);
const likely = buildBook(made(7, 30, { futures: 1 })).book;
ok('one future is the likely case: no spread', likely.futures === 1 && likely.choices.every((c) => c.delay.length === 1));
const o = made(7, 30).orders[0];
const flat = latePartsOf(o, { clients: new Map(), sites: new Map() });
ok('with nothing entered, lateness is the flat figure and is called an assumption', flat.length === 1 && /assumption/.test(flat[0].source));
const parts = latePartsOf(o, { clients: new Map([[o.clientId, { perDay: 1000, cap: 1500, by: '', at: 0 }]]), sites: new Map([[o.destination, { stockoutPerLineDay: 500, by: '', at: 0 }]]) }, { [`${o.destination}|${o.lines[0].sku}`]: o.requiredAt - D });
const cost = costOfArrival({ late: parts, requiredAt: o.requiredAt }, o.requiredAt + 2 * D);
ok('stock running out before the order is due costs from the day it runs out', cost.days === 2 && Math.abs(cost.inr - (1500 + 500 * (3 * o.lines.filter((l) => l.sku === o.lines[0].sku).length + 2 * o.lines.filter((l) => l.sku !== o.lines[0].sku).length))) < 1, JSON.stringify(cost));
const l0 = loadOn(b1.book, one.loads[0].choice, one.loads[0].orderIds);
ok('a load is priced on the cheapest unit that holds it', !!l0 && l0.count >= 1 && l0.unit.length > 0);
void H;

// ---------- what the screen hands over: every fact read from the log ----------
{
  const x = made(11, 12);
  const orders = new Map(x.orders.map((o) => [o.id, o]));
  const world = { events: [], orders, shipments: new Map(), cards: x.cards, lateness: { clients: new Map(), sites: new Map() }, blocked: { has: (q: string) => q === 'nobody' }, contracts: new Map([['KES', { terms: { sharedLoads: false } }]]) };
  const read = planInput(world as unknown as Parameters<typeof planInput>[0], NOW, null, { noLater: true });
  ok('the plan reads its orders, opt-outs and blocks from the log', read.orders.length === 12 && !!read.blocked?.has('nobody') && [...(read.optedOut ?? [])].includes('KES'), JSON.stringify([...(read.optedOut ?? [])]));
  const p = await solveBook(buildBook(read), { seconds: 5 });
  ok('and works with no model of the network yet', p.method === 'solver' && p.figures.unplaced.length === 0 && p.figures.totalInr <= p.today.figures.totalInr + 1);
}
done();
