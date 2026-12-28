// What recovery moves save together (#1592). Two moves on one shipment work on the same delay: when the first already brings it
// in on time, the second saves almost nothing, so their savings cannot be added up. The twin prices every set of moves on a
// shipment on the same futures as the whole plan, and this is the one place that reads those prices:
//
//   sets       two or more moves on one shipment, priced together. Shipments do not affect each other in the twin, so what a
//              plan saves is the sum over its shipments, and agrees with the twin's forecast of the plan
//   order      in a set, the move that is best alone comes first; each next one counts for what it adds to those before it
//   choosing   one set at most for a shipment (`setItems`, solved by select.ts), and only sets in which every move is worth
//              what it adds
//
// The ops room, its limits for acting alone, the trade-off, the scenario room and Value delivered all take a move's
// `avoidedInr` as what it adds in its set. A plan from before has no such figure: `savingOf` then counts one move a shipment.
import { ONE_SET, type Item } from './select';

export interface Move {
  id: string;
  sid: string;
  costInr: number;
  /** exposure it avoids: alone for a move on the table, on top of the moves before it for one in a plan */
  avoidedInr: number;
  pBase: number;
  pPlan: number;
  savedH: number;
  onTop?: OnTop;
}
/** In a plan, a move that comes on top of others on the same shipment. */
export interface OnTop {
  after: string[];
  /** what it would avoid with none of them */
  aloneInr: number;
}
export interface SetPrice {
  ids: string[];
  avoidedInr: number;
  pPlan: number;
  savedH: number;
}
/** Moves on one shipment that are priced together, best first: 4 give 11 sets. */
export const SET_MOVES = 4;
const net = (m: Move) => m.avoidedInr - m.costInr;
const keyOf = (ids: readonly string[]) => [...ids].sort().join('&');
const byShip = <M extends { sid: string }>(moves: readonly M[]) => {
  const m = new Map<string, M[]>();
  for (const x of moves) m.set(x.sid, [...(m.get(x.sid) ?? []), x]);
  return m;
};
/** Every set of two or more of these. */
const setsOf = <T>(xs: readonly T[]): T[][] => Array.from({ length: 1 << xs.length }, (_, b) => xs.filter((_, i) => b & (1 << i))).filter((s) => s.length > 1);

/** Prices the sets of two or more moves on each shipment. `run` plays one set through the twin. */
export function priceSets<M extends Move>(moves: readonly M[], run: (set: M[]) => Omit<SetPrice, 'ids'> | null): SetPrice[] {
  const out: SetPrice[] = [];
  for (const mine of byShip(moves).values())
    for (const s of setsOf([...mine].sort((a, b) => net(b) - net(a)).slice(0, SET_MOVES))) {
      const r = run(s);
      if (r) out.push({ ids: s.map((m) => m.id), ...r });
    }
  return out;
}

/** The moves of a set in order, each with what it adds; null when the set was never priced. */
export function inOrder<M extends Move>(set: readonly M[], sets: readonly SetPrice[]): M[] | null {
  if (set.length < 2) return [...set];
  const prices = new Map(sets.map((s) => [keyOf(s.ids), s]));
  const out: M[] = [];
  let had = { avoidedInr: 0, pPlan: set[0].pBase, savedH: 0 };
  while (out.length < set.length) {
    const before = out.map((m) => m.id);
    const next = set
      .filter((m) => !before.includes(m.id))
      .map((m) => ({ m, p: before.length ? prices.get(keyOf([...before, m.id])) : m }))
      .sort((a, b) => (b.p?.avoidedInr ?? -Infinity) - b.m.costInr - ((a.p?.avoidedInr ?? -Infinity) - a.m.costInr))[0];
    if (!next.p) return null;
    out.push(before.length ? { ...next.m, avoidedInr: next.p.avoidedInr - had.avoidedInr, pBase: had.pPlan, pPlan: next.p.pPlan, savedH: +(next.p.savedH - had.savedH).toFixed(1), onTop: { after: before, aloneInr: next.m.avoidedInr } } : next.m);
    had = { avoidedInr: next.p.avoidedInr, pPlan: next.p.pPlan, savedH: next.p.savedH };
  }
  return out;
}

/** What to choose from, for select.ts: single moves and sets, at most one of them for a shipment, each worth it move by move. */
export function setItems<M extends Move & { uses?: Item['uses'] }>(moves: readonly M[], sets: readonly SetPrice[], worth: (m: M) => boolean): { items: Item[]; movesOf: (itemIds: readonly string[]) => M[] } {
  const items: Item[] = [];
  const of = new Map<string, M[]>();
  const byId = new Map(moves.map((m) => [m.id, m]));
  const many = byShip(moves);
  const add = (id: string, ordered: M[] | null) => {
    if (!ordered?.length || !ordered.every(worth)) return;
    const uses = new Map<string, number>();
    for (const m of ordered) for (const u of m.uses ?? []) uses.set(u.resource, (uses.get(u.resource) ?? 0) + u.qty);
    if (many.get(ordered[0].sid)!.length > 1) uses.set(ONE_SET + ordered[0].sid, 1);
    // a move kept to protect a premium client, though it costs more than it avoids, counts as worth ₹1 so it stays when it fits
    items.push({ id, value: ordered.reduce((a, m) => a + Math.max(1, net(m)), 0), cost: ordered.reduce((a, m) => a + m.costInr, 0), uses: [...uses].map(([resource, qty]) => ({ resource, qty })) });
    of.set(id, ordered);
  };
  for (const m of moves) add(m.id, [m]);
  for (const s of sets) if (s.ids.every((id) => byId.has(id))) add(keyOf(s.ids), inOrder(s.ids.map((id) => byId.get(id)!), sets));
  return { items, movesOf: (ids) => ids.flatMap((id) => of.get(id) ?? []) };
}

