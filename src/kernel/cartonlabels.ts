// The labels for a shipment's pieces (cartons.ts holds the codes, the counting and the events).
// Kept apart from cartons.ts because the kernel loads that with the first screen and only a screen needs this (#1392).
import { labelCode, MAX_LABELS, type PieceLabel } from './cartons';
import { piecesOf } from './loading';
import type { Order } from './orders';
import type { ProductMaster } from './product';
import type { ShipmentState } from './types';

/** The labels for a shipment: one per package of each order it carries, numbered within the order; or, with no
 * orders, one per piece on the booking. Capped so a mistyped quantity cannot print thousands of sheets. */
export function labelsFor(s: ShipmentState, orders: Pick<Order, 'id' | 'ref' | 'lines' | 'destination'>[], master?: ProductMaster): { labels: PieceLabel[]; source: 'orders' | 'booking' | 'none'; capped: boolean } {
  const base = { shipmentId: s.id, shipmentRef: s.plan.ref || s.id, destination: s.plan.destination };
  if (orders.length) {
    const out: PieceLabel[] = [];
    for (const o of orders) {
      const groups = piecesOf([o], master);
      const of = groups.reduce((a, g) => a + g.n, 0);
      let n = 0;
      for (const g of groups)
        for (let i = 0; i < g.n; i++) {
          n++;
          out.push({ ...base, code: labelCode(s.id, o.id, n, of), orderId: o.id, po: o.ref, sku: g.sku, description: g.description, kind: g.pack.kind, kg: Math.round(g.kgEach * 10) / 10, n, of, destination: o.destination || s.plan.destination });
        }
    }
    return { labels: out.slice(0, MAX_LABELS), source: 'orders', capped: out.length > MAX_LABELS };
  }
  const of = Math.floor(s.plan.pieces ?? 0);
  if (of < 1) return { labels: [], source: 'none', capped: false };
  const n = Math.min(of, MAX_LABELS);
  const po = s.plan.refs.PO ?? null;
  return {
    labels: Array.from({ length: n }, (_, i) => ({ ...base, code: labelCode(s.id, null, i + 1, of), orderId: null, po, sku: null, description: null, kind: null, kg: s.plan.weightKg ? Math.round((s.plan.weightKg / of) * 10) / 10 : null, n: i + 1, of })),
    source: 'booking',
    capped: of > MAX_LABELS,
  };
}
