// Asserting properties beside the console-log diagnostics (audtest, co2test, intaketest, ordtest,
// simtest, worldtest, opstest, radartest), which stay untouched. Same scenarios at a fixed time and
// small scale, checking only stable properties: ranges, orderings, determinism and sums that must
// reconcile — never the exact figures the diagnostics print.
import { ok, done } from './_ok';
import { makePlan, creationEvent, dueEvents, script } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { deriveExceptions } from '../../src/kernel/rules';
import { marketCards, projectAudit, matchInvoices, simInvoices, accruals } from '../../src/kernel/audit';
import { chainKg, shipmentCo2, emissions, legKm } from '../../src/kernel/carbon';
import { sampleFile, parseCsv, TEMPLATES, buildIndex, resolve, postable, parseWhen } from '../../src/kernel/intake';
import { sampleOrders, buildEquipment, rankLeg, scorecards, projectOrders, tenderEvent, simResponse } from '../../src/kernel/orders';
import { lanesFor } from '../../src/kernel/lanes';
import { World, DEFAULT_WORLD } from '../../src/kernel/world';
import { DEFAULT_LIMITS, actsAlone, withinLimits, type Plan } from '../../src/kernel/ops';
import { ObsIndex, computeRadar } from '../../src/kernel/radar';
import type { KernelEvent } from '../../src/kernel/types';

const now = Date.UTC(2026, 11, 22, 12);
const D = 864e5;
const finite = (x: number) => Number.isFinite(x);

// A small fixed fleet, built the way simtest/audtest/intaketest build theirs.
const fleet = (n: number, seed: number) => {
  const evs: KernelEvent[] = [];
  for (let i = 0; i < n; i++) {
    const { id, plan, createdAt } = makePlan(i, seed, now);
    plan.ref = 'R' + i;
    const c = creationEvent(id, plan, createdAt);
    const f = project([c], now).get(id)!;
    evs.push(c, ...dueEvents(f, new Set(), now));
  }
  return { evs, ships: project(evs, now) };
};

// sim: deterministic plans, unique due events, nothing from the future.
{
  const a = makePlan(3, 12345, now);
  const b = makePlan(3, 12345, now);
  ok('sim plans are deterministic for a seed', a.id === b.id && JSON.stringify(a.plan) === JSON.stringify(b.plan));
  const { evs, ships } = fleet(30, 12345);
  ok('sim fleet projects every shipment', ships.size === 30);
  ok('sim event ids are unique and none is recorded in the future',
    new Set(evs.map((e) => e.id)).size === evs.length && evs.every((e) => e.recordedAt <= now));
  const ex = deriveExceptions(ships, evs, now);
  ok('sim exceptions carry a rule and a known severity',
    ex.every((x) => !!x.rule && ['low', 'medium', 'high', 'critical'].includes(x.severity)));
  const later = now + 2 * D;
  const ids = new Set(evs.map((e) => e.id));
  const more = [...ships.values()].flatMap((s) => dueEvents(s, ids, later));
  ok('sim two days later only adds events, still unique and due',
    more.every((e) => e.recordedAt <= later && !ids.has(e.id)) &&
    new Set(more.map((e) => e.id)).size === more.length);
}

// world: a pure function of seed, place and time; probabilities stay probabilities.
{
  const w1 = new World(DEFAULT_WORLD);
  const w2 = new World(DEFAULT_WORLD);
  ok('world answers are deterministic across instances',
    w1.port('INNSA', now) === w2.port('INNSA', now) &&
    w1.customs('INNSA', now) === w2.customs('INNSA', now) &&
    w1.road('INNSA', 'GGN', now) === w2.road('INNSA', 'GGN', now) &&
    w1.decliner() === w2.decliner());
  ok('world probabilities and honesty stay in range',
    w1.rollProb('INNSA', now) >= 0 && w1.rollProb('INNSA', now) <= 0.7 &&
    w1.offloadProb('MAA', now) >= 0 && w1.offloadProb('MAA', now) <= 0.85 &&
    w1.honesty('DLV') >= 0.45 && w1.honesty('DLV') <= 1);
  const shocks = w1.shocks(now - 30 * D, now);
  ok('world shocks are ordered and well-formed',
    shocks.every((s, i) => s.end > s.start && s.magnitudeH > 0 && (i === 0 || shocks[i - 1].start <= s.start)));
  const scripted = script('x', makePlan(1, 7, now).plan, [], w1);
  const again = script('x', makePlan(1, 7, now).plan, [], w2);
  ok('world script for a plan is deterministic',
    JSON.stringify(scripted.map((e) => [e.id, e.recordedAt])) === JSON.stringify(again.map((e) => [e.id, e.recordedAt])));
}

