// Exact optimisation with HiGHS (#313), behind a seam: the open-source HiGHS solver (MIT, WebAssembly) solves a
// model written as text, loaded only when asked for. Where it cannot load or run, the screens keep their
// heuristics, which remain the fallback.
//
// Network design as a mixed-integer model, by the same rules as the search in netdesign.ts:
//   y_f        1 if facility f is open                          (binary)
//   x_{i,r}    1 if flow i takes route r                        (binary; only routes within the service limit)
//   minimise   Σ fixed_f · y_f + Σ perYear_i · cost_r · x_{i,r}
//   subject to Σ_r x_{i,r} = 1                 every flow takes one route
//              x_{i,r} ≤ y_f                   for each facility f the route uses
//              Σ perYear_i · co2_r · x_{i,r} ≤ cap   when there is a carbon limit
// The answer is the cheapest layout there is under those rules, not only the best one found. The search's best is
// compared with it (the gap), and the model is solved again with each limit relaxed a step, to show what each
// limit costs. All costs are the same estimates as the search's: internal, never shown to a client.
import type { Highs } from 'highs';
import { onTimeOf, summarise, type Layout, type Problem } from './netdesign';

export const SOLVER = { name: 'HiGHS', licence: 'MIT', url: 'https://highs.dev' };
/** A solve stops at this many seconds and says so. */
export const TIME_LIMIT_S = 20;

type HighsSolve = (lp: string, options?: Record<string, unknown>) => {
  Status: string;
  ObjectiveValue: number;
  Columns: Record<string, { Primal: number }>;
};
let loader: Promise<Highs> | null = null;
/** HiGHS, loaded once per thread. In a browser its engine file comes from the artifact folder. */
async function engine(): Promise<Highs> {
  loader ??= (async () => {
    const mod = (await import('highs')) as unknown as { default: (o?: object) => Promise<Highs> };
    const inBrowser = typeof window !== 'undefined' || typeof (globalThis as { importScripts?: unknown }).importScripts === 'function';
    // in Node (tests, scripts) the engine is read from node_modules under the working folder
    const file = inBrowser ? new URL('../../node_modules/highs/build/highs.wasm', import.meta.url).href : `${(globalThis as { process?: { cwd(): string } }).process!.cwd()}/node_modules/highs/build/highs.wasm`;
    return mod.default({ locateFile: () => file });
  })();
  loader.catch(() => (loader = null));
  return loader;
}
const highs = async (): Promise<HighsSolve> => {
  const h = await engine();
  return h.solve.bind(h) as unknown as HighsSolve;
};

