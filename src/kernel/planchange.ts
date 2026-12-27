// A plan already in hand, and something changed (#1475): a new order, a carrier's no, a date moved, an order gone. Only the
// loads it touches are planned again; the rest stay as they are.
//
//   held       every load of the plan in hand is offered again as it was: route, start, carriers and orders (`HeldLoad`). A load
//              whose start has passed is offered as soon as one can leave. What no longer fits (an order that is ready too late
//              now, or too big for the truck, a carrier blocked or one that has just said no) is taken off it and planned anew
//   touched    the orders that are new, that changed, or that were taken off a load
//   at once    each touched order goes on the cheapest load it fits, or on a load of its own: an answer before the solver starts
//   solver     then the loads around the touched orders are freed and solved again, and then the whole of the lanes they are on.
//              Orders on lanes that share nothing with them are not looked at
//   few moves  an order is moved off its load only where that saves at least STAY_INR for each order moved, so two plans that
//              cost nearly the same differ in as little as can be. That figure is an assumption, and it is said on the screen
//
// Loads already approved are not open orders any more, so they are never moved. Every hard rule holds as in the plan itself.
import { buildBook, choiceId, figuresOf, loadOn, mayShare, ruleBreaks, runPlan, type Book, type Built, type HeldLoad, type OnePlan, type PlanInput, type PlanLoad } from './oneplan';
import { solveMip } from './optimise';
import type { OrderState } from './orders';

/** What moving an order off its load must save to be worth explaining: an assumption. */
export const STAY_INR = 3000;
/** Time for the solver on one change. */
export const CHANGE_SECONDS = 1.6;

export interface ChangeJob {
  built: Built;
  /** the plan in hand in the new book, without the orders that are touched */
  loads: PlanLoad[];
  touched: string[];
  /** where each order was: route, start and carriers */
  was: Record<string, string>;
}
/** What a person would have to explain. */
export interface Moves {
  /** orders that are not where the plan in hand had them: another route, start or carrier */
  moved: string[];
  /** orders that are new to the plan */
  added: string[];
  /** loads of the plan in hand with an order moved, and all of them */
  loads: number;
  of: number;
}
const key = (l: Pick<HeldLoad, 'route' | 'start' | 'parties' | 'tariff'>) => choiceId(l.route, l.start, l.parties, l.tariff);
/** A plan's loads as another book can hold them. */
export const heldOf = (b: Book, loads: PlanLoad[]): HeldLoad[] => loads.map((l) => ({ route: b.routes[b.choices[l.choice].route], start: b.choices[l.choice].start, parties: b.choices[l.choice].parties, orderIds: l.orderIds, ...(b.choices[l.choice].tariff ? { tariff: b.choices[l.choice].tariff } : {}) }));

