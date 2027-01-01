// Lane rate and reliability indices (#517), sandbox slice: simulated, opted-in contributions are pooled
// by region lane, mode and ISO week into rate, transit-time and on-time indices. A figure is shown only
// where at least 5 teams and 20 observations stand behind it (#507), and no team may supply more than
// 40% of a figure's observations. Figures are medians with quarter-point ranges and counts, rounded so a
// single team's value cannot be read back. This file is pure: no React, no storage, no network. The live
// product still needs the pooled store, licensed API keys and owner pricing; nothing here reads live data.
import { round2sf } from './datasharing';
import { isoWeek } from './ownindex';
import { POOL_MIN_PRICES, POOL_MIN_TEAMS } from './pool';
import type { ProcessCard } from './processhub';
import type { Mode } from './types';

export const DATA_INDEX_METHODOLOGY_VERSION = 'simulated-1.0';
export const DATA_INDEX_MAX_TEAM_SHARE = 0.4;
export const DATA_INDEX_LICENCE =
  'Simulated practice licence: these figures are invented for training and evaluation. They may be copied inside the sandbox, but must not be sold, published as market data, or used to identify or infer any team, client, carrier, shipment or price. A live licence, API keys and pricing are not part of this slice.';

export const DATA_INDEX_METHODOLOGY = [
  `Only simulated contributions from opted-in teams are pooled in this sandbox slice.`,
  `A figure is published only with at least ${POOL_MIN_TEAMS} teams and ${POOL_MIN_PRICES} observations, and no team may supply more than ${Math.round(DATA_INDEX_MAX_TEAM_SHARE * 100)}% of those observations.`,
  'Lanes are regions, never places; time is an ISO week, never a day.',
  'Rate is the median price in rupees for the stated unit, rounded to two significant figures, with the quarter points as its range.',
  'Transit is the median actual transit time in days, rounded to the nearest half day, with the quarter points as its range.',
  'On time is the share delivered by the planned time, rounded to a whole percent, with the quarter points of team shares as its range.',
  'Counts of teams and observations travel with every figure. Team identifiers, clients, carriers, references, revenue, cost to serve and margin never enter an index row or download.',
] as const;

/** One anonymised contribution before pooling. `team` is an internal grouping key only and is never published. */
export interface DataIndexContribution {
  team: string;
  optedIn: boolean;
  simulated: true;
  mode: Mode;
  from: string;
  to: string;
  unit: string;
  week: string;
  rateInr?: number;
  transitDays?: number;
  onTime?: boolean;
}

export interface IndexFigure {
  /** median (rate/transit) or share (on-time), rounded as the methodology states */
  value: number;
  low: number;
  high: number;
  teams: number;
  observations: number;
}

export interface LaneDataIndex {
  simulated: true;
  mode: Mode;
  from: string;
  to: string;
  unit: string;
  week: string;
  rateInr?: IndexFigure;
  transitDays?: IndexFigure;
  onTimePct?: IndexFigure;
}

const finitePositive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
const percentile = (xs: readonly number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  const pos = p * (s.length - 1);
  const lo = Math.floor(pos);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (pos - lo);
};
const halfDay = (v: number) => Math.round(v * 2) / 2;
const wholePct = (v: number) => Math.round(v * 100);

function figure(rows: readonly DataIndexContribution[], pick: (r: DataIndexContribution) => number | undefined, round: (v: number) => number): IndexFigure | undefined {
  const usable = rows.flatMap((r) => {
    const v = pick(r);
    return v == null ? [] : [{ team: r.team, v }];
  });
  const teams = new Set(usable.map((r) => r.team));
  if (teams.size < POOL_MIN_TEAMS || usable.length < POOL_MIN_PRICES) return undefined;
  const byTeam = new Map<string, number>();
  for (const r of usable) byTeam.set(r.team, (byTeam.get(r.team) ?? 0) + 1);
  if (Math.max(...byTeam.values()) / usable.length > DATA_INDEX_MAX_TEAM_SHARE) return undefined;
  const values = usable.map((r) => r.v);
  return {
    value: round(percentile(values, 0.5)),
    low: round(percentile(values, 0.25)),
    high: round(percentile(values, 0.75)),
    teams: teams.size,
    observations: usable.length,
  };
}

