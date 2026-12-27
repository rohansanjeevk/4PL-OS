// One plan through a practice year (#1453): the same made-up company, run day by day twice, with every order planned step by
// step as today or by the one plan (oneplan.ts). Simulated throughout; a run's events stay in memory (company/contract.ts).
//
// The year is the practice year's own runner (company/run.ts) with the rules and a stand-in person deciding. What joins it
// here comes in through the outside world the runner asks at every step (`RunOpts.makeWorld`), so the runner is unchanged:
//   orders     an order book of its own beside the company's shipments: new orders each week, made up as practiceBook
//              (oneplanpractice.ts) makes them, known one to nine days before they are ready. The same in both ways
//   planning   on fixed days of the week, at 06:00 UTC, over every order still open, with what the log has taught by then:
//              delays (twin.ts), carriers' records (scorecards), space already used
//   approving  the loads that leave before the next planning day and `leadD` days more. The others wait and are planned
//              again with the orders that came since. An approved load is never taken back
//   carriers   the plan's carriers are asked first, as the One plan screen asks them. From there on the year decides:
//              they accept, turn down, go quiet or roll a sailing by their own character, the stand-in person asks the next
//              one, and the load leaves later if that takes long. The runner's person stops when every carrier has said no;
//              here they are asked again, the best first, a day after the last answer. The same in both ways
//
// Counted at the end, from the log: what the carriers that took each load agreed, what each arrival cost against the
// order's own terms (`costOfArrival`), and minimums missed on space held. What carriers bill on top is left out, since both
// ways audit it alike. An order not there by the end of the run is charged up to that moment, and counted.
import type { KernelEvent, ShipmentState } from './types';
import type { Allocation } from './allocation';
import { WEEK, weeklyVolumes, weekStart } from './allocation';
import { applyLanes, laneDuration } from './lanes';
import { applyReference } from './ref';
import { D, H, evtId, hash, rng } from './ids';
import type { LatenessSettings } from './lateness';
import { buildBook, costOfArrival, figuresOf, latePartsOf, ruleBreaks, tenderWaits, type Built, type PlanInput, type PlanLoad } from './oneplan';
import { practiceBook, practiceLanes, practiceStores } from './oneplanpractice';
import { projectOrders, rankLeg, scorecards, buildEquipment, TENDER_WINDOW_H, type Equipment, type LoadPlan, type LoadState, type Order, type OrderState } from './orders';
import { drawOrders, orderRates, PAST_W, type Later, type Ready } from './planahead';
import { project } from './projector';
import { distanceKm } from './sim';
import { TRIP_TRUCKS } from './trips';
import { fitSteps, type StepModel } from './twin';
import { makeWorld } from './company/people';
import type { MakeWorld, OutsideWorld, RunResult, RunSettings, WorldStep } from './company/contract';

export type YearWay = 'today' | 'one plan';
export interface YearSettings {
  /** new orders a week */
  perWeek: number;
  /** orders keep coming for this many days; the rest of the run lets the last ones arrive */
  orderDays: number;
  /** days of the run's week on which plans are made: 0 is the weekday the run starts on */
  planOn: number[];
  /** a load is approved when it leaves before the next planning day and this many days more */
  leadD: number;
  /** what a day without stock costs at a site, a line */
  stockoutInr: number;
  /** the plan counts the time a refusal costs, from the year's own tenders so far (oneplan.ts `tenderWaits`) */
  waits: boolean;
  /** clients send their orders this many days sooner than the practice book has them */
  soonerD: number;
  /** the week of the company's year the run starts in, so that each quarter has orders of its own */
  firstWeek: number;
  /** draws of expected orders by which a load may be held a day (planahead.ts, #1479); 0 approves as before */
  futures: number;
  /** false looks at the next planning day with the known orders alone: what waiting does without a forecast */
  expect: boolean;
  /** a load is held only when waiting is expected to save this share of what it costs now */
  margin: number;
  /** days ahead for which orders are expected; 0 only until the next planning day, so that a load never waits for an order
   *  that could not be known when it is planned again */
  expectD: number;
  /** and only when no more late orders than this are expected for it */
  lateMore: number;
}
export const YEAR: YearSettings = { perWeek: 40, orderDays: 91, planOn: [0, 1, 2, 3, 4], leadD: 2, stockoutInr: 4000, waits: true, soonerD: 0, firstWeek: 0, futures: 0, expect: true, margin: 0.05, expectD: 0, lateMore: Infinity };