/** The new facts, with the plan in hand laid over them. */
export function changeJob(prev: { book: Book; loads: PlanLoad[] }, x: PlanInput, stayInr = STAY_INR): ChangeJob {
  const held = heldOf(prev.book, prev.loads);
  const built = buildBook({ ...x, held });
  const b = built.book;
  const by = new Map(b.orders.map((o) => [o.id, o]));
  const old = new Map(prev.book.orders.map((o) => [o.id, o]));
  const was: Record<string, string> = {};
  const on: Record<string, string> = {};
  const touched = new Set<string>();
  const loads: PlanLoad[] = [];
  const at = new Map(b.choices.map((c, i) => [c.id, i]));
  for (const l of held) {
    const ids = l.orderIds.filter((id) => by.has(id));
    for (const id of ids) was[id] = key(l);
    if (!ids.length) continue;
    const i = at.get(key({ ...l, start: Math.max(l.start, x.now + 2 * 36e5) }));
    const fits = i == null ? [] : ids.filter((id) => b.late[`${id}|${b.choices[i].id}`] && !b.breaks[`${id}|${b.choices[i].id}`]);
    // two orders whose goods may not travel together any more: the later one named comes off
    const stay = fits.filter((id, n) => fits.slice(0, n).every((q) => mayShare(by.get(q)!, by.get(id)!)));
    const load = i != null && stay.length ? loadOn(b, i, stay) : null;
    const whole = load && (!l.route.trip || l.route.stops.every((s) => stay.some((id) => by.get(id)!.destination === s.site)));
    if (whole) {
      loads.push(load);
      for (const id of stay) on[id] = b.choices[i!].id;
    }
    for (const id of ids) if (!whole || !stay.includes(id) || changed(old.get(id)!, by.get(id)!)) touched.add(id);
    // an order gone leaves room behind: the others may do better now
    if (ids.length < l.orderIds.length) for (const id of ids) touched.add(id);
  }
  // space or a dock slot taken since: loads come off, the last to leave first, until what is left keeps every rule
  while (loads.length && ruleBreaks({ ...b, wishes: [] }, loads).length) {
    const now = ruleBreaks({ ...b, wishes: [] }, loads).length;
    const late = [...loads].sort((p, q) => b.choices[q.choice].start - b.choices[p.choice].start);
    const off = late.find((l) => ruleBreaks({ ...b, wishes: [] }, loads.filter((q) => q !== l)).length < now) ?? late[0];
    loads.splice(loads.indexOf(off), 1);
    for (const id of off.orderIds) (touched.add(id), delete on[id]);
  }
  for (const o of b.orders) if (!was[o.id]) touched.add(o.id);
  b.stay = { on, inr: stayInr };
  return { built, loads, touched: [...touched], was };
}
/** Another reason or rate, or one that starts half a day sooner or later: when stock runs out moves a little with every hour. */
const lateChanged = (a: Book['orders'][number]['late'], c: Book['orders'][number]['late']) => a.length !== c.length || a.some((p, i) => p.what !== c[i].what || p.perDay !== c[i].perDay || p.perLate !== c[i].perLate || p.cap !== c[i].cap || Math.abs(p.from - c[i].from) > 12 * 36e5);
const changed = (a: Book['orders'][number], c: Book['orders'][number]) => a.kg !== c.kg || a.cbm !== c.cbm || a.requiredAt !== c.requiredAt || a.origin !== c.origin || a.destination !== c.destination || a.temp !== c.temp || a.hazard !== c.hazard || lateChanged(a.late, c.late);

/** Every order that is on no load goes where it adds least, the biggest first. In milliseconds, and no rule is broken. */
export function placeRest(b: Book, loads: PlanLoad[]): PlanLoad[] {
  let out = [...loads];
  const on = new Set(loads.flatMap((l) => l.orderIds));
  const by = new Map(b.orders.map((o) => [o.id, o]));
  const cost = (l: PlanLoad) => figuresOf({ ...b, orders: l.orderIds.map((id) => by.get(id)!), commitments: [] }, [l]).scoreInr;
  const keeps = b.wishes.length ? { ...b, wishes: [] } : b;
  for (const o of b.orders.filter((q) => !on.has(q.id)).sort((p, q) => q.kg - p.kg)) {
    const tries: { l: PlanLoad; at: number; inr: number }[] = [];
    const open = (c: string) => b.late[`${o.id}|${c}`] && !b.breaks[`${o.id}|${c}`];
    out.forEach((l, at) => {
      if (!open(b.choices[l.choice].id) || !l.orderIds.every((id) => mayShare(by.get(id)!, o))) return;
      const next = loadOn(b, l.choice, [...l.orderIds, o.id]);
      if (next) tries.push({ l: next, at, inr: cost(next) - cost(l) });
    });
    b.choices.forEach((c, i) => {
      if (!open(c.id)) return;
      const next = loadOn(b, i, [o.id]);
      if (next) tries.push({ l: next, at: -1, inr: cost(next) });
    });
    for (const t of tries.sort((p, q) => p.inr - q.inr)) {
      const next = t.at < 0 ? [...out, t.l] : out.map((l, i) => (i === t.at ? t.l : l));
      if (ruleBreaks(keeps, next).length) continue;
      out = next;
      break;
    }
  }
  return out;
}

