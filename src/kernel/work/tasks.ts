// The pure, heavy functions that may run in a background worker (#311). Each takes and returns plain data
// (structured-cloneable: no functions, maps of plain values only), so the same call gives the same answer in a
// worker or on the main thread. A task may return a promise (one that loads an engine first). A new task is added
// here and nowhere else.
import { simulate } from '../whtwin';
import { runAutomated } from '../flowsim';
import { compareAutomated, outageBase, outageOne } from '../flowwhatif';
import { optimiseNetwork } from '../optimise';
import { planTrips } from '../trips';

export const TASKS = {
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
  /** multi-drop road trips for a site's orders on a day (#388) */
  planTrips,
};
export type TaskName = keyof typeof TASKS;
export type TaskArgs<N extends TaskName> = Parameters<(typeof TASKS)[N]>;
export type TaskResult<N extends TaskName> = Awaited<ReturnType<(typeof TASKS)[N]>>;
