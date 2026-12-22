// The supply plan as a surface (#834): load (required against capacity on record) by site and period, with the
// gaps raised as peaks. Pure shaping of supplyPlan()'s own lines and gaps; nothing is recomputed.
import { openAfterChoice, type FlowFamily, type Gap, type SupplyPlan } from './supplyplan';

export interface SurfaceCell {
  site: string;
  period: string;
  /** required ÷ capacity for the tighter lane family; null where nothing on record limits either */
  load: number | null;
  /** the lane family that sets the load */
  family: FlowFamily | null;
  required: number;
  capacity: number | null;
  /** units short at the middle of the demand range, with the range */
  gap: number;
  gapLo: number;
  gapHi: number;
  /** units still short after the options chosen */
  open: number;
  gaps: Gap[];
}
export interface Surface {
  sites: string[];
  periods: string[];
  /** cells[site index][period index] */
  cells: SurfaceCell[][];
  maxGap: number;
  maxLoad: number;
  maxRequired: number;
  /** some site and period has a capacity on record, so load can be shown */
  hasCapacity: boolean;
  gapCount: number;
}

export function gapSurface(sp: Pick<SupplyPlan, 'sites' | 'periods' | 'lines' | 'gaps'>): Surface {
  const lines = new Map(sp.lines.map((l) => [`${l.site}|${l.family}|${l.period}`, l]));
  const gaps = new Map<string, Gap[]>();
  for (const g of sp.gaps) {
    if (g.size <= 0 && g.hi <= 0) continue;
    const k = `${g.site}|${g.period}`;
    gaps.set(k, [...(gaps.get(k) ?? []), g]);
  }
  let maxGap = 0,
    maxLoad = 0,
    maxRequired = 0,
    gapCount = 0;
  const cells = sp.sites.map((site) =>
    sp.periods.map((period) => {
      let load: number | null = null,
        family: FlowFamily | null = null,
        required = 0,
        capacity: number | null = null;
      for (const fam of ['inbound', 'outbound'] as const) {
        const l = lines.get(`${site}|${fam}|${period}`);
        if (!l) continue;
        if (l.capacity != null && l.capacity > 0) {
          const x = l.required / l.capacity;
          if (load == null || x > load) {
            load = x;
            family = fam;
            required = l.required;
            capacity = l.capacity;
          }
        } else if (load == null && l.required > required) {
          family = fam;
          required = l.required;
        }
      }
      const gs = gaps.get(`${site}|${period}`) ?? [];
      const gap = gs.reduce((a, g) => a + g.size, 0);
      const c: SurfaceCell = { site, period, load, family, required, capacity, gap, gapLo: gs.reduce((a, g) => a + g.lo, 0), gapHi: gs.reduce((a, g) => a + g.hi, 0), open: gs.reduce((a, g) => a + openAfterChoice(g), 0), gaps: gs };
      maxGap = Math.max(maxGap, c.gapHi, gap);
      if (load != null) maxLoad = Math.max(maxLoad, load);
      maxRequired = Math.max(maxRequired, required);
      gapCount += gs.filter((g) => g.size > 0).length;
      return c;
    }),
  );
  return { sites: sp.sites, periods: sp.periods, cells, maxGap, maxLoad, maxRequired, hasCapacity: maxLoad > 0, gapCount };
}

/** Load in five steps for the one-hue scale (--q1 to --q5); -1 where nothing limits the site. */
export function loadStep(load: number | null): number {
  if (load == null) return -1;
  return load < 0.6 ? 0 : load < 0.8 ? 1 : load < 0.95 ? 2 : load < 1.05 ? 3 : 4;
}
export const LOAD_STEPS = ['under 60%', '60–80%', '80–95%', '95–105%', 'over 105%'];

/** Units required in five equal steps of the largest cell, for when no capacity is on record to show load. */
export function unitsStep(required: number, maxRequired: number): number {
  if (maxRequired <= 0) return -1;
  return Math.min(4, Math.floor((required / maxRequired) * 5));
}
export const unitsSteps = (maxRequired: number) => [0, 1, 2, 3, 4].map((i) => `${Math.round((maxRequired * i) / 5).toLocaleString('en-IN')}–${Math.round((maxRequired * (i + 1)) / 5).toLocaleString('en-IN')}`);
export type ColourBy = 'load' | 'units';
export const stepOf = (c: SurfaceCell, s: Pick<Surface, 'maxRequired'>, by: ColourBy) => (by === 'load' ? loadStep(c.load) : unitsStep(c.required, s.maxRequired));