/** What a plan moves against the one in hand. */
export function movesOf(job: Pick<ChangeJob, 'built' | 'was'>, loads: PlanLoad[]): Moves {
  const b = job.built.book;
  const now = new Map(heldOf(b, loads).flatMap((l) => l.orderIds.map((id): [string, string] => [id, key(l)])));
  const moved = b.orders.filter((o) => job.was[o.id] && now.get(o.id) !== job.was[o.id]).map((o) => o.id);
  return { moved, added: b.orders.filter((o) => !job.was[o.id]).map((o) => o.id), loads: new Set(moved.map((id) => job.was[id])).size, of: new Set(Object.values(job.was)).size };
}

/** What is different for the open orders since a plan was made, by order. `back`: orders whose approved load was cancelled. */
export function changesSince(was: Iterable<OrderState>, open: Iterable<OrderState>, approved: Set<string>, back: Set<string>): { fresh: string[]; moved: string[]; gone: string[] } {
  const old = new Map([...was].map((o) => [o.id, o]));
  const now = new Map([...open].map((o) => [o.id, o]));
  const same = (a: OrderState, c: OrderState) => a.readyAt === c.readyAt && a.requiredAt === c.requiredAt && a.weightKg === c.weightKg && a.volumeCbm === c.volumeCbm && a.origin === c.origin && a.destination === c.destination;
  return {
    fresh: [...now.keys()].filter((id) => !old.has(id) || back.has(id)),
    moved: [...now].filter(([id, o]) => old.has(id) && !approved.has(id) && !back.has(id) && !same(old.get(id)!, o)).map(([id]) => id),
    gone: [...old.keys()].filter((id) => !now.has(id) && !approved.has(id)),
  };
}

export interface Changed {
  plan: OnePlan;
  moves: Moves;
}
/** Plan again around what changed. `onStep` is told of the answer at once, then of each better one. */
export async function planChange(job: ChangeJob, o: { seconds?: number; solve?: typeof solveMip; onStep?: (c: Changed) => void | Promise<void> } = {}): Promise<Changed> {
  const { built } = job;
  const b = built.book;
  const t0 = performance.now();
  const today = figuresOf(b, built.today);
  const over = b.co2CapKg != null && today.co2Kg > b.co2CapKg;
  const limit = b.noLater && !over;
  /** more late orders than step by step, though they were not allowed: said on the plan, never left to be noticed */
  const later = (loads: PlanLoad[]) => limit && figuresOf(b, loads).lateOrders > today.lateOrders + 0.05;
  const LATER = 'It expects more late orders than step by step: plan everything again to put that right.';
  const as = (loads: PlanLoad[], said?: string): Changed => {
    const note = [said, later(loads) ? LATER : ''].filter(Boolean).join(' ');
    return { plan: { method: 'solver', loads, figures: figuresOf(b, loads), today: { loads: built.today, figures: today }, boundInr: null, gap: null, proven: false, seconds: (performance.now() - t0) / 1000, futures: b.futures, ...(note ? { note } : {}) }, moves: movesOf(job, loads) };
  };
  const first = placeRest(b, job.loads);
  const only = new Set(job.touched);
  if (!only.size) return as(first);
  const whole = b.orders.every((q) => first.some((l) => l.orderIds.includes(q.id)));
  if (whole && !later(first)) await o.onStep?.(as(first));
  const r = await runPlan(b, { from: first, lateAs: limit ? built.today : null, only, near: true, ok: b.co2CapKg == null || figuresOf(b, first).co2Kg <= b.co2CapKg, seconds: o.seconds ?? CHANGE_SECONDS, solve: o.solve ?? solveMip, onStep: o.onStep && ((q) => o.onStep!(as(q.loads))) });
  if (r.failed) {
    const c = as(first, `The solver could not run here, so the orders that changed are on the cheapest load that fits them (${r.failed}).`);
    return { ...c, plan: { ...c.plan, method: 'step by step' } };
  }
  if (r.none) return as(first, 'The solver found nothing better in the time, so the orders that changed are on the cheapest load that fits them. Plan everything again to look further.');
  return as(r.loads);
}
