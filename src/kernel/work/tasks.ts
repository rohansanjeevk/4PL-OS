// The pure, heavy functions that may run in a background worker (#311). Each takes and returns plain data
// (structured-cloneable: no functions, maps of plain values only), so the same call gives the same answer in a
// worker or on the main thread. A task may return a promise (one that loads an engine first). A new task is added
// here and nowhere else.
import { simulate } from '../whtwin';
import { runAutomated } from '../flowsim';
import { compareAutomated, outageBase, outageOne } from '../flowwhatif';
import { optimiseNetwork } from '../optimise';
import { solveBook, type Built, type SolveOptions } from '../oneplan';
import { planChange, type ChangeJob } from '../planchange';
import { findClash, priceWish } from '../planwhy';
import { evalTrips, planTrips, type FixedTrip, type TripOrder, type TripPoint, type TripSettings } from '../trips';
import { roadMatrixByClass, roadRoute, roadsFor, type RoadRoute } from '../roads';
import type { ByClass } from '../roadtime';
import { forecastAll } from '../demandfc';
import { fitRisk } from './mlforest';
import { fitVolume } from './mlets';
import { fitUnusual } from './mliforest';
import { fitSeries } from './mlseries';
import { runTwin, type Quant, type Scenario, type StepModel } from '../twin';
import type { Incident } from '../radar';
import type { ShipmentState } from '../types';
import type { LeverKind } from '../mitigate';
import { CLIENT_SLA } from '../sla';
import { rehearseAll } from '../agents/rehearse';
type ClientSla = (typeof CLIENT_SLA)[string];

/** One shipment's futures with levers pulled (#834), on the same draws it had in the run at `t` (its place `seed`), so
 * the difference from that run is the levers alone. `sla`: the client's contract allowances, which a worker does not
 * hold. Returns the futures with the scenario (if any) and the levers. */
export function twinShip(M: StepModel, ship: ShipmentState, t: number, sc: Scenario | null, incidents: Incident[], n: number, levers: { kind: LeverKind; legSeq: number }[], seed: number, sla?: ClientSla): Quant | null {
  if (sla) CLIENT_SLA[ship.plan.clientId] = sla;
  const r = runTwin(M, [ship], t, sc, incidents, n, undefined, new Map([[ship.id, levers]]), undefined, { [ship.id]: seed });
  return r.ships[0]?.scen ?? null;
}

/** road routes for map lines (#705): each pair routed on the network that covers its start, path thinned to at most
 * 400 points; null network → the straight line × 1.3, said so in the note */
export async function roadPaths(pairs: { a: { lat: number; lon: number; country?: string }; b: { lat: number; lon: number; country?: string } }[]): Promise<(RoadRoute & { region: string | null })[]> {
  const out: (RoadRoute & { region: string | null })[] = [];
  for (const { a, b } of pairs) {
    const { graph, region } = await roadsFor(a);
    const r = roadRoute(graph, a, b);
    if (!graph) r.note = region ? `Estimated: the ${region.name} road network is not built yet, straight line × 1.3` : 'Estimated: no road network covers this place yet, straight line × 1.3';
    const step = Math.max(1, Math.ceil(r.path.length / 400));
    const path = step > 1 ? r.path.filter((_, i) => i % step === 0 || i === r.path.length - 1) : r.path;
    out.push({ ...r, path, region: region?.name ?? null });
  }
  return out;
}

