// The network as an origin to destination matrix (#1079): which countries freight moves between, door to door, and
// how much of it. A shipment counts once, on its planned origin and destination, whatever legs it takes between.
// Counts only: lateness is sla.ts's and on time is the catalogue measure (metrics.ts), both read by the screen.
import { LOC } from './ref';
import type { ShipmentState } from './types';

export interface OdCell {
  from: string;
  to: string;
  sids: string[];
  /** of those, not yet delivered */
  open: number;
}
export interface OdMatrix {
  /** countries freight leaves from and arrives in, busiest first */
  origins: { id: string; n: number }[];
  destinations: { id: string; n: number }[];
  /** keyed `from>to` */
  cells: Map<string, OdCell>;
  total: number;
  max: number;
  /** shipments with an end the catalogue does not know, left out and said so */
  unplaced: number;
}
export const odKey = (from: string, to: string) => `${from}>${to}`;

export function odMatrix(ships: Iterable<ShipmentState>, placeOf: (locId: string) => string | undefined = (id) => LOC[id]?.country): OdMatrix {
  const cells = new Map<string, OdCell>();
  const rows = new Map<string, number>(),
    cols = new Map<string, number>();
  let total = 0,
    unplaced = 0;
  for (const s of ships) {
    const from = placeOf(s.plan.origin),
      to = placeOf(s.plan.destination);
    if (!from || !to) {
      unplaced++;
      continue;
    }
    const key = odKey(from, to);
    const c = cells.get(key) ?? cells.set(key, { from, to, sids: [], open: 0 }).get(key)!;
    c.sids.push(s.id);
    if (!s.actualDelivery) c.open++;
    rows.set(from, (rows.get(from) ?? 0) + 1);
    cols.set(to, (cols.get(to) ?? 0) + 1);
    total++;
  }
  const busiest = (m: Map<string, number>) => [...m].map(([id, n]) => ({ id, n })).sort((a, b) => b.n - a.n || a.id.localeCompare(b.id));
  return { origins: busiest(rows), destinations: busiest(cols), cells, total, max: Math.max(0, ...[...cells.values()].map((c) => c.sids.length)), unplaced };
}
/** Five even steps of one hue, 1 to 5; 0 for an empty cell. */
export const odStep = (n: number, max: number) => (n > 0 && max > 0 ? Math.max(1, Math.ceil((n / max) * 5)) : 0);
