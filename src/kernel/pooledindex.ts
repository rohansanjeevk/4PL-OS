// Pooled rate benchmarks in market rates (#507). The pooled store (#546) gives, per mode, region lane, unit and week,
// the middle of the prices teams agreed to share, with the quarter points, only where at least 5 teams and 20 prices
// stand behind it. Here each figure becomes a market figure on every lane of ours whose ends fall in those regions,
// with its own source name, so it is drawn and compared like any other source and never mixed with one.
// Pure: no React, no storage. A person brings the figures in (MARKET_FIGURES_IMPORTED, via 'feed', provider 'pool').
import { regionOf, type PlaceLike } from './datasharing';
import { marketRef } from './market';
import { shownBenchmarks, type PooledBenchmark } from './pool';
import { UNITS, type IndexEntry, type MarketUnit } from './spend';

export const POOLED_SOURCE = 'Pooled index (teams on 4PL OS)';
export const POOLED_PROVIDER = 'pool';

/** The Monday (00:00 UTC) an ISO week such as 2026-W50 starts on; NaN when it is not one. */
export function weekStart(week: string): number {
  const m = /^(\d{4})-W(\d{2})$/.exec(week);
  if (!m) return NaN;
  const y = Number(m[1]);
  const w = Number(m[2]);
  if (w < 1 || w > 53) return NaN;
  const jan4 = Date.UTC(y, 0, 4);
  const mondayW1 = jan4 - ((new Date(jan4).getUTCDay() + 6) % 7) * 864e5;
  return mondayW1 + (w - 1) * 7 * 864e5;
}

/** The pooled unit as a market unit: 'trip: 32 ft MXL' is a trip for that truck; containers and kg are as they are. */
export function unitOf(u: string): { unit: MarketUnit; truck?: string } | null {
  if (u.startsWith('trip: ')) return { unit: 'trip', truck: u.slice(6).trim() || undefined };
  if (u === 'trip') return { unit: 'trip' };
  return (UNITS as string[]).includes(u) && u !== 'index' ? { unit: u as MarketUnit } : null;
}

export interface OurLane {
  from: string;
  to: string;
  mode: string;
}

/**
 * One market figure per pooled figure and lane of ours it covers: the lane's ends must fall in the figure's regions
 * and the modes must agree. Figures below the thresholds, in units the market cannot compare, or for no lane of ours
 * give nothing. The index lane names the regions, the teams and prices behind the figure and its range.
 */
export function pooledEntries(bench: readonly PooledBenchmark[], lanes: readonly OurLane[], place: (id: string) => PlaceLike | undefined): IndexEntry[] {
  const seen = new Set<string>();
  const ours = lanes.filter((l) => {
    const k = `${l.mode}|${l.from}|${l.to}`;
    if (seen.has(k) || (l.mode !== 'ocean' && l.mode !== 'air' && l.mode !== 'road')) return false;
    seen.add(k);
    return true;
  });
  const out: IndexEntry[] = [];
  for (const b of shownBenchmarks(bench)) {
    if (b.mode !== 'ocean' && b.mode !== 'air' && b.mode !== 'road') continue;
    const u = unitOf(b.unit);
    const asOf = weekStart(b.week);
    if (!u || !Number.isFinite(asOf)) continue;
    for (const l of ours) {
      if (l.mode !== b.mode || regionOf(place(l.from)) !== b.from || regionOf(place(l.to)) !== b.to) continue;
      const e: IndexEntry = {
        ref: '',
        source: POOLED_SOURCE,
        indexLane: `${b.from} → ${b.to}, week ${b.week}: ${b.teams} teams, ${b.prices} prices, ₹${b.lowInr.toLocaleString('en-IN')} to ₹${b.highInr.toLocaleString('en-IN')}`,
        from: l.from,
        to: l.to,
        value: b.priceInr,
        ccy: 'INR',
        unit: u.unit,
        asOf,
        mode: b.mode,
        via: 'feed',
        provider: POOLED_PROVIDER,
        ...(u.truck ? { truck: u.truck } : {}),
      };
      e.ref = marketRef(e);
      out.push(e);
    }
  }
  return out;
}