export interface YearOrder {
  order: Order;
  /** when the company hears of it */
  at: number;
  /** when each of its items runs out at its site, by `site|sku` */
  runsOutAt: Record<string, number>;
}
export interface YearBook {
  orders: YearOrder[];
  lateness: LatenessSettings;
  allocations: Allocation[];
  /** orders of the weeks before the run, all known when it starts: what a forecast is made from */
  past: YearOrder[];
}
/** The year's orders, from the seed alone. */
export function yearBook(seed: number, start: number, y: YearSettings = YEAR): YearBook {
  const out: YearBook = { orders: [], lateness: { clients: new Map(), sites: new Map() }, allocations: [], past: [] };
  let r = rng((seed * 15485863 + 13 + y.firstWeek) >>> 0);
  for (let w = -PAST_W - 1; w * 7 < y.orderDays; w++) {
    if (w === 0) r = rng((seed * 15485863 + 11 + y.firstWeek) >>> 0);
    const from = start + w * WEEK;
    const b = practiceBook(y.perWeek, from, seed * 1000 + y.firstWeek + w, { stockoutInr: y.stockoutInr });
    for (const [k, v] of b.lateness.clients) out.lateness.clients.set(k, v);
    for (const [k, v] of b.lateness.sites) out.lateness.sites.set(k, v);
    if (!w) out.allocations = b.allocations.map((a) => ({ ...a, from: weekStart(start), to: weekStart(start) + 80 * WEEK }));
    for (const o of b.orders) {
      const order: Order = { id: o.id, ref: o.ref, clientId: o.clientId, origin: o.origin, destination: o.destination, readyAt: o.readyAt, requiredAt: o.requiredAt, incoterm: o.incoterm, lines: o.lines, weightKg: o.weightKg, volumeCbm: o.volumeCbm };
      const keys = o.lines.map((l) => `${o.destination}|${l.sku}`);
      const at = Math.max(from + H, Math.min(from + r() * 5 * D, o.readyAt - (1 + r()) * D));
      (w < 0 ? out.past : out.orders).push({ order, at: Math.round(w < 0 ? Math.min(start - H, at) : Math.max(start + H, at - y.soonerD * D)), runsOutAt: Object.fromEntries(keys.map((k) => [k, b.runsOutAt[k]])) });
    }
  }
  out.orders.sort((a, b) => a.at - b.at || (a.order.id < b.order.id ? -1 : 1));
  return out;
}

/** One load as it was approved: what the end of the year needs to price it. */
export interface Approved {
  loadId: string;
  at: number;
  orderIds: string[];
  /** hours after the start each stop is reached; one entry unless it is a trip */
  stops: { site: string; offH: number }[];
  /** the trip's road km over the direct road's, in price; 1 for a direct load */
  tripShare: number;
  /** held space it was planned on, `allocationId|week` */
  held: string[];
  /** what the plan expected its lateness to cost */
  lateInr: number;
  /** hours it expected to lose finding carriers */
  slipH: number;
  /** a carrier for every leg was found */
  booked?: boolean;
}
export interface Round {
  at: number;
  open: number;
  approved: number;
  /** loads that could have gone and were held for orders that may come */
  held: number;
  /** the two plans for the same open orders, on the plan's own prices: what the saving looked like that day */
  todayInr: number;
  planInr: number;
  gap: number | null;
  /** what the plan expected of the loads approved that day */
  expected: { freightInr: number; latenessInr: number };
  /** rules the plan broke, by the check that does not trust the solver */
  broken: string[];
  method: string;
}
/** A plan for a book. Synchronous, because a run may not yield (company/contract.ts). */
export type Planner = (built: Built) => { loads: PlanLoad[]; todayInr: number; planInr: number; gap: number | null; method: string };

