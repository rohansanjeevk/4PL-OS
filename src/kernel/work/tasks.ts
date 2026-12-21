// The pure, heavy functions that may run in a background worker (#311). Each takes and returns plain data
// (structured-cloneable: no functions, maps of plain values only), so the same call gives the same answer in a
// worker or on the main thread. A task may return a promise (one that loads an engine first). A new task is added
// here and nowhere else.
import { simulate } from '../whtwin';
import { runAutomated } from '../flowsim';
import { compareAutomated, outageBase, outageOne } from '../flowwhatif';
import { optimiseNetwork } from '../optimise';
import { planTrips, type TripOrder, type TripPoint, type TripSettings } from '../trips';
import { roadMatrixByClass, roadsFor } from '../roads';
import type { ByClass } from '../roadtime';
import { forecastAll } from '../demandfc';

export const TASKS = {
  /** statistical demand forecasts for every series (#712) */
  demandForecast: forecastAll,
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
    const at0 = points.find((p) => p.id === origin);
    const { graph: g, region } = at0 ? await roadsFor(at0) : { graph: null, region: null };
    if (!g) return planTrips(origin, orders, points, settings, undefined, undefined, undefined, region ? `Road km estimated as straight line × 1.3: the ${region.name} road network is not built yet` : undefined);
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
    return planTrips(origin, orders, points, settings, undefined, km, `Road km routed on main roads from OpenStreetMap (${region?.name ?? 'India'}${g.meta.sourceDate ? `, ${g.meta.sourceDate}` : ''}), preferring main roads as a driver would`, undefined, cls);
  },
};
export type TaskName = keyof typeof TASKS;
export type TaskArgs<N extends TaskName> = Parameters<(typeof TASKS)[N]>;
export type TaskResult<N extends TaskName> = Awaited<ReturnType<(typeof TASKS)[N]>>;
