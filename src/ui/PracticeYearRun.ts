// The one place the practice year screen (#1377) meets the runner (#1374) and the score (#1376): it turns what a person chose
// into settings, runs the same company the four ways over a few seeds in background workers, and hands back the comparison
// with every run's page. The screen knows only `PracticeParts`, so its tests can give it a stand-in.
import { DECIDERS, type AgentWays, type Approver, type CompanySize, type Comparison, type DeciderKind, type DutySetting, type Roughness, type RunResult, type RunScore, type RunSettings } from '@/kernel/company/contract';
import type { ScoreDetail } from '@/kernel/company/score';
import type { AgentLimits, DutyId } from '@/kernel/agents/contract';
import { parallel, runTask, watchTask } from '@/kernel/workers';

export type RunBase = Omit<RunSettings, 'seed' | 'decider'>;
/** A comparison, and the figures in it that are shown for what they are. */
export interface Compared {
  comparison: Comparison;
  /** neither high nor low is better */
  neutral: string[];
  /** a better verdict here is not a win: the figure favours the agents by how it is made */
  noWin: string[];
}
export interface PracticeParts {
  /** one whole run and its score, in a background worker; `stop` ends it at once */
  run: (base: RunBase, seed: number, way: DeciderKind, ways: AgentWays | undefined, onDay: (day: number) => void) => { done: Promise<{ result: RunResult; detail: ScoreDetail }>; stop: () => void };
  compare: (base: RunBase, seeds: number[], by: Record<DeciderKind, ScoreDetail[]>, ways: AgentWays | undefined) => Promise<Compared>;
  /** how many runs may go side by side */
  parallel: () => number;
}
export const PARTS: PracticeParts = {
  run: (base, seed, way, ways, onDay) => watchTask('practiceRun', [base, seed, way, ways], (d) => onDay(d as number)),
  compare: (base, seeds, by, ways) => runTask('practiceCompare', base, seeds, by, ways),
  parallel,
};

// ---------- what a person chooses ----------
export const COMPANIES = {
  small: { label: 'Small', what: '3 clients, 4 lanes, 8 shipments a week', size: { clients: 3, lanes: 4, shipmentsPerWeek: 8 } },
  middle: { label: 'Medium', what: '4 clients, 8 lanes, 16 shipments a week', size: { clients: 4, lanes: 8, shipmentsPerWeek: 16 } },
  large: { label: 'Large', what: '8 clients, 14 lanes, 32 shipments a week', size: { clients: 8, lanes: 14, shipmentsPerWeek: 32 } },
} satisfies Record<string, { label: string; what: string; size: CompanySize }>;
export const LENGTHS = [
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
  // half a year and a year come back when the runner is quicker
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
/** What the agents may do alone, for every duty, as an admin would set it. Undefined is the score's own setting, which is
 *  "More" here, and which its sentences name in a few words. */
export function waysOf(c: Choice, duties: readonly DutyId[]): AgentWays | undefined {
  if (c.alone === 'more') return undefined;
  return { alone: Object.fromEntries(duties.map((d) => [d, { mode: 'alone', limits: { ...ALONE[c.alone].limits } } satisfies DutySetting])) };
}

// ---------- running it ----------
export interface OneRun {
  result: RunResult;
  page: RunScore;
}
export interface YearResult extends Compared {
  choice: Choice;
  runs: OneRun[];
}
/** The same company, world and seeds, each of the four ways. Null when stopped: a part of a comparison is not a result. */
export async function runYear(parts: PracticeParts, choice: Choice, duties: readonly DutyId[], signal: AbortSignal, onProgress: (p: { runs: number; of: number; share: number }) => void): Promise<YearResult | null> {
  const base = baseOf(choice);
  const seeds = seedsOf(choice);
  const ways = waysOf(choice, duties);
  const jobs = seeds.flatMap((seed) => DECIDERS.map((way) => ({ seed, way })));
  const got: { result: RunResult; detail: ScoreDetail }[] = new Array(jobs.length);
  const days = jobs.map(() => 0);
  const live = new Set<() => void>();
  let next = 0;
  let runs = 0;
  let failed: unknown;
  const say = () => !signal.aborted && onProgress({ runs, of: jobs.length, share: days.reduce((a, d) => a + d, 0) / (jobs.length * base.days) });
  const stopAll = () => [...live].forEach((stop) => stop());
  signal.addEventListener('abort', stopAll);
  say();
  const lane = async () => {
    while (next < jobs.length && !signal.aborted && !failed) {
      const i = next++;
      const w = parts.run(base, jobs[i].seed, jobs[i].way, ways, (d) => ((days[i] = d), say()));
      live.add(w.stop);
      try {
        got[i] = await w.done;
      } catch (e) {
        if (!signal.aborted && !failed) (failed = e), stopAll();
        return;
      } finally {
        live.delete(w.stop);
      }
      days[i] = base.days;
      runs++;
      say();
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(parts.parallel(), jobs.length)) }, lane));
  signal.removeEventListener('abort', stopAll);
  if (signal.aborted) return null;
  if (failed) throw failed;
  const by = Object.fromEntries(DECIDERS.map((k) => [k, got.filter((_, i) => jobs[i].way === k).map((g) => g.detail)])) as Record<DeciderKind, ScoreDetail[]>;
  const c = await parts.compare(base, seeds, by, ways);
  return signal.aborted ? null : { ...c, choice, runs: got.map((g) => ({ result: g.result, page: g.detail.score })) };
}
