// Choosing the set of recovery moves: the most value within the budget and the capacity limits.
//
// Each move has a value (exposure it avoids, less its cost), a cost, and the scarce resources it takes up.
// The exact method is a small branch and bound: moves sorted by value per rupee, each tried in and out,
// with an upper bound from the budget alone (the fractional knapsack relaxation), which is valid because
// it ignores the capacity limits. It starts from the greedy answer, so it is never worse, and it stops at
// a node or time limit; if it stops early it says so and reports the gap to its best bound.
// Greedy (best value first, skip what no longer fits) is kept as the baseline, and as the answer when the
// exact search is not run. Values are treated as adding up, so what does not add up is one item: moves on the same
// shipment are priced together and at most one of their sets is taken (jointmoves.ts, `ONE_SET`).
export const ONE_SET = 'one-set:';
export interface Item {
  id: string;
  value: number; // INR: exposure avoided minus cost
  cost: number; // INR
  uses: { resource: string; qty: number }[];
}
export interface Limits {
  budget: number;
  capacity: (resource: string) => number;
}
export interface Selection {
  ids: string[];
  value: number;
  cost: number;
  method: 'exact' | 'best found' | 'greedy';
  bound: number; // best possible value proven (equals value when exact)
  nodes: number;
  ms: number;
}

const capOf = (lim: Limits, r: string) => (r.startsWith(ONE_SET) ? 1 : lim.capacity(r));
const roomFor = (it: Item, budgetLeft: number, used: Map<string, number>, lim: Limits) => it.cost <= budgetLeft + 1e-9 && it.uses.every((u) => (used.get(u.resource) ?? 0) + u.qty <= capOf(lim, u.resource));
const take = (it: Item, used: Map<string, number>, sign: 1 | -1) => {
  for (const u of it.uses) used.set(u.resource, (used.get(u.resource) ?? 0) + sign * u.qty);
};

/** Whether these moves together are within the budget and the capacities. */
export function fits(moves: readonly { costInr: number; uses?: Item['uses'] }[], lim: Limits): boolean {
  const used = new Map<string, number>();
  for (const m of moves) for (const u of m.uses ?? []) used.set(u.resource, (used.get(u.resource) ?? 0) + u.qty);
  return moves.reduce((a, m) => a + m.costInr, 0) <= lim.budget + 1e-9 && [...used].every(([r, qty]) => qty <= capOf(lim, r));
}

/** Best value first; anything that no longer fits the budget or a capacity is skipped. */
export function greedy(items: Item[], lim: Limits): Selection {
  const t0 = performance.now();
  let left = lim.budget,
    value = 0,
    cost = 0;
  const used = new Map<string, number>();
  const ids: string[] = [];
  for (const it of [...items].filter((x) => x.value > 0).sort((a, b) => b.value - a.value)) {
    if (!roomFor(it, left, used, lim)) continue;
    ids.push(it.id);
    take(it, used, 1);
    left -= it.cost;
    value += it.value;
    cost += it.cost;
  }
  return { ids, value, cost, method: 'greedy', bound: value, nodes: 0, ms: performance.now() - t0 };
}

/** The most value within the budget and capacities, by branch and bound; never worse than greedy. */
export function exact(items: Item[], lim: Limits, opt: { maxNodes?: number; maxMs?: number } = {}): Selection {
  const t0 = performance.now();
  const maxNodes = opt.maxNodes ?? 200_000;
  const maxMs = opt.maxMs ?? 250;
  const its = items.filter((x) => x.value > 0 && x.cost <= lim.budget).sort((a, b) => b.value / Math.max(1, b.cost) - a.value / Math.max(1, a.cost));
  const g = greedy(its, lim);
  let best = g.value,
    bestIds = new Set(g.ids);
  let nodes = 0,
    stopped = false;
  // upper bound on what the items from i on can add with `left` budget: fractional knapsack, capacities ignored
  const bound = (i: number, left: number) => {
    let v = 0;
    for (let j = i; j < its.length && left > 0; j++) {
      if (its[j].cost <= left) {
        v += its[j].value;
        left -= its[j].cost;
      } else {
        v += (its[j].value * left) / Math.max(1, its[j].cost);
        left = 0;
      }
    }
    return v;
  };
  const rootBound = bound(0, lim.budget);
  const used = new Map<string, number>();
  const chosen: string[] = [];
  let openBound = 0; // the best bound among branches cut off by the limits, for the gap
  const dfs = (i: number, left: number, value: number) => {
    if (stopped) return;
    if (++nodes > maxNodes || (nodes % 512 === 0 && performance.now() - t0 > maxMs)) {
      stopped = true;
      openBound = Math.max(openBound, value + bound(i, left));
      return;
    }
    if (value > best + 1e-9) {
      best = value;
      bestIds = new Set(chosen);
    }
    if (i >= its.length) return;
    const ub = value + bound(i, left);
    if (ub <= best + 1e-9) return;
    const it = its[i];
    if (roomFor(it, left, used, lim)) {
      chosen.push(it.id);
      take(it, used, 1);
      dfs(i + 1, left - it.cost, value + it.value);
      take(it, used, -1);
      chosen.pop();
    }
    if (stopped) {
      openBound = Math.max(openBound, value + bound(i + 1, left));
      return;
    }
    dfs(i + 1, left, value);
  };
  dfs(0, lim.budget, 0);
  const ids = its.filter((x) => bestIds.has(x.id)).map((x) => x.id);
  const cost = its.filter((x) => bestIds.has(x.id)).reduce((a, x) => a + x.cost, 0);
  return { ids, value: best, cost, method: stopped ? 'best found' : 'exact', bound: stopped ? Math.max(best, Math.min(rootBound, openBound || rootBound)) : best, nodes, ms: performance.now() - t0 };
}

/** What one more unit of each binding resource, and more budget, would be worth: solve again with it. */
export function marginal(items: Item[], lim: Limits, sel: Selection, budgetStep = 100_000) {
  const used = new Map<string, number>();
  for (const it of items) if (sel.ids.includes(it.id)) take(it, used, 1);
  const binding = [...new Set(items.flatMap((x) => x.uses.map((u) => u.resource)))].filter((r) => !r.startsWith(ONE_SET) && (used.get(r) ?? 0) >= lim.capacity(r));
  const perResource = binding.map((r) => {
    const v = exact(items, { ...lim, capacity: (x) => lim.capacity(x) + (x === r ? 1 : 0) }, { maxMs: 120 }).value;
    return { resource: r, value: Math.max(0, v - sel.value) };
  });
  const more = exact(items, { ...lim, budget: lim.budget + budgetStep }, { maxMs: 120 }).value;
  return { perResource, budgetStep, budgetValue: Math.max(0, more - sel.value) };
}