/** What a day's wait would cost each load, in each future; planahead.ts `worthHolding`, made synchronous. */
export type Holder = (futures: Built[], loads: Ready[]) => Later[];

export interface YearWorld {
  makeWorld: MakeWorld;
  approved: Approved[];
  rounds: Round[];
}
/** The outside world of people.ts, with the order book and whoever plans it. */
export function plannedWorld(book: YearBook, y: YearSettings, plan: Planner, holder?: Holder): YearWorld {
  const approved: Approved[] = [];
  const rounds: Round[] = [];
  const makes: MakeWorld = (s: RunSettings): OutsideWorld => {
    // the runner has just put the sample lists back: the practice stores and lanes go on top, for this run
    const stores = practiceStores(s.start);
    applyReference({ clients: [], parties: [], locations: stores.locations, lanes: [] }, true);
    applyLanes([...practiceLanes(), ...stores.lanes], true);
    const world = makeWorld(s);
    const by = new Map(book.orders.map((o) => [o.order.id, o]));
    let next = 0;
    /** the first planning moment after `t` */
    const after = (t: number) => {
      for (let d = Math.floor((t - s.start) / D); ; d++) {
        const at = s.start + d * D + 6 * H;
        if (y.planOn.includes(((d % 7) + 7) % 7) && at > t) return at;
      }
    };
    const planRound = (log: readonly KernelEvent[], t: number): KernelEvent[] => {
      const events = log as KernelEvent[];
      const ships = project(events, t);
      const ord = projectOrders(events, ships, t);
      const open = [...ord.orders.values()].filter((o) => o.status === 'Open' && by.has(o.id));
      if (!open.length) return [];
      const cards = scorecards(ships.values(), [...ord.tenders.values()]);
      const own = [...ships.values()];
      const model: StepModel | null = own.length < 20 ? null : fitSteps(own, t);
      const runsOutAt: Record<string, number> = {};
      for (const o of open) for (const [k, v] of Object.entries(by.get(o.id)!.runsOutAt)) runsOutAt[k] = Math.min(runsOutAt[k] ?? Infinity, v);
      // space used: what is booked, and what was approved and is still being tendered
      const vols = weeklyVolumes(ships.values());
      const used: Record<string, number> = {};
      for (const a of book.allocations) for (const [week, v] of vols.get(a.laneKey) ?? []) used[`${a.id}|${week}`] = v.get(a.partyId) ?? 0;
      for (const a of approved) if (ord.loads.get(a.loadId)?.status !== 'Booked') for (const k of a.held) used[k] = (used[k] ?? 0) + 1;
      const x: PlanInput = { orders: open, now: t, cards, lateness: book.lateness, model, allocations: book.allocations, allocationUsed: used, runsOutAt, waits: y.waits ? tenderWaits(ord.loads.values(), t, (id) => ships.get(id)?.createdAt) : null, askAheadH: (after(t) - t) / H + y.leadD * 24 };
      const built = buildBook(x);
      const b = built.book;
      const p = plan(built);
      const until = after(t) + y.leadD * D;
      const out: KernelEvent[] = [];
      let go = p.loads.filter((l) => b.choices[l.choice].start < until);
      const ready = go.length;
      if (holder && y.futures && go.length) {
        const then = after(t);
        const known = [...book.past, ...book.orders.filter((o) => o.at <= t)].map((o): OrderState => ({ ...o.order, createdAt: o.at, createdBy: 'practice', source: 'sim', status: 'Open' }));
        const draws = y.expect ? drawOrders(orderRates(known, t), t, y.futures, s.seed, y.expectD || (then - t) / D) : [[]];
        // only an order of the same client from the same place could share a load that is ready
        const near = new Set(go.flatMap((l) => l.orderIds.map((id) => `${by.get(id)!.order.clientId}|${by.get(id)!.order.origin}`)));
        const books = draws.map((all) => all.filter((o) => near.has(`${o.clientId}|${o.origin}`))).map((more) => buildBook({ ...x, now: then, orders: [...open, ...more], askAheadH: (after(then) - then) / H + y.leadD * 24 }));
        const loads = go.map((l): Ready => {
          const f = figuresOf({ ...b, orders: b.orders.filter((o) => l.orderIds.includes(o.id)), commitments: [] }, [l]);
          return { orderIds: l.orderIds, commits: b.choices[l.choice].commits, nowInr: f.totalInr, nowLate: f.lateOrders };
        });
        const later = holder(books, loads);
        go = go.filter((_, i) => !(later[i].inr < loads[i].nowInr * (1 - y.margin) && later[i].late <= loads[i].nowLate + y.lateMore));
      }
      const kept = new Set(go.flatMap((l) => l.orderIds));
      const e = figuresOf({ ...b, orders: b.orders.filter((o) => kept.has(o.id)), commitments: [] }, go);
      rounds.push({ at: t, open: open.length, approved: go.length, held: ready - go.length, expected: { freightInr: e.freightInr + e.refusalInr, latenessInr: e.latenessInr }, todayInr: p.todayInr, planInr: p.planInr, gap: p.gap, broken: ruleBreaks(b, p.loads), method: p.method });
      for (const l of go) {
        const c = b.choices[l.choice];
        const r = b.routes[c.route];
        const os = l.orderIds.map((id) => b.orders.find((o) => o.id === id)!);
        const kg = os.reduce((a, o) => a + o.kg, 0);
        const cbm = os.reduce((a, o) => a + o.cbm, 0);
        const id = `L${hash(`year:${s.seed}:${[...l.orderIds].sort().join('+')}`).slice(0, 9).toUpperCase()}`;
        // a moment apart, so that they are written and read in this order
        const base = () => ({ aggregateId: id, shipmentId: id, occurredAt: t, recordedAt: t - 1000 + out.length, source: 'sim' as const, actor: 'sim' });
        const plan1: LoadPlan = { id, ref: `LD-${hash(id).slice(0, 5).toUpperCase()}`, clientId: os[0].clientId, orderIds: l.orderIds, laneId: r.laneId, equipment: buildEquipment(r.laneId, kg, cbm), startAt: Math.max(t + 2 * H, c.start), simulated: true, autopilot: false };
        out.push({ ...base(), id: evtId('sim', 'year', id, 'PLANNED'), type: 'LOAD_PLANNED', load: plan1 } as KernelEvent);
        const u = c.units.find((q) => q.type === l.unit)!;
        let equipment: Equipment = plan1.equipment;
        if (r.mode !== 'air') {
          equipment = { mode: r.mode, type: l.unit, count: l.count, utilVol: cbm / (u.cbm * l.count), utilWt: kg / (u.kg * l.count), label: `${l.count} × ${l.unit}` };
          out.push({ ...base(), id: evtId('sim', 'year', id, 'EQ'), type: 'LOAD_EQUIPMENT_SET', loadId: id, equipment, was: 'one plan' } as KernelEvent);
        }
        if (r.trip) out.push({ ...base(), id: evtId('sim', 'year', id, 'TRIP'), type: 'TRIP_APPROVED', loadId: id, origin: r.legs[0].from, stops: r.stops.map((q) => ({ destination: q.site, orderIds: os.filter((o) => o.destination === q.site).map((o) => o.id) })), truck: l.unit, km: Math.round(r.km), departAt: c.start, serviceMin: 45 } as KernelEvent);
        r.legs.forEach((g, i) => {
          const q = rankLeg({ ...plan1, equipment }, i + 1, kg, cbm, cards).find((v) => v.partyId === c.parties[i]);
          if (!q) return; // the runner asks its own best one
          const tid = `tdr_${hash(`${id}:${i + 1}:${q.partyId}:0`)}`;
          out.push({ ...base(), id: evtId('tender', tid), type: 'TENDER_SENT', tender: { id: tid, loadId: id, legSeq: i + 1, partyId: q.partyId, rank: q.rank, rate: q.rate, ccy: q.ccy, rateInr: Math.round(q.rateInr), expiresAt: t + TENDER_WINDOW_H[g.mode] * H } } as KernelEvent);
        });
        const truck = r.trip ? TRIP_TRUCKS.find((q) => q.type === l.unit)! : null;
        const tripShare = truck ? Math.max(truck.min, r.km * truck.perKm) / Math.max(truck.min, distanceKm(r.legs[0].from, r.legs[0].to) * truck.perKm) : 1;
        const held = c.commits.map((k) => b.commitments.find((q) => q.id === k)!).map((q) => `${book.allocations.find((a) => a.partyId === q.partyId && a.laneKey === q.laneKey)!.id}|${q.week}`);
        approved.push({ loadId: id, at: t, orderIds: l.orderIds, stops: r.stops, tripShare, held, lateInr: l.orderIds.reduce((q, o) => q + b.late[`${o}|${c.id}`].inr, 0), slipH: c.slipH ?? 0 });
      }
      return out;
    };
    /** Legs nobody has taken a day after the last answer: the best carrier not asked yet, else the best one once more. */
    const askAgain = (events: KernelEvent[], t: number): KernelEvent[] => {
      const waiting = new Set(approved.filter((a) => !a.booked).map((a) => a.loadId));
      if (!waiting.size) return [];
      const booked = new Set(events.filter((e) => e.type === 'LOAD_BOOKED').map((e) => e.aggregateId));
      for (const a of approved) if (booked.has(a.loadId)) a.booked = true;
      const mine = events.filter((e) => waiting.has(e.aggregateId) || (e.type === 'ORDER_CREATED' && by.has(e.aggregateId)));
      const out: KernelEvent[] = [];
      let cards: ReturnType<typeof scorecards> | null = null;
      for (const l of projectOrders(mine, new Map(), t).loads.values())
        for (const g of l.legs) {
          const last = g.tenders[g.tenders.length - 1];
          if (l.status === 'Booked' || !last || g.accepted || g.live || t - (last.respondedAt ?? last.expiresAt) < D) continue;
          if (!cards) {
            const ships = project(events, t);
            cards = scorecards(ships.values(), [...projectOrders(events, ships, t).tenders.values()]);
          }
          const ranked = rankLeg(l, g.seq, l.weightKg, l.volumeCbm, cards);
          const q = ranked.find((v) => !g.tenders.some((x) => x.partyId === v.partyId)) ?? ranked[0];
          const tid = `tdr_${hash(`${l.id}:${g.seq}:${q.partyId}:${g.tenders.length}`)}`;
          out.push({ aggregateId: l.id, shipmentId: l.id, occurredAt: t, recordedAt: t, source: 'sim', actor: 'sim', id: evtId('tender', tid), type: 'TENDER_SENT', tender: { id: tid, loadId: l.id, legSeq: g.seq, partyId: q.partyId, rank: q.rank, rate: q.rate, ccy: q.ccy, rateInr: Math.round(q.rateInr), expiresAt: t + TENDER_WINDOW_H[g.mode] * H } } as KernelEvent);
        }
      return out;
    };
    return {
      parties: world.parties,
      decide: (item, at) => world.decide(item, at),
      step(log, from, to): WorldStep {
        const said = world.step(log, from, to);
        const mine: KernelEvent[] = [];
        while (next < book.orders.length && book.orders[next].at <= to) {
          const { order, at } = book.orders[next++];
          mine.push({ aggregateId: order.id, shipmentId: order.id, occurredAt: at, recordedAt: at, source: 'sim', actor: 'sim', id: evtId('sim', 'year', order.id, 'ORDER'), type: 'ORDER_CREATED', order } as KernelEvent);
        }
        mine.push(...askAgain([...log, ...said.events] as KernelEvent[], to));
        const round = after(from);
        // orders of this step are written after it, so a planning day sees the ones that came before it
        if (round <= to) mine.push(...planRound(log, to));
        return { ...said, events: [...said.events, ...mine] };
      },
    };
  };
  return { makeWorld: makes, approved, rounds };
}

