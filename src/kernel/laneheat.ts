// Lane heatmaps on the globe (#210): every lane a leg runs on, coloured by a catalogue measure over a period.
//
//   lane      a leg's from, to and mode, as drawn on the globe. A lane's value is the catalogue measure over the
//             shipments that travelled it in the period (a shipment counts on every lane it used), with its
//             range where the measure has one. Lanes with fewer than MIN_LANE_N shipments are drawn in grey
//   colour    one hue in five even steps from the best lane's value to the worst's (ties stay together); the
//             brightest step is the worst, whichever way the measure is better
import type { Row } from './metrics';
import { MEASURE, type Cell } from './metrics';
import type { Mode } from './types';

export const MIN_LANE_N = 3;
export const HEAT_MEASURES = ['delay', 'onTime', 'exceptions', 'costPerKg', 'intensity'] as const;
/** Five steps of one hue (orange, the second series colour), from the best lanes to the worst. */
export const HEAT_RAMP = ['#4a2a1c', '#7a3a1e', '#b04e22', '#e2642a', '#ff9a5c'];
export const HEAT_NONE = '#4b5566';
export interface LaneHeat {
  key: string; // from>to|mode, as route() keys it
  from: string;
  to: string;
  mode: Mode;
  cell: Cell;
  sids: string[];
  step: number | null; // 0 (best) to 4 (worst); null when too few shipments
}
export interface HeatScale {
  breaks: number[]; // four even cut points between the five steps, in the measure's units
  lo: number;
  hi: number;
  worseHigh: boolean;
}
export function laneHeat(rows: Row[], measureId: string): { lanes: LaneHeat[]; scale: HeatScale | null } {
  const m = MEASURE[measureId];
  const by = new Map<string, { from: string; to: string; mode: Mode; rows: Row[] }>();
  for (const r of rows)
    for (const l of r.s.plan.legs) {
      if (l.from === l.to) continue;
      const key = `${l.from}>${l.to}|${l.mode}`;
      const g = by.get(key) ?? { from: l.from, to: l.to, mode: l.mode, rows: [] };
      if (!g.rows.includes(r)) g.rows.push(r);
      by.set(key, g);
    }
  const lanes: LaneHeat[] = [...by.entries()].map(([key, g]) => ({ key, from: g.from, to: g.to, mode: g.mode, cell: m.calc(g.rows), sids: g.rows.map((r) => r.id), step: null }));
  const vals = lanes.filter((l) => l.cell.value != null && l.sids.length >= MIN_LANE_N).map((l) => l.cell.value!).sort((a, b) => a - b);
  if (!vals.length) return { lanes, scale: null };
  const lo = vals[0],
    hi = vals[vals.length - 1];
  const breaks = [1, 2, 3, 4].map((i) => lo + ((hi - lo) * i) / 5);
  const worseHigh = m.better !== 'high';
  for (const l of lanes) {
    if (l.cell.value == null || l.sids.length < MIN_LANE_N) continue;
    const b = hi === lo ? 2 : Math.min(4, Math.floor(((l.cell.value - lo) / (hi - lo)) * 5)); // 0..4, low to high
    l.step = worseHigh ? b : 4 - b;
  }
  return { lanes: lanes.sort((a, b) => (b.step ?? -1) - (a.step ?? -1)), scale: { breaks, lo: vals[0], hi: vals[vals.length - 1], worseHigh } };
}