// co2: distances positive, leg figures sum to the shipment, period totals reconcile.
{
  ok('co2 leg distances are positive and zero to itself',
    legKm('ocean', 'CNSHA', 'INNSA') > 0 && legKm('air', 'MAA', 'FRA') > 0 &&
    legKm('road', 'INNSA', 'GGN') > 0 && legKm('road', 'GGN', 'GGN') === 0);
  const ships: ReturnType<typeof project> extends Map<string, infer S> ? S[] : never[] = [];
  for (let i = 0; i < 40; i++) {
    const { id, plan, createdAt } = makePlan(i, 5, now, 60);
    const s = project([creationEvent(id, plan, createdAt), ...script(id, plan, [])].sort((x, y) => x.recordedAt - y.recordedAt), now).get(id);
    if (s) ships.push(s);
  }
  ok('co2 shipment total is the sum of its legs',
    ships.length > 0 && ships.every((s) => {
      const c = shipmentCo2(s);
      return Math.abs(chainKg(c) - c.legs.reduce((a, l) => a + l.kg, 0)) < 0.11 && chainKg(c) >= 0 && finite(c.intensity);
    }));
  const e = emissions(ships, { from: now - 90 * D, to: now });
  ok('co2 period totals reconcile by mode and client',
    e.shipments === e.byClient.reduce((a, c) => a + c.shipments, 0) &&
    Math.abs(e.estimatedKg - e.byMode.reduce((a, m) => a + m.estimatedKg, 0)) <= e.byMode.length &&
    e.estimatedKg >= 0 && finite(e.intensity));
}

// aud: cards, simulated invoices and matches stay in their status sets; money figures are finite.
{
  const { evs, ships } = fleet(40, 99);
  const cards = marketCards(now);
  ok('aud market cards exist with unique ids', cards.length > 0 && new Set(cards.map((c) => c.id)).size === cards.length);
  cards.forEach((c, i) => evs.push({ id: 'rc' + i, aggregateId: c.id, shipmentId: c.id, type: 'RATECARD_PUBLISHED', card: c, occurredAt: now, recordedAt: now, source: 'manual', actor: 'fin' } as unknown as KernelEvent));
  let m = matchInvoices(projectAudit(evs, ships, new Map()));
  const invs = simInvoices(ships, m.contractFor, m.invoices, now, 20);
  ok('aud simulated invoices respect the cap', invs.length <= 20);
  invs.forEach((iv, i) => evs.push({ id: 'iv' + i, aggregateId: iv.id, shipmentId: iv.id, type: 'INVOICE_RECEIVED', invoice: iv, occurredAt: now, recordedAt: now + i, source: 'sim', actor: 'sim' } as unknown as KernelEvent));
  m = matchInvoices(projectAudit(evs, ships, new Map()));
  ok('aud every invoice is matched into a known status with finite overbilling',
    m.invoices.length === invs.length &&
    m.invoices.every((i) => typeof i.status === 'string' && i.status.length > 0 && finite(i.overbilledInr) && i.overbilledInr >= 0));
  const acc = accruals(ships, m.contractFor, m.invoices);
  ok('aud accrual rows carry finite expected amounts',
    acc.every((r) => finite(r.expectedInr) && r.expectedInr >= 0));
}

// intake: each sample file is detected as its own template; postable rows are a subset; times parse.
{
  const { ships } = fleet(40, 777);
  const list = [...ships.values()];
  const idx = buildIndex(list);
  for (const kind of ['dcsa', 'fsu', 'road'] as const) {
    const f = sampleFile(kind, list, now);
    const rows = parseCsv(f.text);
    const t = TEMPLATES.find((x) => x.detect(rows[0]));
    const objs = rows.slice(1).map((r) => Object.fromEntries(rows[0].map((k, i) => [k, r[i] ?? ''])));
    const c = t ? objs.map((o, i) => resolve(t.toCandidate(o, i + 1), idx, ships)) : [];
    ok(`intake ${kind} sample is detected and resolves within its rows`,
      t?.id === kind && c.length === objs.length && c.filter(postable).length <= c.length &&
      c.every((x) => Array.isArray(x.errors)));
  }
  ok('intake parseWhen lands on the stated instant',
    parseWhen('13-12-2026', 'Asia/Kolkata', '14:30') === Date.UTC(2026, 11, 13, 9, 0) &&
    parseWhen('not a date', 'Asia/Kolkata') === undefined);
}

