// The pure, heavy functions that may run in a background worker (#311). Each takes and returns plain data
// (structured-cloneable: no functions, maps of plain values only), so the same call gives the same answer in a
// worker or on the main thread. A task may return a promise (one that loads an engine first). A new task is added
// here and nowhere else.
import { simulate } from '../whtwin';
import { runAutomated } from '../flowsim';
import { compareAutomated, outageBase, outageOne } from '../flowwhatif';
import { optimiseNetwork } from '../optimise';
import { evalTrips, planTrips, type FixedTrip, type TripOrder, type TripPoint, type TripSettings } from '../trips';
import { roadMatrixByClass, roadRoute, roadsFor, type RoadRoute } from '../roads';
import type { ByClass } from '../roadtime';
import { forecastAll } from '../demandfc';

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
  /** statistical demand forecasts for every series (#712) */
  demandForecast: forecastAll,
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
