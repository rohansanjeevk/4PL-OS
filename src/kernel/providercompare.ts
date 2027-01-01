// Compare logistics providers side by side (#500): a shipper's own providers (carriers, 3PLs, forwarders) on the same
// measures from the log, like for like: lane by lane, within a mode. Each figure is the measure from metrics.ts
// (one definition per figure) with its range and the shipments behind it; the rank on each measure is the peers
// percentile (peers.ts) among the providers on that lane. A provider with too few shipments on a lane is marked and
// left out of the ranking, but its figure is still shown. A provider's own reported figures (imported scorecards)
// sit beside the measured ones and are never mixed into them. Margin is never a measure here.
// Pure: no React, no storage.
import { MEASURE, type Cell, type Row } from './metrics';
import { MIN_PEERS, rank } from './peers';
import type { ReportedScore } from './sheets';

/** On time, delay against plan, exceptions per shipment, cost per kg and emissions intensity: rankable, none internal. */
export const COMPARE_MEASURES = ['onTime', 'delay', 'exceptions', 'costPerKg', 'intensity'] as const;
export type CompareMeasure = (typeof COMPARE_MEASURES)[number];
/** Fewer delivered shipments than this on a lane and a provider is marked thin and left out of the ranking. */
export const THIN_N = 5;

export interface ProviderCell extends Cell {
  /** percentile among the ranked providers on the lane, 100 the best, with its range; absent when not ranked */
  pct?: number;
  pctLo?: number;
  pctHi?: number;
}
export interface ProviderRow {
  carrier: string;
  n: number;
  thin: boolean;
  cells: Record<CompareMeasure, ProviderCell>;
  /** the provider's latest reported figures, beside the measured ones; absent when none were imported */
  reported?: { onTimePct?: number; invoicePct?: number; shipments?: number; from: number; to: number; source: string };
}
export interface LaneCompare {
  mode: string;
  from: string;
  to: string;
  rows: ProviderRow[];
  /** providers with enough shipments to rank; below 3 nothing on the lane is ranked */
  ranked: number;
}

/** Which lanes the Compare providers list shows (#2054). Needs attention is a lane too few ranked providers
 *  to rank (below MIN_PEERS, as its caption states) or with a provider too thin to rank (as its row states);
 *  too few to rank and ranked partition the lanes. A ranked lane can still need attention for a thin provider. */
export type LaneQueue = 'attention' | 'few' | 'thin' | 'ranked' | 'all';
export function filterLanes(lanes: readonly LaneCompare[], queue: LaneQueue): LaneCompare[] {
  if (queue === 'all') return [...lanes];
  return lanes.filter((l) => {
    const few = l.ranked < MIN_PEERS;
    const thin = l.rows.some((r) => r.thin);
    return queue === 'attention' ? few || thin : queue === 'few' ? few : queue === 'thin' ? thin : !few;
  });
}

const laneKey = (r: Row) => `${r.mode}|${r.s.plan.origin}>${r.s.plan.destination}`;

/**
 * Every lane with at least two providers, its providers with each measure's value and range, and their rank among
 * the providers with enough shipments. Ranked providers come first, in order of their on-time percentile.
 */
export function compareProviders(rows: readonly Row[], reported: Map<string, ReportedScore[]> = new Map(), minN = THIN_N): LaneCompare[] {
  const byLane = new Map<string, Map<string, Row[]>>();
  for (const r of rows) {
    if (!r.carrier) continue;
    const l = byLane.get(laneKey(r)) ?? new Map<string, Row[]>();
    l.set(r.carrier, [...(l.get(r.carrier) ?? []), r]);
    byLane.set(laneKey(r), l);
  }
  // rank only on the rows of providers with enough shipments on their lane
  const rankRows = rows.filter((r) => r.carrier && (byLane.get(laneKey(r))?.get(r.carrier)?.length ?? 0) >= minN);
  const ranks = new Map<string, { pct: number; lo: number; hi: number }>();
  for (const m of COMPARE_MEASURES) for (const x of rank(rankRows as Row[], 'carrierLane', m)) ranks.set(`${m}|${x.group}|${x.key}`, { pct: x.pct, lo: x.lo, hi: x.hi });

  const out: LaneCompare[] = [];
  for (const [key, providers] of byLane) {
    if (providers.size < 2) continue;
    const [mode, lane] = key.split('|');
    const [from, to] = lane.split('>');
    const list: ProviderRow[] = [...providers].map(([carrier, rs]) => {
      const thin = rs.length < minN;
      const cells = {} as Record<CompareMeasure, ProviderCell>;
      for (const m of COMPARE_MEASURES) {
        const c: ProviderCell = { ...MEASURE[m].calc(rs) };
        const rk = thin ? undefined : ranks.get(`${m}|${key}|${carrier}`);
        if (rk) Object.assign(c, { pct: rk.pct, pctLo: rk.lo, pctHi: rk.hi });
        cells[m] = c;
      }
      const rep = reported.get(carrier)?.[0];
      return {
        carrier,
        n: rs.length,
        thin,
        cells,
        ...(rep ? { reported: { onTimePct: rep.onTimePct, invoicePct: rep.invoicePct, shipments: rep.shipments, from: rep.from, to: rep.to, source: rep.source } } : {}),
      };
    });
    list.sort((a, b) => Number(a.thin) - Number(b.thin) || (b.cells.onTime.pct ?? -1) - (a.cells.onTime.pct ?? -1) || b.n - a.n);
    out.push({ mode, from, to, rows: list, ranked: list.filter((x) => !x.thin && x.cells.onTime.pct != null).length });
  }
  return out.sort((a, b) => b.rows.reduce((s, x) => s + x.n, 0) - a.rows.reduce((s, x) => s + x.n, 0));
}