// ---------- any mixed-integer model (#1386) ----------
/** A mixed-integer model built a column and a row at a time, always minimised. */
export class Mip {
  readonly cost: number[] = [];
  readonly lo: number[] = [];
  readonly hi: number[] = [];
  readonly int: (0 | 1)[] = [];
  readonly rowLo: number[] = [];
  readonly rowHi: number[] = [];
  readonly starts: number[] = [0];
  readonly idx: number[] = [];
  readonly val: number[] = [];
  col(cost: number, lo: number, hi: number, int: boolean): number {
    this.cost.push(cost);
    this.lo.push(lo);
    this.hi.push(hi);
    this.int.push(int ? 1 : 0);
    return this.cost.length - 1;
  }
  /** lo ≤ Σ value × column ≤ hi. Each column at most once. */
  row(lo: number, hi: number, terms: [col: number, value: number][]): number {
    this.rowLo.push(lo);
    this.rowHi.push(hi);
    for (const [c, v] of terms) {
      this.idx.push(c);
      this.val.push(v);
    }
    this.starts.push(this.idx.length);
    return this.rowLo.length - 1;
  }
}
export interface MipResult {
  status: 'optimal' | 'infeasible' | 'time limit' | 'failed';
  /** the best answer found, a value a column; null when none was */
  x: Float64Array | null;
  cost: number | null;
  /** no answer can cost less than this; -Infinity when the solver proved nothing */
  bound: number;
  seconds: number;
  note?: string;
}
/** Solve a model. `start`: an answer already known (a value a column), so the result is never worse than it. */
export async function solveMip(m: Mip, o: { seconds?: number; gap?: number; start?: ArrayLike<number> } = {}): Promise<MipResult> {
  const t0 = performance.now();
  const secs = () => (performance.now() - t0) / 1000;
  let h: Highs;
  try {
    h = await engine();
  } catch (e) {
    return { status: 'failed', x: null, cost: null, bound: -Infinity, seconds: secs(), note: (e as Error).message };
  }
  const inf = (v: number) => (v === Infinity ? h.infinity : v === -Infinity ? -h.infinity : v);
  try {
    return h.withModel(
      {
        numCols: m.cost.length,
        numRows: m.rowLo.length,
        colCost: m.cost,
        colLower: m.lo.map(inf),
        colUpper: m.hi.map(inf),
        rowLower: m.rowLo.map(inf),
        rowUpper: m.rowHi.map(inf),
        matrix: { format: 'csr' as const, numRows: m.rowLo.length, numCols: m.cost.length, starts: m.starts, indices: m.idx, values: m.val },
        integrality: m.int,
      },
      (model): MipResult => {
        model.options.set({ output_flag: false, time_limit: o.seconds ?? TIME_LIMIT_S, mip_rel_gap: o.gap ?? 1e-6 });
        // The start goes in while the solver runs, not before: given with setSolution, HiGHS 1.16 leaves the cost of columns its
        // presolve removes out of the answer's cost, and then stops at the start as if it were proven the best.
        const start = o.start && Array.from(o.start);
        let given = false;
        model.run(
          start && {
            [h.constants.callbackType.mipUserSolution]: (e) => {
              if (!given) ((given = true), e.setSolution(start));
              return undefined;
            },
          },
        );
        const st = model.getModelStatus();
        const S = h.constants.modelStatus;
        if (st === S.infeasible) return { status: 'infeasible', x: null, cost: null, bound: Infinity, seconds: secs() };
        const has = model.info.get('primal_solution_status') === h.constants.solutionStatus.feasible;
        const b = Number(model.info.get('mip_dual_bound'));
        const x = has ? model.getSolution().colValue : null;
        // the cost is added up here and must agree with the solver's: an answer whose cost it got wrong proves nothing
        const cost = x ? m.cost.reduce((a, c, i) => a + c * x[i], 0) : null;
        const agrees = cost == null || Math.abs(cost - model.getObjectiveValue()) <= 1e-4 * Math.max(1, Math.abs(cost));
        const bound = agrees && Number.isFinite(b) && Math.abs(b) < 1e29 ? b : -Infinity;
        if (!agrees) return { status: 'time limit', x, cost, bound, seconds: secs(), note: 'The solver’s own cost did not add up, so its proof is not used.' };
        return { status: st === S.optimal ? 'optimal' : st === S.timeLimit ? 'time limit' : 'failed', x, cost, bound, seconds: secs(), ...(st === S.optimal || st === S.timeLimit ? {} : { note: `The solver stopped with status ${st}.` }) };
      },
    );
  } catch (e) {
    return { status: 'failed', x: null, cost: null, bound: -Infinity, seconds: secs(), note: (e as Error).message };
  }
}

/** Solves any model written in LP format, for another module's own model (#1382). Throws where the solver cannot load. */
export const solveLp: (lp: string) => Promise<ReturnType<HighsSolve>> = async (lp) => (await highs())(lp, { time_limit: TIME_LIMIT_S, output_flag: false, mip_rel_gap: 1e-9 });

const num = (x: number) => (Math.abs(x) < 1e-9 ? '0' : x.toPrecision(15).replace(/\.?0+(e|$)/, '$1'));
function term(c: number, v: string) {
  return `${c < 0 ? '-' : '+'} ${num(Math.abs(c))} ${v}`;
}

/** The network design model in CPLEX LP format, and the variable names it uses. */
export function networkModel(p: Problem): { lp: string; y: Map<string, string>; x: Map<string, { flow: string; route: string }> } {
  const y = new Map(p.facilities.map((f, i) => [f.id, `y${i}`]));
  const x = new Map<string, { flow: string; route: string }>();
  const obj: string[] = [];
  const rows: string[] = [];
  const co2: string[] = [];
  for (const f of p.facilities) obj.push(term(f.fixedInr, y.get(f.id)!));
  p.flows.forEach((fl, i) => {
    const one: string[] = [];
    fl.routes.forEach((r, j) => {
      if (onTimeOf(r, fl.targetDays) < p.limits.minOnTime - 1e-9) return;
      if (!r.uses.every((u) => y.has(u))) return;
      const v = `x${i}_${j}`;
      x.set(v, { flow: fl.id, route: r.id });
      obj.push(term(fl.perYear * r.costInr, v));
      one.push(`+ ${v}`);
      for (const u of r.uses) rows.push(` l${rows.length}: ${v} - ${y.get(u)} <= 0`);
      if (p.limits.co2Cap != null) co2.push(term(fl.perYear * r.co2Kg, v));
    });
    rows.push(` one${i}: ${one.length ? one.join(' ') : '0 x_none'} = 1`);
  });
  if (p.limits.co2Cap != null && co2.length) rows.push(` co2: ${co2.join(' ')} <= ${num(p.limits.co2Cap)}`);
  const lp = ['Minimize', ` obj: ${obj.join(' ') || '0 y_none'}`, 'Subject To', ...rows, 'Binary', ...[...y.values(), ...x.keys()].map((v) => ` ${v}`), 'End'].join('\n');
  return { lp, y, x };
}