/** The moves of a plan as they stand in it: those on one shipment in order, each with what it adds. A set never priced counts its best move only. */
export function asPlanned<M extends Move>(moves: readonly M[], sets: readonly SetPrice[]): M[] {
  return [...byShip(moves).values()].flatMap((mine) => {
    const ordered = inOrder(mine, sets);
    if (ordered) return ordered;
    const [best, ...rest] = [...mine].sort((a, b) => net(b) - net(a));
    return [best, ...rest.map((m) => ({ ...m, avoidedInr: 0, onTop: { after: [best.id], aloneInr: m.avoidedInr } }))];
  });
}

/** What these moves of a plan avoid together. Of a plan from before #1592, only the best move on each shipment is counted. */
export function savingOf(moves: readonly Pick<Move, 'id' | 'sid' | 'avoidedInr' | 'onTop'>[]): number {
  let sum = 0;
  for (const mine of byShip(moves).values()) {
    const ids = new Set(mine.map((m) => m.id));
    if (mine.length > 1 && !mine.some((m) => m.onTop)) sum += Math.max(...mine.map((m) => m.avoidedInr));
    // with none of the moves it comes on top of, it avoids what it does alone
    else for (const m of mine) sum += m.onTop && !m.onTop.after.some((id) => ids.has(id)) ? m.onTop.aloneInr : m.avoidedInr;
  }
  return sum;
}

export type LeftWhy = 'cost' | 'refused' | 'better' | 'unpriced' | 'room';
/**
 * Why a move that somebody picked is not in the plan: it costs more than it saves beside what is planned on its shipment, people
 * keep refusing its kind, another set there saves more, it was never priced with those moves, or there is no room for it. Each
 * is judged on the move itself: that another move would stop being worth it beside this one is not a fault of this one.
 */
export function whyLeft<M extends Move & { uses?: Item['uses'] }>(o: M, planned: readonly M[], pickedFrom: readonly M[], sets: readonly SetPrice[], worth: (m: M) => boolean, fits: (moves: M[]) => boolean): { because: LeftWhy; move?: M } {
  const beside = inOrder([...planned.filter((a) => a.sid === o.sid).map((a) => pickedFrom.find((x) => x.id === a.id) ?? a), o], sets);
  if (!beside) return { because: 'unpriced' };
  const move = beside.find((a) => a.id === o.id)!;
  if (!worth(move)) return { because: move.avoidedInr < move.costInr ? 'cost' : 'refused', move };
  // it is worth it: would the plan hold with it, alone or in its best set, in the place of what is planned there?
  const mine = pickedFrom.filter((m) => m.sid === o.sid);
  const rest = planned.filter((a) => a.sid !== o.sid);
  const { items, movesOf } = setItems(mine, sets, worth);
  const could = items.map((x) => movesOf([x.id])).filter((ms) => ms.some((m) => m.id === o.id));
  return { because: could.some((ms) => fits([...rest, ...ms])) ? 'better' : 'room', move };
}

/** Of these moves, the ones whose every move below them goes too, or has been ordered: a move on top of another never goes without it. */
export function withBase(moves: readonly Pick<Move, 'id' | 'onTop'>[], ids: readonly string[], ordered: ReadonlySet<string> = new Set()): string[] {
  const below = new Map(moves.map((m) => [m.id, m.onTop?.after ?? []]));
  let go = [...ids];
  for (let n = -1; n !== go.length; ) {
    n = go.length;
    const has = new Set([...go, ...ordered]);
    go = go.filter((id) => (below.get(id) ?? []).every((x) => has.has(x)));
  }
  return go;
}

/**
 * The moves that pay for themselves by what they add: what the room may consider ordering alone. A move on top of others
 * counts only if those go too, and two moves on a shipment that were never priced together leave the best one. Once a person
 * has ordered a move on a shipment, another there counts only if its figure was worked out on top of exactly what they
 * ordered; otherwise nobody knows what it still adds, and it waits for a person.
 */
export function paysAlone<M extends Move>(moves: readonly M[], ordered: ReadonlySet<string> = new Set()): M[] {
  const pays = moves.filter((m) => m.avoidedInr >= m.costInr);
  const ids = new Set(pays.map((m) => m.id));
  const planned = byShip(moves);
  return pays.filter((m) => {
    const mine = planned.get(m.sid)!;
    const done = mine.filter((x) => ordered.has(x.id)).map((x) => x.id);
    if (done.length) return !!m.onTop && keyOf(m.onTop.after) === keyOf(done);
    if (m.onTop) return m.onTop.after.every((id) => ids.has(id));
    if (mine.length < 2 || mine.some((x) => x.onTop)) return true;
    return m.id === [...mine].sort((a, b) => net(b) - net(a))[0].id;
  });
}
