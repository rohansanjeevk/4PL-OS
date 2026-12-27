// The one place the practice year screen (#1377) meets the runner (#1374) and the score (#1376). The screen knows only
// `PracticeParts`; this file turns what a person chose into settings, runs the same company the four ways over a few
// seeds, and hands back the comparison with every run's page.
//
// To connect the real parts once they are on main:
//   1. work/tasks.ts: `companyRun` is there already (#1408). It must run with the real outside world (people.ts), since the
//      quiet world sends no tricks and its score would mislead. Add two tasks that load company/score.ts on demand:
//        companyScore: async (r) => (await import('../company/score')).scoreRun(r)
//        companyCompare: async (base, seeds, runs, ways) => (await import('../company/score')).compareRuns(base, seeds,
//          (s) => runs.find((r) => r.settings.seed === s.seed && r.settings.decider.kind === s.decider.kind)!, ways)
//   2. here: PARTS = { run: (s) => runTask('companyRun', s), score: …, compare: …, parallel: () => pool.parallel() }
// The tab in Ops.tsx appears by itself when PARTS is set. Until then nobody can reach the screen (rule 8).
import { DECIDERS, type AgentWays, type Approver, type CompanySize, type Comparison, type Decider, type DeciderKind, type DutySetting, type Roughness, type RunResult, type RunScore, type RunSettings } from '@/kernel/company/contract';
import type { AgentLimits, DutyId } from '@/kernel/agents/contract';

export type RunBase = Omit<RunSettings, 'seed' | 'decider'>;
export interface PracticeParts {
  /** one whole run, in a background worker */
  run: (s: RunSettings) => Promise<RunResult>;
  score: (r: RunResult) => Promise<RunScore>;
  /** the finished runs compared: `compareRuns`, given each run back instead of running it a second time */
  compare: (base: RunBase, seeds: number[], runs: RunResult[], ways: AgentWays) => Promise<Comparison>;
  /** how many runs may go side by side */
  parallel: () => number;
}
/** Null until the runner, the outside world and the score are on main: the screen has no entry in the app until then. */
export const PARTS: PracticeParts | null = null;

// ---------- what a person chooses ----------
export const COMPANIES = {
  small: { label: 'Small', what: '3 clients, 4 lanes, 8 shipments a week', size: { clients: 3, lanes: 4, shipmentsPerWeek: 8 } },
  middle: { label: 'Medium', what: '4 clients, 8 lanes, 16 shipments a week', size: { clients: 4, lanes: 8, shipmentsPerWeek: 16 } },
  large: { label: 'Large', what: '8 clients, 14 lanes, 32 shipments a week', size: { clients: 8, lanes: 14, shipmentsPerWeek: 32 } },
} satisfies Record<string, { label: string; what: string; size: CompanySize }>;
export const LENGTHS = [
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
  { days: 180, label: 'Half a year' },
  { days: 365, label: 'A year' },
] as const;
export const WORLDS: Record<Roughness, { label: string; what: string }> = {
  calm: { label: 'Calm', what: 'most parties answer and bill correctly' },
  ordinary: { label: 'Ordinary', what: 'some are late, wrong or dishonest' },
  rough: { label: 'Rough', what: 'many are late, wrong or dishonest' },
};
const ZERO: AgentLimits = { perDay: 0, perActionInr: 0, perDayInr: 0 };
export const ALONE = {
  none: { label: 'Nothing', limits: ZERO },
  little: { label: 'A little', limits: { perDay: 5, perActionInr: 10_000, perDayInr: 25_000 } },
  more: { label: 'More', limits: { perDay: 20, perActionInr: 25_000, perDayInr: 100_000 } },
} satisfies Record<string, { label: string; limits: AgentLimits }>;
export interface Choice {
  company: keyof typeof COMPANIES;
  days: number;
  world: Roughness;
  alone: keyof typeof ALONE;
  /** how many times the company is run, each with its own luck */
  repeats: number;
}
/** 30 days first: tried on the unmerged parts, 90 days took more than ten times as long to work out. */
export const FIRST_CHOICE: Choice = { company: 'middle', days: 30, world: 'ordinary', alone: 'more', repeats: 3 };
export const REPEATS = [3, 5, 10];

/** The stand-in person. Every number here is an assumption, and the screen says so. */
export const APPROVER: Approver = { hours: [9, 18], delayH: 4, minutesEach: 5, assumes: 'about five minutes to read a case and decide; not measured', errorRate: 0.05, perDay: 40 };
/** A fixed first day, so the same choice always gives the same run whatever today's date is. */
export const START = Date.UTC(2027, 0, 4);

export const baseOf = (c: Choice): RunBase => ({ start: START, days: c.days, stepH: 6, size: COMPANIES[c.company].size, world: c.world, approver: APPROVER });
export const seedsOf = (c: Choice) => Array.from({ length: c.repeats }, (_, i) => i + 1);
/** Every duty set the same way, as an admin would set it: proposing only, or acting alone inside the chosen limits. */
export function waysOf(c: Choice, duties: readonly DutyId[]): Required<AgentWays> {
  const all = (x: DutySetting) => Object.fromEntries(duties.map((d) => [d, { mode: x.mode, limits: { ...x.limits } }])) as Partial<Record<DutyId, DutySetting>>;
  return { propose: all({ mode: 'propose', limits: ZERO }), alone: all({ mode: 'alone', limits: ALONE[c.alone].limits }) };
}
const deciderOf = (k: DeciderKind, w: Required<AgentWays>): Decider => (k === 'agents-propose' ? { kind: k, duties: w.propose } : k === 'agents-alone' ? { kind: k, duties: w.alone } : { kind: k });

// ---------- running it ----------
export interface OneRun {
  result: RunResult;
  page: RunScore;
}
export interface YearResult {
  choice: Choice;
  comparison: Comparison;
  runs: OneRun[];
}
/** The same company, world and seeds, each of the four ways. Null when stopped: a part of a comparison is not a result.
 *  A stop starts no further run; one already in a worker ends there and is dropped. */
export async function runYear(parts: PracticeParts, choice: Choice, duties: readonly DutyId[], signal: AbortSignal, onProgress: (done: number, of: number) => void): Promise<YearResult | null> {
  const base = baseOf(choice);
  const seeds = seedsOf(choice);
  const ways = waysOf(choice, duties);
  const jobs = seeds.flatMap((seed) => DECIDERS.map((k): RunSettings => ({ ...base, seed, decider: deciderOf(k, ways) })));
  const runs: OneRun[] = new Array(jobs.length);
  let next = 0;
  let done = 0;
  let failed = false;
  onProgress(0, jobs.length);
  const lane = async () => {
    while (next < jobs.length && !signal.aborted && !failed) {
      const i = next++;
      try {
        const result = await parts.run(jobs[i]);
        if (signal.aborted) return;
        runs[i] = { result, page: await parts.score(result) };
      } catch (e) {
        failed = true;
        throw e;
      }
      if (!signal.aborted) onProgress(++done, jobs.length);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(parts.parallel(), jobs.length)) }, lane));
  if (signal.aborted) return null;
  const comparison = await parts.compare(base, seeds, runs.map((r) => r.result), ways);
  return signal.aborted ? null : { choice, comparison, runs };
}