function onTimeFigure(rows: readonly DataIndexContribution[]): IndexFigure | undefined {
  const usable = rows.filter((r) => typeof r.onTime === 'boolean');
  const teams = new Set(usable.map((r) => r.team));
  if (teams.size < POOL_MIN_TEAMS || usable.length < POOL_MIN_PRICES) return undefined;
  const byTeam = new Map<string, { n: number; on: number }>();
  for (const r of usable) {
    const x = byTeam.get(r.team) ?? { n: 0, on: 0 };
    x.n++;
    if (r.onTime) x.on++;
    byTeam.set(r.team, x);
  }
  if (Math.max(...[...byTeam.values()].map((x) => x.n)) / usable.length > DATA_INDEX_MAX_TEAM_SHARE) return undefined;
  const shares = [...byTeam.values()].map((x) => x.on / x.n);
  return {
    value: wholePct(usable.filter((r) => r.onTime).length / usable.length),
    low: wholePct(percentile(shares, 0.25)),
    high: wholePct(percentile(shares, 0.75)),
    teams: teams.size,
    observations: usable.length,
  };
}

/**
 * Pool simulated, opted-in contributions into publishable indices. Anything not marked simulated, not
 * opted in, malformed, below the thresholds, or dominated by one team is left out rather than repaired.
 */
export function buildDataIndices(contributions: readonly DataIndexContribution[]): LaneDataIndex[] {
  const groups = new Map<string, DataIndexContribution[]>();
  for (const r of contributions) {
    if (!r || r.simulated !== true || r.optedIn !== true || !r.team || !r.from || !r.to || !r.unit || !/^\d{4}-W\d{2}$/.test(r.week)) continue;
    if (!['road', 'ocean', 'air'].includes(r.mode)) continue;
    const key = [r.mode, r.from, r.to, r.unit, r.week].join('|');
    const g = groups.get(key);
    if (g) g.push(r);
    else groups.set(key, [r]);
  }
  const out: LaneDataIndex[] = [];
  for (const rows of groups.values()) {
    const f = rows[0];
    const rateInr = figure(rows, (r) => (finitePositive(r.rateInr) ? r.rateInr : undefined), round2sf);
    const transitDays = figure(rows, (r) => (finitePositive(r.transitDays) ? r.transitDays : undefined), halfDay);
    const onTimePct = onTimeFigure(rows);
    if (!rateInr && !transitDays && !onTimePct) continue;
    out.push({
      simulated: true,
      mode: f.mode,
      from: f.from,
      to: f.to,
      unit: f.unit,
      week: f.week,
      ...(rateInr ? { rateInr } : {}),
      ...(transitDays ? { transitDays } : {}),
      ...(onTimePct ? { onTimePct } : {}),
    });
  }
  return out.sort((a, b) => b.week.localeCompare(a.week) || a.mode.localeCompare(b.mode) || `${a.from}${a.to}${a.unit}`.localeCompare(`${b.from}${b.to}${b.unit}`));
}

interface SampleLane {
  mode: Mode;
  from: string;
  to: string;
  unit: string;
  rate: number;
  transit: number;
  onTime: number;
  teams: number;
  perTeam: number;
}
const SAMPLE_LANES: SampleLane[] = [
  { mode: 'road', from: 'West and central India', to: 'North India', unit: 'trip: 32 ft MXL', rate: 54_000, transit: 3.5, onTime: 0.86, teams: 8, perTeam: 4 },
  { mode: 'road', from: 'South India', to: 'West and central India', unit: 'trip: 32 ft MXL', rate: 47_000, transit: 3, onTime: 0.82, teams: 7, perTeam: 4 },
  { mode: 'ocean', from: 'West and central India', to: 'Netherlands', unit: '40ft container', rate: 185_000, transit: 31, onTime: 0.74, teams: 9, perTeam: 3 },
  { mode: 'air', from: 'North India', to: 'United Arab Emirates', unit: 'kg', rate: 210, transit: 2, onTime: 0.91, teams: 6, perTeam: 5 },
  // deliberately below the team threshold: the screen and downloads must leave it out
  { mode: 'road', from: 'East India', to: 'North India', unit: 'trip: 32 ft MXL', rate: 61_000, transit: 4, onTime: 0.79, teams: 4, perTeam: 8 },
];

/** Deterministic simulated contributions for the sandbox. No live workspace data is read. */
export function sampleDataIndexContributions(now: number): DataIndexContribution[] {
  const out: DataIndexContribution[] = [];
  for (let weekAgo = 2; weekAgo >= 0; weekAgo--) {
    const week = isoWeek(now - weekAgo * 7 * 864e5).key;
    for (const lane of SAMPLE_LANES) {
      for (let team = 0; team < lane.teams; team++) {
        for (let n = 0; n < lane.perTeam; n++) {
          const wave = ((team * 7 + n * 3 + weekAgo * 5) % 11) - 5;
          out.push({
            team: `simulated-team-${team + 1}`,
            optedIn: true,
            simulated: true,
            mode: lane.mode,
            from: lane.from,
            to: lane.to,
            unit: lane.unit,
            week,
            rateInr: Math.round(lane.rate * (1 + wave / 100 + weekAgo / 200)),
            transitDays: Math.max(0.5, lane.transit + wave / 10),
            onTime: (team + n + weekAgo) % 10 < Math.round(lane.onTime * 10),
          });
        }
      }
    }
  }
  return out;
}

