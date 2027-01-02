// Oversize readiness (#2321, part of #564): flag a waiting order whose planned mode is road
// and whose largest single
// package will not fit the standard truck the load builder would book, before it is tendered
// as an ordinary load. The envelope is that truck's inside size and payload (kernel/loading.ts
// UNIT_SPECS): the 32 ft MXL for a domestic Indian order, the 13.6 m trailer otherwise.
//
// Only a known package size can flag an order: the product master's own size, or the sandbox's
// sample sizes. A size guessed from the type of goods, or the standard pallet taken when nothing
// is on file, is never guessed into a flag — those SKUs are listed as not checked, so an order
// with no flag and an unchecked SKU has not been shown to fit. Piece weight is likewise optional
// and never derived: it is checked only where the master carries a gross weight per package,
// never by sharing a line's weight across an inferred package count.
//
// A flag is a suggestion for a person. Nothing here records, books, tenders or contacts anyone,
// and it grants no permit and approves no route: the carrier and the relevant authorities have
// to confirm the vehicle, the route, and any permits and escort the route requires.
import { lanesFor } from './lanes';
import { packOf, UNIT_SPECS, type Pack, type PackBasis } from './loading';
import { buildEquipment, type OrderState } from './orders';
import type { ProductMaster } from './product';
import { LOC } from './ref';

export type OversizeBreak = 'length' | 'width' | 'height' | 'weight';

export interface OversizePiece {
  sku: string;
  description: string;
  basis: Extract<PackBasis, 'master' | 'sample'>; // a guessed size never flags
  pack: Pack; // the known outside size of one package, metres
  /** gross weight of one package, only where the master carries it; absent is not checked */
  grossKg?: number;
  envelope: string; // the standard truck it was checked against
  breaks: OversizeBreak[]; // what does not fit, in length, width, height, weight order
}

export interface OversizeCheck {
  orderId: string;
  /** the largest known piece that breaks the envelope, or null when no known piece does */
  piece: OversizePiece | null;
  /** SKUs whose package size is a guess, so they were not checked at all */
  uncheckedSkus: string[];
}

/** The standard truck for an order, as the load builder books it (kernel/orders.ts buildEquipment). */
function envelopeFor(order: OrderState) {
  const domestic = LOC[order.origin]?.country === 'IN' && LOC[order.destination]?.country === 'IN';
  return UNIT_SPECS[domestic ? '32 ft MXL (15 t)' : '13.6 m trailer'];
}

/**
 * Whether the order's planned mode is road: the first lane the Orders screen would plan it
 * on, judged by the equipment the load builder would book for that lane (an ocean or air leg
 * makes it that mode, however many road legs feed it). No lane, no planned road move, so the
 * order is not checked against a truck at all.
 */
export function plannedRoad(order: OrderState): boolean {
  const lane = lanesFor(order.origin, order.destination, order.clientId)[0];
  return lane != null && buildEquipment(lane.id, order.weightKg, order.volumeCbm).mode === 'road';
}

/**
 * One check per waiting open order whose planned mode is road, soonest required first. A piece
 * breaks the envelope when a known dimension exceeds the truck's inside size in both floor
 * orientations — a piece may turn on the floor, length and width swapping, before it is called
 * too long or too wide (height never swaps) — or a gross weight on file exceeds its payload.
 * Where several known pieces break it, the one furthest past the envelope (by the largest ratio
 * of size or weight to the limit, in its better orientation) is named.
 */
export function oversizeChecks(orders: Iterable<OrderState>, master?: ProductMaster): OversizeCheck[] {
  const waiting = [...orders]
    .filter((o) => o.status === 'Open' && o.origin !== o.destination && LOC[o.origin] && LOC[o.destination] && plannedRoad(o))
    .sort((a, b) => a.requiredAt - b.requiredAt || a.id.localeCompare(b.id));
  return waiting.map((order) => {
    const env = envelopeFor(order);
    const unchecked = new Set<string>();
    let worst: (OversizePiece & { ratio: number }) | null = null;
    for (const line of order.lines) {
      if (!(line.qty > 0)) continue;
      const found = packOf(line.sku, master);
      if (found.assumed) {
        unchecked.add(line.sku);
        continue;
      }
      const item = master?.items.get(master.merged?.get(line.sku) ?? line.sku);
      const grossKg = found.basis === 'master' && item?.grossKg != null && item.grossKg > 0 ? item.grossKg : undefined;
      // the piece may turn on the floor: judge length and width in the orientation that
      // comes closest to fitting, and name the breaks in that orientation
      const floor: [OversizeBreak, number][] =
        Math.max(found.pack.l / env.l, found.pack.w / env.w) <= Math.max(found.pack.w / env.l, found.pack.l / env.w)
          ? [
              ['length', found.pack.l / env.l],
              ['width', found.pack.w / env.w],
            ]
          : [
              ['length', found.pack.w / env.l],
              ['width', found.pack.l / env.w],
            ];
      const ratios: [OversizeBreak, number][] = [
        ...floor,
        ['height', found.pack.h / env.h],
        ...(grossKg != null ? [['weight', grossKg / env.payloadKg] as [OversizeBreak, number]] : []),
      ];
      const breaks = ratios.filter(([, r]) => r > 1).map(([b]) => b);
      if (!breaks.length) continue;
      const ratio = Math.max(...ratios.map(([, r]) => r));
      if (!worst || ratio > worst.ratio)
        worst = {
          sku: line.sku,
          description: line.description,
          basis: found.basis as OversizePiece['basis'],
          pack: found.pack,
          ...(grossKg != null ? { grossKg } : {}),
          envelope: env.type,
          breaks,
          ratio,
        };
    }
    const piece = worst ? (({ ratio: _ratio, ...rest }) => rest)(worst) : null;
    return { orderId: order.id, piece, uncheckedSkus: [...unchecked].sort() };
  });
}
