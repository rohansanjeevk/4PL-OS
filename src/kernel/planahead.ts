// Planning with orders that are only expected (#1479): which loads to approve now, and which are worth holding a day because
// an order that could share them is likely to come. Sandbox only, no AI.
//
//   forecast    orders a week for each client and pair of places, by the app's own method (demandfc.ts `forecastSeries`),
//               from the orders already received. The current, unfinished week is not forecast from
//   a future    one draw of the orders of the next days: how many from that rate (Poisson), each a copy of one of the same
//               client's past orders between the same places, moved to a day it could come. So sizes, goods and notice are ones
//               that client has really had, and nothing is read from orders that have not come yet
//   the choice  a load may go now, at what it costs now, or its orders may be planned again on the next planning day. What they
//               would add to the bill then is the plan's cost with them less its cost without them, in each future. A load is
//               held when that is less on average than what it costs now
//
// An expected order never gets a carrier or a truck: it is only ever part of a future, and every load approved holds known
// orders alone. Costs are internal.
import { WEEK, weekStart } from './allocation';
import { forecastSeries } from './demandfc';
import { D, hash, rng } from './ids';
import { blocksOf, figuresOf, loadOn, runPlan, type Book, type Built, type PlanLoad } from './oneplan';
import type { solveMip } from './optimise';
import type { OrderState } from './orders';

/** Days ahead for which orders are expected. */
export const EXPECT_D = 7;
/** Past weeks a forecast is made from, and past orders a copy is taken from. */
export const PAST_W = 26;

export interface OrderRate {
  key: string;
  clientId: string;
  origin: string;
  destination: string;
  /** orders expected in the 7 days from now */
  week: number;
  past: OrderState[];
}
/** Orders expected in the next 7 days, by client and pair of places, from those received before `now`. */
export function orderRates(orders: Iterable<OrderState>, now: number): OrderRate[] {
  const this0 = weekStart(now);
  const by = new Map<string, OrderState[]>();
  let first = Infinity;
  for (const o of orders) {
    if (o.createdAt >= now || o.status === 'Cancelled') continue;
    const k = `${o.clientId}|${o.origin}|${o.destination}`;
    by.set(k, [...(by.get(k) ?? []), o]);
    first = Math.min(first, o.createdAt);
  }
  // the week of the very first order is cut short, so it is left out
  const from = Math.max(weekStart(first) + WEEK, this0 - PAST_W * WEEK);
  const weeks = Math.round((this0 - from) / WEEK);
  const out: OrderRate[] = [];
  for (const [key, os] of [...by].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const y = Array.from({ length: Math.max(0, weeks) }, () => 0);
    for (const o of os) if (o.createdAt >= from && o.createdAt < this0) y[Math.floor((o.createdAt - from) / WEEK)]++;
    const fc = forecastSeries(y, 'week', 2);
    if (!fc) continue;
    // the days left of this week, then those of the next
    const left = (this0 + WEEK - now) / WEEK;
    const week = fc.ahead[0].mid * left + fc.ahead[1].mid * (1 - left);
    if (week > 0) out.push({ key, clientId: os[0].clientId, origin: os[0].origin, destination: os[0].destination, week, past: os.filter((o) => o.createdAt >= from) });
  }
  return out.filter((r) => r.past.length);
}
/** `n` futures of the orders to come before `now` + EXPECT_D, each order marked by an id starting `exp:`. */
export function drawOrders(rates: OrderRate[], now: number, n: number, seed: number, days = EXPECT_D): OrderState[][] {
  return Array.from({ length: n }, (_, f) => {
    const r = rng((Number.parseInt(hash(`expect:${seed}:${f}`).slice(0, 8), 36) ^ Math.floor(now / D)) >>> 0);
    const out: OrderState[] = [];
    for (const q of rates) {
      // Poisson, by multiplying even draws
      const stop = Math.exp((-q.week * days) / 7);
      let k = 0;
      for (let p = r(); p > stop; p *= r()) k++;
      for (let i = 0; i < k; i++) {
        const o = q.past[Math.floor(r() * q.past.length)];
        const move = now + r() * days * D - o.createdAt;
        out.push({ ...o, id: `exp:${f}:${q.key.replace(/\|/g, '-')}:${i}`, ref: 'expected', status: 'Open', createdAt: o.createdAt + move, readyAt: o.readyAt + move, requiredAt: o.requiredAt + move });
      }
    }
    return out;
  });
}

export interface Ready {
  orderIds: string[];
  /** what the load costs if it goes now: freight, refusals and lateness */
  nowInr: number;
  /** late orders it expects if it goes now */
  nowLate: number;
  /** held space it would use, by commitment id */
  commits: string[];
}
/** What waiting for the next planning day would add to the plan: money, and late orders expected. */
export interface Later {
  inr: number;
  late: number;
}
/** For each load ready to approve, what its orders would add to the plan of the next planning day if they waited for it, on
 *  average over the futures. `futures`: the book of that day, one for each draw of expected orders, with every known order. */
export async function worthHolding(futures: Built[], loads: Ready[], o: { seconds: number; solve: typeof solveMip }): Promise<Later[]> {
  const sums = loads.map((): Later => ({ inr: 0, late: 0 }));
  // where no expected order could share anything with a load, every future gives the same answer: it is worked out once
  const plain: (Later | undefined)[] = loads.map(() => undefined);
  for (const { book, today } of futures) {
    const run = (b: Book, from: PlanLoad[], only: Set<string>) => runPlan(b, { from, lateAs: null, ok: true, seconds: o.seconds, solve: o.solve, only });
    const blocks = blocksOf(book).map((os) => os.map((x) => x.id));
    // the orders that could share anything with each load; the rest cost the same either way
    const around = loads.map((l) => blocks.filter((ids) => ids.some((id) => l.orderIds.includes(id))).flat());
    const alone = around.map((ids) => !ids.some((id) => id.startsWith('exp:')));
    const asked = around.filter((_, i) => !alone[i] || !plain[i]).flat();
    const all = asked.length ? await run(book, today, new Set(asked)) : null;
    const cost = all && figuresOf(book, all.loads);
    for (const [i, l] of loads.entries()) {
      let more = alone[i] ? plain[i] : undefined;
      if (!more) {
        const gone = new Set(l.orderIds);
        const near = new Set(around[i].filter((id) => !gone.has(id)));
        const without: Book = { ...book, orders: book.orders.filter((x) => !gone.has(x.id)), commitments: book.commitments.map((c) => (l.commits.includes(c.id) ? { ...c, free: Math.max(0, c.free - 1), needs: Math.max(0, c.needs - 1) } : c)) };
        const left = all!.loads.flatMap((x) => {
          const ids = x.orderIds.filter((id) => !gone.has(id));
          const y = ids.length === x.orderIds.length ? x : ids.length ? loadOn(without, x.choice, ids) : null;
          return y ? [y] : [];
        });
        const f = figuresOf(without, near.size ? (await run(without, left, near)).loads : left);
        more = { inr: cost!.scoreInr - f.scoreInr, late: cost!.lateOrders - f.lateOrders };
        if (alone[i]) plain[i] = more;
      }
      sums[i].inr += more.inr / futures.length;
      sums[i].late += more.late / futures.length;
    }
  }
  return sums;
}