export interface Exact {
  status: 'optimal' | 'infeasible' | 'time limit' | 'failed';
  layout?: Layout;
  seconds: number;
  note?: string;
}
async function solveNetwork(p: Problem): Promise<Exact> {
  const solve = await highs();
  const { lp, y, x } = networkModel(p);
  const t0 = performance.now();
  let r: ReturnType<HighsSolve>;
  try {
    r = solve(lp, { time_limit: TIME_LIMIT_S, output_flag: false, mip_rel_gap: 1e-6 });
  } catch (e) {
    return { status: 'failed', seconds: (performance.now() - t0) / 1000, note: (e as Error).message };
  }
  const seconds = (performance.now() - t0) / 1000;
  if (/infeasible/i.test(r.Status)) return { status: 'infeasible', seconds, note: 'No layout meets the service and carbon limits together.' };
  const val = (v: string) => (r.Columns[v]?.Primal ?? 0) > 0.5;
  const open = new Set([...y].filter(([, v]) => val(v)).map(([id]) => id));
  const choice: Record<string, string> = {};
  for (const [v, c] of x) if (val(v)) choice[c.flow] = c.route;
  if (Object.keys(choice).length !== p.flows.length) return { status: /time/i.test(r.Status) ? 'time limit' : 'failed', seconds, note: `The solver stopped without a full answer (${r.Status}).` };
  // a facility open in the answer that no chosen route uses only adds cost; the optimum never has one, but tidy it
  const used = new Set(Object.entries(choice).flatMap(([fid, rid]) => p.flows.find((f) => f.id === fid)!.routes.find((q) => q.id === rid)!.uses));
  const layout = summarise(p, new Set([...open].filter((o) => used.has(o))), choice, true);
  return { status: r.Status === 'Optimal' ? 'optimal' : 'time limit', layout, seconds, note: r.Status === 'Optimal' ? undefined : `Best found in ${TIME_LIMIT_S} s, not proven optimal (${r.Status}).` };
}

export interface Relaxation {
  what: string;
  costInr: number | null; // the optimum with this limit relaxed; null when it did not solve
  savingInr: number | null;
}
export interface NetworkOptimum {
  exact: Exact;
  /** the search's best against the optimum: (search − optimum) / optimum; 0 when they match */
  gap: number | null;
  relaxations: Relaxation[];
}
/** The exact network design, its gap to the search's best layout, and what relaxing each limit a step saves. */
export async function optimiseNetwork(p: Problem, searchBestInr: number | null): Promise<NetworkOptimum> {
  const exact = await solveNetwork(p);
  const base = exact.layout?.costInr ?? null;
  const steps: { what: string; p: Problem }[] = [];
  if (p.limits.minOnTime > 0.05) steps.push({ what: `Service limit 5 points lower (${Math.round((p.limits.minOnTime - 0.05) * 100)}% on time)`, p: { ...p, limits: { ...p.limits, minOnTime: p.limits.minOnTime - 0.05 } } });
  if (p.limits.co2Cap != null) steps.push({ what: 'Carbon limit 10% higher', p: { ...p, limits: { ...p.limits, co2Cap: p.limits.co2Cap * 1.1 } } });
  const relaxations: Relaxation[] = [];
  for (const s of steps) {
    const r = await solveNetwork(s.p);
    const c = r.layout?.costInr ?? null;
    relaxations.push({ what: s.what, costInr: c, savingInr: c != null && base != null ? base - c : null });
  }
  const gap = base != null && searchBestInr != null && base > 0 ? Math.max(0, (searchBestInr - base) / base) : null;
  return { exact, gap, relaxations };
}