export const TASKS = {
  /** one shipment's futures with levers pulled, for the futures fan (#834) */
  twinShip,
  /** agents' plans tried in the twin before they are proposed (#1188) */
  rehearse: rehearseAll,
  /** one whole practice-year run (#1374), loaded only when asked for: settings in, the run's log and marks out. One run a
   *  worker, since a run sets the reference lists for its thread. The outside world is people.ts */
  companyRun: async (s: import('../company/contract').RunSettings) => (await import('../company/run')).runCompanyTask(s),
  /** one run of a practice-year comparison and its score (#1377), reporting each day: the whole run for the page that opens
   *  it, and the small detail the comparison pools */
  practiceRun: async (base: Omit<import('../company/contract').RunSettings, 'seed' | 'decider'>, seed: number, way: import('../company/contract').DeciderKind, ways?: import('../company/contract').AgentWays, onDay?: (day: number) => unknown) => {
    const [{ runCompany }, { runSettings, scoreDetail, slimDetail }] = await Promise.all([import('../company/run'), import('../company/score')]);
    const result = runCompany(runSettings(base, seed, way, ways), { onDay: (d) => void Promise.resolve(onDay?.(d.day)).catch(() => {}) });
    return { result, detail: slimDetail(scoreDetail(result)) };
  },
  /** the four ways compared from runs already scored, with the figures the score never counts as a win or a loss */
  practiceCompare: async (base: Omit<import('../company/contract').RunSettings, 'seed' | 'decider'>, seeds: number[], by: Record<import('../company/contract').DeciderKind, import('../company/score').ScoreDetail[]>, ways?: import('../company/contract').AgentWays) => {
    const { compareDetails, NEUTRAL, NO_WIN } = await import('../company/score');
    return { comparison: compareDetails(base, seeds, by, ways), neutral: [...NEUTRAL], noWin: [...NO_WIN] };
  },
  /** statistical demand forecasts for every series (#712) */
  demandForecast: forecastAll,
  /** the ML bench's late-risk model, trained and scored on held-back history (#936) */
  mlRisk: fitRisk,
  /** the ML bench's weekly volume forecast, with the same forecast made from past dates (#938) */
  mlVolume: fitVolume,
  /** the ML bench's unusual rows (#939) */
  mlUnusual: fitUnusual,
  /** the ML bench's weekly rates and carrier on-time shares, with the same forecasts made from past dates (#941) */
  mlSeries: fitSeries,
  /** a company's own past (#1405): its file read into rows, then the days replayed. Both keep nothing after they answer */
  pastRows: async (name: string, bytes: ArrayBuffer) => (await import('../pastfile')).pastRows(name, bytes),
  pastReplay: async (rows: string[][], map: import('../sheets').SheetMapping, mode?: import('../types').Mode) => (await import('../pastreplay')).replayPast(rows, map, mode),
  /** road routes drawn on the maps (#705) */
  roadPaths,
  /** the staffed warehouse twin: a day, RUNS seeds */
  twin: simulate,
  /** the automated warehouse: seeded hours */
  automated: runAutomated,
  /** an automated what-if against the baseline on the same seeds */
  automatedWhatIf: compareAutomated,
  /** the baseline runs for an outage search */
  outageBase,
  /** one machine out */
  outageOne,
  /** network design solved exactly with HiGHS, with its gap to the search and the cost of each limit */
  optimiseNetwork,
  /** loads, routes, carriers and dates decided together (#1386) */
  onePlan: (built: Built, o?: SolveOptions, onStep?: SolveOptions['onStep']) => solveBook(built, { ...o, onStep }),
  /** the same plan with something changed, planned again around the change (#1475) */
  planChange: (job: ChangeJob, o?: { seconds?: number }) => planChange(job, o),
  planWish: priceWish,
  planClash: findClash,
  /** multi-drop road trips for a site's orders on a day (#388), on road km from the road network where it has them (#458) */
  planTrips: async (origin: string, orders: TripOrder[], points: TripPoint[], settings: TripSettings) => {
    const r = await roadInputs(origin, orders, points);
    return planTrips(origin, orders, points, settings, undefined, r.km, r.routedNote, r.estimatedNote, r.cls);
  },
  /** re-planning (#696): the approved trips as they stand on today's facts, and the planner's plan for the same orders */
  replanTrips: async (origin: string, orders: TripOrder[], points: TripPoint[], settings: TripSettings, current: FixedTrip[]) => {
    const r = await roadInputs(origin, orders, points);
    return { current: evalTrips(origin, current, orders, points, settings, undefined, r.km, r.cls), proposed: planTrips(origin, orders, points, settings, undefined, r.km, r.routedNote, r.estimatedNote, r.cls) };
  },
};
export type TaskName = keyof typeof TASKS;
export type TaskArgs<N extends TaskName> = Parameters<(typeof TASKS)[N]>;
export type TaskResult<N extends TaskName> = Awaited<ReturnType<(typeof TASKS)[N]>>;

/** Road km and km by class of road between the places of a trip plan, from the road network where it has them (#458). */
async function roadInputs(origin: string, orders: TripOrder[], points: TripPoint[]): Promise<{ km?: Record<string, number>; cls?: Record<string, ByClass>; routedNote?: string; estimatedNote?: string }> {
  const at0 = points.find((p) => p.id === origin);
  const { graph: g, region } = at0 ? await roadsFor(at0) : { graph: null, region: null };
  if (!g) return { estimatedNote: region ? `Road km estimated as straight line × 1.3: the ${region.name} road network is not built yet` : undefined };
  const ids = [...new Set([origin, ...orders.map((o) => o.destination)])].filter((id) => points.some((p) => p.id === id));
  const m = roadMatrixByClass(g, ids.map((id) => points.find((p) => p.id === id)!));
  const km: Record<string, number> = {};
  const cls: Record<string, ByClass> = {};
  ids.forEach((a, i) =>
    ids.forEach((b, j) => {
      const x = m[i][j];
      if (i >= j || !x) return;
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      km[key] = x.km;
      cls[key] = x.byClass;
    }),
  );
  return { km, cls, routedNote: `Road km routed on main roads from OpenStreetMap (${region?.name ?? 'India'}${g.meta.sourceDate ? `, ${g.meta.sourceDate}` : ''}), preferring main roads as a driver would` };
}