export const sampleDataIndices = (now: number) => buildDataIndices(sampleDataIndexContributions(now));

export type DataIndexQueue = 'attention' | 'no-rate' | 'no-transit' | 'no-ontime' | 'complete' | 'all';

/** Queue filter for the indices table: a lane week needs attention when any figure is missing (shown as a dash). */
export function filterDataIndices<T extends Pick<LaneDataIndex, 'rateInr' | 'transitDays' | 'onTimePct'>>(list: readonly T[], queue: DataIndexQueue): T[] {
  if (queue === 'all') return [...list];
  const complete = (x: T) => !!x.rateInr && !!x.transitDays && !!x.onTimePct;
  if (queue === 'complete') return list.filter(complete);
  if (queue === 'no-rate') return list.filter((x) => !x.rateInr);
  if (queue === 'no-transit') return list.filter((x) => !x.transitDays);
  if (queue === 'no-ontime') return list.filter((x) => !x.onTimePct);
  return list.filter((x) => !complete(x));
}

export interface DataIndexAccess {
  /** contributors receive the indices free once a live product exists; buyers need a licence and key */
  contributor: boolean;
  licensed: boolean;
  simulated: true;
  note: string;
}
export function dataIndexAccess(contributor: boolean): DataIndexAccess {
  return {
    contributor,
    licensed: false,
    simulated: true,
    note: contributor
      ? 'Simulated contributor view: contributing teams would receive the live indices free; no live licence or API key exists in this slice.'
      : 'Simulated buyer view: a live buyer would need a licence and API key; neither is issued in this slice.',
  };
}

/** The shape a future licensed API would return, populated only with simulated sandbox figures here. */
export function dataIndexApiResponse(indices: readonly LaneDataIndex[], contributor = true) {
  return {
    simulated: true,
    methodologyVersion: DATA_INDEX_METHODOLOGY_VERSION,
    methodology: [...DATA_INDEX_METHODOLOGY],
    licence: DATA_INDEX_LICENCE,
    access: dataIndexAccess(contributor),
    indices: indices.map((x) => ({ ...x })),
  };
}

const csvCell = (v: string | number | undefined) => {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** CSV download. The simulated warning and licence travel in the file, before the header. */
export function dataIndicesCsv(indices: readonly LaneDataIndex[]): string {
  const lines = [
    '# SIMULATED DATA - invented practice figures, not market data',
    `# Methodology version: ${DATA_INDEX_METHODOLOGY_VERSION}`,
    `# Licence: ${DATA_INDEX_LICENCE}`,
    'simulated,week,mode,from_region,to_region,unit,rate_median_inr,rate_low_inr,rate_high_inr,rate_teams,rate_observations,transit_median_days,transit_low_days,transit_high_days,transit_teams,transit_observations,on_time_pct,on_time_low_pct,on_time_high_pct,on_time_teams,on_time_observations',
  ];
  for (const x of indices) {
    lines.push(
      [
        'true', x.week, x.mode, x.from, x.to, x.unit,
        x.rateInr?.value, x.rateInr?.low, x.rateInr?.high, x.rateInr?.teams, x.rateInr?.observations,
        x.transitDays?.value, x.transitDays?.low, x.transitDays?.high, x.transitDays?.teams, x.transitDays?.observations,
        x.onTimePct?.value, x.onTimePct?.low, x.onTimePct?.high, x.onTimePct?.teams, x.onTimePct?.observations,
      ].map(csvCell).join(','),
    );
  }
  return lines.join('\n') + '\n';
}

export const dataIndicesJson = (indices: readonly LaneDataIndex[], contributor = true) => JSON.stringify(dataIndexApiResponse(indices, contributor), null, 2) + '\n';

/** Processes-hub card (#728). Health is filled in by the caller from the simulated index count. */
export function dataIndicesCard(health: string, attention: boolean): ProcessCard {
  return {
    id: 'lane-data-indices',
    issue: 517,
    title: 'Lane rate and reliability indices',
    framework: 'Pooled, anonymised indices with publication thresholds: a figure appears only with at least 5 teams and 20 observations, no team dominating it, as a median with its range and counts. The sandbox slice is simulated; a live licensed API is a later server slice.',
    what: 'Rate, transit-time and on-time indices by region lane, mode and week for contributors, banks, analysts and large shippers, with methodology, licence wording and downloads. Simulated figures say so everywhere.',
    stages: ['Opt in', 'Anonymise by region and week', 'Pool above thresholds', 'Publish median, range and counts', 'Download under licence'],
    route: 'data',
    academyTrack: 'admin',
    health,
    attention,
  };
}