/** What the year came to for the order book, from the log. Money is internal. */
export interface YearFigures {
  orders: number;
  loads: number;
  freightInr: number;
  latenessInr: number;
  shortfallInr: number;
  totalInr: number;
  late: number;
  daysLate: number;
  /** not there by the end of the run; also counted late when past the date they were needed */
  undelivered: number;
  /** orders never put on a load */
  unplanned: number;
  /** first asks a carrier did not take */
  refused: number;
  /** days loads left after the plan's own start, for want of a carrier */
  slipDays: number;
  /** the part of `latenessInr` those days cost */
  slipInr: number;
  /** rules broken: by a plan, by an order on no load or two, or refused by the gate */
  broken: string[];
}
export function yearFigures(run: RunResult, book: YearBook, w: Pick<YearWorld, 'approved' | 'rounds'>): YearFigures {
  const end = run.settings.start + run.settings.days * D;
  const ships: Map<string, ShipmentState> = project(run.log, end);
  const { loads } = projectOrders(run.log, ships, end);
  const f: YearFigures = { orders: book.orders.length, loads: w.approved.length, freightInr: 0, latenessInr: 0, shortfallInr: 0, totalInr: 0, late: 0, daysLate: 0, undelivered: 0, unplanned: 0, refused: 0, slipDays: 0, slipInr: 0, broken: w.rounds.flatMap((r) => r.broken) };
  const arrived = new Map<string, number>();
  const slipped = new Map<string, number>();
  const on = new Map<string, number>();
  const by = new Map(book.orders.map((o) => [o.order.id, o]));
  for (const a of w.approved) {
    const l: LoadState | undefined = loads.get(a.loadId);
    if (!l) {
      f.broken.push(`Load ${a.loadId} was approved and is not in the log.`);
      continue;
    }
    for (const g of l.legs) {
      const got = g.accepted ?? g.tenders[g.tenders.length - 1];
      if (got) f.freightInr += got.rateInr * a.tripShare;
      if (g.tenders.length && g.accepted !== g.tenders[0]) f.refused++;
    }
    const sh = l.shipmentId ? ships.get(l.shipmentId) : undefined;
    const first = sh?.legs[0]?.milestones[0]?.plannedAt;
    const slip = first != null ? Math.max(0, first - l.startAt) : 0;
    f.slipDays += slip / D;
    for (const id of a.orderIds) {
      on.set(id, (on.get(id) ?? 0) + 1);
      if (by.get(id)!.order.readyAt > l.startAt + 1) f.broken.push(`${by.get(id)!.order.ref} left before it was ready.`);
      if (!sh?.actualDelivery) continue;
      // a trip's stops are timed by the trip, since the shipment it is booked as runs the direct road
      const stop = a.stops.find((q) => q.site === by.get(id)!.order.destination)!;
      arrived.set(id, sh.actualDelivery + (a.stops.length > 1 ? stop.offH * H - laneDuration(l.laneId) : 0));
      slipped.set(id, slip);
    }
  }
  for (const { order, runsOutAt } of book.orders) {
    const n = on.get(order.id) ?? 0;
    if (!n) f.unplanned++;
    if (n > 1) f.broken.push(`${order.ref} is on ${n} loads.`);
    const at = arrived.get(order.id);
    if (at == null) f.undelivered++;
    const terms = { late: latePartsOf({ ...order, createdAt: 0, createdBy: 'practice', source: 'sim' as const, status: 'Open' as const }, book.lateness, runsOutAt), requiredAt: order.requiredAt };
    const c = costOfArrival(terms, at ?? end);
    if (at != null) f.slipInr += c.inr - costOfArrival(terms, at - slipped.get(order.id)!).inr;
    f.latenessInr += c.inr;
    f.daysLate += c.days;
    if (c.days > 0) f.late++;
  }
  // minimums, in the whole weeks orders were coming; the company's other shipments count towards them too
  const vols = weeklyVolumes(ships.values());
  const last = book.orders[book.orders.length - 1]?.at ?? 0;
  for (const a of book.allocations)
    for (let t = weekStart(run.settings.start) + WEEK; t + WEEK <= last; t += WEEK) f.shortfallInr += Math.max(0, (a.minPerWeek ?? 0) - (vols.get(a.laneKey)?.get(t)?.get(a.partyId) ?? 0)) * (a.penaltyInr ?? 0);
  for (const r of run.refusals) f.broken.push(`Refused: ${r.why}`);
  f.totalInr = f.freightInr + f.latenessInr + f.shortfallInr;
  return f;
}