// ord: sample orders, equipment utilisation, ranked tenders in order, responses well-formed.
{
  const os = sampleOrders(12, now, 42);
  ok('ord sample orders are deterministic and complete',
    os.length === 12 && JSON.stringify(sampleOrders(12, now, 42).map((o) => o.ref)) === JSON.stringify(os.map((o) => o.ref)));
  ok('ord equipment utilisation stays within capacity, air is loose cargo',
    os.every((o) => {
      const eq = buildEquipment(lanesFor(o.origin, o.destination)[0].id, o.weightKg, o.volumeCbm);
      return eq.mode === 'air'
        ? eq.type === 'Loose' && eq.count === 1 && eq.label.startsWith('Loose cargo')
        : eq.count >= 1 && eq.utilVol > 0 && eq.utilVol <= 1.01 && eq.utilWt > 0 && eq.utilWt <= 1.01;
    }));
  const evs: KernelEvent[] = os.map((o, i) => ({ id: 'e' + i, aggregateId: o.id, shipmentId: o.id, type: 'ORDER_CREATED', order: o, occurredAt: now, recordedAt: now, source: 'sim', actor: 'x' }) as unknown as KernelEvent);
  const o = os[0];
  const lane = lanesFor(o.origin, o.destination)[0];
  evs.push({ id: 'lp', aggregateId: 'L1', shipmentId: 'L1', type: 'LOAD_PLANNED', load: { id: 'L1', ref: 'LD-1', clientId: o.clientId, orderIds: [o.id], laneId: lane.id, equipment: buildEquipment(lane.id, o.weightKg, o.volumeCbm), startAt: now + 7200000, simulated: true, autopilot: true }, occurredAt: now, recordedAt: now, source: 'manual', actor: 'x' } as unknown as KernelEvent);
  let p = projectOrders(evs, new Map(), now);
  const cards = scorecards([], p.tenders);
  const load = p.loads.get('L1')!;
  ok('ord planned load holds its order and legs', !!load && load.orderIds.includes(o.id) && load.legs.length > 0);
  for (const leg of load.legs) {
    const r = rankLeg(load, leg.seq, load.weightKg, load.volumeCbm, cards);
    ok(`ord leg ${leg.seq} ranking is ordered with finite scores`,
      r.length > 0 && r.every((x, i) => x.rank === i + 1 && finite(x.score) && x.rate > 0));
    evs.push(tenderEvent(load, leg.seq, r[0], 'x'));
  }
  p = projectOrders(evs, new Map(), now);
  ok('ord tenders are recorded and simulated responses are well-formed',
    p.tenders.length === load.legs.length &&
    p.tenders.every((t) => {
      const mode = p.loads.get('L1')!.legs.find((l) => l.seq === t.legSeq)!.mode;
      const resp = simResponse(t, mode);
      return resp === null || (resp.response === 'accepted' || resp.response === 'rejected');
    }));
}

// ops: acting alone starts closed; withinLimits only ever picks earned, paying, in-limit moves.
{
  ok('ops acting alone is off by default', DEFAULT_LIMITS.perActionInr === 0 && !actsAlone(DEFAULT_LIMITS));
  const plan = {
    actions: [
      { id: 'a', sid: 'sa', kind: 'EXPRESS_ROAD', costInr: 100, avoidedInr: 500 },
      { id: 'b', sid: 'sb', kind: 'EXPRESS_ROAD', costInr: 99999, avoidedInr: 999999 },
      { id: 'c', sid: 'sc', kind: 'REROUTE', costInr: 100, avoidedInr: 500 },
      { id: 'd', sid: 'sd', kind: 'EXPRESS_ROAD', costInr: 400, avoidedInr: 100 },
    ],
    resources: [],
  } as unknown as Plan;
  const earned = new Set(['EXPRESS_ROAD']) as Parameters<typeof withinLimits>[2];
  ok('ops withinLimits is empty while acting alone is off',
    withinLimits(plan, DEFAULT_LIMITS, earned, 0, Infinity).length === 0);
  const picked = withinLimits(plan, { level: 2, perActionInr: 1000, perIncidentInr: 1000, perDayInr: 1000 }, earned, 0, Infinity);
  ok('ops withinLimits picks only the earned, paying, in-limit move',
    picked.length === 1 && picked[0] === 'a');
}

// radar: incidents only name shipments from the fleet, with finite excess over normal.
{
  const { ships } = fleet(40, 12345);
  const own = [...ships.values()];
  const ix = new ObsIndex(own);
  const r = computeRadar(ix, own, now);
  const ids = new Set(own.map((s) => s.id));
  ok('radar incidents are well-formed and name only fleet shipments',
    r.incidents.every((i) => finite(i.excessH) && finite(i.normalH) && i.n >= 0 &&
      i.affected.every((a) => ids.has(a.sid)) && i.unadvised >= 0 && i.newlyLate >= 0));
  ok('radar index keys are present for a non-empty fleet', ix.byKey.size > 0);
}

done();
